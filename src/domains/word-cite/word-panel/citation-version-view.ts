import type { ManuscriptTargets } from '../../../services/research-data-store.ts';
import { projectRequirements, checkRequiredPapers } from './required-papers.ts';
import { compareVersions, type CitationVersion, type VersionChange, type VersionEntry } from './citation-version-model.ts';

export type Translate = (zh: string, en: string) => string;
type Category = VersionChange['kind'] | 'all' | 'required';
const pageSize = 6;

export function versionNode<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text = '', cls = '') {
	const el = doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
	if (cls) el.className = cls;
	if (text) el.textContent = text;
	return el;
}

export function versionButton(doc: Document, text: string, action: string) {
	const el = versionNode(doc, 'button', text);
	el.type = 'button';
	el.dataset.action = action;
	return el;
}

function identity(entry: VersionEntry) {
	return entry.libraryID + '/' + entry.key;
}

function summary(version: CitationVersion) {
	return version.entries.reduce((n, entry) => n + entry.count, 0);
}

export function versionLabel(version: CitationVersion, zh: boolean) {
	const at = new Date(version.savedAt).toLocaleString(zh ? 'zh-CN' : 'en-US');
	return [version.label, version.document, at].join(' · ');
}

export function displayComparison(root: HTMLElement, t: Translate, base: CitationVersion, target: CitationVersion,
	targets?: ManuscriptTargets | null) {
	const doc = root.ownerDocument;
	const { blocked, rows } = compareVersions(base, target);
	const text = (value: string, cls = '') => versionNode(doc, 'div', value, cls);
	root.replaceChildren();
	const names: Record<Category, string> = {
		required: t('应入主文', 'Required'), all: t('全部', 'All'), added: t('新增', 'Added'), removed: t('移除', 'Removed'),
		frequency: t('次数', 'Count'), review: t('待核对', 'Review'),
	};
	if (blocked) {
		root.append(text(blocked === 'session' ? t('Word 会话不同，无法确认是同一稿件。', 'Different Word sessions. Select versions of the same manuscript.')
			: t('稿件名不同，已停止对照。', 'Manuscript names differ. Comparison stopped.'), 'zbf-version-warning'));
		return;
	}
	const n1 = summary(base), n2 = summary(target);
	const totals = t('文献 ', 'References ') + base.entries.length + ' → ' + target.entries.length +
		t(' 篇 · 引用 ', ' · Citations ') + n1 + ' → ' + n2 + t(' 处', '');
	root.append(text(totals, 'zbf-version-totals'));
	if (base.entries.length && !target.entries.length) {
		root.append(text(t('对照版没有引用。请确认引文已完整同步，再判断是否全部移除。',
			'The target has no citations. Check that it was fully synced before treating every reference as removed.'), 'zbf-version-warning'));
		return;
	}
	if (!rows.length) {
		root.append(text(t('引用条目和次数均未变化。', 'No changes to references or counts.')));
		return;
	}
	if (n1 === n2 && base.entries.length === target.entries.length) {
		root.append(text(t('总数相同，引用明细有变化。', 'Totals match, but the citation details differ.'), 'zbf-version-warning'));
	}
	const projects = targets ? projectRequirements(targets) : undefined;
	const status = text('', 'zbf-version-warning');
	status.setAttribute('role', 'status');
	let picker: HTMLSelectElement | undefined;
	let flags = checkRequiredPapers(base, target, rows);
	if (targets !== undefined) {
		if (!projects) root.append(text(t('项目记录不可用，未核对应入主文的文献。', 'Project records unavailable. Required papers were not checked.')));
		else if (!projects.size) root.append(text(t('在稿件核对中标记“应入主文”，即可按项目检查。', 'Mark required papers in the manuscript check to review them here.')));
		else if (base.savedAt >= target.savedAt) root.append(text(t('请将较早的记录设为基准版，再核对应入主文的文献。',
			'Select the earlier record as the baseline to check required papers.')));
		else if (base.entries.length) {
			const box = text('', 'zbf-version-selects');
			const label = versionNode(doc, 'label');
			picker = versionNode(doc, 'select');
			picker.dataset.action = 'project';
			const empty = versionNode(doc, 'option', t('选择项目核对“应入主文”', 'Select project to check required papers'));
			empty.value = '';
			picker.append(empty);
			for (const name of projects.keys()) {
				const option = versionNode(doc, 'option', name);
				option.value = name;
				picker.append(option);
			}
			label.append(versionNode(doc, 'span', t('项目', 'Project')), picker);
			box.append(label);
			root.append(box, status);
		}
	}
	const filters = versionNode(doc, 'div', '', 'zbf-version-filters');
	const content = text('');
	const pageBar = versionNode(doc, 'div', '', 'zbf-version-bar');
	root.append(filters, content, pageBar);
	const groups: Record<Category, VersionChange[]> = { all: rows, required: [], added: [], removed: [], frequency: [], review: [] };
	for (const row of rows) groups[row.kind].push(row);
	let selected: Category = 'all';
	let start = 0;
	const controls = new Map<Category, HTMLButtonElement>();
	for (const kind of Object.keys(groups) as Category[]) {
		if (kind === 'required' && !picker) continue;
		const btn = versionButton(doc, names[kind] + ' ' + groups[kind].length, 'filter');
		btn.dataset.category = kind;
		btn.disabled = !groups[kind].length;
		if (kind === 'required') btn.hidden = true;
		controls.set(kind, btn);
		filters.append(btn);
	}
	const render = () => {
		const changes = groups[selected];
		for (const [kind, btn] of controls) btn.setAttribute('aria-pressed', String(kind === selected));
		content.replaceChildren();
		for (const row of changes.slice(start, start + pageSize)) {
			const { kind, before, after, reason } = row;
			const entry = (after || before)!;
			const item = text('', 'zbf-version-change');
			item.dataset.kind = kind;
			const label = kind === 'frequency' ? t('次数变化', 'Frequency') : names[kind];
			const counts = (before?.count ?? 0) + ' → ' + (after?.count ?? 0);
			const head = text('', 'zbf-version-head');
			head.append(versionNode(doc, 'strong', label), versionNode(doc, 'span', counts));
			item.append(head, text(entry.title || entry.doi || identity(entry), 'zbf-version-title'));
			if (flags.removed.has(row)) {
				item.dataset.required = 'removed';
				item.append(text(t('应入主文 · 基准版有引用，对照版已无此条目。', 'Required in manuscript · Cited before, absent from the target.'), 'zbf-version-warning'));
			} else if (flags.review.has(row)) {
				item.dataset.required = 'review';
				item.append(text(t('应入主文 · 请核对条目标识，暂不计为移除。', 'Required in manuscript · Check the record before treating it as removed.'), 'zbf-version-warning'));
			} else if (kind === 'removed' && before && before.count > 1) {
				item.append(text(t('原有多处引用均已消失，请核对是否换引。',
					'All prior mentions disappeared. Check for a replacement reference.'), 'zbf-version-warning'));
			}
			if (reason) {
				const note = reason === 'doi' ? t('同一 DOI 对应不同条目', 'One DOI, different records')
					: t('同一条目的 DOI 已变化', 'The DOI of this record changed');
				item.append(text(note, 'zbf-version-warning'));
				for (const [tag, v] of [[t('原版', 'From'), before], [t('对照版', 'To'), after]] as const) {
					if (v) item.append(text([tag, identity(v), v.doi, v.title !== entry.title ? v.title : ''].filter(Boolean).join(' · '), 'zbf-version-meta'));
				}
			} else if (entry.doi) item.append(text(entry.doi, 'zbf-version-meta'));
			content.append(item);
		}
		pageBar.replaceChildren();
		if (changes.length > pageSize) {
			const prev = versionButton(doc, t('上一页', 'Previous'), 'prev');
			const next = versionButton(doc, t('下一页', 'Next'), 'next');
			prev.disabled = start === 0;
			next.disabled = start + pageSize >= changes.length;
			pageBar.append(prev, text((1 + start / pageSize) + ' / ' + Math.ceil(changes.length / pageSize)), next);
		}
	};
	render();
	return (button: HTMLButtonElement | HTMLSelectElement) => {
		switch (button.dataset.action) {
			case 'project': {
				if (!picker || button !== picker) return;
				const keys = projects?.get(picker.value);
				picker.title = picker.selectedOptions[0]?.textContent || '';
				flags = checkRequiredPapers(base, target, rows, keys);
				groups.required = [...flags.removed, ...flags.review];
				groups.all = groups.required.length
					? groups.required.concat(rows.filter(row => !flags.removed.has(row) && !flags.review.has(row))) : rows;
				const filter = controls.get('required')!;
				filter.textContent = names.required + ' ' + groups.required.length;
				filter.hidden = filter.disabled = !groups.required.length;
				status.textContent = keys ? t('应入主文 · 移除 ', 'Required · Removed ') + flags.removed.size +
					t(' 篇，待核对 ', ', review ') + flags.review.size + t(' 篇', '') : '';
				selected = 'all';
				start = 0;
				break;
			}
			case 'filter': selected = button.dataset.category as Category; start = 0; break;
			case 'prev': start = Math.max(0, start - pageSize); break;
			case 'next': if (start + pageSize < groups[selected].length) start += pageSize; break;
			default: return;
		}
		render();
	};
}
