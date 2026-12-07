import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { renderCalendarDaysGrid, renderCalendarYearsGrid } from './calendar-grid.ts';
import { ensureDailyFolderStyles } from './calendar-styles.ts';
import {
	addSelectedItemsToDailyCollection,
	gotoDailyCollection,
	scanExistingDailyDates,
	type DailyHierarchyMode,
} from './collection-tree.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const DAILY_FOLDER_POPUP_ID = 'zbf-daily-folder-popup';

export interface DailyFolderPopupConfig {
	readonly rootName: string;
	readonly dateFormat: string;
	readonly hierarchyMode?: DailyHierarchyMode;
	readonly createOnDateClick: boolean;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K): HTMLElementTagNameMap[K] {
	return doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
}

function positionPopup(win: Window, popup: HTMLElement, anchor: Element | null): void {
	const vw = win.innerWidth || 1200;
	const vh = win.innerHeight || 800;
	const pw = 304;
	const ph = 340;
	let left = vw - pw - 16;
	let top = 56;
	if (anchor && typeof anchor.getBoundingClientRect === 'function') {
		const rect = anchor.getBoundingClientRect();
		if (rect.width > 0 || rect.height > 0) {
			left = rect.left;
			top = rect.bottom + 6;
			if (left + pw > vw - 8) left = vw - pw - 8;
			if (top + ph > vh - 8) top = Math.max(8, rect.top - ph - 6);
		}
	}
	popup.style.left = `${Math.max(8, Math.round(left))}px`;
	popup.style.top = `${Math.max(8, Math.round(top))}px`;
}

export class DailyFolderPopupController {
	private readonly win: Window;
	private readonly getConfig: () => DailyFolderPopupConfig;
	private readonly kernel?: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private popupEl: HTMLElement | null = null;
	private ctxMenuEl: HTMLElement | null = null;
	private anchorEl: Element | null = null;
	private cleanupFns: Array<() => void> = [];

	constructor(
		win: Window,
		getConfig: () => DailyFolderPopupConfig,
		kernel?: PluginKernel,
		clipboard?: UnifiedClipboardService,
	) {
		this.win = win;
		this.getConfig = getConfig;
		this.kernel = kernel;
		this.clipboard = clipboard;
	}

	isOpen(): boolean {
		return Boolean(this.popupEl && this.popupEl.isConnected);
	}

	toggle(anchor: Element | null): void {
		if (this.isOpen()) {
			this.close();
			return;
		}
		this.open(anchor);
	}

