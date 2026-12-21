import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import {
	bindFigureCopyButton,
	copyFigureCaptionText,
	copyFigureImageToClipboard,
	downloadFigureImagePng,
} from './figure-gallery-clipboard.ts';
import type { FigureDetailStageController, FigureZoomMode, StageBackdropTone } from './figure-gallery-detail-stage.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export interface FigureZoomControls {
	readonly zoomGroup: HTMLElement;
	readonly syncZoom: (mode: FigureZoomMode) => void;
	readonly syncScale: (scale: number, mode: FigureZoomMode) => void;
}

export function createFigureZoomControls(
	doc: Document,
	getStage: () => FigureDetailStageController,
): FigureZoomControls {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const zoomGroup = el(doc, 'div', 'zbf-fl-zoom-group');
	const zoomOutBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '−');
	zoomOutBtn.type = 'button';
	zoomOutBtn.setAttribute('data-zoom-step', 'out');
	zoomOutBtn.title = t('缩小 (-)', 'Zoom out (-)');
	zoomOutBtn.setAttribute('aria-label', zoomOutBtn.title);
	zoomOutBtn.addEventListener('click', () => { getStage().zoomBy(-0.25); });

	const zoomPctEl = el(doc, 'span', 'zbf-fl-zoom-pct', t('适应', 'Fit'));

	const zoomInBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '+');
	zoomInBtn.type = 'button';
	zoomInBtn.setAttribute('data-zoom-step', 'in');
	zoomInBtn.title = t('放大 (+)', 'Zoom in (+)');
	zoomInBtn.setAttribute('aria-label', zoomInBtn.title);
	zoomInBtn.addEventListener('click', () => { getStage().zoomBy(0.25); });

	const zoomBtn = el(doc, 'button', 'zbf-fl-btn', t('原尺寸', '100%'));
	zoomBtn.type = 'button';
	zoomBtn.title = t('切换原尺寸 / 适应窗口 (0)', 'Toggle 100% / Fit (0)');
	zoomBtn.addEventListener('click', () => { getStage().toggleZoom(); });

	zoomGroup.append(zoomOutBtn, zoomPctEl, zoomInBtn, zoomBtn);

	const syncZoom = (mode: FigureZoomMode) => {
		zoomBtn.textContent = mode === 'actual' ? t('适应窗口', 'Fit view') : t('原尺寸', '100%');
		zoomBtn.setAttribute('aria-pressed', String(mode === 'actual'));
	};

	const syncScale = (scale: number, mode: FigureZoomMode) => {
		syncZoom(mode);
		zoomPctEl.textContent = mode === 'fit' ? t('适应', 'Fit') : `${Math.round(scale * 100)}%`;
		zoomOutBtn.disabled = mode === 'actual' && scale <= 0.5;
		zoomInBtn.disabled = mode === 'actual' && scale >= 4;
	};

	return { zoomGroup, syncZoom, syncScale };
}

export function createBackdropToneControls(
	doc: Document,
	stageEl: HTMLElement,
): HTMLElement {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const wrap = el(doc, 'div', 'zbf-fl-bg-swatches');
	wrap.setAttribute('role', 'group');
	wrap.setAttribute('aria-label', t('画布底色', 'Stage background'));
	const tones: Array<{ value: StageBackdropTone; label: string }> = [
		{ value: 'neutral', label: t('浅灰画布', 'Neutral canvas') },
		{ value: 'white', label: t('纯白画布', 'White canvas') },
		{ value: 'dark', label: t('深色画布', 'Dark canvas') },
	];
	let current: StageBackdropTone = 'neutral';
	stageEl.setAttribute('data-backdrop', current);
	const buttons: HTMLButtonElement[] = [];
	for (const spec of tones) {
		const dot = el(doc, 'button', 'zbf-fl-bg-dot');
		dot.type = 'button';
		dot.setAttribute('data-tone', spec.value);
		dot.setAttribute('aria-pressed', String(spec.value === current));
		dot.title = spec.label;
		dot.setAttribute('aria-label', spec.label);
		dot.addEventListener('click', () => {
			current = spec.value;
			stageEl.setAttribute('data-backdrop', current);
			for (const b of buttons) b.setAttribute('aria-pressed', String(b.getAttribute('data-tone') === current));
		});
		buttons.push(dot);
		wrap.appendChild(dot);
	}
	return wrap;
}

