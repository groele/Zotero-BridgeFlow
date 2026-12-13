import { tLocale } from '../../../kernel/locale.ts';
import type { ColorCodeFormat, PaletteSortMode } from './color-palette-extract.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface PaletteHeaderHandlers {
	readonly initialSearch: string;
	readonly initialFormat: ColorCodeFormat;
	readonly initialSort: PaletteSortMode;
	readonly initialExcludeNeutral: boolean;
	readonly initialExcludeLightBg: boolean;
	readonly canReturn: boolean;
	readonly onSearch: (value: string) => void;
	readonly onSearchKey: (panel: HTMLElement, key: string) => void;
	readonly onBack: () => void;
	readonly onRefresh: () => void;
	readonly onClose: () => void;
	readonly onFormat: (next: ColorCodeFormat) => void;
	readonly onSort: (next: PaletteSortMode) => void;
	readonly onToggleNeutral: (next: boolean) => void;
	readonly onToggleLightBg: (next: boolean) => void;
}

function makeToggle(doc: Document, label: string, title: string, initial: boolean, onChange: (next: boolean) => void): HTMLButtonElement {
	let state = initial;
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-cp-toggle';
	btn.setAttribute('aria-pressed', String(state));
	btn.textContent = label;
	btn.title = title;
	btn.addEventListener('click', () => {
		state = !state;
		btn.setAttribute('aria-pressed', String(state));
		onChange(state);
	});
	return btn;
}

function buildSegment<T extends string>(
	doc: Document,
	specs: ReadonlyArray<{ value: T; label: string }>,
	initial: T,
	onSelect: (value: T) => void,
): HTMLElement {
	let active = initial;
	const wrap = createHtmlEl(doc, 'div', 'zbf-cp-seg');
	for (const spec of specs) {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-cp-seg-btn';
		btn.setAttribute('data-value', spec.value);
		btn.setAttribute('aria-pressed', String(active === spec.value));
		btn.textContent = spec.label;
		btn.addEventListener('click', () => {
			if (active === spec.value) return;
			active = spec.value;
			onSelect(spec.value);
			wrap.querySelectorAll('.zbf-cp-seg-btn').forEach((b) => { b.setAttribute('aria-pressed', String(b === btn)); });
		});
		wrap.appendChild(btn);
	}
	return wrap;
}

export function buildPaletteHeader(doc: Document, panel: HTMLElement, h: PaletteHeaderHandlers): HTMLElement {
	const header = createHtmlEl(doc, 'div', 'zbf-cp-header');
	const controls = createHtmlEl(doc, 'div', 'zbf-cp-controls');
	const search = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
	search.type = 'search';
	search.className = 'zbf-cp-search';
	search.placeholder = tLocale('筛选插图或色号…', 'Filter figure or color…', doc);
	search.setAttribute('aria-label', search.placeholder);
	search.value = h.initialSearch;
	search.addEventListener('input', () => { h.onSearch(search.value); });
	search.addEventListener('keydown', (event) => {
		if (event.isComposing || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return;
		event.preventDefault();
		event.stopPropagation();
		h.onSearchKey(panel, event.key);
	});

	const backBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	backBtn.type = 'button';
	backBtn.className = 'zbf-cp-back';
	backBtn.textContent = tLocale('← 返回', '← Back', doc);
	backBtn.title = tLocale('返回跳转前的阅读位置', 'Return to previous reading position', doc);
	backBtn.hidden = !h.canReturn;
	backBtn.addEventListener('click', () => { h.onBack(); });

	const refreshBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	refreshBtn.type = 'button';
	refreshBtn.className = 'zbf-cp-refresh';
	refreshBtn.textContent = '↻';
	refreshBtn.title = tLocale('重新提取当前 PDF 插图配色', 'Re-extract figure colors from this PDF', doc);
	refreshBtn.setAttribute('aria-label', refreshBtn.title);
	refreshBtn.addEventListener('click', () => { h.onRefresh(); });

	const closeBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	closeBtn.type = 'button';
	closeBtn.className = 'zbf-cp-close';
	closeBtn.textContent = '✕';
	closeBtn.title = tLocale('关闭配色参考', 'Close color palette', doc);
	closeBtn.setAttribute('aria-label', closeBtn.title);
	closeBtn.addEventListener('click', () => { h.onClose(); });
	controls.append(search, backBtn, refreshBtn, closeBtn);

	const barRow = createHtmlEl(doc, 'div', 'zbf-cp-bar-row');
	const fmtSeg = buildSegment<ColorCodeFormat>(
		doc,
		[{ value: 'hex', label: 'HEX' }, { value: 'rgb', label: 'RGB' }, { value: 'hsl', label: 'HSL' }],
		h.initialFormat,
		h.onFormat,
	);
	const sortSeg = buildSegment<PaletteSortMode>(
		doc,
		[{ value: 'ratio', label: tLocale('按比例', 'Ratio', doc) }, { value: 'darkness', label: tLocale('按明暗', 'Dark', doc) }],
		h.initialSort,
		h.onSort,
	);
	const toggles = createHtmlEl(doc, 'div', 'zbf-cp-toggles');
	const neutralToggle = makeToggle(
		doc,
		tLocale('提纯彩色', 'Chroma', doc),
		tLocale('过滤黑灰文字与坐标轴，保留科研主题色（灰度图自动回退）', 'Filter neutral black/gray axes & text (auto-fallback for grayscale figures)', doc),
		h.initialExcludeNeutral,
		h.onToggleNeutral,
	);
	const bgToggle = makeToggle(
		doc,
		tLocale('去白底', 'No White', doc),
		tLocale('过滤论文白色纸张背景，专注提取图形配色', 'Exclude white paper background from color ratios', doc),
		h.initialExcludeLightBg,
		h.onToggleLightBg,
	);
	toggles.append(neutralToggle, bgToggle);
	const count = createHtmlEl(doc, 'div', 'zbf-cp-count');
	count.setAttribute('role', 'status');
	barRow.append(fmtSeg, sortSeg, toggles, count);
	header.append(controls, barRow);
	return header;
}
