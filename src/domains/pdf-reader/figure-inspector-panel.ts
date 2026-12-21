import { tLocale } from '../../kernel/locale.ts';
import type { FigureThumbnail } from '../../services/host/reader-figure-thumbnail.ts';
import { FIGURE_INSPECTOR_CSS } from './figure-inspector-styles.ts';
import type { PdfFigureEntry } from '../../services/pdf-figures/figure-index-extract.ts';
import { applyBookmarkButtonState, buildFigureInspectorHeader } from './figure-inspector-header.ts';
import {
	bindFigureThumbnailList,
	buildBookmarkIcon,
	buildFigureInspectorIcon,
	buildFigureLibraryIcon,
	FIG_INSPECTOR_BTN_CLASS,
	FIG_INSPECTOR_PANEL_ID,
	findReaderSidebarTablist,
	mountFigureInspectorButton,
	summarizeCaptionLead,
	type FigureThumbnailRenderer,
	type FigureThumbnailSlot,
} from './figure-thumbnail-list.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIG_INSPECTOR_STYLE_ID = 'zbf-fig-inspector-style';
export {
	buildBookmarkIcon,
	buildFigureInspectorIcon,
	buildFigureLibraryIcon,
	FIG_INSPECTOR_BTN_CLASS,
	FIG_INSPECTOR_PANEL_ID,
	findReaderSidebarTablist,
	mountFigureInspectorButton,
	summarizeCaptionLead,
};

export interface FigurePanelBookmarkResult {
	readonly ok: boolean;
	readonly saved: boolean;
	readonly error?: string;
}

export function ensureFigureInspectorStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(FIG_INSPECTOR_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = FIG_INSPECTOR_STYLE_ID;
	style.textContent = FIGURE_INSPECTOR_CSS;
	head.appendChild(style);
}

export class FigureInspectorPanel {
	private readonly doc: Document;
	private readonly onJump: (entry: PdfFigureEntry) => void;
	private readonly onBack: () => void;
	private readonly onClose?: () => void;
	private readonly canOpenLibrary?: () => boolean;
	private readonly onOpenLibrary?: () => void;
	private readonly getLibraryCount?: () => number;
	private readonly canBookmark?: () => boolean;
	private readonly isBookmarked?: (entry: PdfFigureEntry) => boolean;
	private readonly onToggleBookmark?: (entry: PdfFigureEntry, cachedThumb?: FigureThumbnail) => Promise<FigurePanelBookmarkResult>;
	private panelEl: HTMLElement | null = null;
	private entries: readonly PdfFigureEntry[] = [];
	private filterKind: 'all' | 'figure' | 'table' = 'all';
	private searchText = '';
	private canReturn = false;
	private resultsReady = false;
	private activeEntryID: string | null = null;
	private thumbnailRenderer?: FigureThumbnailRenderer;
	private stopThumbnails?: ReturnType<typeof bindFigureThumbnailList>;
	private scanning = false;
	private renderedBookmarkState = false;
	private readonly thumbnailCache = new Map<string, FigureThumbnail>();
	private readonly inFlightBookmarks = new Set<string>();
	private previousTab: Element | null = null;

	constructor(doc: Document, opts: {
		onJump: (entry: PdfFigureEntry) => void;
		onBack: () => void;
		onClose?: () => void;
		canOpenLibrary?: () => boolean;
		onOpenLibrary?: () => void;
		getLibraryCount?: () => number;
		canBookmark?: () => boolean;
		isBookmarked?: (entry: PdfFigureEntry) => boolean;
		onToggleBookmark?: (entry: PdfFigureEntry, cachedThumb?: FigureThumbnail) => Promise<FigurePanelBookmarkResult>;
	}) {
		this.doc = doc; this.onJump = opts.onJump; this.onBack = opts.onBack; this.onClose = opts.onClose;
		this.canOpenLibrary = opts.canOpenLibrary; this.onOpenLibrary = opts.onOpenLibrary;
		this.getLibraryCount = opts.getLibraryCount; this.canBookmark = opts.canBookmark;
		this.isBookmarked = opts.isBookmarked; this.onToggleBookmark = opts.onToggleBookmark;
	}

