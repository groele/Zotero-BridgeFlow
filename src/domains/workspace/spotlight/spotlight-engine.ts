import { hasLibraryTabs, isLibraryRecord, librarySelected } from '../../../services/host/library-tabs.ts';
import { comparePagesCommand } from './page-comparison.ts';
import { ProjectEvidenceSearch, type CitationServices } from './project-evidence.ts';
import { findLibraryPages, pinLibraryCommand } from './library-commands.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { CommandRegistry } from '../../../kernel/command-registry.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { Disposable, SpotlightItemResult, SpotlightProvider } from '../../../kernel/types.ts';
import { getHostTabs } from '../../../services/host/index.ts';
import { stripItemTitleMarkup } from '../../../services/item-resolution.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import type { WorkspaceTabController } from '../tabs/tab-controller.ts';
import { AnnotationSearchCache, searchAnnotationsInBatches, filterOpenTabsByTagOrStatus, searchOpenTabAnnotations } from './spotlight-annotation-search.ts';

export class WorkspaceSpotlightEngine {
	private readonly providers = new Set<SpotlightProvider>();
	private readonly prefs: UnifiedPrefService;
	private readonly store: WorkspaceStateStore;
	private readonly tabs: WorkspaceTabController;
	private readonly commands?: CommandRegistry;
	readonly evidence: ProjectEvidenceSearch;
	constructor(prefs: UnifiedPrefService, store: WorkspaceStateStore, tabs: WorkspaceTabController, commands?: CommandRegistry, services?: CitationServices) {
		this.prefs = prefs;
		this.store = store;
		this.tabs = tabs;
		this.commands = commands;
		this.evidence = new ProjectEvidenceSearch(prefs, store, services);
	}

	registerProvider(provider: SpotlightProvider): Disposable {
		this.providers.add(provider);
		return () => {
			this.providers.delete(provider);
		};
	}

	readonly annotationCache = new AnnotationSearchCache();
	async queryAnnotations(raw: string, win: Window, page: number, signal: AbortSignal): Promise<SpotlightItemResult[]> {
		if (this.prefs.get('workspace.annotationSearch') === false) return [];
		return searchAnnotationsInBatches(signal, raw.trim().slice(1), win, this.prefs, this.store, this.tabs,
			this.pageSize * page + 1, this.annotationCache);
	}

	get pageSize() { return Math.max(10, Math.min(100, Number(this.prefs.get('workspace.spotlightMaxResults')) || 40)); }

	libraryTabsEnabled(win: Window): boolean {
		return this.prefs.get('workspace.libraryTabs') !== false && hasLibraryTabs(win);
	}

	canCompare(win: Window): boolean {
		return this.prefs.get('workspace.comparePages') === true && hasLibraryTabs(win) && librarySelected(win);
	}

