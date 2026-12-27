import {
	computeLeaderCurvePath,
	layoutPageMarginAnnotations,
	solveMarginColumn,
	type MarginAnnotationItem,
	type MarginColumnLayout,
	type MarginLayoutOptions,
	type PositionedMarginCard,
} from '../../services/annotations/margin-layout.ts';
import type { ParsedAnnotationLink } from '../../services/annotations/annotation-link-parser.ts';
import {
	resolveAnnotationPreview,
	type ReaderPdfSurface,
} from '../../services/host/reader-margin-adapter.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const PEEK_ID = 'zbf-margin-link-peek';

function resolveLeaderStrokeColor(rawHex: string | undefined): string {
	const clean = String(rawHex || '').trim().toLowerCase();
	if (clean === '#ffd400' || clean === '#ffeb3b') return '#e5a800';
	return clean || '#3b63f6';
}

export type MarginRoutingMode = 'both' | 'force-left' | 'force-right';

export interface ResponsivePageMarginLayout {
	readonly routing: MarginRoutingMode;
	readonly leftRailW: number;
	readonly rightRailW: number;
	readonly layout: { readonly left: MarginColumnLayout; readonly right: MarginColumnLayout };
}

export function computeResponsivePageLayout(opts: {
	readonly pageItems: readonly MarginAnnotationItem[];
	readonly pageHeight: number;
	readonly scale: number;
	readonly avoidRight?: boolean;
	readonly side?: 'left' | 'right' | 'both';
	readonly forceRight?: boolean;
	readonly pageRect: Pick<DOMRect, 'left' | 'right'>;
	readonly viewRect?: Pick<DOMRect, 'left' | 'right'> | null;
}): ResponsivePageMarginLayout {
	const availLeft = opts.viewRect ? Math.max(0, opts.pageRect.left - opts.viewRect.left) : 260;
	const availRight = opts.viewRect ? Math.max(0, opts.viewRect.right - opts.pageRect.right) : 260;
	const leftRailW = Math.max(156, Math.min(236, Math.floor(availLeft - 24)));
	const rightRailW = Math.max(156, Math.min(236, Math.floor(availRight - 24)));

	let routing: MarginRoutingMode = 'both';
	if (opts.avoidRight || opts.side === 'left') routing = 'force-left';
	else if (opts.side === 'right') routing = 'force-right';
	else if (!opts.side) {
		if (opts.forceRight || (availLeft < 148 && availRight >= 170)) routing = 'force-right';
		else if (availRight < 148 && availLeft >= 170) routing = 'force-left';
	}

	const layoutOpts: MarginLayoutOptions = {
		pageHeight: opts.pageHeight,
		zoomScale: opts.scale,
		avoidRightMargin: routing === 'force-left',
	};
	const layout = routing === 'force-right'
		? { left: solveMarginColumn('left', [], layoutOpts), right: solveMarginColumn('right', opts.pageItems, layoutOpts) }
		: layoutPageMarginAnnotations(opts.pageItems, layoutOpts);
	return { routing, leftRailW, rightRailW, layout };
}

export interface LeaderScrollOffsets {
	readonly left: number;
	readonly right: number;
}

export interface ComputedLeaderAnchor {
	readonly visible: boolean;
	readonly cardAnchorY: number;
	readonly visibleTop: number;
	readonly visibleBottom: number;
}

export function resolveScrolledCardAnchor(
	card: PositionedMarginCard,
	pageHeight: number,
	scrollOffsetBySide?: LeaderScrollOffsets,
): ComputedLeaderAnchor {
	const scrollOffset = card.side === 'left'
		? Number(scrollOffsetBySide?.left || 0)
		: Number(scrollOffsetBySide?.right || 0);
	const visibleTop = card.top - scrollOffset;
	const visibleBottom = visibleTop + card.height;
	const cardAnchorY = visibleTop + 22;
	const visible = visibleBottom > 0 && visibleTop < pageHeight && cardAnchorY >= 0 && cardAnchorY <= pageHeight;
	return { visible, cardAnchorY, visibleTop, visibleBottom };
}