export function renderDetailRemoveSlot(opts: {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly slot: HTMLElement;
	readonly item: VisualFigureItem;
	readonly statusEl: HTMLElement;
	readonly onRemove: (item: VisualFigureItem) => Promise<boolean>;
	readonly onRemoved: () => void;
}): void {
	const { doc, win, slot, item, statusEl } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	slot.replaceChildren();
	if (item.origin === 'bookmark') {
		const removeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-danger', t('取消收藏', 'Remove bookmark'));
		removeBtn.type = 'button';
		removeBtn.addEventListener('click', async () => {
			removeBtn.disabled = true;
			try {
				if (await opts.onRemove(item)) opts.onRemoved();
				else statusEl.textContent = t('移除失败', 'Remove failed');
			} finally { removeBtn.disabled = false; }
		});
		slot.appendChild(removeBtn);
	} else if (!item.hasEvidenceFields) {
		const removeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-danger', t('移除图表记录', 'Remove record'));
		removeBtn.type = 'button';
		removeBtn.addEventListener('click', async () => {
			if (win?.confirm && !win.confirm(t('移除这条旧图表记录？', 'Remove this legacy figure record?'))) return;
			removeBtn.disabled = true;
			try {
				if (await opts.onRemove(item)) opts.onRemoved();
				else statusEl.textContent = t('移除失败', 'Remove failed');
			} finally { removeBtn.disabled = false; }
		});
		slot.appendChild(removeBtn);
	}
}

function buildFallbackFilename(item: VisualFigureItem): string {
	const fig = toPlainTitleText(item.figure).trim();
	const title = toPlainTitleText(item.title).trim();
	const raw = [fig, title].filter(Boolean).join('_') || 'figure';
	const cleaned = raw
		.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
		.replace(/\s+/g, '_')
		.replace(/_+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 64)
		.replace(/_+$/g, '');
	return `${cleaned || 'figure'}.png`;
}

export interface FigureDetailActions {
	readonly copyBtn: HTMLButtonElement;
	readonly downloadBtn: HTMLButtonElement;
	readonly captionCopyBtn: HTMLButtonElement;
	readonly triggerCopy: () => Promise<void>;
	readonly reset: () => void;
	readonly dispose: () => void;
}