	isOpen(): boolean { return Boolean(this.panelEl && this.panelEl.isConnected); }
	closeIfDetached(): void { if (this.panelEl && !this.panelEl.isConnected) this.hide(); }

	setCanReturn(canReturn: boolean): void {
		this.canReturn = canReturn;
		const backBtn = this.panelEl?.querySelector?.('.zbf-fi-back') as HTMLButtonElement | null;
		if (backBtn) backBtn.hidden = !canReturn;
		if (!canReturn) this.selectEntry(null);
	}

	showLoading(): void { this.showNotice(tLocale('正在扫描图表题注…', 'Scanning figures & tables…', this.doc)); }
	showError(message: string): void { this.showNotice(message); }

	private showNotice(message: string): void {
		this.resultsReady = false;
		this.stopThumbnails?.();
		this.stopThumbnails = undefined;
		const panel = this.ensurePanel();
		if (!panel) return;
		this.syncLibraryHeader();
		const status = panel.querySelector('.zbf-fi-count');
		if (status) status.textContent = '';
		const list = panel.querySelector?.('.zbf-fi-list') as HTMLElement | null;
		if (list) {
			const notice = this.el('div', 'zbf-fi-empty', message);
			notice.setAttribute('role', 'status');
			list.textContent = '';
			list.appendChild(notice);
		}
	}

	setEntries(entries: readonly PdfFigureEntry[], renderer?: FigureThumbnailRenderer, scanning = false): void {
		const continuing = this.resultsReady && this.thumbnailRenderer === renderer;
		const append = continuing && !this.searchText && this.filterKind === 'all' && this.entries.length > 0
			&& this.entries.every((entry, i) => entry === entries[i]);
		if (!continuing && (this.entries !== entries || this.thumbnailRenderer !== renderer)) this.thumbnailCache.clear();
		const previous = this.entries.length;
		this.entries = entries;
		this.thumbnailRenderer = renderer;
		this.resultsReady = true;
		this.scanning = scanning;
		this.panelEl?.setAttribute('aria-busy', String(scanning));
		this.renderList(append ? previous : 0, continuing);
	}

	refreshLibraryState(): void {
		if (!this.isOpen()) return;
		this.syncLibraryHeader();
		const allowBookmark = this.allowBookmark();
		if (this.resultsReady && allowBookmark !== this.renderedBookmarkState) {
			this.renderList(0, true);
			return;
		}
		if (!this.resultsReady || !allowBookmark || !this.isBookmarked) return;
		const byId = new Map(this.entries.map((entry) => [entry.id, entry]));
		this.panelEl?.querySelectorAll('.zbf-fi-bm').forEach((node) => {
			const btn = node as HTMLButtonElement;
			const id = btn.getAttribute('data-entry-id') || '';
			if (!id || this.inFlightBookmarks.has(id)) return;
			const entry = byId.get(id);
			if (entry) applyBookmarkButtonState(this.doc, btn, Boolean(this.isBookmarked?.(entry)));
		});
	}

	hide(): void {
		const hadPanel = Boolean(this.panelEl);
		this.stopThumbnails?.();
		this.stopThumbnails = undefined;
		this.inFlightBookmarks.clear();
		this.panelEl?.remove?.();
		this.panelEl = null;
		if (this.previousTab?.isConnected) this.previousTab.setAttribute('aria-selected', 'true');
		this.previousTab = null;
		if (hadPanel) this.onClose?.();
	}

	private allowOpenLibrary(): boolean { return Boolean(this.onOpenLibrary && (!this.canOpenLibrary || this.canOpenLibrary())); }
	private allowBookmark(): boolean { return Boolean(this.onToggleBookmark && (!this.canBookmark || this.canBookmark())); }

	private syncLibraryHeader(): void {
		const bar = this.panelEl?.querySelector?.('.zbf-fi-lib-bar') as HTMLElement | null;
		if (!bar) return;
		const visible = this.allowOpenLibrary();
		bar.hidden = !visible;
		if (!visible) return;
		const badge = bar.querySelector?.('.zbf-fi-lib-badge') as HTMLElement | null;
		if (badge) {
			const count = Math.max(0, Number(this.getLibraryCount?.() || 0));
			badge.textContent = count > 0 ? String(count) : '';
		}
	}

