import type { ResearchStore, ManuscriptTargets } from '../../../services/research-data-store.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import { CitationVersionStore } from './citation-version-store.ts';
import type { CitationVersion } from './citation-version-model.ts';
import { recordingIssue, prepareVersion, versionError } from './citation-version-capture.ts';
import { displayComparison, versionNode, versionButton, versionLabel, type Translate } from './citation-version-view.ts';

type Snapshot = CitationSnapshotPayload | null;
type Panel = ReturnType<typeof mount>;
interface Binding { signal: AbortSignal; panel?: Panel }

export class CitationVersionPanels {
	private readonly kernel: PluginKernel;
	private readonly store: CitationVersionStore;
	private readonly bindings = new Map<HTMLElement, Binding>();
	private readonly research?: ResearchStore;
	constructor(kernel: PluginKernel, research?: ResearchStore) {
		this.research = research;
		this.kernel = kernel;
		this.store = new CitationVersionStore(kernel.prefs.get('inspector.lookup.cacheDirectory'));
	}

	attach(anchor: HTMLElement, signal: AbortSignal) {
		const binding: Binding = { signal };
		this.bindings.set(anchor, binding);
		const stop = this.research?.onTargetsChanged?.(() => binding.panel?.syncTargets(this.targets()));
		signal.addEventListener('abort', () => {
			stop?.();
			binding.panel?.close();
			this.bindings.delete(anchor);
		}, { once: true });
	}

	private enabled() {
		const { prefs } = this.kernel;
		return Boolean(prefs.get('modules.wordCite.enable') && prefs.get('inspector.wordCite.enable')
			&& prefs.get('wordCite.versionComparison.enable'));
	}

	private targets() {
		const { prefs } = this.kernel;
		if (!prefs.get('wordCite.versionComparison.requiredPapers') || !prefs.get('modules.workspace.enable')
			|| !prefs.get('workspace.research.enable') || !prefs.get('workspace.research.manuscripts')) return undefined;
		return this.research?.savedTargets() ?? null;
	}

	sync(anchor: HTMLElement, snap: Snapshot, pending: boolean) {
		const binding = this.bindings.get(anchor);
		if (!binding || binding.signal.aborted) return;
		if (!this.enabled()) {
			binding.panel?.close();
			binding.panel = undefined;
			return;
		}
		binding.panel ??= mount(anchor, this.store, () => this.enabled(), () => {
			for (const other of this.bindings.values()) if (other !== binding) other.panel?.refresh();
		});
		binding.panel.sync(snap, pending);
		binding.panel.syncTargets(this.targets());
	}
}