export function createFigureDetailActions(opts: {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly statusEl: HTMLElement;
	readonly isClosed: () => boolean;
	readonly getCurrentItem: () => VisualFigureItem;
	readonly getNoteText: () => string;
	readonly getStage: () => FigureDetailStageController;
	readonly getPreviewUrl?: (item: VisualFigureItem) => string | undefined;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onCopyImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly onDownloadImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
}): FigureDetailActions {
	const { doc, win } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const resolveFallbackUrl = async (target: VisualFigureItem): Promise<{ url: string | null; revoke?: () => void }> => {
		const existing = opts.getStage().getCurrentImageUrl() || opts.getPreviewUrl?.(target) || null;
		if (existing) return { url: existing };
		const AbortCtor = win?.AbortController ?? globalThis.AbortController;
		const loaded = await opts.loadImage(target, new AbortCtor().signal).catch(() => null);
		return { url: loaded?.url || null, revoke: loaded?.revoke };
	};

	const copyLabel = t('复制图片', 'Copy image');
	const copyBtn = el(doc, 'button', 'zbf-fl-btn', copyLabel);
	copyBtn.type = 'button';
	copyBtn.setAttribute('data-action', 'copy-image');
	copyBtn.title = t('复制当前图片到剪贴板 (Ctrl+C)', 'Copy image to clipboard (Ctrl+C)');

	const copyCtrl = bindFigureCopyButton({
		btn: copyBtn,
		defaultLabel: copyLabel,
		copiedLabel: t('已复制', 'Copied'),
		failedLabel: t('复制失败', 'Copy failed'),
		copiedStatus: t('图片已复制到剪贴板', 'Image copied to clipboard'),
		failedStatus: t('图片复制失败，请稍后重试', 'Unable to copy image'),
		statusEl: opts.statusEl,
		isClosed: opts.isClosed,
		performCopy: async () => {
			const target = opts.getCurrentItem();
			const stage = opts.getStage();
			const imgEl = stage.getImageElement();
			const currentUrl = stage.getCurrentImageUrl() || opts.getPreviewUrl?.(target) || null;
			if (opts.onCopyImage) return opts.onCopyImage(target, currentUrl, imgEl);
			const { url, revoke } = await resolveFallbackUrl(target);
			try {
				return url ? await copyFigureImageToClipboard(win, doc, url, imgEl) : false;
			} finally {
				revoke?.();
			}
		},
	});

	const downloadLabel = t('下载 PNG', 'Download PNG');
	const downloadBtn = el(doc, 'button', 'zbf-fl-btn', downloadLabel);
	downloadBtn.type = 'button';
	downloadBtn.setAttribute('data-action', 'download-image');
	downloadBtn.title = t('下载当前图片为 PNG', 'Download image as PNG');

	const downloadCtrl = bindFigureCopyButton({
		btn: downloadBtn,
		defaultLabel: downloadLabel,
		copiedLabel: t('已下载', 'Saved'),
		failedLabel: t('下载失败', 'Save failed'),
		copiedStatus: t('图片已开始下载', 'Image download started'),
		failedStatus: t('图片下载失败，请稍后重试', 'Unable to download image'),
		statusEl: opts.statusEl,
		isClosed: opts.isClosed,
		performCopy: async () => {
			const target = opts.getCurrentItem();
			const stage = opts.getStage();
			const imgEl = stage.getImageElement();
			const currentUrl = stage.getCurrentImageUrl() || opts.getPreviewUrl?.(target) || null;
			if (opts.onDownloadImage) return opts.onDownloadImage(target, currentUrl, imgEl);
			const { url, revoke } = await resolveFallbackUrl(target);
			try {
				return url ? await downloadFigureImagePng(win, doc, url, buildFallbackFilename(target), imgEl) : false;
			} finally {
				revoke?.();
			}
		},
	});

	const captionLabel = t('复制文案', 'Copy text');
	const captionCopyBtn = el(doc, 'button', 'zbf-fl-mini-btn', captionLabel);
	captionCopyBtn.type = 'button';
	captionCopyBtn.setAttribute('data-action', 'copy-caption');
	captionCopyBtn.title = t('复制图注与备注文本', 'Copy caption / note text');

	const captionCtrl = bindFigureCopyButton({
		btn: captionCopyBtn,
		defaultLabel: captionLabel,
		copiedLabel: t('已复制', 'Copied'),
		failedLabel: t('失败', 'Failed'),
		copiedStatus: t('文案已复制到剪贴板', 'Note copied to clipboard'),
		failedStatus: t('文案复制失败', 'Unable to copy text'),
		statusEl: opts.statusEl,
		isClosed: opts.isClosed,
		performCopy: () => {
			const item = opts.getCurrentItem();
			const fig = toPlainTitleText(item.figure).trim();
			const body = toPlainTitleText(opts.getNoteText() || item.note || item.caption).trim();
			const text = fig && body && !body.toLowerCase().startsWith(fig.toLowerCase())
				? `${fig}: ${body}`
				: (body || fig);
			return copyFigureCaptionText(win, text);
		},
	});

	return {
		copyBtn,
		downloadBtn,
		captionCopyBtn,
		triggerCopy: () => copyCtrl.trigger(),
		reset: () => { copyCtrl.reset(); downloadCtrl.reset(); captionCtrl.reset(); },
		dispose: () => { copyCtrl.dispose(); downloadCtrl.dispose(); captionCtrl.dispose(); },
	};
}
