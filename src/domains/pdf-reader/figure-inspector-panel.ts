import { tLocale } from '../../kernel/locale.ts';
import type { FigureThumbnail } from '../../services/host/reader-figure-thumbnail.ts';
import { FIGURE_INSPECTOR_CSS } from './figure-inspector-styles.ts';
import type { PdfFigureEntry } from '../../services/pdf-figures/figure-index-extract.ts';
import {
	bindFigureThumbnailList,
	buildFigureInspectorIcon,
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
	buildFigureInspectorIcon,
	FIG_INSPECTOR_BTN_CLASS,
	FIG_INSPECTOR_PANEL_ID,
	findReaderSidebarTablist,
	mountFigureInspectorButton,
	summarizeCaptionLead,
};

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
	private readonly thumbnailCache = new Map<string, FigureThumbnail>();
	private previousTab: Element | null = null;

	constructor(doc: Document, opts: { onJump: (entry: PdfFigureEntry) => void; onBack: () => void; onClose?: () => void }) {
		this.doc = doc;
		this.onJump = opts.onJump;
		this.onBack = opts.onBack;
		this.onClose = opts.onClose;
	}

	isOpen(): boolean {
		return Boolean(this.panelEl && this.panelEl.isConnected);
	}

	closeIfDetached(): void {
		if (this.panelEl && !this.panelEl.isConnected) this.hide();
	}

	setCanReturn(canReturn: boolean): void {
		this.canReturn = canReturn;
		const backBtn = this.panelEl?.querySelector?.('.zbf-fi-back') as HTMLButtonElement | null;
		if (backBtn) backBtn.hidden = !canReturn;
		if (!canReturn) this.selectEntry(null);
	}

	showLoading(): void {
		this.showNotice(tLocale('正在扫描图表题注…', 'Scanning figures & tables…', this.doc));
	}

	showError(message: string): void {
		this.showNotice(message);
	}

	private showNotice(message: string): void {
		this.resultsReady = false;
		this.stopThumbnails?.();
		this.stopThumbnails = undefined;
		const panel = this.ensurePanel();
		if (!panel) return;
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
		if (!continuing && this.entries !== entries) this.thumbnailCache.clear();
		const previous = this.entries.length;
		this.entries = entries;
		this.thumbnailRenderer = renderer;
		this.resultsReady = true;
		this.scanning = scanning;
		this.panelEl?.setAttribute('aria-busy', String(scanning));
		this.renderList(append ? previous : 0, continuing);
	}

	hide(): void {
		const hadPanel = Boolean(this.panelEl);
		this.stopThumbnails?.();
		this.stopThumbnails = undefined;
		this.panelEl?.remove?.();
		this.panelEl = null;
		if (this.previousTab?.isConnected) this.previousTab.setAttribute('aria-selected', 'true');
		this.previousTab = null;
		if (hadPanel) this.onClose?.();
	}

	private ensurePanel(): HTMLElement | null {
		const sidebar = this.doc.getElementById?.('sidebarContent');
		if (!sidebar) return null;
		ensureFigureInspectorStyles(this.doc);
		let panel = this.doc.getElementById?.(FIG_INSPECTOR_PANEL_ID) as HTMLElement | null;
		if (panel) {
			this.panelEl = panel;
			return panel;
		}
		panel = this.doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		panel.id = FIG_INSPECTOR_PANEL_ID;
		panel.setAttribute('role', 'tabpanel');
		panel.setAttribute('aria-labelledby', FIG_INSPECTOR_BTN_CLASS);
		this.previousTab = findReaderSidebarTablist(this.doc)?.querySelector('[aria-selected="true"]:not(.zbf-fig-inspector-btn)') ?? null;
		this.previousTab?.setAttribute('aria-selected', 'false');

		panel.setAttribute('aria-label', tLocale('图表目录', 'Figures & Tables', this.doc));
		const header = this.el('div', 'zbf-fi-header');
		const controls = this.el('div', 'zbf-fi-controls');
		const search = this.doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		search.type = 'search';
		search.className = 'zbf-fi-search';
		search.placeholder = tLocale('筛选图表或关键词…', 'Filter figure/table…', this.doc);
		search.setAttribute('aria-label', search.placeholder);
		search.value = this.searchText;
		search.addEventListener('input', () => {
			this.searchText = search.value;
			this.renderList();
		});
		search.addEventListener('keydown', (event) => {
			if (event.isComposing || (event.key !== 'ArrowDown' && event.key !== 'Enter')) return;
			const first = panel.querySelector<HTMLButtonElement>('.zbf-fi-item');
			if (!first) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.key === 'Enter') first.click();
			first.focus();
		});

		const backBtn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		backBtn.type = 'button';
		backBtn.className = 'zbf-fi-back';
		backBtn.textContent = tLocale('← 返回', '← Back', this.doc);
		backBtn.title = tLocale('返回跳转前的阅读位置', 'Return to previous reading position', this.doc);
		backBtn.hidden = !this.canReturn;
		backBtn.addEventListener('click', () => { this.onBack(); });

		const closeBtn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		closeBtn.type = 'button';
		closeBtn.className = 'zbf-fi-close';
		closeBtn.textContent = '✕';
		closeBtn.title = tLocale('关闭图表目录', 'Close figures and tables', this.doc);
		closeBtn.setAttribute('aria-label', closeBtn.title);
		closeBtn.addEventListener('click', () => { this.hide(); });
		controls.append(search, backBtn, closeBtn);

		const tabs = this.el('div', 'zbf-fi-tabs');
		const tabSpecs: ReadonlyArray<{ kind: 'all' | 'figure' | 'table'; label: string }> = [
			{ kind: 'all', label: tLocale('全部', 'All', this.doc) },
			{ kind: 'figure', label: tLocale('插图', 'Figures', this.doc) },
			{ kind: 'table', label: tLocale('表格', 'Tables', this.doc) },
		];
		for (const spec of tabSpecs) {
			const tb = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			tb.type = 'button';
			tb.className = 'zbf-fi-tab';
			tb.setAttribute('aria-pressed', String(this.filterKind === spec.kind));
			tb.textContent = spec.label;
			tb.addEventListener('click', () => {
				this.filterKind = spec.kind;
				tabs.querySelectorAll('.zbf-fi-tab').forEach((b) => b.setAttribute('aria-pressed', String(b === tb)));
				this.renderList();
			});
			tabs.appendChild(tb);
		}

		const list = this.el('div', 'zbf-fi-list');
		const count = this.el('div', 'zbf-fi-count');
		count.setAttribute('role', 'status');
		const filter = this.el('div', 'zbf-fi-filter');
		filter.append(tabs, count);
		header.append(controls, filter);
		panel.append(header, list);
		sidebar.appendChild(panel);
		this.panelEl = panel;
		return panel;
	}

	private renderList(appendFrom = 0, preservePosition = false): void {
		if (!this.resultsReady) return;
		const panel = this.ensurePanel();
		if (!panel) return;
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
			const hasDistinctLabel = Boolean(entry.pageLabel && entry.pageLabel !== String(entry.pageNumber));
			const page = hasDistinctLabel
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
			row.addEventListener('click', () => {
				this.selectEntry(entry.id);
				this.onJump(entry);
			});
			list.appendChild(row);
		}
		if (!appendFrom) list.scrollTop = previousTop;
		if (renderer) {
			if (this.stopThumbnails) this.stopThumbnails.append(slots);
			else this.stopThumbnails = bindFigureThumbnailList(list, slots, renderer, this.thumbnailCache);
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
