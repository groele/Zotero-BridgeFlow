import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { normalizeHexColor, parseColorSemantics, resolveColorLabel } from '../../services/annotation-utils.ts';
import type { MarginAnnotationItem, PositionedMarginCard } from '../../services/annotations/margin-layout.ts';
import { getAnnotationLinkIndex } from '../../services/annotations/annotation-link-index.ts';
import {
	extractAnnotationNormalizedRect, getLiveReaderAnnotationKeys, getReaderPageBox,
	getReaderPdfSurface, hasReaderPdfEventBus, subscribeReaderPdfLifecycle, type ReaderPdfSurface,
} from '../../services/host/reader-margin-adapter.ts';
import { ensureMarginStyles, removeMarginStyles } from './margin-styles.ts';
import {
	computeResponsivePageLayout, hideLinkPeekPopover, renderPageLeaderLines, type MarginRoutingMode,
} from './margin-peek-and-leaders.ts';
import { collectThreeTierLinkCandidates, SLASH_PICKER_ID, type MarginLinkCandidate } from './margin-link-picker.ts';
import { canCaptureEvidence } from './evidence-actions.ts';
import { buildMarginCardElement } from './margin-card-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

export interface MarginSessionHooks {
	readonly onPinAnnotation?: (item: MarginAnnotationItem) => Promise<boolean> | boolean;
	readonly onCopyAnnotationLink?: (uri: string, label: string) => void;
	readonly onCopyQuoteCitation?: (item: MarginAnnotationItem, markdownMode: boolean) => Promise<boolean> | boolean;
	readonly onRendered?: (items: readonly MarginAnnotationItem[], totalPages: number) => void;
}

export class ReaderMarginSession {
	private readonly kernel: PluginKernel;
	private readonly reader: any;
	private readonly hooks: MarginSessionHooks;
	private visible = true;
	private disposed = false;
	private renderTimer: ReturnType<typeof setTimeout> | null = null;
	private settleTimer: ReturnType<typeof setTimeout> | null = null;
	private editingKey: string | null = null;
	private forceShowKeys = new Set<string>();
	private mountedDoc: Document | null = null;
	private scrollTarget: HTMLElement | null = null;
	private scrollListener: (() => void) | null = null;
	private disposeLifecycle: (() => void) | null = null;
	private mutationObs: MutationObserver | null = null;
	private cachedColorRaw = '';
	private cachedSemantics: Readonly<Record<string, string>> = parseColorSemantics('');

	constructor(kernel: PluginKernel, reader: any, hooks: MarginSessionHooks = {}) {
		this.kernel = kernel;
		this.reader = reader;
		this.hooks = hooks;
	}

	isVisible(): boolean { return this.visible; }

	setVisible(next: boolean): void {
		this.visible = next;
		if (!next) this.clearLayers();
		else this.scheduleRender(true);
	}

	focusAnnotationForEdit(annotationKey: string): void {
		const key = String(annotationKey || '').trim().toUpperCase();
		if (!key) return;
		this.forceShowKeys.add(key);
		this.editingKey = key;
		this.visible = true;
		this.scheduleRender(true);
	}

	mount(): void {
		if (this.disposed) return;
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		this.attachSurface(surface);
		this.scheduleRender(true);
	}

