import type { ColorStudioPaletteSwatch, FigurePaletteLinkPort, FigurePaletteSource } from '../../../kernel/domain-ports.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { bindFigureCopyButton, copyFigureCaptionText, copyFigureImageToClipboard, downloadFigureImagePng } from './figure-gallery-clipboard.ts';
import type { FigureDetailStageController, FigureZoomMode, StageBackdropTone } from './figure-gallery-detail-stage.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const PALETTE_LINK_PREF = 'images.gallery.paletteLink';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}
function mkBtn(doc: Document, className: string, text?: string, title?: string, attrs?: Record<string, string>): HTMLButtonElement {
	const b = el(doc, 'button', className, text); b.type = 'button';
	if (title) b.title = title;
	if (attrs) for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
	return b;
}
function createPaletteSvgIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	for (const [k, v] of [['viewBox', '0 0 24 24'], ['width', '14'], ['height', '14'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['aria-hidden', 'true']] as const) svg.setAttribute(k, v);
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', 'M12 3a9 9 0 0 0 0 18h1.5a2 2 0 0 0 1.4-3.4A1.5 1.5 0 0 1 16 15h1.5A3.5 3.5 0 0 0 21 11.5C21 6.8 17 3 12 3Z');
	svg.appendChild(path);
	for (const [cx, cy] of [['8', '11'], ['11', '7.5'], ['15.5', '8.5']] as const) {
		const dot = doc.createElementNS(SVG_NS, 'circle');
		dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('r', '1.1'); dot.setAttribute('fill', 'currentColor'); svg.appendChild(dot);
	}
	return svg;
}

function readPaletteLinkPref(kernel: PluginKernel | null | undefined): boolean {
	try {
		const prefs = kernel?.prefs as { get?: (k: string) => unknown; readRaw?: (k: string) => unknown } | undefined;
		if (!prefs) return true;
		const schema = (kernel as { prefSchema?: Record<string, unknown> } | undefined)?.prefSchema;
		const toBool = (v: unknown) => !(v === false || v === 'false' || v === 0 || v === '0');
		if (schema && PALETTE_LINK_PREF in schema && typeof prefs.get === 'function') return toBool(prefs.get(PALETTE_LINK_PREF));
		if (typeof prefs.readRaw === 'function') {
			const raw = prefs.readRaw(`${kernel?.prefPrefix ?? 'extensions.zotero.bridgeflow.'}${PALETTE_LINK_PREF}`);
			if (raw !== undefined && raw !== null && raw !== 'undefined' && raw !== 'null') return toBool(raw);
		}
		return !schema && typeof prefs.get === 'function' ? toBool(prefs.get(PALETTE_LINK_PREF)) : true;
	} catch { return true; }
}

function resolveHostKernel(win: Window | null, explicit?: PluginKernel): PluginKernel | undefined {
	if (explicit) return explicit;
	const host = (win as { Zotero?: { zoterobridgeflow?: { kernel?: PluginKernel } } } | null)?.Zotero
		?? (globalThis as { Zotero?: { zoterobridgeflow?: { kernel?: PluginKernel } } }).Zotero;
	return host?.zoterobridgeflow?.kernel;
}

function sampleStageImagePixels(doc: Document, imgEl: HTMLImageElement | null): { pixels: Uint8ClampedArray; width: number; height: number } | null {
	if (!imgEl || !imgEl.complete) return null;
	const natW = Number(imgEl.naturalWidth || imgEl.width || 0), natH = Number(imgEl.naturalHeight || imgEl.height || 0);
	if (natW <= 0 || natH <= 0) return null;
	const scale = Math.min(1, 360 / Math.max(natW, natH));
	const w = Math.max(1, Math.round(natW * scale)), h = Math.max(1, Math.round(natH * scale));
	try {
		const canvas = doc.createElementNS(HTML_NS, 'canvas') as HTMLCanvasElement;
		canvas.width = w; canvas.height = h;
		const ctx = canvas.getContext?.('2d');
		if (!ctx || typeof ctx.drawImage !== 'function' || typeof ctx.getImageData !== 'function') return null;
		ctx.drawImage(imgEl, 0, 0, w, h);
		const data = ctx.getImageData(0, 0, w, h);
		return data?.data && data.data.length >= w * h * 4 ? { pixels: data.data, width: w, height: h } : null;
	} catch { return null; }
}

