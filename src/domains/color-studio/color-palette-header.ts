import { tLocale } from '../../kernel/locale.ts';
import type { ColorCodeFormat, PaletteSortMode } from './color-palette-extract.ts';
import type { VisionSimulationMode } from './color-palette-science.ts';
import { COLOR_PALETTE_BTN_CLASS, COLOR_PALETTE_PANEL_ID, createHtmlEl } from './color-palette-view.ts';
import { findReaderSidebarTablist } from '../../services/pdf-figures/sidebar-helpers.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

export function buildColorPaletteIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '20'); svg.setAttribute('height', '20'); svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('fill', 'none'); svg.setAttribute('aria-hidden', 'true');
	const outline = doc.createElementNS(SVG_NS, 'path');
	outline.setAttribute('d', 'M10 3C6.13 3 3 6.02 3 9.75C3 13.48 6.13 16.5 10 16.5H11.15C12.05 16.5 12.75 15.8 12.75 14.95C12.75 14.55 12.58 14.18 12.32 13.9C12.08 13.64 11.95 13.3 11.95 12.95C11.95 12.15 12.6 11.5 13.4 11.5H14.5C15.88 11.5 17 10.38 17 9C17 5.69 13.87 3 10 3Z');
	outline.setAttribute('stroke', 'currentColor'); outline.setAttribute('stroke-width', '1.35'); outline.setAttribute('stroke-linejoin', 'round');
	svg.appendChild(outline);
	for (const [cx, cy] of [['7', '9.5'], ['9.2', '6.6'], ['12.8', '7.3']] as const) {
		const dot = doc.createElementNS(SVG_NS, 'circle');
		dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('r', '1.15'); dot.setAttribute('fill', 'currentColor');
		svg.appendChild(dot);
	}
	return svg;
}

export function mountColorPaletteButton(
	chromeDoc: Document,
	onClick: () => void,
	toolbarAppend?: (...els: Element[]) => void,
): HTMLButtonElement | null {
	chromeDoc.querySelectorAll?.(`.${COLOR_PALETTE_BTN_CLASS}`).forEach((el) => {
		const sec = el.parentElement; el.remove();
		if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
	});
	const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button'; btn.className = `toolbar-button ${COLOR_PALETTE_BTN_CLASS}`; btn.id = COLOR_PALETTE_BTN_CLASS;
	btn.title = tLocale('配色参考（提取论文插图主色与占比）', 'Color Palette (Extract Figure Colors & Ratios)', chromeDoc);
	btn.setAttribute('aria-label', btn.title); btn.setAttribute('aria-controls', COLOR_PALETTE_PANEL_ID); btn.setAttribute('aria-expanded', 'false');
	btn.appendChild(buildColorPaletteIcon(chromeDoc) as unknown as Node);
	btn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(); });
	const sidebarTablist = findReaderSidebarTablist(chromeDoc);
	if (sidebarTablist) {
		btn.setAttribute('role', 'tab'); btn.setAttribute('aria-selected', 'false'); btn.tabIndex = -1;
		sidebarTablist.appendChild(btn); return btn;
	}
	if (typeof toolbarAppend === 'function') { toolbarAppend(btn); return btn; }
	const container = chromeDoc.querySelector?.('.toolbar .custom-sections') || chromeDoc.querySelector?.('.toolbar .end');
	if (!container) return null;
	if (container.classList?.contains?.('custom-sections')) {
		const sec = chromeDoc.createElementNS(HTML_NS, 'div') as HTMLDivElement;
		sec.className = 'section'; sec.appendChild(btn); container.appendChild(sec);
	} else container.appendChild(btn);
	return btn;
}

export interface PaletteHeaderHandlers {
	readonly initialSearch: string;
	readonly initialFormat: ColorCodeFormat;
	readonly initialSort: PaletteSortMode;
	readonly initialVision: VisionSimulationMode;
	readonly initialExcludeNeutral: boolean;
	readonly initialExcludeLightBg: boolean;
	readonly canReturn: boolean;
	readonly savedCount: number;
	readonly onSearch: (value: string) => void;
	readonly onSearchKey: (panel: HTMLElement, key: string) => void;
	readonly onBack: () => void;
	readonly onOpenLibrary?: () => void;
	readonly onRefresh: () => void;
	readonly onClose: () => void;
	readonly onFormat: (next: ColorCodeFormat) => void;
	readonly onSort: (next: PaletteSortMode) => void;
	readonly onVision: (next: VisionSimulationMode) => void;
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
	specs: ReadonlyArray<{ value: T; label: string; title?: string }>,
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
		if (spec.title) btn.title = spec.title;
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

	const libBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	libBtn.type = 'button';
	libBtn.className = 'zbf-cp-lib-btn';
	libBtn.textContent = h.savedCount > 0 ? `★ ${h.savedCount}` : '★';
	libBtn.title = tLocale('打开跨论文科研配色收藏库', 'Open Cross-Paper Palette Library', doc);
	libBtn.hidden = !h.onOpenLibrary;
	libBtn.addEventListener('click', () => { h.onOpenLibrary?.(); });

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
	controls.append(search, backBtn, libBtn, refreshBtn, closeBtn);

	const barRow1 = createHtmlEl(doc, 'div', 'zbf-cp-bar-row');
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
	const count = createHtmlEl(doc, 'div', 'zbf-cp-count');
	count.setAttribute('role', 'status');
	barRow1.append(fmtSeg, sortSeg, count);

	const barRow2 = createHtmlEl(doc, 'div', 'zbf-cp-bar-row');
	const visionSeg = buildSegment<VisionSimulationMode>(
		doc,
		[
			{ value: 'normal', label: tLocale('原色', 'Normal', doc), title: tLocale('正常视觉', 'Normal vision', doc) },
			{ value: 'deuteranopia', label: tLocale('色盲', 'CVD', doc), title: tLocale('模拟红绿色盲视角', 'Simulate red-green color blindness', doc) },
			{ value: 'grayscale', label: tLocale('灰度', 'Gray', doc), title: tLocale('模拟黑白印刷效果', 'Simulate grayscale print', doc) },
		],
		h.initialVision,
		h.onVision,
	);
	const toggles = createHtmlEl(doc, 'div', 'zbf-cp-toggles');
	const neutralToggle = makeToggle(
		doc,
		tLocale('提纯', 'Chroma', doc),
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
	barRow2.append(visionSeg, toggles);

	header.append(controls, barRow1, barRow2);
	return header;
}
