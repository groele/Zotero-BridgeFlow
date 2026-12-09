import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import type { DailyDigestReadingNotes } from './daily-digest.ts';
import { renderCalendarDaysGrid, renderCalendarYearsGrid } from './calendar-grid.ts';
import { ensureDailyFolderStyles } from './calendar-styles.ts';
import {
	addSelectedItemsToDailyCollection,
	formatIsoDateKey,
	gotoDailyCollection,
	scanExistingDailyDates,
	type DailyHierarchyMode,
} from './collection-tree.ts';
import { openDailyCollectionInMatrix, openDailyCollectionInWorkspace } from './daily-bridges.ts';
import { createBridgeActionIcon, createChevronSvg, positionDailyPopup, showDailyFeedbackToast } from './daily-helpers.ts';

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

export class DailyFolderPopupController {
	private readonly win: Window;
	private readonly getConfig: () => DailyFolderPopupConfig;
	private readonly kernel?: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly getReadingNotes?: () => DailyDigestReadingNotes | undefined;
	private popupEl: HTMLElement | null = null;
	private ctxMenuEl: HTMLElement | null = null;
	private anchorEl: Element | null = null;
	private renderedDateKey = '';
	private refreshFn: ((forceRescan?: boolean) => void) | null = null;
	private cleanupFns: Array<() => void> = [];

	constructor(
		win: Window,
		getConfig: () => DailyFolderPopupConfig,
		kernel?: PluginKernel,
		clipboard?: UnifiedClipboardService,
		getReadingNotes?: () => DailyDigestReadingNotes | undefined,
	) {
		this.win = win;
		this.getConfig = getConfig;
		this.kernel = kernel;
		this.clipboard = clipboard;
		this.getReadingNotes = getReadingNotes;
	}

	isOpen(): boolean {
		return Boolean(this.popupEl && this.popupEl.isConnected);
	}

	refresh(forceRescan = true): void {
		if (!this.isOpen()) return;
		this.refreshFn?.(forceRescan);
	}

