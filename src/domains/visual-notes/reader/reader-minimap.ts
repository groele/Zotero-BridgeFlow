import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import {
	normalizeHexColor,
	parseColorSemantics,
	resolveColorLabel,
} from '../../../services/annotation-utils.ts';
import type { MarginAnnotationItem } from '../../../services/annotations/margin-layout.ts';
import { buildMinimapModel, type MinimapModel, type MinimapTick } from '../../../services/annotations/minimap-model.ts';
import {
	extractAnnotationNormalizedRect,
	getLiveReaderAnnotationKeys,
	getReaderPageBox,
	getReaderPdfSurface,
	selectAnnotationInReader,
	subscribeReaderPdfLifecycle,
	type ReaderPdfSurface,
} from '../../../services/host/reader-margin-adapter.ts';
import { unwrapXray } from '../../../services/host/host-queries.ts';
import type { TabReadingProgress } from '../../../services/reading-stats.ts';
import { ensureMinimapStyles, removeMinimapStyles } from './reader-minimap-styles.ts';
import {
	bindMinimapViewportThumb,
	computePageIndexFromRailClick,
	findNextTickByColor,
	renderMinimapTooltip,
} from './reader-minimap-viewport.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MINIMAP_RAIL_ID = 'zbf-reader-minimap-rail';

export type ReadingProgressProvider = (itemID: number) => TabReadingProgress | null;

export class ReaderMinimapController {
	private readonly kernel: PluginKernel;
	private readonly reader: any;
	private readonly getReadingProgress?: ReadingProgressProvider;
	private visible = true;
	private disposed = false;
	private mountedDoc: Document | null = null;
	private railEl: HTMLElement | null = null;
	private tooltipEl: HTMLElement | null = null;
	private lastItems: readonly MarginAnnotationItem[] = [];
	private lastTicks: readonly MinimapTick[] = [];
	private lastTotalPages = 0;
	private lastSignature = '';
	private disposeLifecycle: (() => void) | null = null;
	private viewportThumb: { readonly sync: () => void; readonly dispose: () => void } | null = null;
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private lifecycleDoc: Document | null = null;
	private dirtyWhileHidden = false;
	private cachedColorLabelsRaw: string | null = null;
	private cachedColorSemantics: ReturnType<typeof parseColorSemantics> | null = null;

	constructor(kernel: PluginKernel, reader: any, getReadingProgress?: ReadingProgressProvider) {
		this.kernel = kernel;
		this.reader = reader;
		this.getReadingProgress = getReadingProgress;
	}

	mount(): void { if (!this.disposed) this.refreshFromReader(); }

	refreshFromReader(): void {
		if (this.disposed) return;
		if (!this.visible) { this.dirtyWhileHidden = true; return; }
		this.dirtyWhileHidden = false;
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		const items = this.collectAllAnnotations(surface);
		const pagesCount = surface.primaryDoc.querySelectorAll('.page[data-page-number]').length;
		this.update(items, pagesCount);
	}

	private getColorSemantics(): ReturnType<typeof parseColorSemantics> {
		const raw = String(this.kernel.prefs.get('inspector.annotations.colorLabels') || '');
		if (raw !== this.cachedColorLabelsRaw || !this.cachedColorSemantics) {
			this.cachedColorLabelsRaw = raw;
			this.cachedColorSemantics = parseColorSemantics(raw);
		}
		return this.cachedColorSemantics;
	}

	private collectAllAnnotations(surface: ReaderPdfSurface): MarginAnnotationItem[] {
		const att = (globalThis as any).Zotero?.Items?.get?.(surface.attachmentID);
		if (!att || typeof att.getAnnotations !== 'function') return [];
		const semantics = this.getColorSemantics();
		const liveKeys = getLiveReaderAnnotationKeys(surface.reader);
		const out: MarginAnnotationItem[] = [];
		for (const ann of att.getAnnotations() || []) {
			if (!ann || ann.deleted) continue;
			const key = String(ann.key || '').toUpperCase();
			if (liveKeys !== null && !liveKeys.has(key)) continue;
			const prelim = extractAnnotationNormalizedRect(ann);
			if (!prelim) continue;
			const pos = extractAnnotationNormalizedRect(ann, getReaderPageBox(surface, prelim.pageIndex));
			if (!pos) continue;
			const color = normalizeHexColor(ann.annotationColor) || '#ffd400';
			out.push({
				id: Number(ann.id || 0),
				key,
				pageIndex: pos.pageIndex,
				pageLabel: String(ann.annotationPageLabel || pos.pageIndex + 1),
				type: String(ann.annotationType || 'highlight'),
				color,
				colorLabel: resolveColorLabel(color, semantics),
				text: String(ann.annotationText || '').trim(),
				comment: String(ann.annotationComment || '').trim(),
				tags: [],
				rect: pos.rect,
			});
		}
		return out;
	}

