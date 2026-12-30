import { reviewDailyRepair } from './daily-reconcile.ts';
import { waitForFiling } from './filing.ts';
import { makeAbortController } from '../../kernel/abort-controller.ts';
import { DisposableStack } from '../../kernel/disposable.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { DomainModule } from '../../kernel/types.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { insertInMainToolbarSlot } from '../../services/main-toolbar-slot.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import { DailyFolderPopupController } from './calendar-popup.ts';
import { ensureDailyFolderStyles } from './calendar-styles.ts';
import {
	addSelectedItemsToDailyCollection,
	fileItemsToDailyCollection,
	formatIsoDateKey,
	gotoDailyCollection,
	type DailyHierarchyMode,
} from './collection-tree.ts';
import {
	backfillDailyCollectionsByDateAdded,
	buildDailyReadingDigestMarkdown,
	type DailyDigestReadingNotes,
} from './daily-digest.ts';
import { openDailyCollectionInMatrix, openDailyCollectionInWorkspace } from './daily-bridges.ts';
import { createCalendarSvg, findDailyToolbar, resolveItemAddedDate } from './daily-helpers.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const XUL_NS = 'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul';
export const DAILY_FOLDER_BUTTON_ID = 'zbf-daily-folder-btn';
export const DAILY_FOLDER_MENUITEM_ID = 'zbf-daily-folder-itemmenu';

export class DailyFolderDomainModule implements DomainModule {
	public readonly id = 'daily-folder' as const;
	public readonly enabledPref = 'modules.dailyFolder.enable';
	/** Wait for the already queued write before editing the same item. False means that write failed. */
	public readonly waitForFiling = waitForFiling;
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly getReadingNotes: () => DailyDigestReadingNotes | undefined;
	private readonly life = new DisposableStack();
	private readonly windows = new Map<Window, { popup: DailyFolderPopupController; button: Element | null; menuItem: Element | null; keyCleanup?: () => void }>();
	private active = false;

	constructor(
		kernel: PluginKernel,
		clipboardOrServices?: UnifiedClipboardService | Pick<ServiceContainer, 'clipboard' | 'getFallbackReadingDataSource'>,
	) {
		this.kernel = kernel;
		if (clipboardOrServices && 'clipboard' in clipboardOrServices) {
			this.clipboard = clipboardOrServices.clipboard;
			this.getReadingNotes = () => clipboardOrServices.getFallbackReadingDataSource();
		} else {
			this.clipboard = clipboardOrServices;
			this.getReadingNotes = () => undefined;
		}
	}

	isActive(): boolean {
		return this.active;
	}

	public getConfig() {
		return {
			rootName: String(this.kernel.prefs.get('dailyFolder.rootCollectionName') || 'Daily Folder').trim() || 'Daily Folder',
			dateFormat: 'YYYY-MM-DD',
			hierarchyMode: 'year-month-day' as DailyHierarchyMode,
			createOnDateClick: Boolean(this.kernel.prefs.get('dailyFolder.createOnDateClick')),
		};
	}

