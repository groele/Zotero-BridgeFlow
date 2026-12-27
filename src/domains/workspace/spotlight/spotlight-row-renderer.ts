import type { SpotlightItemResult } from '../../../kernel/types.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';
import { createWorkspaceIcon, type WorkspaceIconName } from '../workspace-icons.ts';

function pickSpotlightIcon(item: SpotlightItemResult): WorkspaceIconName {
	if (item.id.startsWith('library-page:') || item.id.startsWith('evidence-project:')) return 'folder';
	if (item.id.startsWith('session:')) return 'workspace';
	if (item.id.startsWith('group:')) return 'folder';
	if (item.id.startsWith('closed:')) return 'clock';
	if (item.category === 'citation' || item.id.startsWith('word-cite')) return 'word';
	if (item.category === 'command' || item.id.startsWith('cmd:')) return 'layers';
	if (item.id.startsWith('vtab:')) return 'virtual';
	if (item.id.startsWith('ann:') || item.id.startsWith('ann-remark:') || item.badge === 'Note' || item.badge?.includes('笔记') || item.badge === '简记') return 'note';
	return 'pdf';
}

export function extractSpotlightHighlightTokens(rawQuery: string): string[] {
	const raw = String(rawQuery || '').trim();
	const cleaned = raw.startsWith('?') ? raw.replace(/^\?\??\s*/, '') : raw.replace(/^[>@#\/]\s*/, '').toLowerCase();
	if (!cleaned) return [];
	return cleaned
		.split(/\s+/)
		.filter((t) => t.length >= 2 || /[\u4e00-\u9fff]/.test(t))
		.sort((a, b) => b.length - a.length);
}

export function appendHighlightedSpotlightText(
	doc: Document,
	container: HTMLElement,
	text: string,
	tokens: readonly string[],
	matchCase = false,
): void {
	if (!tokens.length || typeof doc.createTextNode !== 'function') {
		container.textContent = text;
		return;
	}
	const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	const re = new RegExp(`(${escaped.join('|')})`, matchCase ? 'g' : 'gi');
	let last = 0;
	for (const match of text.matchAll(re)) {
		const idx = match.index ?? 0;
		if (idx > last) container.appendChild(doc.createTextNode(text.slice(last, idx)));
		const mark = createWorkspaceElement(doc, 'mark');
		mark.className = 'zbf-spot-mark';
		mark.textContent = match[0];
		container.appendChild(mark);
		last = idx + match[0].length;
	}
	if (last < text.length) container.appendChild(doc.createTextNode(text.slice(last)));
}

export function renderSpotlightOptionRow(opts: {
	readonly doc: Document;
	readonly item: SpotlightItemResult;
	readonly idx: number;
	readonly tokens: readonly string[];
	readonly onHover: (idx: number) => void;
	readonly onSelect: (item: SpotlightItemResult) => void;
}): HTMLElement {
	const { doc, item, idx, tokens, onHover, onSelect } = opts;
	const evidence = item.id.startsWith('evidence:');
	const row = createWorkspaceElement(doc, 'div');
	row.id = 'zbf-spot-option-' + idx;
	row.setAttribute('role', 'option');
	row.className = 'zbf-spot-row';
	row.title = [item.title, item.subtitle].filter(Boolean).join(' · ');
	row.addEventListener('mouseenter', () => onHover(idx));
	row.addEventListener('click', () => onSelect(item));

	const topLine = createWorkspaceElement(doc, 'div');
	topLine.className = 'zbf-spot-row-top';
	topLine.appendChild(createWorkspaceIcon(doc, pickSpotlightIcon(item), 14));

	const titleEl = createWorkspaceElement(doc, 'span');
	titleEl.className = 'zbf-spot-main';
	const title = item.category === 'command' ? item.title.replace(/^>\s*/, '') : item.title;
	appendHighlightedSpotlightText(doc, titleEl, title, tokens, evidence);
	topLine.appendChild(titleEl);

	if (item.badge) {
		const badgeEl = createWorkspaceElement(doc, 'span');
		badgeEl.className = 'zbf-spot-badge';
		badgeEl.textContent = item.badge;
		topLine.appendChild(badgeEl);
	}
	row.appendChild(topLine);

	if (item.subtitle) {
		const subEl = createWorkspaceElement(doc, 'div');
		subEl.className = 'zbf-spot-sub';
		appendHighlightedSpotlightText(doc, subEl, item.subtitle, tokens, evidence);
		row.appendChild(subEl);
	}
	return row;
}