export interface FigureZoomControls {
	readonly zoomGroup: HTMLElement;
	readonly syncZoom: (mode: FigureZoomMode) => void;
	readonly syncScale: (scale: number, mode: FigureZoomMode) => void;
}

export function createFigureZoomControls(doc: Document, getStage: () => FigureDetailStageController): FigureZoomControls {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const zoomGroup = el(doc, 'div', 'zbf-fl-zoom-group');
	const outTip = t('缩小 (-)', 'Zoom out (-)'), inTip = t('放大 (+)', 'Zoom in (+)'), rotTip = t('顺时针旋转 90° (R)', 'Rotate 90° clockwise (R)');
	const zoomOutBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-icon-btn', '−', outTip, { 'data-zoom-step': 'out', 'aria-label': outTip });
	const zoomPctEl = el(doc, 'span', 'zbf-fl-zoom-pct', t('适应', 'Fit'));
	const zoomInBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-icon-btn', '+', inTip, { 'data-zoom-step': 'in', 'aria-label': inTip });
	const zoomBtn = mkBtn(doc, 'zbf-fl-btn', t('原尺寸', '100%'), t('切换原尺寸 / 适应窗口 (0)', 'Toggle 100% / Fit (0)'));
	const rotateBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-icon-btn', undefined, rotTip, { 'data-action': 'rotate-image', 'aria-label': rotTip });
	rotateBtn.appendChild(createGalleryIcon(doc, 'rotate', 14) as unknown as Node);
	zoomOutBtn.addEventListener('click', () => { getStage().zoomBy(-0.25); });
	zoomInBtn.addEventListener('click', () => { getStage().zoomBy(0.25); });
	zoomBtn.addEventListener('click', () => { getStage().toggleZoom(); });
	rotateBtn.addEventListener('click', () => { getStage().rotateCW(); });
	zoomGroup.append(zoomOutBtn, zoomPctEl, zoomInBtn, zoomBtn, rotateBtn);
	const syncZoom = (mode: FigureZoomMode) => {
		zoomBtn.textContent = mode === 'actual' ? t('适应窗口', 'Fit view') : t('原尺寸', '100%');
		zoomBtn.setAttribute('aria-pressed', String(mode === 'actual'));
	};
	const syncScale = (scale: number, mode: FigureZoomMode) => {
		syncZoom(mode); zoomPctEl.textContent = mode === 'fit' ? t('适应', 'Fit') : `${Math.round(scale * 100)}%`;
		zoomOutBtn.disabled = mode === 'actual' && scale <= 0.5; zoomInBtn.disabled = mode === 'actual' && scale >= 4;
	};
	return { zoomGroup, syncZoom, syncScale };
}

