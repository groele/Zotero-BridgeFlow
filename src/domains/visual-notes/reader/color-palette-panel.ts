import { tLocale } from '../../../kernel/locale.ts';
import type { FigureThumbnail } from '../../../services/host/reader-figure-thumbnail.ts';
import { makeAbortController } from '../../../services/pdf-cover-queue.ts';
import {
	extractPaletteFromPixels,
	mergePaperPalettes,
	sortPaletteSwatches,
	type ColorCodeFormat,
	type PaletteColorSwatch,
	type PaletteSortMode,
} from './color-palette-extract.ts';
import { buildPaletteHeader } from './color-palette-header.ts';
import { COLOR_PALETTE_CSS } from './color-palette-styles.ts';
import {
	buildCardActions,
	buildColorPaletteIcon,
	buildFigurePaletteCard,
	buildPaletteStrip,
	buildPaletteSwatchRows,
	COLOR_PALETTE_BTN_CLASS,
	COLOR_PALETTE_PANEL_ID,
	createHtmlEl,
	mountColorPaletteButton,
	type FigurePaletteRecord,
} from './color-palette-view.ts';
import type { PdfFigureEntry } from './figure-index-extract.ts';
import { findReaderSidebarTablist, type FigureThumbnailRenderer } from './figure-thumbnail-list.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const COLOR_PALETTE_STYLE_ID = 'zbf-color-palette-style';
export {
	buildColorPaletteIcon,
	COLOR_PALETTE_BTN_CLASS,
	COLOR_PALETTE_PANEL_ID,
	mountColorPaletteButton,
	type FigurePaletteRecord,
};

export function ensureColorPaletteStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(COLOR_PALETTE_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = COLOR_PALETTE_STYLE_ID;
	style.textContent = COLOR_PALETTE_CSS;
	head.appendChild(style);
}

export class ColorPalettePanel {
	private readonly doc: Document;
	private readonly onJump: (entry: PdfFigureEntry) => void;
	private readonly onBack?: () => void;
	private readonly onRefresh?: () => void;
	private readonly onCopy: (code: string) => boolean;
	private readonly onClose?: () => void;
	private panelEl: HTMLElement | null = null;
	private entries: readonly PdfFigureEntry[] = [];
	private records = new Map<string, FigurePaletteRecord>();
	private expandedPreviews = new Set<string>();
	private format: ColorCodeFormat = 'hex';
	private sortMode: PaletteSortMode = 'ratio';
	private excludeLightBg = true;
	private excludeNeutral = true;
	private canReturn = false;
	private searchText = '';
	private resultsReady = false;
	private cacheAttachmentID = -1;
	private extractionAbort: AbortController | null = null;
	private previousTab: Element | null = null;

	constructor(
		doc: Document,
		opts: {
			onJump: (entry: PdfFigureEntry) => void;
			onCopy: (code: string) => boolean;
			onBack?: () => void;
			onRefresh?: () => void;
			onClose?: () => void;
		},
	) {
		this.doc = doc;
		this.onJump = opts.onJump;
		this.onCopy = opts.onCopy;
		this.onBack = opts.onBack;
		this.onRefresh = opts.onRefresh;
		this.onClose = opts.onClose;
	}

	isOpen(): boolean { return Boolean(this.panelEl && this.panelEl.isConnected); }

	hasCachedResults(attachmentID: number): boolean {
		return this.resultsReady
			&& this.cacheAttachmentID === attachmentID
			&& this.entries.length > 0
			&& [...this.records.values()].every((r) => r.status !== 'pending');
	}

	reopenCached(): void {
		if (!this.resultsReady) return;
		this.ensurePanel();
		this.renderList();
	}

	clearCache(): void {
		this.cacheAttachmentID = -1;
		this.resultsReady = false;
		this.entries = [];
		this.records.clear();
		this.expandedPreviews.clear();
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
		attachmentID = 0,
	): void {
		this.extractionAbort?.abort();
		this.extractionAbort = null;
		this.cacheAttachmentID = attachmentID;
		this.entries = entries;
		this.records.clear();
		this.expandedPreviews.clear();
		for (const entry of entries) {
			const seeded = precomputed?.get(entry.id);
			this.records.set(entry.id, {
				entry,
				thumbnailUrl: seeded?.thumbnailUrl,
				swatches: seeded ? sortPaletteSwatches(seeded.swatches, this.sortMode) : [],
				status: seeded ? (seeded.swatches.length ? 'ready' : 'empty') : 'pending',
			});
		}
		this.resultsReady = true;
		this.renderList();
		if (renderer && entries.length) void this.extractAllPending(renderer);
	}

	hide(): void {
		const hadPanel = Boolean(this.panelEl);
		this.extractionAbort?.abort();
		this.extractionAbort = null;
		this.panelEl?.remove?.();
		this.panelEl = null;
		if (this.previousTab?.isConnected) this.previousTab.setAttribute('aria-selected', 'true');
		this.previousTab = null;
		if (hadPanel) this.onClose?.();
	}