	open(anchor: Element | null): void {
		this.close();
		const doc = this.win.document;
		if (!doc) return;
		ensureDailyFolderStyles(doc);

		const popup = el(doc, 'div');
		popup.id = DAILY_FOLDER_POPUP_ID;
		popup.className = 'zbf-df-popup';

		const header = el(doc, 'div');
		header.className = 'zbf-df-header';
		const prevBtn = el(doc, 'button');
		prevBtn.type = 'button';
		prevBtn.className = 'zbf-df-nav-btn';
		prevBtn.textContent = '◀';
		const titleWrap = el(doc, 'div');
		titleWrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
		const titleBtn = el(doc, 'button');
		titleBtn.type = 'button';
		titleBtn.className = 'zbf-df-title-btn';
		const resetBtn = el(doc, 'button');
		resetBtn.type = 'button';
		resetBtn.className = 'zbf-df-reset-btn';
		resetBtn.textContent = tLocale('本月', 'Now', doc);
		titleWrap.append(titleBtn, resetBtn);
		const nextBtn = el(doc, 'button');
		nextBtn.type = 'button';
		nextBtn.className = 'zbf-df-nav-btn';
		nextBtn.textContent = '▶';
		header.append(prevBtn, titleWrap, nextBtn);

		const grid = el(doc, 'div');
		grid.className = 'zbf-df-grid';
		const yearsView = el(doc, 'div');
		yearsView.className = 'zbf-df-years';
		yearsView.style.display = 'none';

		const footer = el(doc, 'div');
		footer.className = 'zbf-df-footer';
		const statsEl = el(doc, 'div');
		statsEl.className = 'zbf-df-stats';
		const actionsRow = el(doc, 'div');
		actionsRow.className = 'zbf-df-actions';
		const todayBtn = el(doc, 'button');
		todayBtn.type = 'button';
		todayBtn.className = 'zbf-df-today-btn';
		todayBtn.textContent = tLocale('今日文件夹', "Today's Folder", doc);
		const fileBtn = el(doc, 'button');
		fileBtn.type = 'button';
		fileBtn.className = 'zbf-df-file-btn';
		const selectedCount = ((this.win as any).Zotero?.getActiveZoteroPane?.()?.getSelectedItems?.() || []).length;
		fileBtn.textContent = selectedCount > 0
			? tLocale(`归档选中 (${selectedCount})`, `File (${selectedCount})`, doc)
			: tLocale('归档选中', 'File Selected', doc);
		fileBtn.disabled = selectedCount === 0;
		actionsRow.append(todayBtn, fileBtn);
		const hintEl = el(doc, 'div');
		hintEl.className = 'zbf-df-hint';
		footer.append(actionsRow, hintEl);

		popup.append(header, grid, yearsView, statsEl, footer);
		(doc.documentElement || doc.body).appendChild(popup);
		this.popupEl = popup;
		this.anchorEl = anchor;
		try { anchor?.setAttribute?.('aria-pressed', 'true'); } catch { /* ignore */ }
		positionPopup(this.win, popup, anchor);

		const current = new Date();
		current.setDate(1);
		let viewMode: 'days' | 'years' = 'days';
		let existingMap = new Map<string, number>();

		const syncHint = (custom?: string) => {
			if (custom !== undefined) {
				hintEl.textContent = custom;
				return;
			}
			const cfg = this.getConfig();
			hintEl.textContent = cfg.createOnDateClick
				? tLocale('点击跳转/新建 · Alt+点击归档选中 · Esc', 'Click to open/create · Alt+Click files · Esc', doc)
				: tLocale('点击跳转 · Shift新建 · Alt+点击归档选中', 'Click open · Shift create · Alt file selected', doc);
		};

		const closeCtxMenu = () => {
			if (this.ctxMenuEl) {
				try { this.ctxMenuEl.remove(); } catch { /* ignore */ }
				this.ctxMenuEl = null;
			}
		};

		const renderDays = () => renderCalendarDaysGrid({
			win: this.win,
			doc,
			grid,
			statsEl,
			titleBtn,
			resetBtn,
			current,
			existingMap,
			cfg: this.getConfig(),
			kernel: this.kernel,
			clipboard: this.clipboard,
			onOpenCtxMenu: (m) => { this.ctxMenuEl = m; },
			onCloseCtxMenu: closeCtxMenu,
			onClosePopup: () => this.close(),
			onHint: syncHint,
		});

		const syncView = () => {
			const isDays = viewMode === 'days';
			grid.style.display = isDays ? 'grid' : 'none';
			yearsView.style.display = isDays ? 'none' : 'grid';
			statsEl.style.display = isDays ? 'flex' : 'none';
			prevBtn.style.visibility = isDays ? 'visible' : 'hidden';
			nextBtn.style.visibility = isDays ? 'visible' : 'hidden';
			if (isDays) renderDays();
			else renderCalendarYearsGrid({
				doc,
				yearsView,
				current,
				onSelectYear: (yr) => { current.setFullYear(yr); viewMode = 'days'; syncView(); },
			});
		};

		titleBtn.addEventListener('click', () => { viewMode = viewMode === 'days' ? 'years' : 'days'; syncView(); });
		prevBtn.addEventListener('click', () => { current.setMonth(current.getMonth() - 1); renderDays(); });
		nextBtn.addEventListener('click', () => { current.setMonth(current.getMonth() + 1); renderDays(); });
		resetBtn.addEventListener('click', () => {
			const nowRef = new Date();
			current.setFullYear(nowRef.getFullYear(), nowRef.getMonth(), 1);
			viewMode = 'days';
			syncView();
		});
		todayBtn.addEventListener('click', () => {
			void gotoDailyCollection(this.win, new Date(), { ...this.getConfig(), createIfMissing: true }).then(() => this.close());
		});
		fileBtn.addEventListener('click', () => {
			void addSelectedItemsToDailyCollection(this.win, new Date(), this.getConfig()).then((res) => {
				if (res.collection) this.close();
				else syncHint(tLocale('请先在文献列表中选中至少一篇条目', 'Select at least one item first', doc));
			});
		});

		syncHint();
		syncView();
		const cfg = this.getConfig();
		void scanExistingDailyDates(this.win, cfg.rootName, cfg.dateFormat).then((map) => {
			if (!this.isOpen()) return;
			existingMap = map;
			if (viewMode === 'days') renderDays();
		});

		const onMouseDown = (ev: MouseEvent) => {
			const target = ev.target as Node | null;
			if (this.ctxMenuEl && target && !this.ctxMenuEl.contains(target)) closeCtxMenu();
			if (target && !popup.contains(target) && !this.ctxMenuEl?.contains(target) && target !== anchor) this.close();
		};
		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.key === 'Escape') this.close();
			else if (viewMode === 'days' && ev.key === 'ArrowLeft') { current.setMonth(current.getMonth() - 1); renderDays(); }
			else if (viewMode === 'days' && ev.key === 'ArrowRight') { current.setMonth(current.getMonth() + 1); renderDays(); }
		};
		const onReposition = () => { if (this.popupEl) positionPopup(this.win, this.popupEl, anchor); };
		doc.addEventListener('mousedown', onMouseDown, true);
		doc.addEventListener('keydown', onKeyDown, true);
		this.win.addEventListener('resize', onReposition);
		this.cleanupFns = [
			() => doc.removeEventListener('mousedown', onMouseDown, true),
			() => doc.removeEventListener('keydown', onKeyDown, true),
			() => this.win.removeEventListener('resize', onReposition),
		];
	}

	close(): void {
		for (const fn of this.cleanupFns) {
			try { fn(); } catch { /* ignore */ }
		}
		this.cleanupFns = [];
		if (this.ctxMenuEl) {
			try { this.ctxMenuEl.remove(); } catch { /* ignore */ }
			this.ctxMenuEl = null;
		}
		if (this.popupEl) {
			try { this.popupEl.remove(); } catch { /* ignore */ }
			this.popupEl = null;
		}
		if (this.anchorEl) {
			try { this.anchorEl.setAttribute('aria-pressed', 'false'); } catch { /* ignore */ }
			this.anchorEl = null;
		}
	}
}
