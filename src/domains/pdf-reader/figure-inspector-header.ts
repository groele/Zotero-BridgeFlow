import { tLocale } from '../../kernel/locale.ts';
import { buildBookmarkIcon, buildFigureLibraryIcon } from './figure-thumbnail-list.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface FigureHeaderCallbacks {
	readonly initialSearch: string;
	readonly initialFilter: 'all' | 'figure' | 'table';
	readonly canReturn: boolean;
	readonly showLibrary: boolean;
	readonly libraryCount: number;
	readonly onOpenLibrary: () => void;
	readonly onSearch: (val: string) => void;
	readonly onSearchKey: (key: string) => void;
	readonly onBack: () => void;
	readonly onClose: () => void;
	readonly onFilter: (kind: 'all' | 'figure' | 'table') => void;
}

function makeEl(doc: Document, tag: string, className: string, text?: string): HTMLElement {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElement;
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function applyBookmarkButtonState(doc: Document, btn: HTMLButtonElement, saved: boolean, errorText?: string): void {
	btn.setAttribute('aria-pressed', String(saved));
	btn.setAttribute('data-saved', String(saved));
	const tip = errorText || (saved
		? tLocale('已收藏，点击取消收藏', 'Saved. Click to remove bookmark', doc)
		: tLocale('收藏到图表素材库', 'Bookmark to Figure Library', doc));
	btn.title = tip;
	btn.setAttribute('aria-label', tip);
	if (errorText) btn.setAttribute('data-error', 'true');
	else btn.removeAttribute?.('data-error');
	btn.textContent = '';
	btn.appendChild(buildBookmarkIcon(doc, saved) as unknown as Node);
}

export function buildFigureInspectorHeader(doc: Document, cb: FigureHeaderCallbacks): HTMLElement {
	const header = makeEl(doc, 'div', 'zbf-fi-header');
	const libBar = makeEl(doc, 'div', 'zbf-fi-lib-bar');
	const libBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	libBtn.type = 'button';
	libBtn.className = 'zbf-fi-lib-btn';
	libBtn.title = tLocale('打开独立图表素材库页面', 'Open Visual Figure Library', doc);
	const libLead = makeEl(doc, 'span', 'zbf-fi-lib-lead');
	libLead.append(
		buildFigureLibraryIcon(doc) as unknown as Node,
		makeEl(doc, 'span', '', tLocale('图表素材库', 'Figure Library', doc)),
	);
	const libBadge = makeEl(doc, 'span', 'zbf-fi-lib-badge', cb.libraryCount > 0 ? String(cb.libraryCount) : '');
	libBtn.append(libLead, libBadge);
	libBtn.addEventListener('click', (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		cb.onOpenLibrary();
	});
	libBar.appendChild(libBtn);
	libBar.hidden = !cb.showLibrary;

	const controls = makeEl(doc, 'div', 'zbf-fi-controls');
	const search = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
	search.type = 'search';
	search.className = 'zbf-fi-search';
	search.placeholder = tLocale('筛选图表或关键词…', 'Filter figure/table…', doc);
	search.setAttribute('aria-label', search.placeholder);
	search.value = cb.initialSearch;
	search.addEventListener('input', () => { cb.onSearch(search.value); });
	search.addEventListener('keydown', (event) => {
		if (event.isComposing || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return;
		event.preventDefault();
		event.stopPropagation();
		cb.onSearchKey(event.key);
	});

	const backBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	backBtn.type = 'button';
	backBtn.className = 'zbf-fi-back';
	backBtn.textContent = tLocale('← 返回', '← Back', doc);
	backBtn.title = tLocale('返回跳转前的阅读位置', 'Return to previous reading position', doc);
	backBtn.hidden = !cb.canReturn;
	backBtn.addEventListener('click', () => { cb.onBack(); });

	const closeBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	closeBtn.type = 'button';
	closeBtn.className = 'zbf-fi-close';
	closeBtn.textContent = '✕';
	closeBtn.title = tLocale('关闭图表目录', 'Close figures and tables', doc);
	closeBtn.setAttribute('aria-label', closeBtn.title);
	closeBtn.addEventListener('click', () => { cb.onClose(); });
	controls.append(search, backBtn, closeBtn);

	const tabs = makeEl(doc, 'div', 'zbf-fi-tabs');
	const tabSpecs: ReadonlyArray<{ kind: 'all' | 'figure' | 'table'; label: string }> = [
		{ kind: 'all', label: tLocale('全部', 'All', doc) },
		{ kind: 'figure', label: tLocale('插图', 'Figures', doc) },
		{ kind: 'table', label: tLocale('表格', 'Tables', doc) },
	];
	for (const spec of tabSpecs) {
		const tb = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		tb.type = 'button';
		tb.className = 'zbf-fi-tab';
		tb.setAttribute('aria-pressed', String(cb.initialFilter === spec.kind));
		tb.textContent = spec.label;
		tb.addEventListener('click', () => {
			tabs.querySelectorAll('.zbf-fi-tab').forEach((b) => b.setAttribute('aria-pressed', String(b === tb)));
			cb.onFilter(spec.kind);
		});
		tabs.appendChild(tb);
	}

	const count = makeEl(doc, 'div', 'zbf-fi-count');
	count.setAttribute('role', 'status');
	const filter = makeEl(doc, 'div', 'zbf-fi-filter');
	filter.append(tabs, count);
	header.append(libBar, controls, filter);
	return header;
}