	private showNotice(message: string): void {
		this.resultsReady = false;
		const panel = this.ensurePanel();
		if (!panel) return;
		const count = panel.querySelector('.zbf-cp-count');
		if (count) count.textContent = '';
		const list = panel.querySelector('.zbf-cp-list') as HTMLElement | null;
		if (list) {
			const notice = createHtmlEl(this.doc, 'div', 'zbf-cp-empty', message);
			notice.setAttribute('role', 'status');
			list.textContent = '';
			list.appendChild(notice);
		}
	}

	private async extractAllPending(renderer: FigureThumbnailRenderer): Promise<void> {
		const controller = makeAbortController(this.doc.defaultView);
		this.extractionAbort = controller;
		for (const entry of this.entries) {
			if (controller.signal.aborted || !this.isOpen()) return;
			const rec = this.records.get(entry.id);
			if (!rec || rec.status !== 'pending') continue;
			try {
				const thumb: FigureThumbnail | null = await renderer(entry, controller.signal);
				if (controller.signal.aborted || !this.isOpen()) return;
				if (thumb?.pixels && thumb.width && thumb.height) {
					const swatches = extractPaletteFromPixels(thumb.pixels, thumb.width, thumb.height, {
						excludeLightBg: this.excludeLightBg,
						excludeNeutral: this.excludeNeutral,
						sortMode: this.sortMode,
					});
					this.records.set(entry.id, {
						entry, thumbnailUrl: thumb.url, pixels: thumb.pixels, width: thumb.width, height: thumb.height,
						swatches, status: swatches.length ? 'ready' : 'empty',
					});
				} else {
					this.records.set(entry.id, { entry, thumbnailUrl: thumb?.url, swatches: [], status: 'empty' });
				}
			} catch {
				if (controller.signal.aborted) return;
				this.records.set(entry.id, { entry, swatches: [], status: 'empty' });
			}
			this.renderList();
		}
	}

	private recomputeSwatches(): void {
		for (const [id, rec] of this.records.entries()) {
			if (rec.pixels && rec.width && rec.height) {
				const swatches = extractPaletteFromPixels(rec.pixels, rec.width, rec.height, {
					excludeLightBg: this.excludeLightBg,
					excludeNeutral: this.excludeNeutral,
					sortMode: this.sortMode,
				});
				this.records.set(id, { ...rec, swatches, status: swatches.length ? 'ready' : 'empty' });
			} else if (rec.swatches.length) {
				this.records.set(id, { ...rec, swatches: sortPaletteSwatches(rec.swatches, this.sortMode) });
			}
		}
		this.renderList();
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
			initialSearch: this.searchText,
			initialFormat: this.format,
			initialSort: this.sortMode,
			initialExcludeNeutral: this.excludeNeutral,
			initialExcludeLightBg: this.excludeLightBg,
			canReturn: this.canReturn,
			onSearch: (val) => { this.searchText = val; this.renderList(); },
			onSearchKey: (p, key) => {
				const first = p.querySelector<HTMLButtonElement>('.zbf-cp-swatch-row');
				if (!first) return;
				if (key === 'Enter') first.click();
				first.focus();
			},
			onBack: () => { this.onBack?.(); },
			onRefresh: () => { this.clearCache(); this.onRefresh?.(); },
			onClose: () => { this.hide(); },
			onFormat: (next) => { this.format = next; this.renderList(); },
			onSort: (next) => { this.sortMode = next; this.recomputeSwatches(); },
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
			const msg = this.entries.length
				? tLocale('没有匹配的插图或色号', 'No matching figures or colors', this.doc)
				: tLocale('此 PDF 未检测到可提取配色的插图', 'No extractable figures found in this PDF', this.doc);
			list.appendChild(createHtmlEl(this.doc, 'div', 'zbf-cp-empty', msg));
			return;
		}

		const readyPalettes = filtered.map((e) => this.records.get(e.id)?.swatches ?? []).filter((s) => s.length > 0);
		if (!query && readyPalettes.length >= 2) {
			const merged = mergePaperPalettes(readyPalettes, { sortMode: this.sortMode, maxColors: 8 });
			if (merged.length) {
				const card = createHtmlEl(this.doc, 'div', 'zbf-cp-card zbf-cp-card-summary');
				const head = createHtmlEl(this.doc, 'div', 'zbf-cp-card-head');
				head.append(
					createHtmlEl(this.doc, 'span', 'zbf-cp-label', tLocale(`全文主色汇总（${readyPalettes.length} 图）`, `Paper Palette (${readyPalettes.length} figs)`, this.doc)),
					buildCardActions(this.doc, merged, this.format, this.onCopy),
				);
				card.append(head, buildPaletteStrip(this.doc, merged, this.format, this.onCopy), buildPaletteSwatchRows(this.doc, merged, this.format, this.onCopy));
				list.appendChild(card);
			}
		}

		for (const entry of filtered) {
			const rec = this.records.get(entry.id);
			if (!rec) continue;
			list.appendChild(buildFigurePaletteCard(this.doc, rec, this.format, this.expandedPreviews.has(entry.id), {
				onJump: this.onJump,
				onCopy: this.onCopy,
				onTogglePreview: (id) => {
					if (this.expandedPreviews.has(id)) this.expandedPreviews.delete(id);
					else this.expandedPreviews.add(id);
					this.renderList();
				},
			}));
		}
		list.scrollTop = prevScroll;
	}
}