	query(rawTerm: string, win: Window, annotationPage = 1): SpotlightItemResult[] {
		const rawMax = this.prefs.get('workspace.spotlightMaxResults');
		const maxRes = typeof rawMax === 'number' && Number.isFinite(rawMax) ? Math.max(10, Math.min(100, rawMax)) : 40;
		const raw = rawTerm.trim();
		if (raw.startsWith('?')) return this.evidence.query(raw, win, maxRes * annotationPage + 1);
		const term = raw.toLowerCase();
		if (term.startsWith('//') && this.canCompare(win)) {
			return comparePagesCommand(win, term.slice(2), () => this.canCompare(win)).slice(0, maxRes);
		}
		if (term.startsWith('/') && this.libraryTabsEnabled(win)) {
			return findLibraryPages(win, term.slice(1), () => this.libraryTabsEnabled(win)).slice(0, maxRes);
		}
		if (term.startsWith('>') && term !== '>tabs' && term !== '>recent') {
			const command = term.slice(1).trim();
			const results = this.filterBuiltInCommands(command, win);
			const seen = new Set(results.map((r) => r.id));
			for (const hit of this.commands?.query(command, win) ?? []) {
				if (seen.has(hit.id)) continue;
				seen.add(hit.id);
				results.push(hit);
			}
			for (const provider of this.providers) {
				try {
					for (const hit of provider.query(command, win, 'commands')) {
						if (hit.category !== 'command' || seen.has(hit.id)) continue;
						seen.add(hit.id);
						results.push(hit);
					}
				} catch { /* isolate providers */ }
			}
			return results.slice(0, maxRes);
		}

		if (term.startsWith('@')) {
			if (this.prefs.get('workspace.annotationSearch') === false) return [];
			return searchOpenTabAnnotations(term.slice(1), win, this.prefs, this.store, this.tabs, maxRes * annotationPage + 1);
		}
		if (term.startsWith('#') && !/^#\d+$/.test(term)) {
			return filterOpenTabsByTagOrStatus(term.slice(1), win, this.prefs, this.store, this.tabs, maxRes);
		}
		const tabList = term === '>tabs' || term === '>recent';
		const needle = tabList ? '' : term;
		const results: SpotlightItemResult[] = [];
		const limit = term ? maxRes : Math.min(12, maxRes);
		if (term === '>recent') {
			for (const rec of this.tabs.getRecentlyClosed(win)) {
				results.push({
					id: 'closed:' + rec.key,
					category: 'tab',
					title: stripItemTitleMarkup(rec.title) || rec.key,
					badge: tLocale('已关闭', 'Closed', win.document),
					itemID: rec.itemID || undefined,
					action: () => { void this.tabs.openVirtualOrItem(win, rec.itemID, rec.groupId || undefined, false); },
				});
				if (results.length === limit) return results;
			}
		}
		// Read titles already shown by the host. Projecting full workspace tabs also
		// visits virtual members and fetches library metadata for each window.
		const nativeTabs = getHostTabs(win);
		const selectedTabID = String((win as unknown as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID || '');
		const viewedMap = this.store.state.lastViewedAt;
		const viewedAt = (tab: (typeof nativeTabs)[number]) => viewedMap?.[
			tab.data?.itemID ? 'item:' + tab.data.itemID : 'tab:' + tab.id] || 0;
		const hasViewedHistory = Boolean(viewedMap && Object.keys(viewedMap).length > 0);
		const shouldMruSort = tabList || (!needle && hasViewedHistory && nativeTabs.length <= 200);
		const source = shouldMruSort
			? [...nativeTabs].sort((a, b) => {
				if (!needle && a.id === selectedTabID && b.id !== selectedTabID) return 1;
				if (!needle && b.id === selectedTabID && a.id !== selectedTabID) return -1;
				return viewedAt(b) - viewedAt(a);
			})
			: nativeTabs;
		const allowWord = Boolean(this.prefs.get('modules.wordCite.enable'));
		for (const tab of source) {
			if (isLibraryRecord(tab)) continue;
			const attID = Number(tab.data?.itemID || 0);
			const key = attID ? 'item:' + attID : 'tab:' + tab.id;
			const title = stripItemTitleMarkup(tab.title || '') || key;
			const remark = this.prefs.get('workspace.enableTabRemarks')
				? (attID ? this.store.getItemRemark(attID) : this.store.state.remarks?.[key] || '')
				: '';
			const vm = needle ? this.store.state.virtualMembers?.[key] : undefined;
			const hay = `${title} ${remark} ${vm?.creatorYear || ''} ${vm?.shortTitle || ''} ${vm?.collection || ''}`;
			if (needle && !hay.toLowerCase().includes(needle)) continue;
			const isCurrent = !needle && tab.id === selectedTabID;
			results.push({
				id: 'tab:' + key, category: 'tab', title, subtitle: remark || vm?.creatorYear || '',
				badge: isCurrent ? tLocale('当前', 'Active', win.document) : undefined,
				itemID: attID || undefined,
				action: () => { this.tabs.selectTab(win, tab.id); },
				secondaryActions: {
					copyCitation: () => this.tabs.copyTabCitation(win, tab.id).then(() => undefined),
					citeWord: allowWord && attID > 0 ? () => { this.tabs.citeItemsInWord(win, [attID]); } : undefined,
				},
			});
			if (results.length === limit) return results;
		}
		if (!needle) return results;
		if (this.prefs.get('workspace.enableVirtualMembers') && this.store.state.groups?.length && this.store.state.virtualMembers) {
			const liveKeys = new Set<string>();
			for (const tab of nativeTabs) {
				if (!isLibraryRecord(tab)) liveKeys.add(tab.data?.itemID ? 'item:' + tab.data.itemID : 'tab:' + tab.id);
			}
			for (const group of this.store.state.groups) {
				for (const key of group.memberKeys || []) {
					if (liveKeys.has(key) || !key.startsWith('item:')) continue;
					const vm = this.store.state.virtualMembers[key];
					if (!vm) continue;
					const vTitle = stripItemTitleMarkup(vm.title) || key;
					const remark = this.prefs.get('workspace.enableTabRemarks') ? (this.store.state.remarks?.[key] || '') : '';
					const vHay = `${vTitle} ${vm.shortTitle || ''} ${vm.creatorYear || ''} ${vm.collection || ''} ${remark}`.toLowerCase();
					if (!vHay.includes(needle)) continue;
					results.push({ id: 'vtab:' + key, category: 'tab', title: vTitle, subtitle: remark || vm.creatorYear || group.name,
						badge: tLocale('虚拟保留', 'Virtual', win.document), action: () => { void this.tabs.openVirtualOrItem(win, vm.itemID, group.id, false); } });
					if (results.length === limit) return results;
				}
			}
		}
		for (const group of this.store.state.groups) {
			if (!group.name.toLowerCase().includes(needle)) continue;
			results.push({ id: 'group:' + group.id, category: 'collection', title: group.name, badge: tLocale('分组', 'Group', win.document),
				action: () => {
					this.store.setCollapsed(group.id, false);
					const first = this.tabs.buildTrackedTabs(win).find(tab => !tab.virtual && tab.groupId === group.id);
					if (first) this.tabs.selectTab(win, first.tabID);
				} });
			if (results.length === limit) return results;
		}
		if (this.prefs.get('workspace.enableSessions')) {
			for (const session of this.store.state.sessions) {
				if (session.isTemplate || !session.name.toLowerCase().includes(needle)) continue;
				results.push({ id: 'session:' + session.id, category: 'collection', title: session.name, badge: tLocale('工作区', 'Workspace', win.document),
					action: () => { void this.tabs.restoreSession(win, session, true); } });
				if (results.length === limit) return results;
			}
		}
		if (needle.length >= 2 && !needle.startsWith('@')) {
			const seenProviderHits = new Set(results.map((r) => r.id));
			for (const provider of this.providers) {
				try {
					for (const hit of provider.query(needle, win)) {
						if (seenProviderHits.has(hit.id)) continue;
						seenProviderHits.add(hit.id);
						results.push(hit);
						if (results.length === limit) return results;
					}
				} catch { /* isolate providers */ }
			}
			if (this.prefs.get('workspace.spotlightIncludeCommands')) {
				const seen = new Set(results.map((r) => r.id));
				for (const cmd of this.filterBuiltInCommands(needle, win)) {
					if (seen.has(cmd.id)) continue;
					seen.add(cmd.id);
					results.push(cmd);
					if (results.length === limit) break;
				}
				if (results.length < limit) {
					for (const cmd of this.commands?.query(needle, win) ?? []) {
						if (seen.has(cmd.id)) continue;
						seen.add(cmd.id);
						results.push(cmd);
						if (results.length === limit) break;
					}
				}
			}
		}
		return results;
	}

	private filterBuiltInCommands(command: string, win: Window): SpotlightItemResult[] {
		return this.buildBuiltInCommands(win).filter((item) =>
			(item.title + ' ' + item.subtitle).toLowerCase().includes(command));
	}

	private buildBuiltInCommands(win: Window): SpotlightItemResult[] {
		return [
			...this.evidence.commands(win),
			...(this.libraryTabsEnabled(win) ? pinLibraryCommand(win, () => this.libraryTabsEnabled(win)) : []),
			{
				id: 'cmd:auto-group',
				category: 'command',
				title: tLocale('> 按集合自动分组当前标签页', '> Group tabs by collection', win.document),
				subtitle: tLocale('为未分组的阅读标签页按所属 Zotero 集合归组', 'Group unassigned reading tabs by their Zotero collection', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => { this.tabs.autoGroupByCollection(win); },
			},
			{
				id: 'cmd:pub-group',
				category: 'command',
				title: tLocale('> 按期刊 / 会议自动归组同期刊文献', '> Group tabs by publication', win.document),
				subtitle: tLocale('将同源期刊/会议（>=2篇）的未分组标签自动归组', 'Group two or more tabs from the same journal or conference', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => {
					for (const sug of this.tabs.getPublicationSuggestions(win)) {
						const grp = this.store.state.groups.find((g) => g.name === sug.venue) ?? this.store.createGroup(sug.venue);
						for (const k of sug.keys) this.store.assignToGroup(k, grp.id);
					}
				},
			},
			{
				id: 'cmd:sleep-inactive',
				category: 'command',
				title: tLocale('> 休眠所有非活动标签页', '> Sleep inactive tabs', win.document),
				subtitle: tLocale('卸载后台未固定的阅读器以释放内存', 'Unload unpinned background readers to release memory', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => { this.tabs.sleepInactiveTabs(win); },
			},
			{
				id: 'cmd:toggle-sidebar',
				category: 'command',
				title: tLocale('> 切换左侧竖版工作区侧栏', '> Toggle workspace sidebar', win.document),
				subtitle: tLocale('展开或收起 Zotero 左侧文献工作区面板', 'Show or hide the vertical workspace sidebar', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => {
					const cur = this.prefs.get('workspace.enableVerticalSidebar') && !this.prefs.get('workspace.verticalSidebarCollapsed');
					if (!this.prefs.get('workspace.enableVerticalSidebar')) {
						this.prefs.set('workspace.enableVerticalSidebar', true);
						this.prefs.set('workspace.verticalSidebarCollapsed', false);
					} else {
						this.prefs.set('workspace.verticalSidebarCollapsed', cur);
					}
				},
			},
			{
				id: 'cmd:toggle-compact-topbar',
				category: 'command',
				title: tLocale('> 切换顶部横栏精简模式', '> Toggle compact top bar', win.document),
				subtitle: tLocale('在完整横向分栏与精简标签栏间切换', 'Switch between full and compact horizontal tabs', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => { this.prefs.set('workspace.compactTopBar', !this.prefs.get('workspace.compactTopBar')); },
			},
			{
				id: 'cmd:save-snapshot',
				category: 'command',
				title: tLocale('> 保存当前工作区快照', '> Save workspace snapshot', win.document),
				subtitle: tLocale('保存当前所有分组、固定标签与备注配置', 'Save groups, pinned tabs, and remarks', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => { this.store.saveSession(`${tLocale('快照', 'Snapshot', win.document)} ${new Date().toLocaleTimeString()}`, { openKeys: this.tabs.openKeys(win) }); },
			},
			{
				id: 'cmd:copy-active-citation',
				category: 'command',
				title: tLocale('> 复制当前阅读文献的标准引文', '> Copy current citation', win.document),
				subtitle: tLocale('复制当前标签页文献的 CSL 引文并自动记入反查历史', 'Copy the current reader citation and record it in lookup history', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => {
					const selID = String((win as any).Zotero_Tabs?.selectedID || '');
					if (selID) void this.tabs.copyTabCitation(win, selID);
				},
			},
			{
				id: 'cmd:copy-active-pdf',
				category: 'command',
				title: tLocale('> 复制当前或选中 PDF 原文件', '> Copy active or selected PDF file', win.document),
				subtitle: tLocale('将当前阅读标签或文献库选中条目的 PDF 原文件复制到系统剪贴板', 'Copy the active reader or selected library item PDF file to the OS clipboard', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => {
					const hostWin = win as unknown as {
						Zotero_Tabs?: { selectedID?: string };
						ZoteroPane?: { getSelectedItems?: () => Array<{ id?: number }> };
					};
					const selID = String(hostWin.Zotero_Tabs?.selectedID || '');
					const tracked = selID && !librarySelected(win)
						? this.tabs.buildTrackedTabs(win).find((t) => !t.virtual && t.tabID === selID)
						: undefined;
					if (tracked && tracked.itemID > 0) {
						void this.tabs.copyTabPdfFile(win, tracked.itemID);
						return;
					}
					const selected = hostWin.ZoteroPane?.getSelectedItems?.() || [];
					const firstID = Number(selected[0]?.id || 0);
					if (firstID > 0) void this.tabs.copyTabPdfFile(win, firstID);
				},
			},
			{
				id: 'cmd:undo-close',
				category: 'command',
				title: tLocale('> 恢复最近关闭的标签页', '> Reopen last closed tab', win.document),
				subtitle: tLocale('重新打开刚才关闭的文献阅读器', 'Reopen the most recently closed reader', win.document),
				badge: tLocale('命令', 'Command', win.document),
				action: () => { this.tabs.undoCloseTab(win); },
			},
			...(this.prefs.get('workspace.enableAnnotationMatrix') ? [{
				id: 'cmd:open-annotation-matrix',
				category: 'command' as const,
				title: tLocale('> 生成已开文献对比矩阵', '> Compare open papers', win.document),
				subtitle: tLocale('按标注颜色维度汇总当前打开文献的批注，支持导出与插入 Word', 'Compare annotations across open papers for export or Word', win.document),
				badge: tLocale('矩阵', 'Matrix', win.document),
				action: () => { this.tabs.openGroupAnnotationMatrix(win); },
			}] : []),
		];
	}
}
