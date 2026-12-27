import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { Evidence, ResearchData } from '../store/research-data.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { checkEvidenceSource, fileStamp, makeEvidence, sources, type Sources } from './sources.ts';

interface Session {
	life: AbortController;
	projects: Map<number, string>;
	requests: Map<number, symbol>;
	drafts: Map<symbol, { project: string; retry: () => Promise<boolean> }>;
	feedback?: AbortController;
}

export function libraryProjects(db: ResearchData, libraryID: number): Set<string> {
	const names = new Set<string>();
	for (const row of [...db.rows, ...(db.manuscriptTargets ?? [])]) {
		if (row.item.startsWith(libraryID + ':') && row.project.trim()) names.add(row.project);
	}
	return names;
}

export function selectedAnnotation(api: Pick<Sources, 'byId'>, annotationID: number) {
	if (!Number.isSafeInteger(annotationID) || annotationID <= 0) return;
	const ann = api.byId(annotationID);
	if (!ann || ann.id !== annotationID || ann.deleted || !ann.parentItemID || !ann.annotationText?.trim() ||
		!(ann.annotationType === 'highlight' || ann.annotationType === 'underline')) return;
	const pdf = api.byId(ann.parentItemID);
	if (!pdf?.isPDFAttachment?.() || pdf.deleted || !pdf.parentItemID || pdf.id !== ann.parentItemID || pdf.libraryID !== ann.libraryID) return;
	const paper = api.byId(pdf.parentItemID);
	if (!paper?.isRegularItem?.() || paper.deleted || paper.id !== pdf.parentItemID || paper.libraryID !== pdf.libraryID) return;
	const row = makeEvidence('', paper, pdf, ann);
	if (!row.item || !row.attachment || !row.annotation || !row.page) return;
	return { row, pdf, libraryID: ann.libraryID };
}

type Action = [string, string, () => unknown];
function message(win: Window, session: Session, text: string, actions: Action[] = []) {
	if (session.life.signal.aborted || win.closed) return;
	session.feedback?.abort();
	const doc = win.document;
	const controller = session.feedback = new (win as Window & typeof globalThis).AbortController();
	const { signal } = controller;
	const notice = doc.createElementNS('http://www.w3.org/1999/xhtml', 'section');
	notice.id = 'zbf-evidence-feedback';
	notice.setAttribute('role', 'status');
	notice.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:10px;position:fixed;z-index:2147483646;inset-inline-end:20px;bottom:28px;' +
		'max-width:min(520px,85vw);padding:11px 14px;background:Canvas;color:CanvasText;font:14px system-ui;overflow-wrap:anywhere;' +
		'border:1px solid var(--material-border,GrayText);border-radius:9px;box-shadow:0 5px 24px #0002;';
	const label = doc.createElementNS('http://www.w3.org/1999/xhtml', 'span');
	label.textContent = text;
	notice.appendChild(label);
	const pending = session.drafts.entries().next().value;
	const retries: Action[] = [];
	if (pending) {
		const [id, draft] = pending;
		const count = session.drafts.size > 1 ? ' (' + session.drafts.size + ')' : '';
		retries.push(['retry', tLocale('重试 · ', 'Retry · ', doc) + draft.project + count, draft.retry]);
		retries.push(['discard', tLocale('放弃草稿', 'Discard draft', doc), () => {
			if (!win.confirm(tLocale('放弃未保存的草稿？', 'Discard the unsaved draft?', doc) + ' · ' + draft.project)) return;
			session.drafts.delete(id);
			message(win, session, text, actions);
		}]);
	}
	const dismiss: Action = ['dismiss', '×', () => controller.abort()];
	for (const [key, title, run] of [...actions, ...retries, dismiss]) {
		const button = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		button.type = 'button';
		button.dataset.action = key;
		button.textContent = title;
		if (key === 'dismiss') button.setAttribute('aria-label', tLocale('关闭', 'Dismiss', doc));
		button.style.cssText = 'font:inherit;cursor:pointer;border:0;background:transparent;color:LinkText;padding:3px;white-space:nowrap;';
		button.addEventListener('click', async () => {
			if (button.disabled) return;
			button.disabled = true;
			try { await run(); }
			catch (error) { if (!signal.aborted) label.textContent = String(error); }
			finally { button.disabled = false; }
		}, { signal });
		notice.appendChild(button);
	}
	doc.documentElement.appendChild(notice);
	const timer = pending ? undefined : win.setTimeout(() => controller.abort(), 13000);
	signal.addEventListener('abort', () => { if (timer !== undefined) win.clearTimeout(timer); notice.remove(); }, { once: true });
}

