import { tLocale } from '../../kernel/locale.ts';
import {
	createSwatchFromRgb,
	formatColorCode,
	formatMatlabPalette,
	formatPaletteList,
	formatPythonPalette,
	formatRPalette,
	formatSvgPalette,
	type ColorCodeFormat,
	type PaletteColorSwatch,
} from './color-palette-extract.ts';
import {
	assessPaletteAccessibility,
	samplePixelAtNormalized,
	simulateColorVision,
	type VisionSimulationMode,
} from './color-palette-science.ts';
import type { PdfFigureEntry } from '../../services/pdf-figures/figure-index-extract.ts';
import { summarizeCaptionLead } from '../../services/pdf-figures/sidebar-helpers.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const COLOR_PALETTE_PANEL_ID = 'zbf-color-palette-panel';
export const COLOR_PALETTE_BTN_CLASS = 'zbf-color-palette-btn';

export interface FigurePaletteRecord {
	readonly entry: PdfFigureEntry;
	readonly thumbnailUrl?: string;
	readonly pixels?: Uint8ClampedArray;
	readonly width?: number;
	readonly height?: number;
	swatches: PaletteColorSwatch[];
	picked?: PaletteColorSwatch;
	status: 'pending' | 'ready' | 'empty';
}

export function createHtmlEl(doc: Document, tag: string, className: string, text?: string): HTMLElement {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElement;
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function buildSummaryPaletteCard(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	figCount: number,
	opts: {
		format: ColorCodeFormat;
		vision: VisionSimulationMode;
		saved: boolean;
		canSave: boolean;
		onCopy: (code: string) => boolean;
		onToggleSave: () => void;
	},
): HTMLElement {
	const card = createHtmlEl(doc, 'div', 'zbf-cp-card zbf-cp-card-summary');
	const head = createHtmlEl(doc, 'div', 'zbf-cp-card-head');
	const sumLabel = tLocale(`全文主色汇总（${figCount} 图）`, `Paper Palette (${figCount} figs)`, doc);
	head.append(createHtmlEl(doc, 'span', 'zbf-cp-label', sumLabel));
	const badge = buildA11yBadge(doc, swatches);
	if (badge) head.appendChild(badge);
	if (opts.canSave) head.appendChild(buildFavoriteButton(doc, opts.saved, opts.onToggleSave));
	card.append(
		head,
		buildPaletteStrip(doc, swatches, opts.format, opts.vision, opts.onCopy),
		buildPaletteSwatchRows(doc, swatches, opts.format, opts.vision, opts.onCopy),
		buildCardExportBar(doc, swatches, opts.format, opts.onCopy),
	);
	return card;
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
			if (btn.isConnected) { btn.setAttribute('data-copied', 'false'); btn.textContent = label; }
		}, 1200);
	});
	return btn;
}

export function buildCardExportBar(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const wrap = createHtmlEl(doc, 'div', 'zbf-cp-card-actions');
	wrap.append(
		makeActionCopyBtn(doc, 'zbf-cp-copy-all', tLocale('复制', 'Copy', doc), tLocale('复制全部颜色编码', 'Copy all color codes', doc), () => formatPaletteList(swatches, format), onCopy),
		makeActionCopyBtn(doc, 'zbf-cp-copy-all zbf-cp-copy-py', 'Py', tLocale('复制 Python / Matplotlib 数组', 'Copy Python / Matplotlib list', doc), () => formatPythonPalette(swatches), onCopy),
		makeActionCopyBtn(doc, 'zbf-cp-copy-all zbf-cp-copy-r', 'R', tLocale('复制 R / ggplot2 向量', 'Copy R / ggplot2 vector', doc), () => formatRPalette(swatches), onCopy),
		makeActionCopyBtn(doc, 'zbf-cp-copy-all zbf-cp-copy-m', 'MAT', tLocale('复制 MATLAB 归一化 RGB 矩阵', 'Copy MATLAB normalized RGB matrix', doc), () => formatMatlabPalette(swatches), onCopy),
		makeActionCopyBtn(doc, 'zbf-cp-copy-all zbf-cp-copy-svg', 'SVG', tLocale('复制 SVG 矢量色卡代码', 'Copy SVG swatch strip markup', doc), () => formatSvgPalette(swatches), onCopy),
	);
	return wrap;
}