function mount(anchor: HTMLElement, store: CitationVersionStore, enabled: () => boolean, changed: () => void) {
	const doc = anchor.ownerDocument;
	const win = doc.defaultView!;
	const controller = () => new (win.AbortController ?? AbortController)();
	const life = controller();
	const { signal } = life;
	const zh = isChineseLocale(doc);
	const t: Translate = (cn, en) => zh ? cn : en;
	const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') => versionNode(doc, tag, text, cls);
	const button = (cn: string, en: string, action: string) => versionButton(doc, t(cn, en), action);
	const root = el('details', '', 'zbf-versions zbf-wc-card');
	const summary = el('summary', t('引用版本对照', 'Citation versions'));
	const source = el('div', '', 'zbf-version-source');
	const group = el('div', '', 'zbf-version-bar');
	const save = button('保存同步版', 'Save synced', 'save');
	const verify = button('核对 Word 后保存', 'Verify & save', 'verify');
	save.title = t('保存 Zotero 最近同步的引用记录', 'Save the last citation record synced to Zotero');
	verify.title = t('只读核对 Word 引文域，匹配后保存', 'Check Word fields read-only and save only when they match');
	group.append(save, verify);
	const notice = el('div', '', 'zbf-version-notice');
	notice.setAttribute('role', 'status');
	const selections = el('div', '', 'zbf-version-selects');
	function select(side: string, title: string) {
		const row = el('label');
		const field = el('select');
		field.dataset.side = side;
		row.append(el('span', title), field);
		selections.append(row);
		return field;
	}
	const base = select('base', t('基准版', 'From'));
	const target = select('target', t('对照版', 'To'));
	const actions = el('div', '', 'zbf-version-bar');
	const compare = button('对照两版', 'Compare', 'compare');
	const remove = button('移除对照版', 'Remove target', 'remove');
	actions.append(compare, remove);
	const results = el('div', '', 'zbf-version-results');
	root.append(summary, source, group, notice, selections, actions, results);
	anchor.after(root);
	let snap: Snapshot = null;
	let pending = false, loading = false, dirty = false;
	let versions: readonly CitationVersion[] = [];
	let job: AbortController | undefined;
	let generation = 0;
	let interact: ReturnType<typeof displayComparison>;
	let targets: ManuscriptTargets | null | undefined;
	const live = () => !signal.aborted && enabled() && root.open && !win.closed;
	const chosen = (field: HTMLSelectElement) => versions.find(v => String(v.savedAt) === field.value);
	function clearResults() {
		interact = undefined;
		results.replaceChildren();
	}
	function update() {
		const issue = recordingIssue(snap, pending, t);
		const current = snap?.activeDocumentName;
		source.textContent = issue || (current + ' · ' + snap!.totalCitedCount + t(' 篇已同步', ' synced references'));
		source.classList.toggle('zbf-version-warning', !!issue);
		const busy = Boolean(job || loading);
		save.disabled = verify.disabled = busy || !!issue;
		base.disabled = target.disabled = busy;
		selections.hidden = actions.hidden = !versions.length;
		compare.disabled = busy || !chosen(base) || !chosen(target) || base.value === target.value;
		remove.disabled = busy || !chosen(target);
		base.title = base.selectedOptions?.[0]?.textContent || '';
		target.title = target.selectedOptions?.[0]?.textContent || '';
	}
	function fill(list: readonly CitationVersion[], saved?: CitationVersion) {
		const previous = chosen(target);
		const oldBase = chosen(base);
		versions = list;
		const exists = (v?: CitationVersion) => v && list.find(x => x.savedAt === v.savedAt);
		const same = (v: CitationVersion) => v.session === snap?.activeSessionID && v.document === snap.activeDocumentName;
		const to = exists(saved) || exists(previous) || list.find(same) || (!snap?.activeSessionID ? list[0] : undefined);
		const from = (!saved && exists(oldBase) !== to && exists(oldBase)) ||
			list.find(v => v !== to && v.session === to?.session && v.document === to.document) || to;
		for (const field of [base, target]) {
			field.replaceChildren();
			for (const v of list) {
				const option = el('option', versionLabel(v, zh));
				option.value = String(v.savedAt);
				field.append(option);
			}
			field.value = String((field === base ? from : to)?.savedAt ?? '');
			if (!to && list.length) {
				const empty = el('option', t('请选择已存版本', 'Select saved version'));
				empty.value = '';
				empty.disabled = true;
				field.prepend(empty);
				field.value = '';
			}
		}
		clearResults();
	}
	async function refresh(saved?: CitationVersion, message = '') {
		if (!live()) return;
		if (job) { dirty = true; return; }
		const seq = ++generation;
		loading = true;
		update();
		try {
			const list = await store.list(() => live() && seq === generation);
			if (!live() || seq !== generation) return;
			fill(list, saved);
			notice.textContent = message || (list.length < 2
				? t('分别保存同一稿件的两版记录，再选择对照。', 'Save two versions of one manuscript to compare.')
				: t('请确认所选版本属于同一稿件。', 'Confirm both versions are of the same manuscript.'));
		} catch {
			if (!live() || seq !== generation) return;
			fill([]);
			notice.textContent = t('无法读取版本，请检查存储目录。', 'Could not load versions. Check storage.');
		} finally {
			if (seq === generation) { loading = false; if (live()) update(); }
		}
	}
	async function change(deleting: boolean, check: boolean) {
		if (!live() || job || loading) return;
		const original = snap;
		const removing = chosen(target);
		if (!deleting && (!original || recordingIssue(original, pending, t))) return;
		const task = job = controller();
		const valid = () => live() && job === task && !task.signal.aborted
			&& (deleting || (snap === original && !recordingIssue(snap, pending, t)));
		update();
		let saved: CitationVersion | undefined;
		let done = false;
		try {
			if (deleting) {
				if (!removing || !win.confirm(t('移除此本地版本？Word 稿件不受影响。', 'Remove this local version? Word will stay unchanged.') +
					'\n' + versionLabel(removing, zh)) || !valid()) return;
				await store.remove(removing, valid);
			} else if (original) {
				if (!original.totalCitedCount && (!win.confirm(t(
					'未检测到引用。请先确认已同步且稿件确实没有引文，仍要保存空版本吗？',
					'No citations detected. Confirm the manuscript is synced and empty. Save an empty version?')) || !valid())) return;
				const title = check ? t('只读核对 Word 后保存', 'Verify Word fields and save')
					: t('保存 Zotero 最近同步的记录，未重读 Word', 'Save the last sync without rereading Word');
				const label = win.prompt([title, original.activeDocumentName + ' · ' + original.totalCitedCount + t(' 篇', ' references'),
					t('请确认稿件并输入版本名，如初稿、R1 或 R2。', 'Confirm the manuscript and name this version, e.g. Draft, R1 or R2.')].join('\n'))?.trim();
				if (!valid() || !label) return;
				if (label.length > 80) { notice.textContent = t('版本名最多 80 个字符。', 'Use up to 80 characters.'); return; }
				notice.textContent = check ? t('正在只读核对 Word…', 'Checking Word read-only…') : t('正在保存…', 'Saving…');
				saved = await prepareVersion(original, label, check, task);
				if (!valid()) return;
				await store.add(saved, valid);
			}
			done = true;
			changed();
		} catch (error) {
			if (live() && job === task) notice.textContent = versionError(error, t);
		} finally {
			if (job === task) {
				job = undefined;
				if (live()) {
					if (done || dirty) {
						dirty = false;
						await refresh(saved, !done ? '' : deleting ? t('已移除本地版本。', 'Local version removed.')
							: t('已保存 · ', 'Saved · ') + saved!.label);
					} else update();
				}
			}
		}
	}
	function cancel() {
		generation++;
		loading = false;
		dirty = false;
		job?.abort();
		job = undefined;
	}
	root.addEventListener('toggle', () => {
		if (root.open) void refresh();
		else { cancel(); fill([]); notice.textContent = ''; }
	}, { signal });
	selections.addEventListener('change', () => {
		clearResults();
		notice.textContent = t('请确认所选版本属于同一稿件。', 'Confirm both versions are of the same manuscript.');
		update();
	}, { signal });
	results.addEventListener('change', e => {
		const picker = (e.target as Element)?.closest<HTMLSelectElement>('select[data-action="project"]');
		if (picker && live() && !job && !loading) interact?.(picker);
	}, { signal });
	root.addEventListener('click', e => {
		const btn = (e.target as Element)?.closest<HTMLButtonElement>('button');
		if (!btn || btn.disabled || !live() || job || loading) return;
		const action = btn.dataset.action;
		if (action === 'compare') {
			const a = chosen(base), b = chosen(target);
			if (!a || !b || a === b) return;
			notice.textContent = '';
			interact = displayComparison(results, t, a, b, targets);
		} else if (action === 'save' || action === 'verify' || action === 'remove') {
			void change(action === 'remove', action === 'verify');
		} else interact?.(btn);
	}, { signal });
	update();
	return {
		refresh,
		syncTargets(next: typeof targets) {
			if (targets === next) return;
			targets = next;
			if (!interact || !live()) return;
			clearResults();
			notice.textContent = t('项目或设置已变化，请重新对照。', 'Project or settings changed. Compare again.');
		},
		sync(next: Snapshot, busy: boolean) {
			if (snap === next && pending === busy) return;
			const switched = snap?.activeSessionID !== next?.activeSessionID || snap?.activeDocumentName !== next?.activeDocumentName;
			snap = next;
			pending = busy;
			if (switched || job) {
				cancel();
				if (switched) fill([]);
				else clearResults();
				if (root.open) void refresh();
			}
			update();
		},
		close() { cancel(); life.abort(); root.remove(); },
	};
}