	update(items: readonly MarginAnnotationItem[], totalPages: number): void {
		if (this.disposed) return;
		this.lastItems = Array.isArray(items) ? items : [];
		this.lastTotalPages = Math.max(0, Math.floor(Number(totalPages) || 0));
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		this.ensureMounted(surface);
		this.bindLifecycle(surface);
		this.renderModel(surface);
	}

	setVisible(visible: boolean): void {
		this.visible = Boolean(visible);
		if (!this.visible) {
			if (this.refreshTimer !== null) { clearTimeout(this.refreshTimer); this.refreshTimer = null; }
			this.hideTooltip();
			if (this.railEl) this.railEl.hidden = true;
			return;
		}
		if (this.disposed) return;
		if (this.dirtyWhileHidden) { this.refreshFromReader(); return; }
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		this.ensureMounted(surface);
		this.bindLifecycle(surface);
		this.renderModel(surface);
	}

	dispose(): void {
		this.disposed = true;
		this.dirtyWhileHidden = false;
		this.cachedColorLabelsRaw = null;
		this.cachedColorSemantics = null;
		this.unbindLifecycle();
		this.hideTooltip();
		this.tooltipEl?.remove?.();
		this.tooltipEl = null;
		this.railEl?.remove?.();
		this.railEl = null;
		removeMinimapStyles(this.mountedDoc);
		this.mountedDoc = null;
		this.lastItems = [];
		this.lastTotalPages = 0;
		this.lastSignature = '';
	}

	getKernelId(): string { return this.kernel.info.id; }

	private bindLifecycle(surface: ReaderPdfSurface): void {
		if (this.lifecycleDoc === surface.primaryDoc && this.disposeLifecycle) return;
		this.unbindLifecycle();
		this.lifecycleDoc = surface.primaryDoc;
		this.disposeLifecycle = subscribeReaderPdfLifecycle(surface, () => {
			if (this.disposed) return;
			if (!this.visible) { this.dirtyWhileHidden = true; return; }
			if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
			this.refreshTimer = setTimeout(() => {
				this.refreshTimer = null;
				if (!this.disposed) this.refreshFromReader();
			}, 140);
		});
	}

	private unbindLifecycle(): void {
		if (this.refreshTimer !== null) { clearTimeout(this.refreshTimer); this.refreshTimer = null; }
		this.viewportThumb?.dispose();
		this.viewportThumb = null;
		this.disposeLifecycle?.();
		this.disposeLifecycle = null;
		this.lifecycleDoc = null;
	}

	private ensureMounted(surface: ReaderPdfSurface): void {
		const doc = surface.primaryDoc;
		if (!doc?.body) return;
		if (this.mountedDoc && this.mountedDoc !== doc) {
			this.unbindLifecycle();
			this.hideTooltip();
			this.tooltipEl?.remove?.();
			this.tooltipEl = null;
			this.railEl?.remove?.();
			this.railEl = null;
			removeMinimapStyles(this.mountedDoc);
			this.lastSignature = '';
		}
		this.mountedDoc = doc;
		ensureMinimapStyles(doc);

		if (!this.railEl || !doc.body.contains(this.railEl)) {
			doc.getElementById(MINIMAP_RAIL_ID)?.remove?.();
			const rail = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			rail.id = MINIMAP_RAIL_ID;
			rail.className = 'zbf-minimap-rail';
			rail.setAttribute('role', 'navigation');
			rail.setAttribute('aria-label', 'BridgeFlow Annotation Minimap');
			rail.hidden = true;
			rail.addEventListener?.('click', (ev) => {
				if ((ev.target as Element | null)?.closest?.('.zbf-minimap-tick')) return;
				if (!(this.lastTotalPages > 1)) return;
				const rect = rail.getBoundingClientRect();
				const pageIndex = computePageIndexFromRailClick((ev as MouseEvent).clientY, rect.top, rect.height, this.lastTotalPages);
				try { this.reader?.navigate?.({ pageIndex }); } catch { /* ignore */ }
			});
			doc.body.appendChild(rail);
			this.railEl = rail;
		}
	}

	private resolveReadingProgress(surface: ReaderPdfSurface): TabReadingProgress | null {
		if (!this.getReadingProgress) return null;
		try {
			const byAtt = surface.attachmentID > 0 ? this.getReadingProgress(surface.attachmentID) : null;
			if (byAtt) return byAtt;
			if (surface.parentItemID > 0) return this.getReadingProgress(surface.parentItemID);
		} catch { /* ignore */ }
		return null;
	}