export function renderPageLeaderLines(opts: {
	readonly doc: Document;
	readonly svg: SVGSVGElement;
	readonly pageWidth: number;
	readonly pageHeight: number;
	readonly cards: readonly PositionedMarginCard[];
	readonly activeKey: string | null;
	readonly scrollOffsetBySide?: LeaderScrollOffsets;
}): void {
	const { doc, svg, pageWidth, pageHeight, cards, activeKey, scrollOffsetBySide } = opts;
	while (svg.firstChild) svg.removeChild(svg.firstChild);

	const defs = doc.createElementNS(SVG_NS, 'defs');
	svg.appendChild(defs);

	for (const card of cards) {
		const resolved = resolveScrolledCardAnchor(card, pageHeight, scrollOffsetBySide);
		if (!resolved.visible) continue;

		const isLeft = card.side === 'left';
		const anchorX = Math.round((isLeft ? card.item.rect.x1 : card.item.rect.x2) * pageWidth);
		const anchorY = Math.round(card.item.rect.y1 * pageHeight);
		const cardEdgeX = isLeft ? -18 : pageWidth + 18;
		const cardAnchorY = resolved.cardAnchorY;
		const strokeColor = resolveLeaderStrokeColor(card.item.color);
		const curvePath = computeLeaderCurvePath(anchorX, anchorY, cardEdgeX, cardAnchorY, card.side);
		const isActive = Boolean(activeKey && activeKey === card.item.key);

		// Silk linear gradient: softer near text, richer as it flows into the card accent border
		const gradId = `zbf-lg-${card.item.key}-${card.item.pageIndex}`;
		const grad = doc.createElementNS(SVG_NS, 'linearGradient');
		grad.setAttribute('id', gradId);
		grad.setAttribute('gradientUnits', 'userSpaceOnUse');
		grad.setAttribute('x1', String(anchorX));
		grad.setAttribute('y1', String(anchorY));
		grad.setAttribute('x2', String(cardEdgeX));
		grad.setAttribute('y2', String(cardAnchorY));
		const stopStart = doc.createElementNS(SVG_NS, 'stop');
		stopStart.setAttribute('offset', '0%');
		stopStart.setAttribute('stop-color', strokeColor);
		stopStart.setAttribute('stop-opacity', isActive ? '0.92' : '0.42');
		const stopMid = doc.createElementNS(SVG_NS, 'stop');
		stopMid.setAttribute('offset', '45%');
		stopMid.setAttribute('stop-color', strokeColor);
		stopMid.setAttribute('stop-opacity', isActive ? '1' : '0.76');
		const stopEnd = doc.createElementNS(SVG_NS, 'stop');
		stopEnd.setAttribute('offset', '100%');
		stopEnd.setAttribute('stop-color', strokeColor);
		stopEnd.setAttribute('stop-opacity', isActive ? '1' : '0.94');
		grad.append(stopStart, stopMid, stopEnd);
		defs.appendChild(grad);

		const path = doc.createElementNS(SVG_NS, 'path');
		path.setAttribute('class', 'zbf-margin-leader');
		path.setAttribute('d', curvePath);
		path.setAttribute('stroke', `url(#${gradId})`);
		path.setAttribute('data-ann-key', card.item.key);
		if (isActive) path.setAttribute('data-active', 'true');
		svg.appendChild(path);

		// Subtle halo + crisp core dot at text anchor
		const halo = doc.createElementNS(SVG_NS, 'circle');
		halo.setAttribute('class', 'zbf-margin-halo');
		halo.setAttribute('cx', String(anchorX));
		halo.setAttribute('cy', String(anchorY));
		halo.setAttribute('r', isActive ? '6.2' : '4.8');
		halo.setAttribute('fill', strokeColor);
		halo.setAttribute('data-ann-key', card.item.key);
		svg.appendChild(halo);

		const startDot = doc.createElementNS(SVG_NS, 'circle');
		startDot.setAttribute('class', 'zbf-margin-dot');
		startDot.setAttribute('cx', String(anchorX));
		startDot.setAttribute('cy', String(anchorY));
		startDot.setAttribute('r', isActive ? '3.4' : '2.4');
		startDot.setAttribute('fill', strokeColor);
		startDot.setAttribute('data-ann-key', card.item.key);
		svg.appendChild(startDot);

		// Terminal ring seamlessly docked on the card's inward accent border
		const endDot = doc.createElementNS(SVG_NS, 'circle');
		endDot.setAttribute('class', 'zbf-margin-dot-end');
		endDot.setAttribute('cx', String(cardEdgeX));
		endDot.setAttribute('cy', String(cardAnchorY));
		endDot.setAttribute('r', isActive ? '3.4' : '2.5');
		endDot.setAttribute('stroke', strokeColor);
		endDot.setAttribute('data-ann-key', card.item.key);
		svg.appendChild(endDot);
	}
}