	private ensurePanel(): HTMLElement | null {
		const sidebar = this.doc.getElementById?.('sidebarContent');
		if (!sidebar) return null;
		ensureFigureInspectorStyles(this.doc);
		let panel = this.doc.getElementById?.(FIG_INSPECTOR_PANEL_ID) as HTMLElement | null;
		if (panel) { this.panelEl = panel; return panel; }
		panel = this.doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		panel.id = FIG_INSPECTOR_PANEL_ID;
		panel.setAttribute('role', 'tabpanel');
		panel.setAttribute('aria-labelledby', FIG_INSPECTOR_BTN_CLASS);
		this.previousTab = findReaderSidebarTablist(this.doc)?.querySelector('[aria-selected="true"]:not(.zbf-fig-inspector-btn)') ?? null;
		this.previousTab?.setAttribute('aria-selected', 'false');
		panel.setAttribute('aria-label', tLocale('图表目录', 'Figures & Tables', this.doc));

		const header = buildFigureInspectorHeader(this.doc, {
			initialSearch: this.searchText,
			initialFilter: this.filterKind,
			canReturn: this.canReturn,
			showLibrary: this.allowOpenLibrary(),
			libraryCount: Math.max(0, Number(this.getLibraryCount?.() || 0)),
			onOpenLibrary: () => { this.onOpenLibrary?.(); },
			onSearch: (val) => { this.searchText = val; this.renderList(); },
			onSearchKey: (key) => {
				const first = panel?.querySelector<HTMLButtonElement>('.zbf-fi-item');
				if (!first) return;
				if (key === 'Enter') first.click();
				first.focus();
			},
			onBack: () => { this.onBack(); },
			onClose: () => { this.hide(); },
			onFilter: (kind) => { this.filterKind = kind; this.renderList(); },
		});
		const list = this.el('div', 'zbf-fi-list');
		panel.append(header, list);
		sidebar.appendChild(panel);
		this.panelEl = panel;
		return panel;
	}

