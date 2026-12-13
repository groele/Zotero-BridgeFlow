import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore } from '../../services/color-palette-store.ts';
import type { FigureThumbnail } from '../../services/host/reader-figure-thumbnail.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';
import {
	extractPaletteFromPixels,
	mergePaperPalettes,
	sortPaletteSwatches,
	type ColorCodeFormat,
	type PaletteColorSwatch,
	type PaletteExtractAlgorithm,
	type PaletteSortMode,
} from './color-palette-extract.ts';
import { buildColorPaletteIcon, buildPaletteHeader, mountColorPaletteButton } from './color-palette-header.ts';
import type { VisionSimulationMode } from './color-palette-science.ts';
import { COLOR_PALETTE_CSS } from './color-palette-styles.ts';
import {
	buildFigurePaletteCard,
	buildSummaryPaletteCard,
	COLOR_PALETTE_BTN_CLASS,
	COLOR_PALETTE_PANEL_ID,
	createHtmlEl,
	type FigurePaletteRecord,
} from './color-palette-view.ts';
import type { PdfFigureEntry } from '../../services/pdf-figures/figure-index-extract.ts';
import { findReaderSidebarTablist, type FigureThumbnailRenderer } from '../../services/pdf-figures/sidebar-helpers.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const COLOR_PALETTE_STYLE_ID = 'zbf-color-palette-style';
export { buildColorPaletteIcon, COLOR_PALETTE_BTN_CLASS, COLOR_PALETTE_PANEL_ID, mountColorPaletteButton, type FigurePaletteRecord };

export function ensureColorPaletteStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(COLOR_PALETTE_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = COLOR_PALETTE_STYLE_ID;
	style.textContent = COLOR_PALETTE_CSS;
	head.appendChild(style);
}

export interface PaperPaletteMeta {
	readonly attachmentID: number;
	readonly itemID: number;
	readonly paperTitle: string;
}

export class ColorPalettePanel {
	private readonly doc: Document;
	private readonly store?: ColorPaletteStore;
	private readonly onJump: (entry: PdfFigureEntry) => void;
	private readonly onBack?: () => void;
	private readonly onRefresh?: () => void;
	private readonly onOpenLibrary?: () => void;
	private readonly onCopy: (code: string) => boolean;
	private readonly onClose?: () => void;
	private panelEl: HTMLElement | null = null;
	private entries: readonly PdfFigureEntry[] = [];
	private records = new Map<string, FigurePaletteRecord>();
	private expandedPreviews = new Set<string>();
	private format: ColorCodeFormat = 'hex';
	private sortMode: PaletteSortMode = 'ratio';
	private vision: VisionSimulationMode = 'normal';
	private algorithm: PaletteExtractAlgorithm = 'oklab';
	private excludeLightBg = true;
	private excludeNeutral = true;
	private excludeEdgeMix = true;
	private canReturn = false;
	private searchText = '';
	private resultsReady = false;
	private paperMeta: PaperPaletteMeta = { attachmentID: -1, itemID: 0, paperTitle: '' };
	private extractionAbort: AbortController | null = null;
	private previousTab: Element | null = null;
	private storeUnsub: (() => void) | null = null;

	constructor(
		doc: Document,
		opts: {
			store?: ColorPaletteStore; onJump: (entry: PdfFigureEntry) => void; onCopy: (code: string) => boolean;
			onBack?: () => void; onRefresh?: () => void; onOpenLibrary?: () => void; onClose?: () => void;
		},
	) {
		this.doc = doc; this.store = opts.store; this.onJump = opts.onJump; this.onCopy = opts.onCopy;
		this.onBack = opts.onBack; this.onRefresh = opts.onRefresh; this.onOpenLibrary = opts.onOpenLibrary; this.onClose = opts.onClose;
		this.storeUnsub = this.store?.onChange(() => { this.syncSavedCountBadge(); if (this.isOpen() && this.resultsReady) this.renderList(); }) ?? null;
	}

	dispose(): void { this.storeUnsub?.(); this.storeUnsub = null; this.hide(); }
	isOpen(): boolean { return Boolean(this.panelEl && this.panelEl.isConnected); }
	setExtractConfig(cfg: { algorithm?: PaletteExtractAlgorithm; excludeEdgeMix?: boolean }): void {
		if (cfg.algorithm) this.algorithm = cfg.algorithm;
		if (typeof cfg.excludeEdgeMix === 'boolean') this.excludeEdgeMix = cfg.excludeEdgeMix;
	}

	getFilterKey(): string { return `bg:${this.excludeLightBg ? 1 : 0}|neu:${this.excludeNeutral ? 1 : 0}|alg:${this.algorithm}|edg:${this.excludeEdgeMix ? 1 : 0}`; }

