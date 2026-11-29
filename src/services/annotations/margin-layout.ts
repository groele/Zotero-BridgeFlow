export type MarginSide = 'left' | 'right';

export interface NormalizedRect {
	/** Left edge in [0, 1] relative to PDF page width */
	readonly x1: number;
	/** Top edge in [0, 1] relative to PDF page height */
	readonly y1: number;
	/** Right edge in [0, 1] relative to PDF page width */
	readonly x2: number;
	/** Bottom edge in [0, 1] relative to PDF page height */
	readonly y2: number;
}

export interface MarginAnnotationItem {
	readonly id: number;
	readonly key: string;
	readonly pageIndex: number;
	readonly pageLabel: string;
	readonly type: string;
	readonly color: string;
	readonly colorLabel: string;
	readonly text: string;
	readonly comment: string;
	readonly tags: readonly string[];
	readonly rect: NormalizedRect;
	readonly estimatedHeight?: number;
}

export interface PositionedMarginCard {
	readonly item: MarginAnnotationItem;
	readonly side: MarginSide;
	readonly anchorY: number;
	readonly top: number;
	readonly height: number;
}

export interface MarginColumnLayout {
	readonly side: MarginSide;
	readonly cards: readonly PositionedMarginCard[];
	readonly contentHeight: number;
	readonly overflowScroll: boolean;
}

export interface MarginLayoutOptions {
	readonly pageHeight: number;
	readonly gap?: number;
	readonly paddingTop?: number;
	readonly paddingBottom?: number;
	readonly defaultCardHeight?: number;
	/** When true (e.g. widened *.margin.pdf with right handwritten area), route cards to left margin to avoid covering ink. */
	readonly avoidRightMargin?: boolean;
	/** When zoom < 0.8, cards collapse to single-line compact height. */
	readonly zoomScale?: number;
}

export interface LeaderPoint {
	readonly x: number;
	readonly y: number;
}

export function assignMarginSide(rect: NormalizedRect, avoidRightMargin = false): MarginSide {
	if (avoidRightMargin) return 'left';
	const centerX = (rect.x1 + rect.x2) / 2;
	return centerX < 0.5 ? 'left' : 'right';
}

export function estimateMarginCardHeight(
	item: MarginAnnotationItem,
	zoomScale = 1,
	defaultHeight = 96,
): number {
	if (zoomScale > 0 && zoomScale < 0.8) return 44;
	if (typeof item.estimatedHeight === 'number' && item.estimatedHeight > 28) {
		return Math.round(item.estimatedHeight);
	}
	const commentLen = item.comment.trim().length;
	const quoteLen = item.text.trim().length;
	const commentLines = Math.min(4, Math.max(1, Math.ceil(commentLen / 24)));
	const quoteExtra = quoteLen > 0 ? 28 : 0;
	const tagExtra = item.tags.length > 0 ? 22 : 0;
	return Math.max(defaultHeight, 44 + commentLines * 19 + quoteExtra + tagExtra);
}

