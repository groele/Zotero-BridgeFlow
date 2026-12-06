import { isChineseLocale } from '../../../kernel/locale.ts';
import type { MinimapTick } from '../../../services/annotations/minimap-model.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const MINIMAP_TIP_ID = 'zbf-reader-minimap-tooltip';

export interface ViewportThumbMetrics {
	readonly topPct: number;
	readonly heightPct: number;
}

export function computeViewportThumb(
	scrollTop: number,
	scrollHeight: number,
	clientHeight: number,
): ViewportThumbMetrics | null {
	if (!(scrollHeight > 0) || !(clientHeight > 0) || scrollHeight <= clientHeight + 2) return null;
	const clampedTop = Math.max(0, Math.min(scrollHeight - clientHeight, scrollTop));
	const rawHeight = (clientHeight / scrollHeight) * 100;
	const heightPct = Math.max(4, Math.min(100, rawHeight));
	const maxTop = Math.max(0, 100 - heightPct);
	const ratio = clampedTop / Math.max(1, scrollHeight - clientHeight);
	return { topPct: ratio * maxTop, heightPct };
}

export function computePageIndexFromRailClick(
	clickClientY: number,
	railTop: number,
	railHeight: number,
	totalPages: number,
): number {
	if (!(totalPages > 1) || !(railHeight > 0)) return 0;
	const ratio = Math.max(0, Math.min(1, (clickClientY - railTop) / railHeight));
	return Math.max(0, Math.min(totalPages - 1, Math.floor(ratio * totalPages)));
}

export function findNextTickByColor(
	ticks: readonly MinimapTick[],
	currentKey: string,
	color: string,
	step = 1,
): MinimapTick | null {
	const same = ticks.filter((t) => t.color.toLowerCase() === color.toLowerCase());
	if (same.length < 2) return null;
	const curIdx = same.findIndex((t) => t.annotationKey === currentKey);
	if (curIdx < 0) return same[0];
	return same[(curIdx + step + same.length) % same.length];
}

export function computeColorRank(
	ticks: readonly MinimapTick[],
	tick: MinimapTick,
): { readonly index: number; readonly total: number } {
	let total = 0;
	let index = 0;
	const color = tick.color.toLowerCase();
	for (const t of ticks) {
		if (t.color.toLowerCase() !== color) continue;
		total++;
		if (t.annotationKey === tick.annotationKey) index = total;
	}
	return { index: Math.max(1, index), total: Math.max(1, total) };
}

export function bindMinimapViewportThumb(opts: {
	readonly doc: Document;
	readonly rail: HTMLElement;
	readonly viewerContainer: HTMLElement | null;
}): { readonly sync: () => void; readonly dispose: () => void } {
	const { doc, rail, viewerContainer } = opts;
	let thumb = rail.querySelector?.('.zbf-minimap-viewport') as HTMLElement | null;
	if (!thumb) {
		thumb = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		thumb.className = 'zbf-minimap-viewport';
		thumb.hidden = true;
		rail.appendChild(thumb);
	}
	let raf = 0;
	const sync = () => {
		if (!thumb?.isConnected || !viewerContainer) return;
		const metrics = computeViewportThumb(
			viewerContainer.scrollTop,
			viewerContainer.scrollHeight,
			viewerContainer.clientHeight,
		);
		if (!metrics) {
			thumb.hidden = true;
			return;
		}
		thumb.hidden = false;
		thumb.style.top = `${metrics.topPct.toFixed(2)}%`;
		thumb.style.height = `${metrics.heightPct.toFixed(2)}%`;
	};
	const onScroll = () => {
		if (raf) return;
		const win = doc.defaultView;
		if (win && typeof win.requestAnimationFrame === 'function') {
			raf = win.requestAnimationFrame(() => { raf = 0; sync(); });
		} else {
			sync();
		}
	};
	viewerContainer?.addEventListener?.('scroll', onScroll, { passive: true });
	sync();
	return {
		sync,
		dispose: () => {
			if (raf && doc.defaultView?.cancelAnimationFrame) doc.defaultView.cancelAnimationFrame(raf);
			raf = 0;
			viewerContainer?.removeEventListener?.('scroll', onScroll);
		},
	};
}

export function renderMinimapTooltip(opts: {
	readonly doc: Document;
	readonly existing: HTMLElement | null;
	readonly anchor: HTMLElement;
	readonly tick: MinimapTick;
	readonly allTicks: readonly MinimapTick[];
}): HTMLElement | null {
	const { doc, anchor, tick, allTicks } = opts;
	if (!doc?.body) return opts.existing;
	let tip = opts.existing;
	if (!tip || !doc.body.contains(tip)) {
		doc.getElementById(MINIMAP_TIP_ID)?.remove?.();
		tip = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		tip.id = MINIMAP_TIP_ID;
		tip.className = 'zbf-minimap-tooltip';
		doc.body.appendChild(tip);
	}
	while (tip.firstChild) tip.removeChild(tip.firstChild);

	const head = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	head.className = 'zbf-minimap-tip-head';
	const dot = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
	dot.className = 'zbf-minimap-tip-dot';
	dot.style.backgroundColor = tick.color;
	head.appendChild(dot);

	const zh = isChineseLocale(doc);
	const label = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
	label.textContent = tick.colorLabel || (zh ? '批注' : 'Annotation');
	head.appendChild(label);

	const rank = computeColorRank(allTicks, tick);
	const page = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
	page.className = 'zbf-minimap-tip-page';
	page.textContent = rank.total > 1 ? `${rank.index}/${rank.total} · P.${tick.pageLabel}` : `P.${tick.pageLabel}`;
	head.appendChild(page);
	tip.appendChild(head);

	if (tick.preview) {
		const body = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		body.className = 'zbf-minimap-tip-body';
		body.textContent = tick.preview;
		tip.appendChild(body);
	}

	tip.hidden = false;
	const rect = anchor.getBoundingClientRect();
	const viewH = doc.defaultView?.innerHeight || 720;
	tip.style.top = `${Math.max(12, Math.min(viewH - 76, Math.round(rect.top - 12)))}px`;
	tip.style.right = '30px';
	return tip;
}