	hasCachedResults(attachmentID: number): boolean {
		return this.resultsReady && this.paperMeta.attachmentID === attachmentID && this.entries.length > 0
			&& [...this.records.values()].every((r) => r.status !== 'pending');
	}

	reopenCached(): void { if (!this.resultsReady) return; this.ensurePanel(); this.renderList(); }
	clearCache(): void {
		this.paperMeta = { attachmentID: -1, itemID: 0, paperTitle: '' };
		this.resultsReady = false; this.entries = []; this.records.clear(); this.expandedPreviews.clear();
	}

	setCanReturn(canReturn: boolean): void {
		this.canReturn = canReturn;
		const backBtn = this.panelEl?.querySelector?.('.zbf-cp-back') as HTMLButtonElement | null;
		if (backBtn) backBtn.hidden = !canReturn;
	}

	closeIfDetached(): void { if (this.panelEl && !this.panelEl.isConnected) this.hide(); }
	showLoading(): void { this.showNotice(tLocale('正在提取论文插图配色…', 'Extracting figure color palettes…', this.doc)); }
	showError(message: string): void { this.showNotice(message); }

	setEntries(
		entries: readonly PdfFigureEntry[],
		renderer?: FigureThumbnailRenderer,
		precomputed?: ReadonlyMap<string, { swatches: PaletteColorSwatch[]; thumbnailUrl?: string }>,
		meta?: number | PaperPaletteMeta,
	): void {
		this.extractionAbort?.abort();
		this.extractionAbort = null;
		this.paperMeta = typeof meta === 'number'
			? { attachmentID: meta, itemID: 0, paperTitle: '' }
			: (meta ?? { attachmentID: 0, itemID: 0, paperTitle: '' });
		this.entries = entries;
		this.records.clear();
		this.expandedPreviews.clear();
		const diskCached = !precomputed && this.paperMeta.attachmentID > 0
			? this.store?.getCachedPaper(this.paperMeta.attachmentID, this.getFilterKey()) ?? null
			: null;
		for (const entry of entries) {
			const seeded = precomputed?.get(entry.id);
			const fromDisk = diskCached?.get(entry.id);
			const initialSwatches = seeded?.swatches ?? fromDisk;
			this.records.set(entry.id, {
				entry,
				thumbnailUrl: seeded?.thumbnailUrl,
				swatches: initialSwatches ? sortPaletteSwatches(initialSwatches, this.sortMode) : [],
				status: initialSwatches ? (initialSwatches.length ? 'ready' : 'empty') : 'pending',
			});
		}
		this.resultsReady = true;
		this.renderList();
		if (renderer && entries.length) void this.extractAllPending(renderer);
	}

	hide(): void {
		const hadPanel = Boolean(this.panelEl);
		this.extractionAbort?.abort(); this.extractionAbort = null;
		this.panelEl?.remove?.(); this.panelEl = null;
		if (this.previousTab?.isConnected) this.previousTab.setAttribute('aria-selected', 'true');
		this.previousTab = null;
		if (hadPanel) this.onClose?.();
	}

	private syncSavedCountBadge(): void {
		const btn = this.panelEl?.querySelector?.('.zbf-cp-lib-btn') as HTMLButtonElement | null;
		if (btn) { const n = this.store?.listSaved().length ?? 0; btn.textContent = n > 0 ? `★ ${n}` : '★'; }
	}

	private showNotice(message: string): void {
		this.resultsReady = false;
		const panel = this.ensurePanel();
		if (!panel) return;
		const count = panel.querySelector('.zbf-cp-count');
		if (count) count.textContent = '';
		const list = panel.querySelector('.zbf-cp-list') as HTMLElement | null;
		if (!list) return;
		const notice = createHtmlEl(this.doc, 'div', 'zbf-cp-empty', message);
		notice.setAttribute('role', 'status');
		list.textContent = ''; list.appendChild(notice);
	}

	private pickNextPendingEntry(): PdfFigureEntry | null {
		const list = this.panelEl?.querySelector('.zbf-cp-list') as HTMLElement | null;
		const viewport = list?.getBoundingClientRect?.();
		let fallback: PdfFigureEntry | null = null;
		for (const entry of this.entries) {
			const rec = this.records.get(entry.id);
			if (!rec || rec.status !== 'pending') continue;
			if (!fallback) fallback = entry;
			if (!viewport || !list) return entry;
			const card = list.querySelector(`.zbf-cp-card[data-entry-id="${entry.id}"]`);
			const rect = card?.getBoundingClientRect?.();
			if (rect && rect.bottom >= viewport.top - 120 && rect.top <= viewport.bottom + 240) return entry;
		}
		return fallback;
	}