export function createBackdropToneControls(doc: Document, stageEl: HTMLElement): HTMLElement {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const wrap = el(doc, 'div', 'zbf-fl-bg-swatches');
	wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', t('画布底色', 'Stage background'));
	const tones: Array<{ value: StageBackdropTone; label: string }> = [
		{ value: 'neutral', label: t('浅灰画布', 'Neutral canvas') },
		{ value: 'white', label: t('纯白画布', 'White canvas') },
		{ value: 'dark', label: t('深色画布', 'Dark canvas') },
	];
	const STORAGE_KEY = 'zbf:fl:backdrop';
	let current: StageBackdropTone = 'neutral';
	try { const saved = doc.defaultView?.localStorage?.getItem?.(STORAGE_KEY); if (saved === 'neutral' || saved === 'white' || saved === 'dark') current = saved; } catch { /* ignore */ }
	stageEl.setAttribute('data-backdrop', current);
	const buttons: HTMLButtonElement[] = [];
	for (const spec of tones) {
		const dot = mkBtn(doc, 'zbf-fl-bg-dot', undefined, spec.label, { 'data-tone': spec.value, 'aria-pressed': String(spec.value === current), 'aria-label': spec.label });
		dot.addEventListener('click', () => {
			current = spec.value; stageEl.setAttribute('data-backdrop', current);
			try { doc.defaultView?.localStorage?.setItem?.(STORAGE_KEY, current); } catch { /* ignore */ }
			for (const b of buttons) b.setAttribute('aria-pressed', String(b.getAttribute('data-tone') === current));
		});
		buttons.push(dot); wrap.appendChild(dot);
	}
	return wrap;
}

export function renderDetailRemoveSlot(opts: {
	readonly doc: Document; readonly win: (Window & typeof globalThis) | null; readonly slot: HTMLElement;
	readonly item: VisualFigureItem; readonly statusEl: HTMLElement;
	readonly onRemove: (item: VisualFigureItem) => Promise<boolean>; readonly onRemoved: () => void;
}): void {
	const { doc, win, slot, item, statusEl } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	slot.replaceChildren();
	if (item.origin !== 'bookmark' && item.hasEvidenceFields) return;
	const removeBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-btn-danger', item.origin === 'bookmark' ? t('取消收藏', 'Remove bookmark') : t('移除图表记录', 'Remove record'));
	removeBtn.addEventListener('click', async () => {
		if (item.origin !== 'bookmark' && win?.confirm && !win.confirm(t('移除这条旧图表记录？', 'Remove this legacy figure record?'))) return;
		removeBtn.disabled = true;
		try { if (await opts.onRemove(item)) opts.onRemoved(); else statusEl.textContent = t('移除失败', 'Remove failed'); }
		finally { removeBtn.disabled = false; }
	});
	slot.appendChild(removeBtn);
}

function buildFallbackFilename(item: VisualFigureItem): string {
	const raw = [toPlainTitleText(item.figure).trim(), toPlainTitleText(item.title).trim()].filter(Boolean).join('_') || 'figure';
	return `${raw.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64).replace(/_+$/g, '') || 'figure'}.png`;
}

export interface FigureDetailActions {
	readonly copyBtn: HTMLButtonElement; readonly downloadBtn: HTMLButtonElement;
	readonly captionCopyBtn: HTMLButtonElement; readonly paletteBtn: HTMLButtonElement;
	readonly paletteBar: HTMLElement; readonly setPaletteLinkEnabled: (enabled: boolean) => void;
	readonly triggerCopy: () => Promise<void>; readonly reset: () => void; readonly dispose: () => void;
}