export function evidenceCapture(kernel: PluginKernel, store: WorkspaceStateStore, reveal: (win: Window, row: Evidence) => void) {
	const sessions = new Map<Window, Session>();
	let disposed = false;
	const active = () => !disposed && kernel.prefs.get('modules.workspace.enable') && kernel.prefs.get('modules.pdfReader.enable')
		&& kernel.prefs.get('workspace.research.enable') && kernel.prefs.get('workspace.research.capture');

	function closeWindow(win: Window) {
		const state = sessions.get(win);
		state?.feedback?.abort();
		state?.life.abort();
		state?.drafts.clear();
		sessions.delete(win);
	}
	function reset() {
		for (const win of sessions.keys()) closeWindow(win);
	}
	function stateFor(win: Window): Session {
		const existing = sessions.get(win);
		if (existing) return existing;
		const life = new (win as Window & typeof globalThis).AbortController();
		const session: Session = { life, projects: new Map(), requests: new Map(), drafts: new Map() };
		sessions.set(win, session);
		win.addEventListener('unload', () => closeWindow(win), { signal: life.signal });
		return session;
	}
	function getEvidenceProject(win: Window, libraryID: number) {
		if (!active()) return;
		const session = sessions.get(win);
		const name = session?.projects.get(libraryID);
		if (name && libraryProjects(store.research.value, libraryID).has(name)) return name;
		session?.projects.delete(libraryID);
		return;
	}

	async function captureAnnotation(win: Window, annotationID: number, chooseProject = false): Promise<boolean> {
		if (!active() || win.closed) return false;
		const state = stateFor(win);
		const valid = () => active() && !win.closed && !state.life.signal.aborted;
		const t = (zh: string, en: string) => tLocale(zh, en, win.document);
		const db = store.research;
		try {
			await db.ensureLoaded();
			if (!valid()) return false;
			const api = sources(win);
			const selected = selectedAnnotation(api, annotationID);
			if (!selected) {
				message(win, state, t('请选择有原文和页码的单条文字高亮或下划线。', 'Select one saved text highlight or underline with a PDF page.'));
				return false;
			}
			const { row, libraryID, pdf } = selected;
			const previous = getEvidenceProject(win, libraryID);
			let project = previous;
			if (chooseProject || !project) {
				const names = [...libraryProjects(db.value, libraryID)];
				const hint = t('输入本库已有项目名，或输入新名称创建项目。', 'Type an existing project name in this library or enter a new one.');
				project = win.prompt([hint, names.join(' · ')].filter(Boolean).join('\n'), previous || '')?.trim();
			}
			if (!project || !valid()) return false;
			row.project = project;
			const request = Symbol();
			state.requests.set(libraryID, request);
			const writable = () => valid() && !db.isReadOnly() && !store.readOnlyGuard && !store.legacyMigrationPending;
			const failed = (reason: string): false => {
				if (valid()) {
					state.drafts.set(request, { project: row.project, retry: save });
					message(win, state, reason);
				}
				return false;
			};
			const save = async (): Promise<boolean> => {
				if (!valid()) return false;
				if (!writable()) return failed(t('科研记录只读或正在迁移，未保存。', 'Research storage is read-only or migrating. Nothing saved.'));
				let existing: Evidence | undefined;
				let saved = false;
				try {
					if (!row.fileStamp) row.fileStamp = await fileStamp(pdf);
					if (await checkEvidenceSource(row, api) !== 'ok') {
						message(win, state, t('原文或附件已变化，请重新选择批注。', 'Source changed or unavailable. Select the annotation again.'));
						return false;
					}
					saved = await db.changeRows(rows => {
						existing = rows.find(r => r.project === row.project && r.annotation === row.annotation);
						return existing ? undefined : [...rows, row];
					}, writable);
				} catch { /* Keep the original draft in the Retry action. */ }
				if (!valid()) return saved;
				if (!saved) return failed(t('写入失败，草稿未保存。', 'Write failed. Draft not saved.'));
				const retried = state.drafts.delete(request);
				const latest = state.requests.get(libraryID) === request;
				if (latest) state.projects.set(libraryID, row.project);
				else if (!retried) return true;
				if (existing) {
					if (state.drafts.size || !latest) message(win, state, t('项目已收录 · ', 'Already saved to · ') + row.project);
					else state.feedback?.abort();
					if (latest) reveal(win, existing);
					return true;
				}
				const snapshot = JSON.stringify(row);
				const undo = async () => {
					let blocked = false;
					const ok = await db.changeRows(rows => {
						blocked = !rows.includes(row) || JSON.stringify(row) !== snapshot;
						return blocked ? undefined : rows.filter(r => r !== row);
					}, writable);
					if (!ok) throw new Error(t('撤销失败，请重试。', 'Could not undo. Retry.'));
					message(win, state, blocked
						? t('证据已修改、被引用或移除，未执行撤销。', 'Evidence was changed, referenced or removed. Undo skipped.')
						: t('已撤销本次存证。', 'Capture undone.'));
				};
				message(win, state, t('已存入 · ', 'Saved to · ') + row.project, [
					['view', t('查看', 'View'), () => { if (!state.drafts.size) state.feedback?.abort(); reveal(win, row); }],
					['undo', t('撤销', 'Undo'), undo],
				]);
				return true;
			};
			return await save();
		} catch {
			if (valid()) message(win, state, t('无法读取批注或科研记录。', 'Cannot read this annotation or research data.'));
			return false;
		}
	}
	return { captureAnnotation, getEvidenceProject, closeWindow, reset, dispose: () => { disposed = true; reset(); } };
}