	private async extractAllPending(renderer: FigureThumbnailRenderer): Promise<void> {
		const controller = makeAbortController(this.doc.defaultView);
		this.extractionAbort = controller;
		const persisted = new Map<string, readonly PaletteColorSwatch[]>();
		while (!controller.signal.aborted && this.isOpen()) {
			const entry = this.pickNextPendingEntry();
			if (!entry) break;
			try {
				const thumb: FigureThumbnail | null = await renderer(entry, controller.signal);
				if (controller.signal.aborted || !this.isOpen()) return;
				if (thumb?.pixels && thumb.width && thumb.height) {
					const swatches = extractPaletteFromPixels(thumb.pixels, thumb.width, thumb.height, {
						algorithm: this.algorithm, excludeLightBg: this.excludeLightBg, excludeNeutral: this.excludeNeutral,
						excludeEdgeMix: this.excludeEdgeMix, sortMode: this.sortMode,
					});
					this.records.set(entry.id, {
						entry, thumbnailUrl: thumb.url, pixels: thumb.pixels, width: thumb.width, height: thumb.height,
						swatches, status: swatches.length ? 'ready' : 'empty',
					});
					if (swatches.length) persisted.set(entry.id, swatches);
				} else {
					this.records.set(entry.id, { entry, thumbnailUrl: thumb?.url, swatches: [], status: 'empty' });
				}
			} catch {
				if (controller.signal.aborted) return;
				this.records.set(entry.id, { entry, swatches: [], status: 'empty' });
			}
			this.renderList();
		}
		if (!controller.signal.aborted && persisted.size && this.paperMeta.attachmentID > 0) {
			void this.store?.setCachedPaper(this.paperMeta.attachmentID, this.getFilterKey(), persisted);
		}
	}

	private recomputeSwatches(): void {
		for (const [id, rec] of this.records.entries()) {
			if (rec.pixels && rec.width && rec.height) {
				const swatches = extractPaletteFromPixels(rec.pixels, rec.width, rec.height, {
					algorithm: this.algorithm, excludeLightBg: this.excludeLightBg, excludeNeutral: this.excludeNeutral,
					excludeEdgeMix: this.excludeEdgeMix, sortMode: this.sortMode,
				});
				this.records.set(id, { ...rec, swatches, status: swatches.length ? 'ready' : 'empty' });
			} else if (rec.swatches.length) {
				this.records.set(id, { ...rec, swatches: sortPaletteSwatches(rec.swatches, this.sortMode) });
			}
		}
		this.renderList();
	}

	private sourceKeyFor(entryID: string): string {
		return `${this.paperMeta.attachmentID || 0}:${entryID}`;
	}

	private toggleSave(entryID: string, figureLabel: string, pageNumber: number, swatches: readonly PaletteColorSwatch[]): void {
		if (!this.store || !swatches.length) return;
		const key = this.sourceKeyFor(entryID);
		const existing = this.store.findBySourceKey(key);
		if (existing) { void this.store.removePalette(existing.id); return; }
		const name = pageNumber > 0 ? `${figureLabel} · P.${pageNumber}` : figureLabel;
		void this.store.savePalette({
			sourceKey: key, name, paperTitle: this.paperMeta.paperTitle,
			figureLabel, pageNumber, itemID: this.paperMeta.itemID, attachmentID: this.paperMeta.attachmentID, swatches,
		});
	}

	private ensurePanel(): HTMLElement | null {
		const sidebar = this.doc.getElementById?.('sidebarContent');
		if (!sidebar) return null;
		ensureColorPaletteStyles(this.doc);
		let panel = this.doc.getElementById?.(COLOR_PALETTE_PANEL_ID) as HTMLElement | null;
		if (panel) { this.panelEl = panel; return panel; }
		panel = this.doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		panel.id = COLOR_PALETTE_PANEL_ID;
		panel.setAttribute('role', 'tabpanel');
		panel.setAttribute('aria-labelledby', COLOR_PALETTE_BTN_CLASS);
		panel.setAttribute('aria-label', tLocale('配色参考', 'Color Palette Reference', this.doc));
		this.previousTab = findReaderSidebarTablist(this.doc)?.querySelector(`[aria-selected="true"]:not(.${COLOR_PALETTE_BTN_CLASS})`) ?? null;
		this.previousTab?.setAttribute('aria-selected', 'false');

		const header = buildPaletteHeader(this.doc, panel, {
			initialSearch: this.searchText, initialFormat: this.format, initialSort: this.sortMode, initialVision: this.vision,
			initialExcludeNeutral: this.excludeNeutral, initialExcludeLightBg: this.excludeLightBg,
			canReturn: this.canReturn, savedCount: this.store?.listSaved().length ?? 0,
			onSearch: (val) => { this.searchText = val; this.renderList(); },
			onSearchKey: (p, key) => {
				const first = p.querySelector<HTMLButtonElement>('.zbf-cp-swatch-row');
				if (!first) return;
				if (key === 'Enter') first.click();
				first.focus();
			},
			onBack: () => { this.onBack?.(); },
			onOpenLibrary: this.onOpenLibrary,
			onRefresh: () => {
				if (this.paperMeta.attachmentID > 0) void this.store?.clearPaperCache(this.paperMeta.attachmentID);
				this.clearCache(); this.onRefresh?.();
			},
			onClose: () => { this.hide(); },
			onFormat: (next) => { this.format = next; this.renderList(); },
			onSort: (next) => { this.sortMode = next; this.recomputeSwatches(); },
			onVision: (next) => { this.vision = next; this.renderList(); },
			onToggleNeutral: (next) => { this.excludeNeutral = next; this.recomputeSwatches(); },
			onToggleLightBg: (next) => { this.excludeLightBg = next; this.recomputeSwatches(); },
		});
		const list = createHtmlEl(this.doc, 'div', 'zbf-cp-list');
		panel.append(header, list);
		sidebar.appendChild(panel);
		this.panelEl = panel;
		return panel;
	}

