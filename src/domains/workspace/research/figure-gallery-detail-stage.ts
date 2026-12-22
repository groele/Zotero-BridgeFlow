import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { buildFallbackImageIcon } from './figure-gallery-icons.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

export { buildFallbackImageIcon };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export type FigureZoomMode = 'fit' | 'actual';
export type StageBackdropTone = 'neutral' | 'white' | 'dark';
export type StageLoadState = 'loading' | 'preview' | 'hd' | 'fallback';

export interface FigureDetailStageOptions {
	readonly doc: Document;
	readonly stageView: HTMLElement;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onZoomChange: (mode: FigureZoomMode) => void;
	readonly onScaleChange?: (scale: number, mode: FigureZoomMode) => void;
	readonly onTransformChange?: () => void;
	readonly onImageDimensions?: (width: number, height: number) => void;
	readonly onLoadStateChange?: (state: StageLoadState) => void;
}

export interface FigureDetailStageController {
	readonly getZoom: () => FigureZoomMode;
	readonly setZoom: (mode: FigureZoomMode) => void;
	readonly toggleZoom: () => void;
	readonly getScale: () => number;
	readonly getPan: () => { readonly x: number; readonly y: number };
	readonly zoomBy: (delta: number) => void;
	readonly setScale: (scale: number) => void;
	readonly getRotation: () => number;
	readonly rotateCW: () => void;
	readonly getCurrentImageUrl: () => string | null;
	readonly getImageElement: () => HTMLImageElement | null;
	readonly showItem: (item: VisualFigureItem, previewUrl?: string, forceReload?: boolean) => void;
	readonly dispose: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;

function clampScale(value: number): number {
	if (!Number.isFinite(value)) return 1;
	return Math.round(Math.max(MIN_SCALE, Math.min(MAX_SCALE, value)) * 100) / 100;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function createFigureDetailStage(opts: FigureDetailStageOptions): FigureDetailStageController {
	const { doc, stageView } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const win = doc.defaultView as (Window & typeof globalThis) | null;
	const AbortCtor = win?.AbortController ?? globalThis.AbortController;

	let disposed = false;
	let zoomMode: FigureZoomMode = 'fit';
	let scale = 1;
	let rotation = 0;
	let currentItem: VisualFigureItem | null = null;
	let activeImg: HTMLImageElement | null = null;
	let loadToken = 0;
	let imageAbort = new AbortCtor();
	const itemRevokers: Array<() => void> = [];

	let panX = 0;
	let panY = 0;
	let dragging = false;
	let moved = false;
	let suppressClick = false;
	let activePointerId: number | null = null;
	let startX = 0;
	let startY = 0;
	let originPanX = 0;
	let originPanY = 0;

	const revokeOwned = () => {
		for (const fn of itemRevokers) { try { fn(); } catch { /* ignore */ } }
		itemRevokers.length = 0;
	};

	const clampPan = (x: number, y: number): { x: number; y: number } => {
		const viewW = Number(stageView.clientWidth || 0);
		const viewH = Number(stageView.clientHeight || 0);
		const imgW = Number(activeImg?.naturalWidth || activeImg?.clientWidth || 0) * scale;
		const imgH = Number(activeImg?.naturalHeight || activeImg?.clientHeight || 0) * scale;
		if (viewW <= 0 || viewH <= 0 || imgW <= 0 || imgH <= 0) return { x, y };
		const maxX = Math.max(80, Math.ceil((imgW + viewW) * 0.5) - 48);
		const maxY = Math.max(80, Math.ceil((imgH + viewH) * 0.5) - 48);
		return { x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) };
	};

	const applyPan = (x: number, y: number) => {
		panX = Math.round(x);
		panY = Math.round(y);
		stageView.setAttribute('data-pan-x', String(panX));
		stageView.setAttribute('data-pan-y', String(panY));
		stageView.setAttribute('data-rotation', String(rotation));
		if (!activeImg?.style) return;
		const rot = rotation !== 0 ? `rotate(${rotation}deg)` : '';
		if (zoomMode !== 'actual') {
			activeImg.style.transform = rot;
		} else if (scale !== 1) {
			activeImg.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})${rot ? ` ${rot}` : ''}`;
		} else if (panX !== 0 || panY !== 0 || rot) {
			activeImg.style.transform = `translate(${panX}px, ${panY}px)${rot ? ` ${rot}` : ''}`;
		} else {
			activeImg.style.transform = '';
		}
		opts.onTransformChange?.();
	};

	const stopDrag = () => {
		if (!dragging) return;
		dragging = false;
		if (moved) suppressClick = true;
		stageView.removeAttribute('data-panning');
		if (activePointerId !== null) {
			try { (stageView as HTMLElement & { releasePointerCapture?(id: number): void }).releasePointerCapture?.(activePointerId); } catch { /* ignore */ }
			activePointerId = null;
		}
	};

	const onPointerDown = (ev: Event) => {
		const pe = ev as PointerEvent;
		if (disposed || zoomMode !== 'actual' || !activeImg || stageView.getAttribute('data-cropping') === 'true') return;
		if (pe.button !== undefined && pe.button !== 0) return;
		dragging = true;
		moved = false;
		suppressClick = false;
		startX = Number(pe.clientX || 0);
		startY = Number(pe.clientY || 0);
		originPanX = panX;
		originPanY = panY;
		stageView.setAttribute('data-panning', 'true');
		if (typeof pe.pointerId === 'number') {
			activePointerId = pe.pointerId;
			try { (stageView as HTMLElement & { setPointerCapture?(id: number): void }).setPointerCapture?.(pe.pointerId); } catch { /* ignore */ }
		}
		pe.preventDefault?.();
	};

	const onPointerMove = (ev: Event) => {
		if (disposed || !dragging) return;
		const pe = ev as PointerEvent;
		const dx = Number(pe.clientX || 0) - startX;
		const dy = Number(pe.clientY || 0) - startY;
		if (!moved && Math.hypot(dx, dy) > 4) moved = true;
		if (!moved) return;
		const next = clampPan(originPanX + dx, originPanY + dy);
		applyPan(next.x, next.y);
	};

	const onPointerEnd = () => { stopDrag(); };

	const setZoom = (mode: FigureZoomMode) => {
		stopDrag();
		suppressClick = false;
		zoomMode = mode;
		scale = 1;
		if (mode === 'fit') rotation = 0;
		stageView.setAttribute('data-zoom', mode);
		stageView.setAttribute('data-scale', '1');
		applyPan(0, 0);
		opts.onZoomChange(mode);
		opts.onScaleChange?.(scale, zoomMode);
	};

	const rotateCW = () => { if (!disposed) { rotation = (rotation + 90) % 360; applyPan(panX, panY); } };

	const setScale = (nextScale: number) => {
		stopDrag();
		suppressClick = false;
		const prevMode = zoomMode;
		scale = clampScale(nextScale);
		zoomMode = 'actual';
		stageView.setAttribute('data-zoom', 'actual');
		stageView.setAttribute('data-scale', String(scale));
		const nextPan = prevMode === 'actual' ? clampPan(panX, panY) : { x: 0, y: 0 };
		applyPan(nextPan.x, nextPan.y);
		if (prevMode !== zoomMode) opts.onZoomChange(zoomMode);
		opts.onScaleChange?.(scale, zoomMode);
	};

	const zoomBy = (delta: number) => {
		if (!Number.isFinite(delta) || delta === 0) return;
		const base = zoomMode === 'fit' ? 1 : scale;
		setScale(base + delta);
	};

	const onWheel = (ev: Event) => {
		if (disposed) return;
		const we = ev as WheelEvent;
		if (!we.ctrlKey && !we.metaKey) return;
		we.preventDefault?.();
		const dy = Number(we.deltaY || 0);
		if (dy !== 0) zoomBy(dy < 0 ? 0.25 : -0.25);
	};

	stageView.addEventListener('pointerdown', onPointerDown);
	stageView.addEventListener('wheel', onWheel, { passive: false });
	doc.addEventListener?.('pointermove', onPointerMove);
	doc.addEventListener?.('pointerup', onPointerEnd);
	doc.addEventListener?.('pointercancel', onPointerEnd);

	const toggleZoom = () => { setZoom(zoomMode === 'actual' ? 'fit' : 'actual'); };

	const renderFallback = (item: VisualFigureItem) => {
		activeImg = null;
		stageView.replaceChildren();
		const box = el(doc, 'div', 'zbf-fl-media');
		box.setAttribute('data-state', 'fallback');
		box.append(
			buildFallbackImageIcon(doc, 36) as unknown as Node,
			el(doc, 'div', 'zbf-fl-fallback-label', item.figure || t('预览不可用', 'Preview unavailable')),
		);
		const retryBtn = el(doc, 'button', 'zbf-fl-btn', t('重试预览', 'Retry preview'));
		retryBtn.type = 'button';
		retryBtn.addEventListener('click', () => {
			if (currentItem) showItem(currentItem, undefined, true);
		});
		box.appendChild(retryBtn);
		stageView.appendChild(box);
		opts.onLoadStateChange?.('fallback');
	};

	const notifyDimensions = (img: HTMLImageElement) => {
		if (disposed || img !== activeImg) return;
		const w = Number(img.naturalWidth || 0);
		const h = Number(img.naturalHeight || 0);
		if (w > 0 && h > 0) opts.onImageDimensions?.(w, h);
		opts.onTransformChange?.();
	};

	const mountImageNode = (item: VisualFigureItem, url: string, source: 'preview' | 'hd') => {
		if (activeImg && activeImg.parentElement === stageView) {
			if (activeImg.src !== url) activeImg.src = url;
			activeImg.alt = toPlainTitleText(item.figure || item.title);
			activeImg.setAttribute('data-source', source);
			opts.onLoadStateChange?.(source);
			if (activeImg.complete) notifyDimensions(activeImg);
			return;
		}
		const img = el(doc, 'img');
		img.alt = toPlainTitleText(item.figure || item.title);
		img.draggable = false;
		img.setAttribute('data-source', source);
		img.addEventListener('dragstart', (ev) => { ev.preventDefault?.(); });
		img.addEventListener('click', () => {
			if (stageView.getAttribute('data-cropping') === 'true') return;
			if (suppressClick) { suppressClick = false; return; }
			toggleZoom();
		});
		img.addEventListener('load', () => { notifyDimensions(img); });
		img.addEventListener('error', () => {
			if (!disposed && currentItem?.id === item.id) renderFallback(item);
		});
		img.src = url;
		activeImg = img;
		stageView.replaceChildren(img);
		applyPan(panX, panY);
		opts.onLoadStateChange?.(source);
		if (img.complete) notifyDimensions(img);
	};

	const showItem = (item: VisualFigureItem, previewUrl?: string, forceReload = false) => {
		if (disposed) return;
		const token = ++loadToken;
		currentItem = item;
		imageAbort.abort();
		imageAbort = new AbortCtor();
		revokeOwned();
		activeImg = null;
		rotation = 0;
		setZoom('fit');

		const hasPreview = Boolean(!forceReload && previewUrl);
		if (hasPreview && previewUrl) {
			mountImageNode(item, previewUrl, 'preview');
		} else {
			stageView.replaceChildren(el(doc, 'div', 'zbf-fl-fallback-note', t('加载中…', 'Loading…')));
			opts.onLoadStateChange?.('loading');
		}

		const signal = imageAbort.signal;
		void opts.loadImage(item, signal).then((loaded) => {
			if (disposed || signal.aborted || token !== loadToken) {
				loaded?.revoke?.();
				return;
			}
			if (loaded?.url) {
				if (loaded.revoke) itemRevokers.push(loaded.revoke);
				mountImageNode(item, loaded.url, 'hd');
			} else if (!hasPreview) {
				renderFallback(item);
			}
		}).catch(() => {
			if (!disposed && !signal.aborted && token === loadToken && !hasPreview) {
				renderFallback(item);
			}
		});
	};

	setZoom('fit');
	return {
		getZoom: () => zoomMode,
		setZoom,
		toggleZoom,
		getScale: () => scale,
		getPan: () => ({ x: panX, y: panY }),
		zoomBy,
		setScale,
		getRotation: () => rotation,
		rotateCW,
		getCurrentImageUrl: () => activeImg?.src || null,
		getImageElement: () => activeImg,
		showItem,
		dispose: () => {
			if (disposed) return;
			disposed = true;
			loadToken++;
			stopDrag();
			imageAbort.abort();
			revokeOwned();
			stageView.removeEventListener('pointerdown', onPointerDown);
			stageView.removeEventListener('wheel', onWheel);
			doc.removeEventListener?.('pointermove', onPointerMove);
			doc.removeEventListener?.('pointerup', onPointerEnd);
			doc.removeEventListener?.('pointercancel', onPointerEnd);
			activeImg = null;
		},
	};
}