export function buildA11yBadge(doc: Document, swatches: readonly PaletteColorSwatch[]): HTMLElement | null {
	if (swatches.length < 2) return null;
	const report = assessPaletteAccessibility(swatches);
	const badge = createHtmlEl(
		doc,
		'span',
		`zbf-cp-a11y-badge ${report.level === 'good' ? 'zbf-cp-a11y-good' : 'zbf-cp-a11y-caution'}`,
		report.level === 'good' ? tLocale('色盲友好', 'CVD OK', doc) : tLocale('相近色', 'Close', doc),
	);
	badge.title = report.level === 'good'
		? tLocale('红绿色盲视角下主色区分度良好', 'Good color separation under red-green color blindness', doc)
		: tLocale('红绿色盲视角下部分颜色较接近，作图建议搭配线型或符号区分', 'Some colors are close under color blindness; pair with dashes or markers', doc);
	return badge;
}

export function buildFavoriteButton(
	doc: Document,
	saved: boolean,
	onToggle: () => void,
): HTMLButtonElement {
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-cp-fav-btn';
	btn.setAttribute('aria-pressed', String(saved));
	btn.textContent = saved ? '★' : '☆';
	btn.title = saved
		? tLocale('已收藏至科研配色库（点击取消）', 'Saved to Palette Library (click to remove)', doc)
		: tLocale('收藏至跨论文科研配色库', 'Save to Cross-Paper Palette Library', doc);
	btn.addEventListener('click', (ev) => { ev.stopPropagation(); onToggle(); });
	return btn;
}

export function buildPaletteStrip(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	vision: VisionSimulationMode,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const strip = createHtmlEl(doc, 'div', 'zbf-cp-strip');
	for (const swatch of swatches) {
		const seg = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		seg.setAttribute('role', 'button');
		seg.tabIndex = 0;
		seg.className = 'zbf-cp-strip-seg';
		const display = simulateColorVision(swatch.r, swatch.g, swatch.b, vision);
		const code = formatColorCode(swatch, format);
		const pct = `${(swatch.ratio * 100).toFixed(1)}%`;
		const grow = String(Math.max(0.02, swatch.ratio));
		seg.style.flexGrow = grow;
		seg.style.backgroundColor = display.hex;
		seg.style.setProperty?.('background-color', display.hex, 'important');
		seg.title = tLocale(`${code}（${pct}）· 点击复制`, `${code} (${pct}) · Click to copy`, doc);
		seg.setAttribute('aria-label', seg.title);
		seg.addEventListener('click', (ev) => { ev.stopPropagation(); onCopy(code); });
		seg.addEventListener('keydown', (ev) => {
			if ((ev as KeyboardEvent).key === 'Enter' || (ev as KeyboardEvent).key === ' ') {
				ev.preventDefault(); ev.stopPropagation(); onCopy(code);
			}
		});
		strip.appendChild(seg);
	}
	return strip;
}

