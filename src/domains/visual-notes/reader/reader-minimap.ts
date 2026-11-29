import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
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
	type ReaderPdfSurface,
} from '../../../services/host/reader-margin-adapter.ts';
import type { TabReadingProgress } from '../../../services/reading-stats.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MINIMAP_STYLE_ID = 'zbf-reader-minimap-style';
const MINIMAP_RAIL_ID = 'zbf-reader-minimap-rail';
const MINIMAP_TIP_ID = 'zbf-reader-minimap-tooltip';

const MINIMAP_CSS = `
.zbf-minimap-rail {
  position: fixed; top: 44px; bottom: 16px; right: 14px; width: 10px; border-radius: 5px;
  background: light-dark(rgba(15,23,42,0.055), rgba(148,163,184,0.1));
  border: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.16));
  z-index: 2147483630; pointer-events: auto; box-sizing: border-box; overflow: visible;
  user-select: none; transition: opacity 0.16s ease;
}
.zbf-minimap-rail[hidden] { display: none !important; }
.zbf-minimap-heat-layer { position: absolute; inset: 1px; border-radius: 4px; overflow: hidden; pointer-events: none; }
.zbf-minimap-heat { position: absolute; left: 0; right: 0; background: light-dark(#06b6d4, #22d3ee); pointer-events: none; }
.zbf-minimap-tick {
  position: absolute; left: -1px; right: -1px; height: 4px; min-height: 4px; margin-top: -2px;
  border: 0; padding: 0; border-radius: 2px; cursor: pointer; opacity: 0.92;
  box-shadow: 0 0 0 0.5px light-dark(rgba(15,23,42,0.18), rgba(0,0,0,0.45));
  transition: transform 0.12s ease, opacity 0.12s ease;
}
.zbf-minimap-tick:hover { transform: scaleX(1.45) scaleY(1.35); opacity: 1; z-index: 4; }
.zbf-minimap-tooltip {
  position: fixed; z-index: 2147483635; max-width: 240px; padding: 6px 9px; border-radius: 8px;
  border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.26));
  background: light-dark(rgba(255,255,255,0.97), rgba(24,31,44,0.97));
  color: light-dark(#18202c, #e5ecf6);
  box-shadow: 0 8px 24px light-dark(rgba(15,23,42,0.14), rgba(0,0,0,0.44));
  font-family: system-ui, -apple-system, "Microsoft YaHei UI", sans-serif;
  font-size: 11.5px; line-height: 1.42; pointer-events: none; box-sizing: border-box;
}
.zbf-minimap-tip-head { display: flex; align-items: center; gap: 5px; font-weight: 600; margin-bottom: 2px; }
.zbf-minimap-tip-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.zbf-minimap-tip-page { margin-inline-start: auto; color: light-dark(#64748b, #94a3b8); font-size: 10.5px; font-weight: 500; }
.zbf-minimap-tip-body {
  color: light-dark(#475569, #cbd5e1); word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
`;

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
	private lastTotalPages = 0;
	private lastSignature = '';

	constructor(kernel: PluginKernel, reader: any, getReadingProgress?: ReadingProgressProvider) {
		this.kernel = kernel;
		this.reader = reader;
		this.getReadingProgress = getReadingProgress;
	}

	mount(): void {
		if (this.disposed) return;
		this.refreshFromReader();
	}

	refreshFromReader(): void {
		if (this.disposed) return;
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		const items = this.collectAllAnnotations(surface);
		const pagesCount = surface.primaryDoc.querySelectorAll('.page[data-page-number]').length;
		this.update(items, pagesCount);
	}

	private collectAllAnnotations(surface: ReaderPdfSurface): MarginAnnotationItem[] {
		const att = (globalThis as any).Zotero?.Items?.get?.(surface.attachmentID);
		if (!att || typeof att.getAnnotations !== 'function') return [];
		const semantics = parseColorSemantics(String(this.kernel.prefs.get('inspector.annotations.colorLabels') || ''));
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
		this.renderModel(surface);
	}

	setVisible(visible: boolean): void {
		this.visible = Boolean(visible);
		if (!this.visible) {
			this.hideTooltip();
			if (this.railEl) this.railEl.hidden = true;
			return;
		}
		if (this.disposed) return;
		const surface = getReaderPdfSurface(this.reader);
		if (!surface) return;
		this.ensureMounted(surface);
		this.renderModel(surface);
	}

	dispose(): void {
		this.disposed = true;
		this.hideTooltip();
		this.tooltipEl?.remove?.();
		this.tooltipEl = null;
		this.railEl?.remove?.();
		this.railEl = null;
		this.mountedDoc?.getElementById(MINIMAP_STYLE_ID)?.remove?.();
		this.mountedDoc = null;
		this.lastItems = [];
		this.lastTotalPages = 0;
		this.lastSignature = '';
	}

	getKernelId(): string {
		return this.kernel.info.id;
	}

	private ensureMounted(surface: ReaderPdfSurface): void {
		const doc = surface.primaryDoc;
		if (!doc?.body) return;
		if (this.mountedDoc && this.mountedDoc !== doc) {
			this.hideTooltip();
			this.tooltipEl?.remove?.();
			this.tooltipEl = null;
			this.railEl?.remove?.();
			this.railEl = null;
			this.mountedDoc.getElementById(MINIMAP_STYLE_ID)?.remove?.();
			this.lastSignature = '';
		}
		this.mountedDoc = doc;
		this.ensureStyles(doc);

		if (!this.railEl || !doc.body.contains(this.railEl)) {
			doc.getElementById(MINIMAP_RAIL_ID)?.remove?.();
			const rail = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			rail.id = MINIMAP_RAIL_ID;
			rail.className = 'zbf-minimap-rail';
			rail.setAttribute('role', 'navigation');
			rail.setAttribute('aria-label', 'BridgeFlow Annotation Minimap');
			rail.hidden = true;
			doc.body.appendChild(rail);
			this.railEl = rail;
		}
	}

	private ensureStyles(doc: Document): void {
		const head = doc.head || doc.documentElement;
		if (!head) return;
		const existing = doc.getElementById(MINIMAP_STYLE_ID);
		if (existing) {
			if (existing.textContent !== MINIMAP_CSS) existing.textContent = MINIMAP_CSS;
			return;
		}
		const styleEl = doc.createElementNS(HTML_NS, 'style');
		styleEl.id = MINIMAP_STYLE_ID;
		styleEl.textContent = MINIMAP_CSS;
		head.appendChild(styleEl);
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
		const fallbackPages = Number((surface.primaryWin as any)?.PDFViewerApplication?.pagesCount || progress?.totalPages || 0);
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
		const sig = this.computeSignature(model);
		if (sig === this.lastSignature) return;
		this.lastSignature = sig;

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
			this.railEl.appendChild(btn);
		}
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
				this.reader.navigate({ pageIndex: tick.pageIndex, annotationKey: tick.annotationKey });
				return;
			}
		} catch { /* fallback below */ }
		selectAnnotationInReader(this.reader, tick.annotationKey);
	}

	private showTooltip(doc: Document, anchor: HTMLElement, tick: MinimapTick): void {
		if (!doc?.body) return;
		if (!this.tooltipEl || !doc.body.contains(this.tooltipEl)) {
			doc.getElementById(MINIMAP_TIP_ID)?.remove?.();
			const tip = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			tip.id = MINIMAP_TIP_ID;
			tip.className = 'zbf-minimap-tooltip';
			doc.body.appendChild(tip);
			this.tooltipEl = tip;
		}
		const tip = this.tooltipEl;
		while (tip.firstChild) tip.removeChild(tip.firstChild);

		const head = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		head.className = 'zbf-minimap-tip-head';
		const dot = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		dot.className = 'zbf-minimap-tip-dot';
		dot.style.backgroundColor = tick.color;
		head.appendChild(dot);

		const zh = Boolean((globalThis as any).Zotero?.locale?.startsWith?.('zh'));
		const label = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		label.textContent = tick.colorLabel || (zh ? '批注' : 'Annotation');
		head.appendChild(label);

		const page = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		page.className = 'zbf-minimap-tip-page';
		page.textContent = `P.${tick.pageLabel}`;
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
	}

	private hideTooltip(): void {
		if (this.tooltipEl) this.tooltipEl.hidden = true;
	}
}