	private renderList(): void {
		if (!this.resultsReady) return;
		const panel = this.ensurePanel();
		if (!panel) return;
		const list = panel.querySelector('.zbf-cp-list') as HTMLElement | null;
		if (!list) return;
		const prevScroll = list.scrollTop;
		list.textContent = '';

		const query = this.searchText.normalize('NFKC').toLowerCase().trim();
		const filtered = this.entries.filter((entry) => {
			if (!query) return true;
			const rec = this.records.get(entry.id);
			const colorText = rec?.swatches.map((s) => `${s.hex} ${s.rgb} ${s.hsl}`).join(' ') ?? '';
			return `${entry.label} ${entry.caption} ${colorText}`.toLowerCase().includes(query);
		});

		const doneCount = [...this.records.values()].filter((r) => r.status !== 'pending').length;
		const count = panel.querySelector('.zbf-cp-count');
		if (count) {
			count.textContent = doneCount < this.entries.length
				? tLocale(`分析中 ${doneCount}/${this.entries.length}`, `Analyzing ${doneCount}/${this.entries.length}`, this.doc)
				: tLocale(`${filtered.length} 图`, `${filtered.length} figs`, this.doc);
		}
		if (!filtered.length) {
			list.appendChild(createHtmlEl(this.doc, 'div', 'zbf-cp-empty', this.entries.length
				? tLocale('没有匹配的插图或色号', 'No matching figures or colors', this.doc)
				: tLocale('此 PDF 未检测到可提取配色的插图', 'No extractable figures found in this PDF', this.doc)));
			return;
		}
		const readyPalettes = filtered.map((e) => this.records.get(e.id)?.swatches ?? []).filter((s) => s.length > 0);
		if (!query && readyPalettes.length >= 2) {
			const merged = mergePaperPalettes(readyPalettes, { sortMode: this.sortMode, maxColors: 8 });
			if (merged.length) list.appendChild(buildSummaryPaletteCard(this.doc, merged, readyPalettes.length, {
				format: this.format, vision: this.vision, canSave: Boolean(this.store),
				saved: Boolean(this.store?.findBySourceKey(this.sourceKeyFor('summary'))), onCopy: this.onCopy,
				onToggleSave: () => { this.toggleSave('summary', tLocale('全文主色', 'Paper Summary', this.doc), 1, merged); },
			}));
		}

		for (const entry of filtered) {
			const rec = this.records.get(entry.id);
			if (!rec) continue;
			list.appendChild(buildFigurePaletteCard(this.doc, rec, {
				format: this.format, vision: this.vision, expanded: this.expandedPreviews.has(entry.id),
				saved: Boolean(this.store?.findBySourceKey(this.sourceKeyFor(entry.id))),
				onJump: this.onJump, onCopy: this.onCopy,
				onTogglePreview: (id) => { if (this.expandedPreviews.has(id)) this.expandedPreviews.delete(id); else this.expandedPreviews.add(id); this.renderList(); },
				onToggleSave: (r) => { this.toggleSave(r.entry.id, r.entry.label, r.entry.pageNumber, r.swatches); },
				onPickColor: (id, swatch) => { const t = this.records.get(id); if (t) { t.picked = swatch; this.renderList(); } },
				onAddPicked: (id, swatch) => { const t = this.records.get(id); if (t && !t.swatches.some((s) => s.hex === swatch.hex)) { t.swatches = [...t.swatches, swatch]; this.renderList(); } },
			}));
		}
		list.scrollTop = prevScroll;
	}
}