	scheduleRender(immediate = false): void {
		if (this.disposed || !this.visible) return;
		if (immediate) {
			if (this.renderTimer !== null) { clearTimeout(this.renderTimer); this.renderTimer = null; }
			this.renderNow();
			return;
		}
		if (this.renderTimer !== null) return;
		this.renderTimer = setTimeout(() => { this.renderTimer = null; this.renderNow(); }, 40);
	}
	private scheduleRelayoutWithSettle(): void {
		this.scheduleRender(false);
		if (this.settleTimer !== null) return;
		this.settleTimer = setTimeout(() => {
			this.settleTimer = null;
			if (!this.disposed && this.visible) this.renderNow();
		}, 180);
	}
	private attachSurface(surface: ReaderPdfSurface): void {
		if (this.mountedDoc === surface.primaryDoc && this.scrollTarget === surface.viewerContainer) return;
		this.detachObservers();
		this.clearLayers();
		if (this.mountedDoc) removeMarginStyles(this.mountedDoc);
		this.mountedDoc = surface.primaryDoc;
		ensureMarginStyles(surface.primaryDoc);

		if (surface.viewerContainer) {
			this.scrollTarget = surface.viewerContainer;
			this.scrollListener = () => this.scheduleRender(false);
			this.scrollTarget.addEventListener('scroll', this.scrollListener, { passive: true });
		}
		this.disposeLifecycle = subscribeReaderPdfLifecycle(surface, () => this.scheduleRelayoutWithSettle());

		if (!hasReaderPdfEventBus(surface)) {
			const MutObs = (surface.primaryWin as any)?.MutationObserver || (globalThis as any).MutationObserver;
			const viewerRoot = surface.primaryDoc.querySelector('.pdfViewer') || surface.viewerContainer;
			if (MutObs && viewerRoot) {
				this.mutationObs = new MutObs((records: MutationRecord[]) => {
					if (this.disposed || !this.visible) return;
					for (const rec of records) {
						if ((rec.target as Element | null)?.closest?.('.zbf-margin-layer')) continue;
						if (rec.removedNodes.length > 0 || rec.addedNodes.length > 0) {
							this.scheduleRelayoutWithSettle();
							return;
						}
					}
				}) as MutationObserver;
				this.mutationObs.observe(viewerRoot, { childList: true });
			}
		}
	}
	private renderNow(): void {
		if (this.disposed || !this.visible) return;
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		this.attachSurface(surface);
		ensureMarginStyles(surface.primaryDoc);

		const rawColors = String(this.kernel.prefs.get('inspector.annotations.colorLabels') || '');
		if (rawColors !== this.cachedColorRaw) {
			this.cachedColorRaw = rawColors;
			this.cachedSemantics = parseColorSemantics(rawColors);
		}
		const semantics = this.cachedSemantics;
		const allItems = this.collectMarginItems(surface, semantics);
		let cachedLinkCandidates: readonly MarginLinkCandidate[] | null = null;
		const getLinkCandidates = () => (cachedLinkCandidates ??= collectThreeTierLinkCandidates(surface, allItems, semantics));
		const byPage = new Map<number, MarginAnnotationItem[]>();
		for (const item of allItems) {
			const list = byPage.get(item.pageIndex) || [];
			list.push(item);
			byPage.set(item.pageIndex, list);
		}

		const pages = surface.primaryDoc.querySelectorAll('.page[data-page-number]');
		const viewRect = surface.viewerContainer?.getBoundingClientRect();
		const avoidRight = surface.isWidenedMarginPdf && Boolean(this.kernel.prefs.get('visualNotes.marginNotes.avoidWidenedRight'));

		const viewer = surface.primaryDoc.querySelector('.pdfViewer');
		const pref = this.kernel.prefs.get('visualNotes.marginComments.side');
		const side = avoidRight || pref === 'left' ? 'left' : pref === 'right' ? 'right' : 'both';
		if (!allItems.length) viewer?.removeAttribute('data-zbf-margin-side');
		else if (viewer && viewer.getAttribute('data-zbf-margin-side') !== side) viewer.setAttribute('data-zbf-margin-side', side);
		pages.forEach((pageNode) => {
			const pageEl = pageNode as HTMLElement;
			const pageNum = Number(pageEl.getAttribute('data-page-number') || 0);
			if (!(pageNum > 0)) return;
			const items = byPage.get(pageNum - 1) || [];
			const rect = pageEl.getBoundingClientRect();
			const hasSize = pageEl.clientWidth > 50 && pageEl.clientHeight > 50;
			const inBand = !viewRect || (rect.bottom >= viewRect.top - 1800 && rect.top <= viewRect.bottom + 1800);
			if (!items.length || !inBand || !hasSize) {
				if (!items.length || !inBand) this.removePageLayer(pageEl);
				return;
			}
			this.renderPageLayer(surface, pageEl, items, allItems, getLinkCandidates, side, rect, viewRect);
		});
		this.hooks.onRendered?.(allItems, pages.length);
	}
	private collectMarginItems(
		surface: ReaderPdfSurface,
		semantics: Readonly<Record<string, string>>,
	): MarginAnnotationItem[] {
		const att = (globalThis as any).Zotero?.Items?.get?.(surface.attachmentID);
		if (!att || typeof att.getAnnotations !== 'function') return [];

		const allowedTypes = new Set(['highlight', 'underline', 'note', 'text', 'image']);
		const liveKeys = getLiveReaderAnnotationKeys(surface.reader);
		const linkIndex = getAnnotationLinkIndex();
		const out: MarginAnnotationItem[] = [];

		for (const ann of att.getAnnotations() || []) {
			if (!ann || ann.deleted) continue;
			const type = String(ann.annotationType || 'highlight');
			if (!allowedTypes.has(type)) continue;
			const key = String(ann.key || '').toUpperCase();
			if (liveKeys !== null && !liveKeys.has(key)) {
				this.forceShowKeys.delete(key);
				if (this.editingKey === key) this.editingKey = null;
				continue;
			}
			const comment = String(ann.annotationComment || '').trim();
			if (!comment) {
				linkIndex.reindexAnnotation({ annotationKey: key, attachmentKey: surface.attachmentKey, libraryID: surface.libraryID, pageLabel: String(ann.annotationPageLabel || ''), color: normalizeHexColor(ann.annotationColor) || '#ffd400', comment: '' });
			}
			if (!comment && type !== 'note' && !this.forceShowKeys.has(key)) continue;

			const prelim = extractAnnotationNormalizedRect(ann);
			if (!prelim) continue;
			const pos = extractAnnotationNormalizedRect(ann, getReaderPageBox(surface, prelim.pageIndex));
			if (!pos) continue;
			const color = normalizeHexColor(ann.annotationColor) || '#ffd400';
			const tags = typeof ann.getTags === 'function'
				? (ann.getTags() || []).map((t: any) => String(t?.tag || t || '').trim()).filter(Boolean)
				: [];

			linkIndex.reindexAnnotation({
				annotationKey: key,
				attachmentKey: surface.attachmentKey,
				libraryID: surface.libraryID,
				pageLabel: String(ann.annotationPageLabel || pos.pageIndex + 1),
				color,
				comment,
			});

			out.push({
				id: Number(ann.id || 0), key, pageIndex: pos.pageIndex,
				pageLabel: String(ann.annotationPageLabel || pos.pageIndex + 1),
				type, color, colorLabel: resolveColorLabel(color, semantics),
				text: String(ann.annotationText || '').trim(), comment, tags, rect: pos.rect,
			});
		}
		return out;
	}
	private computePageSignature(
		pageW: number,
		pageH: number,
		scale: number,
		routing: MarginRoutingMode,
		leftW: number,
		rightW: number,
		pageItems: readonly MarginAnnotationItem[],
	): string {
		const linkIndex = getAnnotationLinkIndex();
		const flags = `${canCaptureEvidence(this.kernel) ? 1 : 0}${this.kernel.prefs.get('visualNotes.marginComments.cleanDisplayText') ? 1 : 0}${this.kernel.prefs.get('visualNotes.annotationLinks.enable') ? 1 : 0}${this.kernel.prefs.get('visualNotes.figurePin.enable') ? 1 : 0}`;
		const itemPart = pageItems.map((it) => {
			const bl = linkIndex.getBacklinks(it.key).map((e) => e.fromKey).join(',');
			return `${it.key}:${it.color}:${it.comment}:${it.tags.join(',')}:${bl}:${it.rect.x1.toFixed(3)},${it.rect.y1.toFixed(3)}`;
		}).join('|');
		return `${pageW}x${pageH}@${Math.round(scale * 100)}:${routing}:${leftW}x${rightW}:${flags}:${this.editingKey || ''}:${itemPart}`;
	}
	private renderPageLayer(
		surface: ReaderPdfSurface, pageEl: HTMLElement, pageItems: readonly MarginAnnotationItem[],
		allItems: readonly MarginAnnotationItem[], getLinkCandidates: () => readonly MarginLinkCandidate[],
		side: 'left' | 'right' | 'both', pageRect: DOMRect, viewRect?: DOMRect,
	): void {
		const doc = surface.primaryDoc;
		const pageW = pageEl.clientWidth;
		const pageH = pageEl.clientHeight;
		const { routing, leftRailW, rightRailW, layout } = computeResponsivePageLayout({
			pageItems, pageHeight: pageH, scale: surface.scale, side, pageRect, viewRect,
		});

		const sig = this.computePageSignature(pageW, pageH, surface.scale, routing, leftRailW, rightRailW, pageItems);
		let layer = pageEl.querySelector(':scope > .zbf-margin-layer') as HTMLElement | null;
		if (layer && layer.getAttribute('data-zbf-sig') === sig) {
			pageEl.setAttribute('data-zbf-margins', 'active');
			return;
		}
		if (layer && this.editingKey && !pageItems.some((it) => it.key === this.editingKey)) {
			if (layer.querySelector('textarea.zbf-mc-editor')) this.editingKey = null;
		}
		if (layer && this.editingKey && pageItems.some((it) => it.key === this.editingKey) && layer.querySelector('textarea.zbf-mc-editor')) return;

		if (!layer) {
			layer = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			layer.className = 'zbf-margin-layer';
			pageEl.appendChild(layer);
		}
		layer.setAttribute('data-zbf-sig', sig);
		pageEl.setAttribute('data-zbf-margins', 'active');
		while (layer.firstChild) layer.removeChild(layer.firstChild);

		const svg = doc.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
		svg.setAttribute('class', 'zbf-margin-svg');
		layer.appendChild(svg);

		const allCards: PositionedMarginCard[] = [...layout.left.cards, ...layout.right.cards];
		const railBySide: { left: HTMLElement | null; right: HTMLElement | null } = { left: null, right: null };
		let scrollSyncTimer: ReturnType<typeof setTimeout> | null = null;
		const syncLeaders = () => {
			if (!svg.isConnected) return;
			const activeKey = layer?.querySelector('.zbf-margin-card[data-active="true"]')?.getAttribute('data-ann-key') || null;
			renderPageLeaderLines({
				doc, svg, pageWidth: pageW, pageHeight: pageH, cards: allCards, activeKey,
				scrollOffsetBySide: {
					left: railBySide.left?.scrollTop || 0,
					right: railBySide.right?.scrollTop || 0,
				},
			});
		};
		syncLeaders();

		for (const col of [layout.left, layout.right]) {
			if (!col.cards.length) continue;
			const rail = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			rail.className = 'zbf-margin-rail';
			rail.setAttribute('data-side', col.side);
			rail.style.width = `${col.side === 'left' ? leftRailW : rightRailW}px`;
			railBySide[col.side] = rail;
			if (col.overflowScroll) {
				rail.setAttribute('data-scroll', 'true');
				rail.addEventListener('scroll', () => {
					if (scrollSyncTimer !== null) return;
					scrollSyncTimer = setTimeout(() => { scrollSyncTimer = null; syncLeaders(); }, 16);
				}, { passive: true });
			}
			for (const positioned of col.cards) {
				rail.appendChild(buildMarginCardElement({
					kernel: this.kernel, reader: this.reader, surface, layer, allItems, getLinkCandidates,
					editingKey: this.editingKey, setEditingKey: (k) => { this.editingKey = k; },
					scheduleRender: () => this.scheduleRender(true),
					onPinAnnotation: this.hooks.onPinAnnotation,
					onCopyAnnotationLink: this.hooks.onCopyAnnotationLink,
					onCopyQuoteCitation: this.hooks.onCopyQuoteCitation,
				}, positioned));
			}
			layer.appendChild(rail);
		}
	}
	private removePageLayer(pageEl: HTMLElement): void {
		pageEl.removeAttribute('data-zbf-margins');
		pageEl.querySelector(':scope > .zbf-margin-layer')?.remove();
	}
	private clearLayers(): void {
		if (!this.mountedDoc) return;
		this.mountedDoc.querySelector('.pdfViewer[data-zbf-margin-side]')?.removeAttribute('data-zbf-margin-side');
		hideLinkPeekPopover(this.mountedDoc);
		this.mountedDoc.getElementById(SLASH_PICKER_ID)?.remove();
		this.mountedDoc.querySelectorAll('.page[data-zbf-margins]').forEach((p) => this.removePageLayer(p as HTMLElement));
	}
	private detachObservers(): void {
		if (this.scrollTarget && this.scrollListener) {
			this.scrollTarget.removeEventListener('scroll', this.scrollListener);
		}
		this.scrollTarget = null;
		this.scrollListener = null;
		this.disposeLifecycle?.();
		this.disposeLifecycle = null;
		this.mutationObs?.disconnect();
		this.mutationObs = null;
	}

	dispose(): void {
		this.disposed = true;
		if (this.renderTimer !== null) { clearTimeout(this.renderTimer); this.renderTimer = null; }
		if (this.settleTimer !== null) { clearTimeout(this.settleTimer); this.settleTimer = null; }
		this.detachObservers();
		this.clearLayers();
		if (this.mountedDoc) removeMarginStyles(this.mountedDoc);
		this.mountedDoc = null;
	}
}