	refreshIfDateChanged(): void {
		if (!this.isOpen()) return;
		const nowKey = formatIsoDateKey(new Date());
		if (nowKey !== this.renderedDateKey) {
			this.refreshFn?.(true);
		}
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
		prevBtn.title = tLocale('上个月', 'Previous Month', doc);
		prevBtn.appendChild(createChevronSvg(doc, 'left'));
		const titleWrap = el(doc, 'div');
		titleWrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
		const titleBtn = el(doc, 'button');
		titleBtn.type = 'button';
		titleBtn.className = 'zbf-df-title-btn';
		titleBtn.title = tLocale('点击切换年份视图', 'Click to switch year', doc);
		const resetBtn = el(doc, 'button');
		resetBtn.type = 'button';
		resetBtn.className = 'zbf-df-reset-btn';
		resetBtn.textContent = tLocale('本月', 'Now', doc);
		titleWrap.append(titleBtn, resetBtn);
		const nextBtn = el(doc, 'button');
		nextBtn.type = 'button';
		nextBtn.className = 'zbf-df-nav-btn';
		nextBtn.title = tLocale('下个月', 'Next Month', doc);
		nextBtn.appendChild(createChevronSvg(doc, 'right'));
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
		const activePane = (this.win as any).ZoteroPane || (this.win as any).Zotero?.getActiveZoteroPane?.();
		const selectedCount = (activePane?.getSelectedItems?.() || []).length;
		fileBtn.textContent = selectedCount > 0
			? tLocale(`归档选中 (${selectedCount})`, `File (${selectedCount})`, doc)
			: tLocale('归档选中', 'File Selected', doc);
		fileBtn.disabled = selectedCount === 0;
		actionsRow.append(todayBtn, fileBtn);
		const hasWs = Boolean(this.kernel?.ports.get('workspace'));
		const hasVn = Boolean(this.kernel?.ports.get('visual-notes'));
		const bridgeRow = this.kernel && (hasWs || hasVn) ? el(doc, 'div') : null;
		if (bridgeRow && this.kernel) {
			bridgeRow.className = 'zbf-df-actions';
			const kernelRef = this.kernel;
			if (hasWs) {
				const wsBtn = el(doc, 'button');
				wsBtn.type = 'button';
				wsBtn.className = 'zbf-df-file-btn zbf-df-bridge-btn';
				wsBtn.setAttribute('data-df-action', 'workspace');
				wsBtn.title = tLocale('在工作区打开今日文献', "Open Today's Items in Workspace", doc);
				const wsLabel = el(doc, 'span');
				wsLabel.textContent = tLocale('今日工作区', "Today's Tabs", doc);
				wsBtn.append(createBridgeActionIcon(doc, 'workspace'), wsLabel);
				wsBtn.addEventListener('click', () => {
					void openDailyCollectionInWorkspace(kernelRef, this.win, new Date(), this.getConfig()).then((res) => {
						if (res.opened > 0) {
							this.close();
							showDailyFeedbackToast(this.win, doc, tLocale(`已在工作区打开 ${res.opened} 篇今日文献`, `Opened ${res.opened} today's items in Workspace`, doc));
						} else {
							syncHint(tLocale('今日文件夹暂无文献', "No items in today's folder", doc));
						}
					});
				});
				bridgeRow.appendChild(wsBtn);
			}
			if (hasVn) {
				const matrixBtn = el(doc, 'button');
				matrixBtn.type = 'button';
				matrixBtn.className = 'zbf-df-file-btn zbf-df-bridge-btn';
				matrixBtn.setAttribute('data-df-action', 'matrix');
				matrixBtn.title = tLocale('生成今日批注对比矩阵', "Generate Today's Annotation Matrix", doc);
				const matrixLabel = el(doc, 'span');
				matrixLabel.textContent = tLocale('今日批注矩阵', "Today's Matrix", doc);
				matrixBtn.append(createBridgeActionIcon(doc, 'matrix'), matrixLabel);
				matrixBtn.addEventListener('click', () => {
					void openDailyCollectionInMatrix(kernelRef, this.win, new Date(), this.getConfig()).then((count) => {
						if (count > 0) {
							this.close();
							showDailyFeedbackToast(this.win, doc, tLocale(`已生成今日批注对比矩阵（${count} 篇）`, `Opened annotation matrix (${count} items)`, doc));
						} else {
							syncHint(tLocale('今日文件夹暂无文献', "No items in today's folder", doc));
						}
					});
				});
				bridgeRow.appendChild(matrixBtn);
			}
		}
		const hintEl = el(doc, 'div');
		hintEl.className = 'zbf-df-hint';
		if (bridgeRow) footer.append(actionsRow, bridgeRow, hintEl);
		else footer.append(actionsRow, hintEl);

		popup.append(header, grid, yearsView, statsEl, footer);
		(doc.documentElement || doc.body).appendChild(popup);
		this.popupEl = popup;
		this.anchorEl = anchor;
		try { anchor?.setAttribute?.('aria-pressed', 'true'); } catch { /* ignore */ }
		positionDailyPopup(this.win, popup, anchor);

		const current = new Date();
		current.setDate(1);
		let viewMode: 'days' | 'years' = 'days';
		let existingMap = new Map<string, number>();
		this.renderedDateKey = formatIsoDateKey(new Date());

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

		const renderDays = () => {
			this.renderedDateKey = formatIsoDateKey(new Date());
			renderCalendarDaysGrid({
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
				readingNotes: this.getReadingNotes?.(),
				onOpenCtxMenu: (m) => { this.ctxMenuEl = m; },
				onCloseCtxMenu: closeCtxMenu,
				onClosePopup: () => this.close(),
				onHint: syncHint,
			});
		};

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
			void gotoDailyCollection(this.win, new Date(), { ...this.getConfig(), createIfMissing: true }).then((coll) => {
				this.close();
				if (coll) showDailyFeedbackToast(this.win, doc, tLocale('已跳转到今日文件夹', "Opened today's daily folder", doc));
			});
		});
		fileBtn.addEventListener('click', () => {
			void addSelectedItemsToDailyCollection(this.win, new Date(), this.getConfig()).then((res) => {
				if (res.collection) {
					this.close();
					showDailyFeedbackToast(this.win, doc, tLocale(`已归档 ${res.added} 篇文献到今日文件夹`, `Filed ${res.added} item(s) to today's folder`, doc));
				} else {
					syncHint(tLocale('请先在文献列表中选中至少一篇条目', 'Select at least one item first', doc));
				}
			});
		});

		let rescanSeq = 0;
		const runRescan = (forceRescan = true) => {
			if (!forceRescan) {
				if (viewMode === 'days') renderDays();
				return;
			}
			const seq = ++rescanSeq;
			const cfgNow = this.getConfig();
			void scanExistingDailyDates(this.win, cfgNow.rootName, cfgNow.dateFormat).then((map) => {
				if (!this.isOpen() || seq !== rescanSeq) return;
				existingMap = map;
				if (viewMode === 'days') renderDays();
			}).catch(() => {});
		};
		this.refreshFn = runRescan;

		syncHint();
		syncView();
		positionDailyPopup(this.win, popup, anchor);
		runRescan(true);

		const onMouseDown = (ev: MouseEvent) => {
			const target = ev.target as Node | null;
			if (this.ctxMenuEl && target && !this.ctxMenuEl.contains(target)) closeCtxMenu();
			if (target && !popup.contains(target) && !this.ctxMenuEl?.contains(target) && !anchor?.contains?.(target)) this.close();
		};
		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.key === 'Escape') {
				ev.preventDefault(); ev.stopPropagation();
				if (this.ctxMenuEl) closeCtxMenu();
				else this.close();
				return;
			}
			const tag = String((ev.target as Element | null)?.tagName || '').toLowerCase();
			if (tag === 'input' || tag === 'textarea' || (ev.target as HTMLElement | null)?.isContentEditable) return;
			if (viewMode === 'days' && ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); current.setMonth(current.getMonth() - 1); renderDays(); }
			else if (viewMode === 'days' && ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); current.setMonth(current.getMonth() + 1); renderDays(); }
		};
		const onReposition = () => { if (this.popupEl) positionDailyPopup(this.win, this.popupEl, anchor); };
		const onFocus = () => { this.refreshIfDateChanged(); };
		const midnightTimer = this.win.setInterval?.(() => { this.refreshIfDateChanged(); }, 60_000);
		doc.addEventListener('mousedown', onMouseDown, true);
		doc.addEventListener('keydown', onKeyDown, true);
		this.win.addEventListener('resize', onReposition);
		this.win.addEventListener('focus', onFocus);
		this.cleanupFns = [
			() => doc.removeEventListener('mousedown', onMouseDown, true),
			() => doc.removeEventListener('keydown', onKeyDown, true),
			() => this.win.removeEventListener('resize', onReposition),
			() => this.win.removeEventListener('focus', onFocus),
			() => { if (midnightTimer != null) this.win.clearInterval?.(midnightTimer); },
			() => { this.refreshFn = null; },
		];
	}

	close(): void {
		for (const fn of this.cleanupFns) { try { fn(); } catch { /* ignore */ } }
		this.cleanupFns = [];
		try { this.ctxMenuEl?.remove(); } catch { /* ignore */ }
		this.ctxMenuEl = null;
		try { this.popupEl?.remove(); } catch { /* ignore */ }
		this.popupEl = null;
		try { this.anchorEl?.setAttribute('aria-pressed', 'false'); } catch { /* ignore */ }
		this.anchorEl = null;
	}
}