export function highlightLeaderForKey(layer: HTMLElement, key: string | null): void {
	layer.querySelectorAll('.zbf-margin-card, .zbf-margin-leader, .zbf-margin-halo, .zbf-margin-dot, .zbf-margin-dot-end').forEach((el) => {
		if (key && el.getAttribute('data-ann-key') === key) el.setAttribute('data-active', 'true');
		else el.removeAttribute('data-active');
	});
}

export function showLinkPeekPopover(
	doc: Document,
	link: ParsedAnnotationLink,
	clientX: number,
	clientY: number,
): void {
	hideLinkPeekPopover(doc);
	const info = resolveAnnotationPreview(link);
	const pop = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	pop.id = PEEK_ID;
	pop.className = 'zbf-link-peek';

	const title = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	title.className = 'zbf-link-peek-title';
	title.textContent = [info.itemTitle, info.pageLabel ? `P.${info.pageLabel}` : ''].filter(Boolean).join(' · ');
	pop.appendChild(title);

	if (info.text) {
		const quote = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		quote.className = 'zbf-link-peek-quote';
		quote.style.borderInlineStartColor = info.color || '#3b63f6';
		quote.textContent = info.text.length > 140 ? `${info.text.slice(0, 140)}…` : info.text;
		pop.appendChild(quote);
	}
	if (info.comment) {
		const body = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		body.textContent = info.comment.length > 180 ? `${info.comment.slice(0, 180)}…` : info.comment;
		pop.appendChild(body);
	} else if (!info.found) {
		const miss = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		miss.textContent = link.uri;
		pop.appendChild(miss);
	}

	const winW = doc.defaultView?.innerWidth || 1000;
	const winH = doc.defaultView?.innerHeight || 720;
	pop.style.left = `${Math.max(10, Math.min(clientX + 14, winW - 316))}px`;
	pop.style.top = `${Math.max(10, Math.min(clientY + 14, winH - 180))}px`;
	(doc.body || doc.documentElement)?.appendChild(pop);
}

export function hideLinkPeekPopover(doc: Document | null | undefined): void {
	doc?.getElementById?.(PEEK_ID)?.remove?.();
}

export function renderCommentSegmentsWithLinks(opts: {
	readonly doc: Document;
	readonly container: HTMLElement;
	readonly segments: readonly import('../../services/annotations/annotation-link-parser.ts').CommentSegment[];
	readonly surface: ReaderPdfSurface;
	readonly onNavigate: (link: ParsedAnnotationLink) => void;
}): void {
	const { doc, container, segments, onNavigate } = opts;
	for (const seg of segments) {
		if (seg.kind === 'text') {
			container.appendChild(doc.createTextNode(seg.text));
			continue;
		}
		const pill = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		pill.type = 'button';
		pill.className = 'zbf-mc-link-pill';
		pill.setAttribute('data-rel', seg.link.relation);
		const icon = seg.link.relation === 'supports'
			? '✓'
			: seg.link.relation === 'contradicts'
				? '⚡'
				: seg.link.relation === 'explains'
					? 'ℹ'
					: '🔗';
		pill.textContent = `${icon} ${seg.link.label}`;
		pill.addEventListener('mouseenter', (ev) => {
			const me = ev as MouseEvent;
			showLinkPeekPopover(doc, seg.link, me.clientX, me.clientY);
		});
		pill.addEventListener('mouseleave', () => hideLinkPeekPopover(doc));
		pill.addEventListener('click', (ev) => {
			ev.stopPropagation();
			hideLinkPeekPopover(doc);
			onNavigate(seg.link);
		});
		container.appendChild(pill);
	}
}
