import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

export type FigureZoomMode = 'fit' | 'actual';

export interface FigureDetailStageOptions {
	readonly doc: Document;
	readonly stageView: HTMLElement;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onZoomChange: (mode: FigureZoomMode) => void;
}

export interface FigureDetailStageController {
	readonly getZoom: () => FigureZoomMode;
	readonly setZoom: (mode: FigureZoomMode) => void;
	readonly toggleZoom: () => void;
	readonly showItem: (item: VisualFigureItem, previewUrl?: string, forceReload?: boolean) => void;
	readonly dispose: () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function buildFallbackImageIcon(doc: Document, size = 26): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const rect = doc.createElementNS(SVG_NS, 'rect');
	rect.setAttribute('x', '3'); rect.setAttribute('y', '4');
	rect.setAttribute('width', '18'); rect.setAttribute('height', '16'); rect.setAttribute('rx', '2.5');
	rect.setAttribute('stroke', 'currentColor'); rect.setAttribute('stroke-width', '1.6');
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', 'M5 16.5L9.5 12L13 15L16.2 11.5L19 15');
	path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.6');
	path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
	svg.append(rect, path);
	return svg;
}

export function createFigureDetailStage(opts: FigureDetailStageOptions): FigureDetailStageController {
	const { doc, stageView } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const win = doc.defaultView as (Window & typeof globalThis) | null;
	const AbortCtor = win?.AbortController ?? globalThis.AbortController;

	let disposed = false;
	let zoomMode: FigureZoomMode = 'fit';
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
		const imgW = Number(activeImg?.naturalWidth || activeImg?.clientWidth || 0);
		const imgH = Number(activeImg?.naturalHeight || activeImg?.clientHeight || 0);
		if (viewW <= 0 || viewH <= 0 || imgW <= 0 || imgH <= 0) return { x, y };
		const maxX = Math.max(80, Math.ceil((imgW + viewW) * 0.5) - 48);
		const maxY = Math.max(80, Math.ceil((imgH + viewH) * 0.5) - 48);
		return {
			x: Math.max(-maxX, Math.min(maxX, x)),
			y: Math.max(-maxY, Math.min(maxY, y)),
		};
	};

	const applyPan = (x: number, y: number) => {
		panX = Math.round(x);
		panY = Math.round(y);
		stageView.setAttribute('data-pan-x', String(panX));
		stageView.setAttribute('data-pan-y', String(panY));
		if (activeImg?.style) {
			activeImg.style.transform = zoomMode === 'actual' && (panX !== 0 || panY !== 0)
				? `translate(${panX}px, ${panY}px)`
				: '';
		}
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
		if (disposed || zoomMode !== 'actual' || !activeImg) return;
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

	stageView.addEventListener('pointerdown', onPointerDown);
	doc.addEventListener?.('pointermove', onPointerMove);
	doc.addEventListener?.('pointerup', onPointerEnd);
	doc.addEventListener?.('pointercancel', onPointerEnd);

	const setZoom = (mode: FigureZoomMode) => {
		stopDrag();
		suppressClick = false;
		zoomMode = mode;
		stageView.setAttribute('data-zoom', mode);
		applyPan(0, 0);
		opts.onZoomChange(mode);
	};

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
	};

	const mountImageNode = (item: VisualFigureItem, url: string, source: 'preview' | 'hd') => {
		if (activeImg && activeImg.parentElement === stageView) {
			if (activeImg.src !== url) activeImg.src = url;
			activeImg.alt = toPlainTitleText(item.figure || item.title);
			activeImg.setAttribute('data-source', source);
			return;
		}
		const img = el(doc, 'img');
		img.alt = toPlainTitleText(item.figure || item.title);
		img.draggable = false;
		img.setAttribute('data-source', source);
		img.addEventListener('dragstart', (ev) => { ev.preventDefault?.(); });
		img.addEventListener('click', () => {
			if (suppressClick) { suppressClick = false; return; }
			toggleZoom();
		});
		img.addEventListener('error', () => {
			if (!disposed && currentItem?.id === item.id) renderFallback(item);
		});
		img.src = url;
		activeImg = img;
		stageView.replaceChildren(img);
		applyPan(panX, panY);
	};

	const showItem = (item: VisualFigureItem, previewUrl?: string, forceReload = false) => {
		if (disposed) return;
		const token = ++loadToken;
		currentItem = item;
		imageAbort.abort();
		imageAbort = new AbortCtor();
		revokeOwned();
		activeImg = null;
		setZoom('fit');

		const hasPreview = Boolean(!forceReload && previewUrl);
		if (hasPreview && previewUrl) {
			mountImageNode(item, previewUrl, 'preview');
		} else {
			stageView.replaceChildren(el(doc, 'div', 'zbf-fl-fallback-note', t('加载中…', 'Loading…')));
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
		showItem,
		dispose: () => {
			if (disposed) return;
			disposed = true;
			loadToken++;
			stopDrag();
			imageAbort.abort();
			revokeOwned();
			stageView.removeEventListener('pointerdown', onPointerDown);
			doc.removeEventListener?.('pointermove', onPointerMove);
			doc.removeEventListener?.('pointerup', onPointerEnd);
			doc.removeEventListener?.('pointercancel', onPointerEnd);
			activeImg = null;
		},
	};
}
