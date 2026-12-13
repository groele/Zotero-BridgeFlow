import { tLocale } from '../../../kernel/locale.ts';
import {
	formatColorCode,
	formatPaletteList,
	formatPythonPalette,
	type ColorCodeFormat,
	type PaletteColorSwatch,
} from './color-palette-extract.ts';
import type { PdfFigureEntry } from './figure-index-extract.ts';
import { findReaderSidebarTablist, summarizeCaptionLead } from './figure-thumbnail-list.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
export const COLOR_PALETTE_PANEL_ID = 'zbf-color-palette-panel';
export const COLOR_PALETTE_BTN_CLASS = 'zbf-color-palette-btn';

export interface FigurePaletteRecord {
	readonly entry: PdfFigureEntry;
	readonly thumbnailUrl?: string;
	readonly pixels?: Uint8ClampedArray;
	readonly width?: number;
	readonly height?: number;
	swatches: PaletteColorSwatch[];
	status: 'pending' | 'ready' | 'empty';
}

export function createHtmlEl(doc: Document, tag: string, className: string, text?: string): HTMLElement {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElement;
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function buildColorPaletteIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const outline = doc.createElementNS(SVG_NS, 'path');
	outline.setAttribute(
		'd',
		'M10 3C6.13 3 3 6.02 3 9.75C3 13.48 6.13 16.5 10 16.5H11.15C12.05 16.5 12.75 15.8 12.75 14.95C12.75 14.55 12.58 14.18 12.32 13.9C12.08 13.64 11.95 13.3 11.95 12.95C11.95 12.15 12.6 11.5 13.4 11.5H14.5C15.88 11.5 17 10.38 17 9C17 5.69 13.87 3 10 3Z',
	);
	outline.setAttribute('stroke', 'currentColor');
	outline.setAttribute('stroke-width', '1.35');
	outline.setAttribute('stroke-linejoin', 'round');
	svg.appendChild(outline);
	const dots: ReadonlyArray<readonly [string, string]> = [
		['7', '9.5'],
		['9.2', '6.6'],
		['12.8', '7.3'],
	];
	for (const [cx, cy] of dots) {
		const dot = doc.createElementNS(SVG_NS, 'circle');
		dot.setAttribute('cx', cx);
		dot.setAttribute('cy', cy);
		dot.setAttribute('r', '1.15');
		dot.setAttribute('fill', 'currentColor');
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
		const sec = el.parentElement;
		el.remove();
		if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
	});
	const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = `toolbar-button ${COLOR_PALETTE_BTN_CLASS}`;
	btn.id = COLOR_PALETTE_BTN_CLASS;
	btn.title = tLocale('配色参考（提取论文插图主色与占比）', 'Color Palette (Extract Figure Colors & Ratios)', chromeDoc);
	btn.setAttribute('aria-label', btn.title);
	btn.setAttribute('aria-controls', COLOR_PALETTE_PANEL_ID);
	btn.setAttribute('aria-expanded', 'false');
	btn.appendChild(buildColorPaletteIcon(chromeDoc) as unknown as Node);
	btn.addEventListener('click', (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		onClick();
	});
	const sidebarTablist = findReaderSidebarTablist(chromeDoc);
	if (sidebarTablist) {
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-selected', 'false');
		btn.tabIndex = -1;
		sidebarTablist.appendChild(btn);
		return btn;
	}
	if (typeof toolbarAppend === 'function') {
		toolbarAppend(btn);
		return btn;
	}
	const container = chromeDoc.querySelector?.('.toolbar .custom-sections') || chromeDoc.querySelector?.('.toolbar .end');
	if (!container) return null;
	if (container.classList?.contains?.('custom-sections')) {
		const sec = chromeDoc.createElementNS(HTML_NS, 'div') as HTMLDivElement;
		sec.className = 'section';
		sec.appendChild(btn);
		container.appendChild(sec);
	} else {
		container.appendChild(btn);
	}
	return btn;
}