export function buildPaletteSwatchRows(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	format: ColorCodeFormat,
	vision: VisionSimulationMode,
	onCopy: (code: string) => boolean,
): HTMLElement {
	const wrap = createHtmlEl(doc, 'div', 'zbf-cp-swatches');
	const maxRatio = swatches.reduce((m, s) => Math.max(m, s.ratio), 0.01);
	for (const swatch of swatches) {
		const display = simulateColorVision(swatch.r, swatch.g, swatch.b, vision);
		const code = formatColorCode(swatch, format);
		const pct = swatch.ratio > 0 ? `${(swatch.ratio * 100).toFixed(1)}%` : tLocale('吸色', 'Pick', doc);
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
		chip.style.backgroundColor = display.hex;
		const main = createHtmlEl(doc, 'span', 'zbf-cp-swatch-main');
		const codeEl = createHtmlEl(doc, 'span', 'zbf-cp-code', code);
		const track = createHtmlEl(doc, 'span', 'zbf-cp-ratio-track');
		const fill = createHtmlEl(doc, 'span', 'zbf-cp-ratio-fill');
		fill.style.width = `${Math.max(4, Math.round((swatch.ratio / maxRatio) * 100))}%`;
		fill.style.backgroundColor = display.hex;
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
	opts: {
		format: ColorCodeFormat;
		vision: VisionSimulationMode;
		expanded: boolean;
		saved: boolean;
		onJump: (entry: PdfFigureEntry) => void;
		onCopy: (code: string) => boolean;
		onTogglePreview: (id: string) => void;
		onToggleSave: (rec: FigurePaletteRecord) => void;
		onPickColor: (id: string, swatch: PaletteColorSwatch) => void;
		onAddPicked: (id: string, swatch: PaletteColorSwatch) => void;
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
		thumbBtn.setAttribute('aria-expanded', String(opts.expanded));
		thumbBtn.title = tLocale(opts.expanded ? '收起预览' : '展开预览并点击吸色', opts.expanded ? 'Collapse preview' : 'Expand preview to eyedrop', doc);
		const img = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
		img.className = 'zbf-cp-thumb-mini';
		img.alt = '';
		img.src = rec.thumbnailUrl;
		thumbBtn.appendChild(img);
		thumbBtn.addEventListener('click', (ev) => { ev.stopPropagation(); opts.onTogglePreview(rec.entry.id); });
		left.appendChild(thumbBtn);
	}
	const titleBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	titleBtn.type = 'button';
	titleBtn.className = 'zbf-cp-card-title-btn';
	const shortCap = summarizeCaptionLead(rec.entry.caption);
	titleBtn.title = shortCap ? `${rec.entry.label} · ${shortCap}` : rec.entry.label;
	titleBtn.append(
		createHtmlEl(doc, 'span', 'zbf-cp-label', rec.entry.label),
		createHtmlEl(doc, 'span', 'zbf-cp-page', `P.${rec.entry.pageNumber}`),
	);
	titleBtn.addEventListener('click', () => { opts.onJump(rec.entry); });
	left.appendChild(titleBtn);
	head.appendChild(left);

	const a11y = buildA11yBadge(doc, rec.swatches);
	if (a11y) head.appendChild(a11y);
	if (rec.swatches.length) {
		head.appendChild(buildFavoriteButton(doc, opts.saved, () => { opts.onToggleSave(rec); }));
	}
	card.appendChild(head);

	if (opts.expanded && rec.thumbnailUrl) {
		const box = createHtmlEl(doc, 'div', 'zbf-cp-preview-box');
		const preview = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
		preview.className = 'zbf-cp-thumb-preview';
		preview.alt = rec.entry.label;
		preview.src = rec.thumbnailUrl;
		preview.title = tLocale('点击图片任意位置吸取精确颜色并复制', 'Click anywhere on the image to pick and copy exact color', doc);
		preview.addEventListener('click', (ev) => {
			if (!rec.pixels || !rec.width || !rec.height) return;
			const rect = preview.getBoundingClientRect?.();
			if (!rect || !(rect.width > 0 && rect.height > 0)) return;
			const nx = (ev.clientX - rect.left) / rect.width;
			const ny = (ev.clientY - rect.top) / rect.height;
			const rgb = samplePixelAtNormalized(rec.pixels, rec.width, rec.height, nx, ny);
			if (!rgb) return;
			const swatch = createSwatchFromRgb(rgb.r, rgb.g, rgb.b, 0, 1);
			opts.onCopy(formatColorCode(swatch, opts.format));
			opts.onPickColor(rec.entry.id, swatch);
		});
		box.appendChild(preview);
		const eyeBar = createHtmlEl(doc, 'div', 'zbf-cp-eyedrop-bar');
		if (rec.picked) {
			const val = createHtmlEl(doc, 'span', 'zbf-cp-eyedrop-val');
			const chip = createHtmlEl(doc, 'span', 'zbf-cp-chip');
			chip.style.backgroundColor = rec.picked.hex;
			val.append(chip, doc.createTextNode(`${formatColorCode(rec.picked, opts.format)} ✓`));
			const addBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			addBtn.type = 'button';
			addBtn.className = 'zbf-cp-copy-all';
			addBtn.textContent = tLocale('+ 加入色卡', '+ Add', doc);
			addBtn.addEventListener('click', (ev) => { ev.stopPropagation(); if (rec.picked) opts.onAddPicked(rec.entry.id, rec.picked); });
			eyeBar.append(val, addBtn);
		} else {
			eyeBar.textContent = tLocale('点击上方图片任意位置吸取精确颜色', 'Click anywhere on the figure to pick a color', doc);
		}
		box.appendChild(eyeBar);
		card.appendChild(box);
	}

	if (rec.status === 'pending') {
		card.appendChild(createHtmlEl(doc, 'div', 'zbf-cp-status-note', tLocale('正在分析图片颜色…', 'Analyzing colors…', doc)));
	} else if (!rec.swatches.length) {
		card.appendChild(createHtmlEl(doc, 'div', 'zbf-cp-status-note', tLocale('未检测到有效配色', 'No distinct colors detected', doc)));
	} else {
		card.append(
			buildPaletteStrip(doc, rec.swatches, opts.format, opts.vision, opts.onCopy),
			buildPaletteSwatchRows(doc, rec.swatches, opts.format, opts.vision, opts.onCopy),
			buildCardExportBar(doc, rec.swatches, opts.format, opts.onCopy),
		);
	}
	return card;
}