export function solveMarginColumn(
	side: MarginSide,
	items: readonly MarginAnnotationItem[],
	opts: MarginLayoutOptions,
): MarginColumnLayout {
	const pageHeight = Math.max(200, Number(opts.pageHeight) || 800);
	const gap = Math.max(4, Number(opts.gap ?? 10));
	const padTop = Math.max(0, Number(opts.paddingTop ?? 12));
	const padBottom = Math.max(0, Number(opts.paddingBottom ?? 12));
	const zoomScale = typeof opts.zoomScale === 'number' && opts.zoomScale > 0 ? opts.zoomScale : 1;
	const defaultH = Math.max(44, Number(opts.defaultCardHeight ?? 92));

	const sorted = [...items]
		.map((item) => {
			const clampedY = Math.min(1, Math.max(0, item.rect.y1));
			const anchorY = Math.round(clampedY * pageHeight);
			const height = estimateMarginCardHeight(item, zoomScale, defaultH);
			return { item, anchorY, height };
		})
		.sort((a, b) => (a.anchorY - b.anchorY) || (a.item.id - b.item.id));

	if (!sorted.length) {
		return { side, cards: [], contentHeight: 0, overflowScroll: false };
	}

	const tops: number[] = [];
	let cursor = padTop;
	for (let i = 0; i < sorted.length; i++) {
		// Gentle +4px offset below anchor creates a natural ~26px vertical drop into cardAnchorY
		// so Plan A's S-curve always exhibits graceful curvature instead of flattening into a rigid horizontal bar.
		const desired = Math.max(padTop, sorted[i].anchorY + 4);
		const placed = Math.max(cursor, desired);
		tops.push(placed);
		cursor = placed + sorted[i].height + gap;
	}

	const totalBottom = tops[tops.length - 1] + sorted[sorted.length - 1].height + padBottom;
	let overflowScroll = false;

	if (totalBottom > pageHeight) {
		// Try pulling upward to fit within pageHeight without colliding
		const overflow = totalBottom - pageHeight;
		const minNeeded = sorted.reduce((acc, s) => acc + s.height, 0) + gap * (sorted.length - 1) + padTop + padBottom;
		if (minNeeded <= pageHeight) {
			let bottomLimit = pageHeight - padBottom;
			for (let i = sorted.length - 1; i >= 0; i--) {
				const maxTop = bottomLimit - sorted[i].height;
				if (tops[i] > maxTop) tops[i] = maxTop;
				bottomLimit = tops[i] - gap;
			}
		} else {
			overflowScroll = overflow > 0;
			let compactCursor = padTop;
			for (let i = 0; i < sorted.length; i++) {
				tops[i] = compactCursor;
				compactCursor += sorted[i].height + gap;
			}
		}
	}

	const cards: PositionedMarginCard[] = sorted.map((entry, idx) => ({
		item: entry.item,
		side,
		anchorY: entry.anchorY,
		top: Math.round(tops[idx]),
		height: entry.height,
	}));
	const last = cards[cards.length - 1];
	const contentHeight = last ? last.top + last.height + padBottom : 0;
	return { side, cards, contentHeight, overflowScroll };
}

export function layoutPageMarginAnnotations(
	items: readonly MarginAnnotationItem[],
	opts: MarginLayoutOptions,
): { readonly left: MarginColumnLayout; readonly right: MarginColumnLayout } {
	const leftItems: MarginAnnotationItem[] = [];
	const rightItems: MarginAnnotationItem[] = [];
	for (const item of items) {
		if (assignMarginSide(item.rect, Boolean(opts.avoidRightMargin)) === 'left') {
			leftItems.push(item);
		} else {
			rightItems.push(item);
		}
	}
	return {
		left: solveMarginColumn('left', leftItems, opts),
		right: solveMarginColumn('right', rightItems, opts),
	};
}

export function computeLeaderPolyline(
	anchorX: number,
	anchorY: number,
	cardEdgeX: number,
	cardAnchorY: number,
	side: MarginSide,
): readonly LeaderPoint[] {
	const elbowX = side === 'left'
		? cardEdgeX + (anchorX - cardEdgeX) * 0.45
		: cardEdgeX - (cardEdgeX - anchorX) * 0.45;
	return [
		{ x: Math.round(anchorX), y: Math.round(anchorY) },
		{ x: Math.round(elbowX), y: Math.round(anchorY) },
		{ x: Math.round(elbowX), y: Math.round(cardAnchorY) },
		{ x: Math.round(cardEdgeX), y: Math.round(cardAnchorY) },
	];
}

export function leaderPointsToSvgPath(points: readonly LeaderPoint[]): string {
	if (!points.length) return '';
	return points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/**
 * Plan A — Pure Tension S-Curve (Apple / Figma style):
 * Perfectly crisp & straight when horizontally aligned, and unfolds into a smooth
 * horizontal-tangent cubic Bezier S-curve whenever there is vertical offset.
 */
export function computeLeaderCurvePath(
	anchorX: number,
	anchorY: number,
	cardEdgeX: number,
	cardAnchorY: number,
	side: MarginSide,
): string {
	const x1 = Math.round(anchorX * 10) / 10;
	const y1 = Math.round(anchorY * 10) / 10;
	const x2 = Math.round(cardEdgeX * 10) / 10;
	const y2 = Math.round(cardAnchorY * 10) / 10;
	const dx = Math.abs(x2 - x1);
	const dir = side === 'left' ? -1 : 1;

	const c1x = Math.round((x1 + dir * dx * 0.52) * 10) / 10;
	const c2x = Math.round((x2 - dir * dx * 0.48) * 10) / 10;
	return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
}
