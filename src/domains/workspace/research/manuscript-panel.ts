import type { CitationSessionSummary } from '../../../kernel/types.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { ResearchData } from '../store/research-data.ts';
import { locateItemInZoteroLibrary } from '../../../services/item-resolution.ts';
import { itemRef } from '../store/research-data.ts';
import { compareManuscripts, roles, type Role, type DocumentSet } from './manuscript-comparison.ts';
import type { Sources } from './sources.ts';
import type { Panel } from './panel.ts';

// Never persist Word paths or match a reopened document by filename alone.
type Choices = Partial<Record<Role, { id: string; name: string }>>;
const bindings = new WeakMap<Document, Map<string, Choices>>();

export function manuscriptPanel(ui: Panel, kernel: PluginKernel, api: Sources, db: ResearchData,
	getProject: () => string, save: () => Promise<void>) {
	if (!kernel.prefs.get('workspace.research.manuscripts') || !kernel.prefs.get('modules.wordCite.enable')) return;
	const { el, button, t, body, status, clear, select, nav } = ui;
	const names = { main: t('主文', 'Manuscript'), supplement: t('补充材料', 'Supplement'), response: t('回复信', 'Response') };
	let flagged = false;
	let query = '';
	let busy = false;
	let refreshPending = false;
	function fingerprint(sessions: readonly CitationSessionSummary[]) {
		return JSON.stringify((sessions ?? []).map(s => [s.sessionID, s.documentName, s.delayCitationUpdates, s.totalCitedCount,
			s.orphans?.length, [...s.byItemID].map(([id, hit]) => [id, hit.occurrences])]));
	}
	function port() { return kernel.ports.get('word-cite'); }
	function open() {
		const signal = clear();
		const project = getProject();
		if (!project) { status.textContent = t('请先填写项目名', 'Enter a project name'); return; }
		const groups = bindings.get(body.ownerDocument) ?? new Map<string, Choices>();
		bindings.set(body.ownerDocument, groups);
		const choices: Choices = groups.get(project) ?? {};
		groups.set(project, choices);
		const snapshot = () => port()?.getSnapshot()?.sessions ?? [];
		const bar = el('section', body);
		bar.className = 'zbf-manuscript-files';
		tab.setAttribute('aria-pressed', 'true');
		signal.addEventListener('abort', () => tab.removeAttribute('aria-pressed'), { once: true });
		const sessions = snapshot();
		const docs: DocumentSet = {};
		for (const role of roles) {
			const field = el('label', bar, names[role]);
			field.style.cssText = 'flex:1;min-width:150px';
			const current = choices[role];
			const match = sessions.find(s => s.sessionID === current?.id && s.documentName === current.name);
			const options = sessions.map((s): [string, string] => [s.sessionID, s.documentName
				+ (sessions.some(peer => peer !== s && peer.documentName === s.documentName) ? ' · ' + s.sessionID.slice(-6) : '')]);
			const picker = select(field, [['', current && !match ? t('需重新关联', 'Reconnect') : t('选择文档', 'Select document')], ...options]);
			picker.value = match?.sessionID ?? '';
			if (match) docs[role] = match;
			picker.onchange = () => {
				const doc = sessions.find(s => s.sessionID === picker.value);
				if (doc) choices[role] = { id: doc.sessionID, name: doc.documentName };
				else delete choices[role];
				open();
			};
		}
		button(bar, t('重新读取', 'Reload'), open);
		const before = fingerprint(sessions);
		const off = kernel.bus.on('citation:snapshot-updated', () => {
			// The port finishes committing a snapshot before the microtask runs.
			void Promise.resolve().then(() => {
				if (signal.aborted || getProject() !== project || before === fingerprint(snapshot())) return;
				if (busy) { refreshPending = true; return; }
				const active = body.ownerDocument.activeElement;
				const focusSearch = active?.classList.contains('zbf-manuscript-search');
				const scroll = ui.dialog.scrollTop;
				open();
				if (focusSearch) body.querySelector<HTMLInputElement>('.zbf-manuscript-search')?.focus();
				ui.dialog.scrollTop = scroll;
			});
		});
		signal.addEventListener('abort', off, { once: true });
		const results = el('div', body);
		results.className = 'zbf-manuscript-results';
		if (!sessions.length) {
			status.textContent = t('请在 Word 中打开稿件并刷新 Zotero 引文', 'Open the documents in Word and refresh Zotero citations.');
			return;
		}
		const targets = (db.manuscriptTargets ?? []).filter(r => r.project === project).map(r => r.item);
		const review = compareManuscripts(docs, targets, api);
		if (!review) {
			status.textContent = t('同一文档只能选择一次', 'Choose each document only once.');
			return;
		}
		if (!docs.main) {
			status.textContent = t('先选择主文，再选择补充材料或回复信。仅核对 Zotero 引文。', 'Select a manuscript and optional companion documents. Zotero citations only.');
			return;
		}
		const { rows, incomplete } = review;
		const missing = rows.filter(r => r.missing).length;
		const pending = rows.filter(r => r.pending).length;
		const labels = [...incomplete].map(key => names[key]).join(' / ');
		status.textContent = [
			t('文献共 ', 'Distinct items ') + rows.length, t('待补入主文 ', 'Missing from manuscript ') + missing,
			t('待核实 ', 'Review ') + pending, labels && labels + t(' 数据不全或待刷新', ' incomplete or delayed'),
		].filter(Boolean).join(' · ');
		el('p', results, t('只核对已选文档中的 Zotero 引文。勾选“应入主文”后按项目记住，未勾选的回复信文献不会报漏引。',
			'Only Zotero citations in the selected documents are checked. Mark required papers per project. Response-only references are allowed.'));
		const filters = el('section', results);
		const search = ui.input(filters, t('搜索题名或 DOI', 'Title or DOI'), query);
		search.className = 'zbf-manuscript-search';
		const filter = button(filters, flagged ? t('显示全部', 'Show all') : t('仅看待处理', 'Issues only'), () => {
			flagged = !flagged; open();
		});
		filter.setAttribute('aria-pressed', String(flagged));
		const message = el('span', filters);
		const required = new Set(targets);
		async function commit(next: Set<string>) {
			if (busy || signal.aborted || getProject() !== project) return;
			busy = true;
			const previous = db.manuscriptTargets;
			const updated = [...(previous ?? []).filter(r => r.project !== project), ...Array.from(next, item => ({ project, item }))];
			db.manuscriptTargets = updated;
			try {
				await save();
				if (!signal.aborted) open();
			} catch {
				if (db.manuscriptTargets === updated) db.manuscriptTargets = previous;
				if (!signal.aborted) {
					open();
					status.textContent = t('标记未保存，请检查存储位置', 'Could not save. Check your storage location.');
				}
			} finally {
				busy = false;
				if (refreshPending && !signal.aborted) open();
				refreshPending = false;
			}
		}
		const selected = api.selected.map(itemRef).filter(ref => ref && !required.has(ref));
		if (selected.length) button(filters, t('将所选文献标为应入主文', 'Require selected papers') + ' (' + selected.length + ')',
			() => commit(new Set([...required, ...selected])));
		const grid = el('table', results);
		const pager = el('section', results);
		let page = 0;
		const columns = roles.filter(role => docs[role]);
		const tr = el('tr', el('thead', grid));
		for (const name of [t('文献', 'Paper'), ...columns.map(col => names[col]), t('应入主文', 'Required'), t('核对结果', 'Result')]) el('th', tr, name);
		const tbody = el('tbody', grid);
		function render() {
			tbody.replaceChildren();
			const text = query.trim().toLowerCase();
			let shown = 0;
			pager.replaceChildren();
			for (const row of rows) {
				if (flagged && !row.missing && !row.pending) continue;
				if (text && !(row.title + ' ' + row.doi).toLowerCase().includes(text)) continue;
				shown++;
				if (shown <= page * 50 || shown > (page + 1) * 50) continue;
				const line = el('tr', tbody);
				if (row.missing) line.className = 'is-missing';
				const label = el('td', line);
				if (row.unavailable) label.textContent = row.title;
				else {
					const locate = button(label, row.title, async () => {
						const paper = api.find(row.ref);
						if (itemRef(paper) !== row.ref || !await locateItemInZoteroLibrary(paper, { win: body.ownerDocument.defaultView })) {
							if (!signal.aborted) status.textContent = t('文献不可用', 'Paper unavailable');
						} else if (!signal.aborted) ui.close();
					});
					locate.className = 'zbf-manuscript-title';
					locate.title = t('在文库中定位', 'Show in library');
				}
				if (row.doi) el('small', label, row.doi).style.opacity = '0.75';
				for (const col of columns) {
					const count = row.counts[col];
					el('td', line, incomplete.has(col) ? (count ? count + ' *' : '?') : String(count ?? '—'));
				}
				const check = el('input', el('td', line));
				check.type = 'checkbox';
				check.checked = row.required;
				check.setAttribute('aria-label', t('应入主文 · ', 'Required · ') + row.title);
				check.addEventListener('change', () => {
					if (busy) { check.checked = row.required; return; }
					const next = new Set(required);
					if (check.checked) next.add(row.ref); else next.delete(row.ref);
					void commit(next);
				});
				const result = el('td', line, row.conflict ? t('同 DOI 不同条目', 'Shared DOI') : row.unavailable ? t('条目不可用', 'Unavailable')
					: row.pending ? t('待核实', 'Pending') : row.missing ? t('待补入主文', 'Missing') : row.counts.main ? t('已入主文', 'Cited') : '—');
				if (row.pending || row.missing) result.style.cssText = 'color:light-dark(#975100,#ffce8a);font-weight:600';
			}
			if (page > 0) button(pager, t('上一页', 'Previous'), () => { page--; render(); });
			if (shown > (page + 1) * 50) button(pager, t('下一页', 'Next'), () => { page++; render(); });
			message.textContent = shown + ' / ' + rows.length;
		}
		search.oninput = () => { query = search.value; page = 0; render(); };
		render();
	}
	const tab = button(nav, t('稿件核对', 'Compare documents'), open);
	tab.dataset.manuscripts = 'true';
}