	async backfillRecentDays(days: number, win?: Window | null): Promise<{ failed: number[]; scanned: number; filed: number; collectionsCreated: number }> {
		const targetWin = win || [...this.windows.keys()][0];
		if (!targetWin) return { failed: [], scanned: 0, filed: 0, collectionsCreated: 0 };
		return backfillDailyCollectionsByDateAdded(targetWin, days, this.getConfig());
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.life.reset();
		this.life.add(
			this.kernel.commands.register({
				id: 'daily-folder.commands',
				owner: 'daily-folder',
				priority: 40,
				build: (win, doc) => [
					{
						id: 'cmd:open-daily-folder-calendar',
						title: tLocale('> 打开每日文件夹日历', '> Open Daily Folder Calendar', doc),
						subtitle: tLocale('按日历视图快速创建或跳转到每日文献集合', 'Browse or create daily Zotero collections from a calendar', doc),
						badge: tLocale('日历', 'Daily', doc),
						keywords: 'daily folder calendar date today 每日文件夹 日历 今日',
						action: () => {
							const st = this.windows.get(win);
							st?.popup.toggle(st.button);
						},
					},
					{
						id: 'cmd:goto-today-folder',
						title: tLocale('> 跳转到今日文件夹', "> Go to Today's Folder", doc),
						subtitle: tLocale('自动创建并选中今天的 YYYY/YYYY-MM/YYYY-MM-DD 集合', 'Create (if missing) and select today’s daily collection', doc),
						badge: tLocale('今日', 'Today', doc),
						keywords: 'today daily folder collection 今日 文件夹',
						action: () => {
							const cfg = this.getConfig();
							void gotoDailyCollection(win, new Date(), { ...cfg, createIfMissing: true });
						},
					},
					{
						id: 'cmd:add-selected-to-today-folder',
						title: tLocale('> 将选中文献归档到今日文件夹', "> File Selected Items to Today's Folder", doc),
						subtitle: tLocale('创建今日集合并将当前选中的文献条目加入其中', 'Create today’s daily collection and add selected items', doc),
						badge: tLocale('归档', 'File', doc),
						keywords: 'file add selected today daily folder 归档 今日 选中',
						action: () => {
							const cfg = this.getConfig();
							void addSelectedItemsToDailyCollection(win, new Date(), cfg);
						},
					},
					{
						id: 'cmd:daily-repair',
						title: tLocale('> 检查与整理每日文件夹','> Inspect and repair daily folders',doc),
						subtitle: tLocale('先预览，确认后执行','Preview before applying changes',doc),
						action: () => reviewDailyRepair(win,this.getConfig().rootName),
					},
					{
						id: 'cmd:backfill-daily-folders-30d',
						title: tLocale('> 回溯归档近30天文献到每日文件夹', '> Backfill Last 30 Days into Daily Folders', doc),
						subtitle: tLocale('按文献添加日期自动归类近30天新增常规条目', 'File items added in the last 30 days by dateAdded', doc),
						badge: tLocale('回溯', 'Backfill', doc),
						keywords: 'backfill history 30 days daily folder 回溯 历史 归档',
						action: () => {
							void this.backfillRecentDays(30, win);
						},
					},
					{
						id: 'cmd:copy-today-digest',
						title: tLocale('> 复制今日文献阅读日报 (Markdown)', '> Copy Today’s Reading Digest (Markdown)', doc),
						subtitle: tLocale('汇总今日文件夹文献标题、作者年份与简记并复制到剪贴板', 'Summarize today’s daily folder items and brief notes as Markdown', doc),
						badge: tLocale('日报', 'Digest', doc),
						keywords: 'digest summary markdown today daily folder 日报 摘要',
						action: () => {
							void buildDailyReadingDigestMarkdown(win, new Date(), this.getConfig(), this.getReadingNotes()).then((res) => {
								if (this.clipboard) this.clipboard.writePayload('', res.markdown, true);
							});
						},
					},
					...(this.kernel.ports.get('workspace') ? [{
						id: 'cmd:open-today-in-workspace',
						title: tLocale('> 在工作区打开今日文件夹文献', "> Open Today's Folder in Workspace", doc),
						subtitle: tLocale('在工作区中打开今日每日文件夹的文献并自动成组', "Open today's daily folder items in Workspace and group them", doc),
						badge: tLocale('工作区', 'Workspace', doc),
						keywords: 'workspace open today daily folder group 工作区 今日 文件夹 分组',
						action: () => {
							void openDailyCollectionInWorkspace(this.kernel, win, new Date(), this.getConfig());
						},
					}] : []),
					...(this.kernel.ports.get('visual-notes') ? [{
						id: 'cmd:open-today-in-matrix',
						title: tLocale('> 生成今日文献批注对比矩阵', "> Compare Today's Folder in Matrix", doc),
						subtitle: tLocale('汇总今日每日文件夹文献的颜色批注生成对比矩阵', "Synthesize color annotations for today's daily folder items", doc),
						badge: tLocale('矩阵', 'Matrix', doc),
						keywords: 'matrix compare annotations today daily folder 矩阵 批注 对比 今日',
						action: () => {
							void openDailyCollectionInMatrix(this.kernel, win, new Date(), this.getConfig());
						},
					}] : []),
				].filter(cmd => cmd.id !== 'cmd:daily-repair' || this.kernel.prefs.get('dailyFolder.repair')),
			}),
		);
		this.life.add(
			this.kernel.prefs.observeKeys(['dailyFolder.showToolbarButton', 'dailyFolder.showItemContextMenu'], () => {
				for (const win of this.windows.keys()) {
					this.syncButton(win);
					this.syncItemMenu(win);
				}
			}),
		);
		this.life.add(
			this.kernel.prefs.observeKeys(['dailyFolder.rootCollectionName', 'dailyFolder.createOnDateClick'], () => {
				for (const entry of this.windows.values()) entry.popup.close();
			}),
		);
		let autoLifetime = makeAbortController();
		this.life.add(() => autoLifetime.abort());
		this.life.add(this.kernel.prefs.observeKeys(['dailyFolder.autoFileNewItems'], () => {
			autoLifetime.abort();
			autoLifetime = makeAbortController();
		}));
		this.life.add(
			this.kernel.notifier.subscribe(['item'], (payload) => {
				if (payload.event !== 'add' || !this.kernel.prefs.get('dailyFolder.autoFileNewItems')) return;
				const activeWin = (globalThis as any).Zotero?.getActiveZoteroPane?.()?.window as Window | undefined;
				const targetWin = (activeWin && this.windows.has(activeWin) ? activeWin : undefined) || [...this.windows.keys()][0];
				const z = (targetWin as any)?.Zotero;
				if (!targetWin || !z?.Items?.get) return;
				const signal = autoLifetime.signal, owner = this.windows.get(targetWin);
				const active = (item?: { id: number }) => !signal.aborted && this.active && !this.kernel.isDisposed
					&& !targetWin.closed && this.windows.get(targetWin) === owner && !!this.kernel.prefs.get('dailyFolder.autoFileNewItems')
					&& (!item || z.Items.get(item.id) === item);
				const items = payload.ids.map((id) => z.Items.get(id)).filter(Boolean);
				if (!items.length) return;
				const cfg = this.getConfig();
				const now = new Date();
				const grouped = new Map<string, { libraryID: number; date: Date; list: any[] }>();
				for (const item of items) {
					const libId = Number(item.libraryID || 0);
					const dt = resolveItemAddedDate(item, now);
					const key = `${libId}:${formatIsoDateKey(dt)}`;
					const bucket = grouped.get(key);
					if (bucket) bucket.list.push(item);
					else grouped.set(key, { libraryID: libId, date: dt, list: [item] });
				}
				void (async () => {
					for (const b of grouped.values()) {
						if (!active()) return;
						const result = await fileItemsToDailyCollection(targetWin, b.list, b.date, cfg, b.libraryID || undefined, { signal, active });
						if (!active()) return;
						if (result.failed.length) this.kernel.logger.error('daily-folder:auto-file', `Skipped ${result.failed.length} unavailable items`);
					}
					for (const entry of this.windows.values()) {
						if (entry.popup.isOpen()) entry.popup.refresh(true);
					}
				})().catch((err) => this.kernel.logger.error('daily-folder:auto-file', err));
			}),
		);
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active || this.windows.has(win)) return;
		const popup = new DailyFolderPopupController(win, () => this.getConfig(), this.kernel, this.clipboard, this.getReadingNotes);
		const onKey = (ev: KeyboardEvent) => {
			if (!this.active || !this.kernel.prefs.get('dailyFolder.enableShortcut')) return;
			if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.key.toLowerCase() === 'd') {
				const tag = String((ev.target as Element | null)?.tagName || '').toLowerCase();
				if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
				ev.preventDefault();
				const st = this.windows.get(win);
				st?.popup.toggle(st.button);
			}
		};
		win.addEventListener('keydown', onKey, true);
		this.windows.set(win, {
			popup,
			button: null,
			menuItem: null,
			keyCleanup: () => win.removeEventListener('keydown', onKey, true),
		});
		this.syncButton(win);
		this.syncItemMenu(win);
	}

	onMainWindowUnload(win: Window): void {
		const entry = this.windows.get(win);
		if (!entry) return;
		entry.keyCleanup?.();
		entry.popup.close();
		this.removeButton(win, entry.button);
		this.removeItemMenu(win, entry.menuItem);
		this.windows.delete(win);
	}

	private syncButton(win: Window, attempt = 0): void {
		const entry = this.windows.get(win);
		const doc = win.document;
		if (!entry || !doc) return;
		const show = Boolean(this.kernel.prefs.get('dailyFolder.showToolbarButton'));
		if (!show) {
			this.removeButton(win, entry.button);
			entry.button = null;
			return;
		}
		if (entry.button && entry.button.isConnected) return;
		const existing = doc.getElementById(DAILY_FOLDER_BUTTON_ID);
		if (existing) {
			entry.button = existing;
			return;
		}
		const toolbar = findDailyToolbar(doc);
		if (!toolbar) {
			if (attempt < 6) {
				win.setTimeout?.(() => {
					if (this.active && this.windows.has(win)) this.syncButton(win, attempt + 1);
				}, 250);
			}
			return;
		}
		ensureDailyFolderStyles(doc);
		const tip = tLocale('每日文件夹日历', 'Daily Folder Calendar', doc);
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.id = DAILY_FOLDER_BUTTON_ID;
		btn.type = 'button';
		btn.className = 'zbf-df-tb-btn';
		btn.title = tip;
		btn.setAttribute('aria-label', tip);
		btn.setAttribute('aria-pressed', 'false');
		btn.appendChild(createCalendarSvg(doc));
		btn.addEventListener('click', () => {
			entry.popup.toggle(btn);
			btn.setAttribute('aria-pressed', String(entry.popup.isOpen()));
		});
		insertInMainToolbarSlot(doc, toolbar, btn, DAILY_FOLDER_BUTTON_ID);
		entry.button = btn;
	}

	private syncItemMenu(win: Window): void {
		const entry = this.windows.get(win);
		const doc = win.document;
		if (!entry || !doc) return;
		const show = Boolean(this.kernel.prefs.get('dailyFolder.showItemContextMenu'));
		if (!show) {
			this.removeItemMenu(win, entry.menuItem);
			entry.menuItem = null;
			return;
		}
		if (entry.menuItem && entry.menuItem.isConnected) return;
		const existing = doc.getElementById(DAILY_FOLDER_MENUITEM_ID);
		if (existing) {
			entry.menuItem = existing;
			return;
		}
		const menu = doc.getElementById('zotero-itemmenu');
		if (!menu) return;
		const item = typeof (doc as any).createXULElement === 'function'
			? (doc as any).createXULElement('menuitem')
			: doc.createElementNS(XUL_NS, 'menuitem');
		item.id = DAILY_FOLDER_MENUITEM_ID;
		item.setAttribute('label', tLocale('归档到今日文件夹', "File to Today's Daily Folder", doc));
		item.addEventListener('command', () => {
			void addSelectedItemsToDailyCollection(win, new Date(), this.getConfig());
		});
		menu.appendChild(item);
		entry.menuItem = item;
	}

	private removeItemMenu(win: Window, item: Element | null): void {
		try { item?.remove(); } catch { /* ignore */ }
		try { win.document?.getElementById(DAILY_FOLDER_MENUITEM_ID)?.remove(); } catch { /* ignore */ }
	}

	private removeButton(win: Window, btn: Element | null): void {
		try { btn?.remove(); } catch { /* ignore */ }
		try { win.document?.getElementById(DAILY_FOLDER_BUTTON_ID)?.remove(); } catch { /* ignore */ }
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		for (const win of [...this.windows.keys()]) this.onMainWindowUnload(win);
		this.life.disposeAll();
	}
}