export function createFigureDetailActions(opts: {
	readonly doc: Document; readonly win: (Window & typeof globalThis) | null; readonly statusEl: HTMLElement;
	readonly isClosed: () => boolean; readonly getCurrentItem: () => VisualFigureItem; readonly getNoteText: () => string;
	readonly getStage: () => FigureDetailStageController; readonly getPreviewUrl?: (item: VisualFigureItem) => string | undefined;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onCopyImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly onDownloadImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly paletteLinkEnabled?: boolean; readonly palettePort?: FigurePaletteLinkPort | null; readonly kernel?: PluginKernel;
}): FigureDetailActions {
	const { doc, win } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const AbortCtor = win?.AbortController ?? globalThis.AbortController;
	const kernel = resolveHostKernel(win, opts.kernel);

	const resolveFallbackUrl = async (target: VisualFigureItem, signal?: AbortSignal): Promise<{ url: string | null; revoke?: () => void }> => {
		const existing = opts.getStage().getCurrentImageUrl() || opts.getPreviewUrl?.(target) || null;
		if (existing) return { url: existing };
		const loaded = await opts.loadImage(target, signal ?? new AbortCtor().signal).catch(() => null);
		return { url: loaded?.url || null, revoke: loaded?.revoke };
	};
	const runImageAction = async (
		custom: ((item: VisualFigureItem, url: string | null, img: HTMLImageElement | null) => Promise<boolean>) | undefined,
		fallback: (target: VisualFigureItem, url: string, img: HTMLImageElement | null) => Promise<boolean>,
	): Promise<boolean> => {
		const target = opts.getCurrentItem(), stage = opts.getStage(), imgEl = stage.getImageElement();
		const currentUrl = stage.getCurrentImageUrl() || opts.getPreviewUrl?.(target) || null;
		if (custom) return custom(target, currentUrl, imgEl);
		const { url, revoke } = await resolveFallbackUrl(target);
		try { return url ? await fallback(target, url, imgEl) : false; } finally { revoke?.(); }
	};

	const copyLabel = t('复制图片', 'Copy image'), downloadLabel = t('下载 PNG', 'Download PNG'), captionLabel = t('复制文案', 'Copy text');
	const copyBtn = mkBtn(doc, 'zbf-fl-btn', copyLabel, t('复制当前图片到剪贴板 (Ctrl+C)', 'Copy image to clipboard (Ctrl+C)'), { 'data-action': 'copy-image' });
	const copyCtrl = bindFigureCopyButton({
		btn: copyBtn, defaultLabel: copyLabel, copiedLabel: t('已复制', 'Copied'), failedLabel: t('复制失败', 'Copy failed'),
		copiedStatus: t('图片已复制到剪贴板', 'Image copied to clipboard'), failedStatus: t('图片复制失败，请稍后重试', 'Unable to copy image'),
		statusEl: opts.statusEl, isClosed: opts.isClosed,
		performCopy: () => runImageAction(opts.onCopyImage, (_t, url, img) => copyFigureImageToClipboard(win, doc, url, img)),
	});
	const downloadBtn = mkBtn(doc, 'zbf-fl-btn', downloadLabel, t('下载当前图片为 PNG', 'Download image as PNG'), { 'data-action': 'download-image' });
	const downloadCtrl = bindFigureCopyButton({
		btn: downloadBtn, defaultLabel: downloadLabel, copiedLabel: t('已下载', 'Saved'), failedLabel: t('下载失败', 'Save failed'),
		copiedStatus: t('图片已开始下载', 'Image download started'), failedStatus: t('图片下载失败，请稍后重试', 'Unable to download image'),
		statusEl: opts.statusEl, isClosed: opts.isClosed,
		performCopy: () => runImageAction(opts.onDownloadImage, (target, url, img) => downloadFigureImagePng(win, doc, url, buildFallbackFilename(target), img)),
	});
	const captionCopyBtn = mkBtn(doc, 'zbf-fl-mini-btn', captionLabel, t('复制图注与备注文本', 'Copy caption / note text'), { 'data-action': 'copy-caption' });
	const captionCtrl = bindFigureCopyButton({
		btn: captionCopyBtn, defaultLabel: captionLabel, copiedLabel: t('已复制', 'Copied'), failedLabel: t('失败', 'Failed'),
		copiedStatus: t('文案已复制到剪贴板', 'Note copied to clipboard'), failedStatus: t('文案复制失败', 'Unable to copy text'),
		statusEl: opts.statusEl, isClosed: opts.isClosed,
		performCopy: () => {
			const item = opts.getCurrentItem(), fig = toPlainTitleText(item.figure).trim(), body = toPlainTitleText(opts.getNoteText() || item.note || item.caption).trim();
			return copyFigureCaptionText(win, fig && body && !body.toLowerCase().startsWith(fig.toLowerCase()) ? `${fig}: ${body}` : (body || fig));
		},
	});

	let paletteEnabledOverride = opts.paletteLinkEnabled !== false;
	let paletteAbort: AbortController | null = null, paletteToken = 0, extracting = false;
	let portUnsub: (() => void) | null = null, subscribedPort: FigurePaletteLinkPort | null = null;
	let syncTimer: ReturnType<typeof setTimeout> | null = null;
	const getPalettePort = (): FigurePaletteLinkPort | null => opts.palettePort ?? kernel?.ports?.get?.('figure-palette') ?? null;
	const canUsePalette = (): boolean => Boolean(paletteEnabledOverride && readPaletteLinkPref(kernel) && getPalettePort()?.isAvailable());
	const paletteBtn = mkBtn(doc, 'zbf-fl-btn', undefined, t('从当前图提取配色并联动科研配色', 'Extract palette from current figure'), { 'data-action': 'extract-palette' });
	paletteBtn.append(createPaletteSvgIcon(doc) as unknown as Node, el(doc, 'span', '', t('提取配色', 'Palette')));
	const paletteBar = el(doc, 'div', 'zbf-fl-palette-bar');
	paletteBar.setAttribute('data-palette-bar', 'true');
	paletteBar.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 12px;border-top:1px solid rgba(128,128,128,.22);background:rgba(128,128,128,.08);font-size:12px;';
	paletteBar.hidden = true;

	const clearPaletteBar = () => {
		paletteToken++; paletteAbort?.abort(); paletteAbort = null;
		paletteBar.hidden = true; paletteBar.replaceChildren(); paletteBtn.setAttribute('aria-expanded', 'false');
	};
	const syncPaletteAvailability = () => {
		if (opts.isClosed()) return;
		const port = getPalettePort();
		if (port && port !== subscribedPort) {
			portUnsub?.(); portUnsub = null; subscribedPort = port;
			if (port.subscribeAvailability) portUnsub = port.subscribeAvailability(() => syncPaletteAvailability());
		}
		const avail = canUsePalette();
		paletteBtn.hidden = !avail;
		if (!avail) clearPaletteBar();
	};
	const busUnsub = kernel?.bus?.on?.('prefs:changed', ({ key }) => {
		if (key !== PALETTE_LINK_PREF && key !== 'modules.colorStudio.enable' && key !== 'modules.images.enable' && key !== 'workspace.research.figures') return;
		syncPaletteAvailability();
		if (!subscribedPort && syncTimer === null) syncTimer = setTimeout(() => { syncTimer = null; syncPaletteAvailability(); }, 0);
	}) ?? null;
	syncPaletteAvailability();

	const renderPaletteBar = (source: FigurePaletteSource, swatches: readonly ColorStudioPaletteSwatch[], initialSavedId?: string) => {
		paletteBar.replaceChildren();
		const strip = el(doc, 'div', 'zbf-fl-palette-swatches');
		strip.style.cssText = 'display:flex;align-items:center;gap:5px;flex-wrap:wrap;';
		for (const sw of swatches) {
			const tip = `${sw.hex} · ${Math.round(sw.ratio * 100)}%`;
			const chip = mkBtn(doc, 'zbf-fl-palette-swatch', sw.hex, tip, { 'data-swatch-hex': sw.hex, 'aria-label': tip });
			chip.style.cssText = `height:24px;padding:0 7px;border-radius:5px;border:1px solid rgba(15,23,42,.18);font:600 11px ui-monospace,Consolas,monospace;cursor:pointer;background:${sw.hex};color:${sw.luminance < 0.42 ? '#fff' : '#0f172a'};`;
			chip.addEventListener('click', () => { void copyFigureCaptionText(win, sw.hex).then((ok) => { if (!opts.isClosed()) opts.statusEl.textContent = ok ? t(`已复制 ${sw.hex}`, `Copied ${sw.hex}`) : t('复制失败', 'Copy failed'); }); });
			strip.appendChild(chip);
		}
		const invokeStudio = async (btn: HTMLButtonElement, save: boolean, openStudio: boolean, okText: string, failText: string, onOk?: () => void) => {
			const port = getPalettePort();
			if (!port || !canUsePalette() || !win) { opts.statusEl.textContent = t('科研配色已关闭或不可用', 'Color Studio is unavailable'); syncPaletteAvailability(); return; }
			btn.disabled = true;
			try {
				const res = await port.openInColorStudio(win, { source, swatches, save, openStudio });
				if (!opts.isClosed()) { if (res.ok) { onOk?.(); opts.statusEl.textContent = okText; } else opts.statusEl.textContent = res.error || failText; }
			} finally { if (!opts.isClosed()) btn.disabled = false; }
		};
		const openBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-btn-primary', t('进入科研配色', 'Open in Studio'), t('在科研配色工作台中精调、校样与复用', 'Refine and reuse in Color Studio'), { 'data-action': 'open-color-studio' });
		openBtn.addEventListener('click', () => { void invokeStudio(openBtn, false, true, t('已在科研配色工作台中打开', 'Opened in Palette Studio'), t('无法打开科研配色工作台', 'Unable to open Color Studio')); });
		const saveBtn = mkBtn(doc, 'zbf-fl-btn', initialSavedId ? t('已收藏', 'Saved') : t('收藏色卡', 'Save palette'), t('保存到科研配色库并关联原文来源', 'Save to Palette Library with source link'), { 'data-action': 'save-figure-palette', 'data-saved': String(Boolean(initialSavedId)) });
		saveBtn.addEventListener('click', () => { void invokeStudio(saveBtn, true, false, t('已收藏至科研配色库', 'Saved to Palette Library'), t('保存配色失败', 'Could not save palette'), () => { saveBtn.textContent = t('已收藏', 'Saved'); saveBtn.setAttribute('data-saved', 'true'); }); });
		const copyHexBtn = mkBtn(doc, 'zbf-fl-btn', t('复制色号', 'Copy HEX'), t('复制全部 HEX 色号', 'Copy all HEX values'), { 'data-action': 'copy-palette-hex' });
		copyHexBtn.addEventListener('click', () => { void copyFigureCaptionText(win, swatches.map((s) => s.hex).join(', ')).then((ok) => { if (!opts.isClosed()) opts.statusEl.textContent = ok ? t(`已复制 ${swatches.length} 个色号`, `Copied ${swatches.length} colors`) : t('复制失败', 'Copy failed'); }); });
		const hideBtn = mkBtn(doc, 'zbf-fl-btn zbf-fl-icon-btn', '✕', t('收起配色条', 'Dismiss palette bar'), { 'data-action': 'close-palette-bar', 'aria-label': t('收起配色条', 'Dismiss palette bar') });
		hideBtn.addEventListener('click', clearPaletteBar);
		paletteBar.append(strip, openBtn, saveBtn, copyHexBtn, hideBtn);
		paletteBar.hidden = false; paletteBtn.setAttribute('aria-expanded', 'true');
	};

	paletteBtn.addEventListener('click', async () => {
		if (extracting || opts.isClosed() || !win) return;
		const port = getPalettePort();
		if (!port || !canUsePalette()) { syncPaletteAvailability(); return; }
		const token = ++paletteToken;
		paletteAbort?.abort();
		const ctrl = new AbortCtor();
		paletteAbort = ctrl; extracting = true; paletteBtn.disabled = true;
		opts.statusEl.textContent = t('正在提取配色…', 'Extracting palette…');
		let revoke: (() => void) | undefined;
		try {
			const target = opts.getCurrentItem(), stage = opts.getStage();
			const sampled = sampleStageImagePixels(doc, stage.getImageElement());
			let url = stage.getCurrentImageUrl() || opts.getPreviewUrl?.(target) || '';
			if (!sampled && !url) { const loaded = await resolveFallbackUrl(target, ctrl.signal); url = loaded.url || ''; revoke = loaded.revoke; }
			if (opts.isClosed() || token !== paletteToken || ctrl.signal.aborted) return;
			const source: FigurePaletteSource = {
				sourceKey: `gallery:${target.id}`, paperTitle: toPlainTitleText(target.title), figureLabel: toPlainTitleText(target.figure),
				pageNumber: target.page, itemRef: target.item || undefined, attachmentRef: target.attachment || undefined, bookmarkId: target.id,
			};
			const res = await port.extractPaletteFromImage(win, {
				source, pixels: sampled?.pixels, width: sampled?.width, height: sampled?.height,
				imageDataUrl: !sampled && url.startsWith('data:') ? url : undefined,
				imageUrl: !sampled && url && !url.startsWith('data:') ? url : undefined,
			}, ctrl.signal);
			if (opts.isClosed() || token !== paletteToken || ctrl.signal.aborted) return;
			if (!res.ok || !res.swatches.length) { clearPaletteBar(); opts.statusEl.textContent = res.error || t('未能提取当前图像配色', 'Unable to extract palette'); return; }
			renderPaletteBar(source, res.swatches, res.savedId);
			opts.statusEl.textContent = t(`已提取 ${res.swatches.length} 个主色`, `Extracted ${res.swatches.length} colors`);
		} catch {
			if (!opts.isClosed() && token === paletteToken) { clearPaletteBar(); opts.statusEl.textContent = t('提取当前图像配色失败', 'Failed to extract palette'); }
		} finally { revoke?.(); extracting = false; if (!opts.isClosed()) paletteBtn.disabled = false; }
	});

	return {
		copyBtn, downloadBtn, captionCopyBtn, paletteBtn, paletteBar,
		setPaletteLinkEnabled: (enabled: boolean) => { paletteEnabledOverride = Boolean(enabled); syncPaletteAvailability(); },
		triggerCopy: () => copyCtrl.trigger(),
		reset: () => { copyCtrl.reset(); downloadCtrl.reset(); captionCtrl.reset(); clearPaletteBar(); syncPaletteAvailability(); },
		dispose: () => { if (syncTimer !== null) { clearTimeout(syncTimer); syncTimer = null; } copyCtrl.dispose(); downloadCtrl.dispose(); captionCtrl.dispose(); clearPaletteBar(); portUnsub?.(); portUnsub = null; busUnsub?.(); },
	};
}

