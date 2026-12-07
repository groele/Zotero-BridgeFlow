import { DisposableStack } from '../../kernel/disposable.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { DomainModule } from '../../kernel/types.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { DailyFolderPopupController } from './calendar-popup.ts';
import { ensureDailyFolderStyles } from './calendar-styles.ts';
import {
	addSelectedItemsToDailyCollection,
	fileItemsToDailyCollection,
	gotoDailyCollection,
	type DailyHierarchyMode,
} from './collection-tree.ts';
import { backfillDailyCollectionsByDateAdded, buildDailyReadingDigestMarkdown } from './daily-digest.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const XUL_NS = 'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul';
export const DAILY_FOLDER_BUTTON_ID = 'zbf-daily-folder-btn';
export const DAILY_FOLDER_MENUITEM_ID = 'zbf-daily-folder-itemmenu';

function createCalendarSvg(doc: Document): Element {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '17');
	svg.setAttribute('height', '17');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '2');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
	const shapes: Array<[string, Record<string, string>]> = [
		['rect', { x: '3', y: '4', width: '18', height: '18', rx: '2', ry: '2' }],
		['line', { x1: '16', y1: '2', x2: '16', y2: '6' }],
		['line', { x1: '8', y1: '2', x2: '8', y2: '6' }],
		['line', { x1: '3', y1: '10', x2: '21', y2: '10' }],
		['rect', { x: '7', y: '14', width: '4', height: '4', fill: 'currentColor', stroke: 'none' }],
	];
	for (const [tag, attrs] of shapes) {
		const node = doc.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
		svg.appendChild(node);
	}
	return svg;
}

function findToolbar(doc: Document): Element | null {
	const selectors = [
		'#zotero-items-toolbar',
		'toolbar#zotero-items-toolbar',
		'#zotero-toolbar',
		'toolbar#zotero-toolbar',
		'#main-toolbar',
		'.zotero-items-toolbar',
	];
	for (const sel of selectors) {
		const el = doc.querySelector(sel);
		if (el) return el;
	}
	return null;
}

export class DailyFolderDomainModule implements DomainModule {
	public readonly id = 'daily-folder' as const;
	public readonly enabledPref = 'modules.dailyFolder.enable';
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly life = new DisposableStack();
	private readonly windows = new Map<Window, { popup: DailyFolderPopupController; button: Element | null; menuItem: Element | null; keyCleanup?: () => void }>();
	private active = false;

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService) {
		this.kernel = kernel;
		this.clipboard = clipboard;
	}

	isActive(): boolean {
		return this.active;
	}

	public getConfig() {
		const mode = String(this.kernel.prefs.get('dailyFolder.hierarchyMode') || 'year-month-day');
		const hierarchyMode: DailyHierarchyMode = (mode === 'year-week-day' || mode === 'year-day') ? mode : 'year-month-day';
		return {
			rootName: String(this.kernel.prefs.get('dailyFolder.rootCollectionName') || 'Daily Folder').trim() || 'Daily Folder',
			dateFormat: String(this.kernel.prefs.get('dailyFolder.dateFormat') || 'YYYY-MM-DD').trim() || 'YYYY-MM-DD',
			hierarchyMode,
			createOnDateClick: Boolean(this.kernel.prefs.get('dailyFolder.createOnDateClick')),
		};
	}

	async backfillRecentDays(days: number, win?: Window | null): Promise<{ scanned: number; filed: number; collectionsCreated: number }> {
		const targetWin = win || [...this.windows.keys()][0];
		if (!targetWin) return { scanned: 0, filed: 0, collectionsCreated: 0 };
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
							void buildDailyReadingDigestMarkdown(win, new Date(), this.getConfig()).then((res) => {
								if (this.clipboard) this.clipboard.writePayload('', res.markdown, true);
							});
						},
					},
				],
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
			this.kernel.prefs.observeKeys(['dailyFolder.rootCollectionName', 'dailyFolder.dateFormat', 'dailyFolder.hierarchyMode', 'dailyFolder.createOnDateClick'], () => {
				for (const entry of this.windows.values()) entry.popup.close();
			}),
		);
		this.life.add(
			this.kernel.notifier.subscribe(['item'], (payload) => {
				if (payload.event !== 'add' || !this.kernel.prefs.get('dailyFolder.autoFileNewItems')) return;
				const targetWin = [...this.windows.keys()][0];
				const z = (targetWin as any)?.Zotero;
				if (!targetWin || !z?.Items?.get) return;
				const items = payload.ids.map((id) => z.Items.get(id)).filter(Boolean);
				if (!items.length) return;
				void fileItemsToDailyCollection(targetWin, items, new Date(), this.getConfig());
			}),
		);
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active || this.windows.has(win)) return;
		const popup = new DailyFolderPopupController(win, () => this.getConfig(), this.kernel, this.clipboard);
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
		const toolbar = findToolbar(doc);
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
		const anchor = toolbar.querySelector(':scope > spacer[flex="1"]') || toolbar.lastElementChild;
		if (anchor) toolbar.insertBefore(btn, anchor);
		else toolbar.appendChild(btn);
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