function makeActionCopyBtn(
	doc: Document,
	className: string,
	label: string,
	title: string,
	getPayload: () => string,
	onCopy: (code: string) => boolean,
): HTMLButtonElement {
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = className;
	btn.textContent = label;
	btn.title = title;
	btn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		if (!onCopy(getPayload())) return;
		btn.setAttribute('data-copied', 'true');
		btn.textContent = tLocale('已复制 ✓', 'Copied ✓', doc);
		setTimeout(() => {
			if (btn.isConnected) {
				btn.setAttribute('data-copied', 'false');
				btn.textContent = label;
			}
		}, 1200);
	});
	return btn;
}

export function buildCardActions(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const wrap = createHtmlEl(doc, 'div', 'zbf-cp-card-actions');
	const copyAll = makeActionCopyBtn(
		doc,
		'zbf-cp-copy-all',
		tLocale('复制整组', 'Copy All', doc),
		tLocale('复制该组全部颜色编码', 'Copy all color codes in this palette', doc),
		() => formatPaletteList(swatches, format),
		onCopy,
	);
	const copyPy = makeActionCopyBtn(
		doc,
		'zbf-cp-copy-all zbf-cp-copy-py',
		'Py',
		tLocale('复制为 Python / Matplotlib 配色数组', 'Copy as Python / Matplotlib color list', doc),
		() => formatPythonPalette(swatches),
		onCopy,
	);
	wrap.append(copyAll, copyPy);
	return wrap;
}

export function buildPaletteStrip(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const strip = createHtmlEl(doc, 'div', 'zbf-cp-strip');
	for (const swatch of swatches) {
		const seg = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		seg.type = 'button';
		seg.className = 'zbf-cp-strip-seg';
		const code = formatColorCode(swatch, format);
		const pct = `${(swatch.ratio * 100).toFixed(1)}%`;
		seg.style.flexGrow = String(Math.max(0.01, swatch.ratio));
		seg.style.backgroundColor = swatch.hex;
		seg.title = tLocale(`${code}（${pct}）· 点击复制`, `${code} (${pct}) · Click to copy`, doc);
		seg.setAttribute('aria-label', seg.title);
		seg.addEventListener('click', () => { onCopy(code); });
		strip.appendChild(seg);
	}
	return strip;
}

export function buildPaletteSwatchRows(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const wrap = createHtmlEl(doc, 'div', 'zbf-cp-swatches');
	const maxRatio = swatches.reduce((m, s) => Math.max(m, s.ratio), 0.01);
	for (const swatch of swatches) {
		const code = formatColorCode(swatch, format);
		const pct = `${(swatch.ratio * 100).toFixed(1)}%`;
		const lum = `${Math.round(swatch.luminance * 100)}%`;
		const row = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		row.type = 'button';
		row.className = 'zbf-cp-swatch-row';
		row.setAttribute('data-color-code', code);
		row.title = tLocale(
			`点击复制 ${code}\n${swatch.hex} · ${swatch.rgb} · ${swatch.hsl}\n占比 ${pct} · 明度 ${lum}`,
			`Click to copy ${code}\n${swatch.hex} · ${swatch.rgb} · ${swatch.hsl}\nRatio ${pct} · Luminance ${lum}`,
			doc,
		);
		const chip = createHtmlEl(doc, 'span', 'zbf-cp-chip');
		chip.style.backgroundColor = swatch.hex;
		const main = createHtmlEl(doc, 'span', 'zbf-cp-swatch-main');
		const codeEl = createHtmlEl(doc, 'span', 'zbf-cp-code', code);
		const track = createHtmlEl(doc, 'span', 'zbf-cp-ratio-track');
		const fill = createHtmlEl(doc, 'span', 'zbf-cp-ratio-fill');
		fill.style.width = `${Math.max(4, Math.round((swatch.ratio / maxRatio) * 100))}%`;
		fill.style.backgroundColor = swatch.hex;
		track.appendChild(fill);
		main.append(codeEl, track);
		const pctEl = createHtmlEl(doc, 'span', 'zbf-cp-pct', pct);
		row.append(chip, main, pctEl);
		row.addEventListener('click', () => {
			if (!onCopy(code)) return;
			row.setAttribute('data-copied', 'true');
			const prevPct = pctEl.textContent;
			pctEl.textContent = tLocale('已复制 ✓', 'Copied ✓', doc);
			pctEl.className = 'zbf-cp-copied-tag';
			setTimeout(() => {
				if (row.isConnected) {
					row.setAttribute('data-copied', 'false');
					pctEl.className = 'zbf-cp-pct';
					pctEl.textContent = prevPct;
				}
			}, 1100);
		});
		wrap.appendChild(row);
	}
	return wrap;
}