export function renderDetailParentSlot(opts: {
	readonly doc: Document; readonly container: HTMLElement; readonly item: VisualFigureItem;
	readonly parentItem: VisualFigureItem | null; readonly onOpenParent: (parent: VisualFigureItem) => void;
}): void {
	const { doc, container, item, parentItem } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	container.replaceChildren();
	if (!item.isSubfigure) { container.hidden = true; return; }
	container.hidden = false;
	const sourceLabel = toPlainTitleText(parentItem?.figure || item.parentFigure || '') || t('原图', 'original figure');
	if (parentItem) {
		const info = el(doc, 'span', 'zbf-fl-parent-label', t(`源自 ${sourceLabel}`, `From ${sourceLabel}`)); info.title = info.textContent || '';
		const jumpParentBtn = mkBtn(doc, 'zbf-fl-mini-btn', t('查看原图', 'View original'), undefined, { 'data-action': 'jump-parent-figure' });
		jumpParentBtn.addEventListener('click', () => { opts.onOpenParent(parentItem); });
		container.append(info, jumpParentBtn);
	} else {
		const info = el(doc, 'span', 'zbf-fl-parent-label', t(`源自 ${sourceLabel}（原图已移除，可独立使用）`, `From ${sourceLabel} (original removed; usable independently)`));
		info.setAttribute('data-parent-removed', 'true'); info.title = info.textContent || ''; container.appendChild(info);
	}
}