	private renderModel(surface: ReaderPdfSurface): void {
		if (!this.railEl) return;
		if (!this.visible) {
			this.railEl.hidden = true;
			this.hideTooltip();
			return;
		}
		const progress = this.resolveReadingProgress(surface);
		const unwrappedWin = unwrapXray(surface.primaryWin) as { PDFViewerApplication?: unknown } | null;
		const pdfApp = unwrapXray(unwrappedWin?.PDFViewerApplication) as { pagesCount?: number } | null;
		const fallbackPages = Number(pdfApp?.pagesCount || progress?.totalPages || 0);
		const effectiveTotalPages = this.lastTotalPages > 0 ? this.lastTotalPages : Math.max(0, Math.floor(fallbackPages));
		const model = buildMinimapModel({
			totalPages: effectiveTotalPages,
			annotations: this.lastItems,
			pageSeconds: progress?.pageSeconds,
		});
		if (!model.hasData) {
			this.railEl.hidden = true;
			this.hideTooltip();
			this.lastSignature = '';
			return;
		}

		this.railEl.hidden = false;
		this.lastTicks = model.ticks;
		const sig = this.computeSignature(model);
		if (sig === this.lastSignature) {
			this.viewportThumb?.sync();
			return;
		}
		this.lastSignature = sig;
		this.viewportThumb?.dispose();
		this.viewportThumb = null;

		const doc = surface.primaryDoc;
		while (this.railEl.firstChild) this.railEl.removeChild(this.railEl.firstChild);

		if (model.heatSlices.length > 0) {
			const heatLayer = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			heatLayer.className = 'zbf-minimap-heat-layer';
			const sliceHeightPct = 100 / model.totalPages;
			for (const slice of model.heatSlices) {
				const seg = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
				seg.className = 'zbf-minimap-heat';
				seg.style.top = `${(slice.pageIndex / model.totalPages) * 100}%`;
				seg.style.height = `${Math.max(1.5, sliceHeightPct)}%`;
				seg.style.opacity = String((0.12 + slice.intensity * 0.42).toFixed(3));
				heatLayer.appendChild(seg);
			}
			this.railEl.appendChild(heatLayer);
		}

		for (const tick of model.ticks) {
			const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			btn.type = 'button';
			btn.className = 'zbf-minimap-tick';
			btn.style.top = `${(tick.ratioY * 100).toFixed(3)}%`;
			btn.style.backgroundColor = tick.color;
			btn.setAttribute('data-ann-key', tick.annotationKey);
			btn.setAttribute('aria-label', `${tick.colorLabel || 'Annotation'} P.${tick.pageLabel}`);
			btn.addEventListener('mouseenter', () => this.showTooltip(doc, btn, tick));
			btn.addEventListener('mouseleave', () => this.hideTooltip());
			btn.addEventListener('click', (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				this.jumpToTick(tick);
			});
			btn.addEventListener('contextmenu', (ev) => {
				const next = findNextTickByColor(this.lastTicks, tick.annotationKey, tick.color, 1);
				if (!next) return;
				ev.preventDefault();
				ev.stopPropagation();
				this.jumpToTick(next);
			});
			this.railEl.appendChild(btn);
		}
		this.viewportThumb = bindMinimapViewportThumb({ doc, rail: this.railEl, viewerContainer: surface.viewerContainer });
	}

	private computeSignature(model: MinimapModel): string {
		const tickPart = model.ticks.map((t) => `${t.annotationKey}@${t.ratioY}:${t.color}:${t.colorLabel}:${t.preview.length}`).join('|');
		const heatPart = model.heatSlices.map((h) => `${h.pageIndex}=${h.intensity}`).join(',');
		return `${model.totalPages}#${tickPart}#${heatPart}`;
	}

	private jumpToTick(tick: MinimapTick): void {
		if (!this.reader) return;
		try {
			if (typeof this.reader.navigate === 'function') {
				this.reader.navigate({ pageIndex: tick.pageIndex, annotationID: tick.annotationKey });
				return;
			}
		} catch { /* fallback below */ }
		selectAnnotationInReader(this.reader, tick.annotationKey);
	}

	private showTooltip(doc: Document, anchor: HTMLElement, tick: MinimapTick): void {
		this.tooltipEl = renderMinimapTooltip({ doc, existing: this.tooltipEl, anchor, tick, allTicks: this.lastTicks });
	}

	private hideTooltip(): void {
		if (this.tooltipEl) this.tooltipEl.hidden = true;
	}
}