export function buildFigurePaletteCard(
	doc: Document,
	rec: FigurePaletteRecord,
	format: ColorCodeFormat,
	expanded: boolean,
	handlers: {
		onJump: (entry: PdfFigureEntry) => void;
		onCopy: (code: string) => boolean;
		onTogglePreview: (id: string) => void;
	},
): HTMLElement {
	const card = createHtmlEl(doc, 'div', 'zbf-cp-card');
	card.setAttribute('data-entry-id', rec.entry.id);
	const head = createHtmlEl(doc, 'div', 'zbf-cp-card-head');
	const left = createHtmlEl(doc, 'div', 'zbf-cp-card-left');
	if (rec.thumbnailUrl) {
		const thumbBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		thumbBtn.type = 'button';
		thumbBtn.className = 'zbf-cp-thumb-btn';
		thumbBtn.setAttribute('aria-expanded', String(expanded));
		thumbBtn.title = tLocale(expanded ? '收起插图预览' : '展开插图预览', expanded ? 'Collapse figure preview' : 'Expand figure preview', doc);
		const img = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
		img.className = 'zbf-cp-thumb-mini';
		img.alt = '';
		img.src = rec.thumbnailUrl;
		thumbBtn.appendChild(img);
		thumbBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			handlers.onTogglePreview(rec.entry.id);
		});
		left.appendChild(thumbBtn);
	}
	const titleBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	titleBtn.type = 'button';
	titleBtn.className = 'zbf-cp-card-title-btn';
	const shortCap = summarizeCaptionLead(rec.entry.caption);
	titleBtn.title = shortCap ? `${rec.entry.label} · ${shortCap}` : rec.entry.label;
	titleBtn.appendChild(createHtmlEl(doc, 'span', 'zbf-cp-label', rec.entry.label));
	titleBtn.appendChild(createHtmlEl(doc, 'span', 'zbf-cp-page', `P.${rec.entry.pageNumber}`));
	titleBtn.addEventListener('click', () => { handlers.onJump(rec.entry); });
	left.appendChild(titleBtn);
	head.appendChild(left);

	if (rec.swatches.length) head.appendChild(buildCardActions(doc, rec.swatches, format, handlers.onCopy));
	card.appendChild(head);

	if (expanded && rec.thumbnailUrl) {
		const preview = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
		preview.className = 'zbf-cp-thumb-preview';
		preview.alt = rec.entry.label;
		preview.src = rec.thumbnailUrl;
		card.appendChild(preview);
	}

	if (rec.status === 'pending') {
		card.appendChild(createHtmlEl(doc, 'div', 'zbf-cp-status-note', tLocale('正在分析图片颜色…', 'Analyzing colors…', doc)));
	} else if (!rec.swatches.length) {
		card.appendChild(createHtmlEl(doc, 'div', 'zbf-cp-status-note', tLocale('未检测到有效配色', 'No distinct colors detected', doc)));
	} else {
		card.append(
			buildPaletteStrip(doc, rec.swatches, format, handlers.onCopy),
			buildPaletteSwatchRows(doc, rec.swatches, format, handlers.onCopy),
		);
	}
	return card;
}