	private renderList(appendFrom = 0, preservePosition = false): void {
		if (!this.resultsReady) return;
		const panel = this.ensurePanel();
		if (!panel) return;
		this.syncLibraryHeader();
		const list = panel.querySelector?.('.zbf-fi-list') as HTMLElement | null;
		if (!list) return;
		const previousTop = preservePosition ? list.scrollTop : 0;
		if (!appendFrom) {
			this.stopThumbnails?.();
			this.stopThumbnails = undefined;
			list.textContent = '';
		}
		const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();
		const labelKey = (value: string) => normalize(value).replace(/[.\s]+/g, '').replace(/^figure(?=s?\d)/, 'fig');
		const query = normalize(this.searchText);
		const queryLabel = labelKey(query);
		const filtered = this.entries.filter((e) => {
			if (this.filterKind !== 'all' && e.kind !== this.filterKind) return false;
			return !query || normalize(`${e.label} ${e.caption} ${e.pageLabel ?? ''}`).includes(query)
				|| (queryLabel && labelKey(e.label).includes(queryLabel));
		});
		const count = panel.querySelector('.zbf-fi-count');
		if (count) {
			const visible = filtered.length === this.entries.length ? String(filtered.length) : `${filtered.length}/${this.entries.length}`;
			count.textContent = tLocale(`${visible} 项`, `${visible} results`, this.doc) + (this.scanning ? ' …' : '');
		}
		const allowBookmark = this.allowBookmark();
		this.renderedBookmarkState = allowBookmark;
		if (!filtered.length) {
			const empty = this.entries.length
				? tLocale('没有匹配项，试试其他关键词或分类', 'No matches. Try a different search or filter.', this.doc)
				: tLocale('此 PDF 未检测到可提取的图表题注', 'No extractable figure or table captions found in this PDF.', this.doc);
			list.appendChild(this.el('div', 'zbf-fi-empty', empty));
			return;
		}
		const renderer = this.thumbnailRenderer;
		const slots: FigureThumbnailSlot[] = [];
		for (const entry of filtered.slice(appendFrom)) {
			const row = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			row.type = 'button';
			row.className = 'zbf-fi-item';
			row.setAttribute('data-entry-id', entry.id);
			row.setAttribute('aria-current', String(entry.id === this.activeEntryID));
			const page = entry.pageLabel && entry.pageLabel !== String(entry.pageNumber)
				? `${entry.pageLabel} · P.${entry.pageNumber}`
				: `P.${entry.pageNumber}`;
			row.title = entry.caption ? `${entry.label} (${page})\n${entry.caption}` : `${entry.label} (${page})`;
			const top = this.el('div', 'zbf-fi-item-top');
			const labelWrap = this.el('span', 'zbf-fi-label-wrap');
			labelWrap.appendChild(this.el('span', 'zbf-fi-label', entry.label));
			if (renderer) {
				const frame = this.el('div', 'zbf-fi-thumb');
				frame.setAttribute('aria-busy', 'true');
				const note = this.el('span', 'zbf-fi-preview-note');
				row.appendChild(frame);
				labelWrap.appendChild(note);
				slots.push({ id: entry.id, target: entry, frame, note });
			}
			top.append(labelWrap, this.el('span', 'zbf-fi-page', page));
			row.appendChild(top);
			const shortCap = summarizeCaptionLead(entry.caption);
			if (shortCap) row.appendChild(this.el('div', 'zbf-fi-cap', shortCap));
			row.addEventListener('click', () => { this.selectEntry(entry.id); this.onJump(entry); });
			if (allowBookmark) {
				const card = this.el('div', 'zbf-fi-card');
				const bmBtn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
				bmBtn.type = 'button';
				bmBtn.className = 'zbf-fi-bm';
				bmBtn.setAttribute('data-entry-id', entry.id);
				applyBookmarkButtonState(this.doc, bmBtn, Boolean(this.isBookmarked?.(entry)));
				bmBtn.addEventListener('click', (ev) => {
					ev.preventDefault();
					ev.stopPropagation();
					void this.handleBookmarkClick(entry, bmBtn);
				});
				card.append(row, bmBtn);
				list.appendChild(card);
			} else {
				list.appendChild(row);
			}
		}
		if (!appendFrom) list.scrollTop = previousTop;
		if (renderer) {
			if (this.stopThumbnails) this.stopThumbnails.append(slots);
			else this.stopThumbnails = bindFigureThumbnailList(list, slots, renderer, this.thumbnailCache);
		}
	}

	private async handleBookmarkClick(entry: PdfFigureEntry, btn: HTMLButtonElement): Promise<void> {
		if (!this.onToggleBookmark || this.inFlightBookmarks.has(entry.id)) return;
		const prevSaved = btn.getAttribute('aria-pressed') === 'true';
		this.inFlightBookmarks.add(entry.id);
		btn.setAttribute('data-busy', 'true');
		applyBookmarkButtonState(this.doc, btn, !prevSaved);
		try {
			const res = await this.onToggleBookmark(entry, this.thumbnailCache.get(entry.id));
			if (res?.ok) {
				applyBookmarkButtonState(this.doc, btn, res.saved);
				this.syncLibraryHeader();
			} else {
				applyBookmarkButtonState(this.doc, btn, prevSaved, tLocale('保存失败，已恢复原状态', 'Save failed; reverted', this.doc));
			}
		} catch {
			applyBookmarkButtonState(this.doc, btn, prevSaved, tLocale('保存失败，已恢复原状态', 'Save failed; reverted', this.doc));
		} finally {
			this.inFlightBookmarks.delete(entry.id);
			btn.removeAttribute?.('data-busy');
		}
	}

	private selectEntry(id: string | null): void {
		this.activeEntryID = id;
		this.panelEl?.querySelectorAll('.zbf-fi-item').forEach((row) => {
			row.setAttribute('aria-current', String(id !== null && row.getAttribute('data-entry-id') === id));
		});
	}

	private el(tag: string, className: string, text?: string): HTMLElement {
		const node = this.doc.createElementNS(HTML_NS, tag) as HTMLElement;
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}
}
