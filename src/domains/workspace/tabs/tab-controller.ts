import { previewRestore } from './restore-preview.ts';
import { projectWorkspaceTabs } from './tab-projection.ts';
import { closeWorkspaceTabs, isTabBusy } from './tab-close.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { OpenItemRequestPayload } from '../../../kernel/types.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import { getHostTabs } from '../../../services/host/index.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import {
	autoGroupTrackedByCollection,
	buildPublicationSuggestions,
	buildVirtualMetaFromTracked,
	collectRecentlyClosed,
	computeTabMoveTarget,
	focusOrOpenTrackedItem,
	openItemAttachmentOrNote,
	restoreSessionTabsAndLayout,
	revealAttachmentFile,
	readReaderPageMetrics,
	selectItemInLibrary,
	trackActiveReaderProgress,
	type ClosedTabRecord,
	type PublicationGroupSuggestion,
	type ReadingTrackOptions,
} from './tab-actions-helpers.ts';
import type { TabCloseOptions, TrackedTab, WorkspaceSession } from '../types.ts';
export class WorkspaceTabController {
	private readonly prefs: UnifiedPrefService;
	private readonly store: WorkspaceStateStore;
	private readonly clipboard: UnifiedClipboardService;
	private readonly bus?: TypedEventBus;
	private readonly closedByWindow = new WeakMap<Window, ClosedTabRecord[]>();
	private closedHistory(win: Window): ClosedTabRecord[] {
		let history = this.closedByWindow.get(win);
		if (!history) { history = []; this.closedByWindow.set(win, history); }
		return history;
	}

	constructor(
		prefs: UnifiedPrefService,
		store: WorkspaceStateStore,
		clipboard: UnifiedClipboardService,
		bus?: TypedEventBus,
	) {
		this.prefs = prefs;
		this.store = store;
		this.clipboard = clipboard;
		this.bus = bus;
	}

	citeItemsInWord(win: Window, itemIDs: readonly number[]): boolean {
		const valid = [...new Set(itemIDs.filter((id) => Number.isInteger(id) && id > 0))];
		if (!valid.length || !this.bus || !this.prefs.get('modules.wordCite.enable') || !this.prefs.get('wordCite.tabContextMenu.enable')) {
			return false;
		}
		this.bus.emit('word:insert-items-request', { itemIDs: valid, win });
		return true;
	}

	buildTrackedTabs(win: Window): TrackedTab[] {
		return projectWorkspaceTabs(win, this.store, this.prefs);
	}

	openKeys(win: Window): string[] {
		const tracked = this.buildTrackedTabs(win);
		this.store.saveVirtualMembersBatch(tracked.filter((t) => t.itemID > 0).map((t) => buildVirtualMetaFromTracked(t)));
		return tracked.filter((t) => !t.virtual && t.itemID > 0).map((t) => t.key);
	}

	syncTrackedVirtualMeta(win: Window, groupId?: string): string[] {
		const tracked = this.buildTrackedTabs(win).filter((t) => !groupId || t.groupId === groupId);
		const withItem = tracked.filter((t) => t.itemID > 0);
		this.store.saveVirtualMembersBatch(withItem.map((t) => buildVirtualMetaFromTracked(t)));
		const keys = withItem.map((t) => t.key);
		if (groupId) {
			const grp = this.store.state.groups.find((g) => g.id === groupId);
			for (const k of grp?.memberKeys || []) {
				if (!keys.includes(k)) keys.push(k);
			}
		}
		return [...new Set(keys)];
	}

	saveGroupSnapshot(win: Window, groupId: string): WorkspaceSession | null {
		const group = this.store.state.groups.find((g) => g.id === groupId);
		if (!group) return null;
		const groupKeys = this.syncTrackedVirtualMeta(win, groupId);
		return this.store.saveSession(group.name, {
			openKeys: groupKeys,
			groupId,
		});
	}

	selectTab(win: Window, tabID: string): boolean {
		const tabsApi = (win as any).Zotero_Tabs;
		if (!tabsApi?.select) return false;
		const tracked = this.buildTrackedTabs(win).find((t) => t.tabID === tabID);
		if (tracked) {
			if (tracked.sleeping) this.store.setSleeping(tracked.key, false);
			if (tracked.groupId && this.store.state.collapsed.includes(tracked.groupId)) {
				this.store.setCollapsed(tracked.groupId, false);
			}
			this.store.touchViewed(tracked.key);
		}
		tabsApi.select(tabID);
		return true;
	}

	async closeTabs(win: Window, tabIDs: readonly string[], options: TabCloseOptions = {}): Promise<number> {
		return closeWorkspaceTabs(win, tabIDs, options, this.buildTrackedTabs(win), this.store, this.prefs, this.closedHistory(win));
	}

	async undoCloseTab(win: Window): Promise<boolean> {
		const tabsApi = (win as any).Zotero_Tabs;
		if (typeof tabsApi?.undoClose === 'function') {
			try {
				const res = await tabsApi.undoClose();
				if (res !== false) return true;
			} catch { /* fall back */ }
		}
		const last = this.closedHistory(win).pop();
		if (!last) return false;
		return this.openVirtualOrItem(win, last.itemID, last.groupId || undefined, false);
	}


	sleepTab(win: Window, tabID: string): boolean {
		if (!this.prefs.get('workspace.enableTabSleep')) return false;
		const tabsApi = (win as any).Zotero_Tabs;
		const tracked = this.buildTrackedTabs(win).find((t) => t.tabID === tabID);
		if (!tracked || tracked.pinned || tracked.virtual || tracked.sleeping) return false;
		if (tabsApi?.canUnload?.(tabID) === false) return false;
		if (typeof tabsApi?.unload !== 'function' || tabsApi.selectedID === tabID || isTabBusy(win, tabID)) return false;
		if (tabsApi.unload(tabID) === false) return false;
		this.store.setSleeping(tracked.key, true);
		return true;
	}

	sleepInactiveTabs(win: Window): number {
		if (!this.prefs.get('workspace.enableTabSleep')) return 0;
		const selectedID = String((win as any).Zotero_Tabs?.selectedID || '');
		return this.sleepMatchingTabs(win, (tab) => !tab.virtual && !tab.pinned && !tab.sleeping && tab.tabID !== selectedID);
	}

	sleepTabs(win: Window, tabIDs: readonly string[]): number {
		if (!this.prefs.get('workspace.enableTabSleep') || !tabIDs.length) return 0;
		const targets = new Set(tabIDs);
		return this.sleepMatchingTabs(win, (tab) => !tab.virtual && !tab.pinned && !tab.sleeping && targets.has(tab.tabID));
	}

	sleepIdleTabs(win: Window, now = Date.now()): number {
		const minutes = this.prefs.get('workspace.autoSleepMinutes');
		if (!this.prefs.get('workspace.enableTabSleep') || minutes <= 0) return 0;
		const selectedID = String((win as any).Zotero_Tabs?.selectedID || '');
		const cutoff = now - minutes * 60_000;
		return this.sleepMatchingTabs(win, (tab) => !tab.virtual && !tab.pinned && !tab.sleeping && tab.tabID !== selectedID && tab.lastViewedAt > 0 && tab.lastViewedAt < cutoff);
	}

	private sleepMatchingTabs(win: Window, predicate: (tab: TrackedTab) => boolean): number {
		const tabsApi = (win as any).Zotero_Tabs;
		if (typeof tabsApi?.unload !== 'function') return 0;
		const selectedID = String(tabsApi.selectedID || '');
		const sleptKeys: string[] = [];
		for (const tab of this.buildTrackedTabs(win)) {
			if (!predicate(tab) || tab.tabID === selectedID) continue;
			if (tabsApi.canUnload?.(tab.tabID) === false || isTabBusy(win, tab.tabID)) continue;
			if (tabsApi.unload(tab.tabID) === false) continue;
			sleptKeys.push(tab.key);
		}
		return this.store.setSleepingBatch(sleptKeys, true);
	}

	async reloadTab(win: Window, tabID: string): Promise<boolean> {
		const tracked = this.buildTrackedTabs(win).find((t) => t.tabID === tabID);
		if (!tracked) return false;
		this.store.setSleeping(tracked.key, false);
		this.selectTab(win, tabID);
		const reader = (globalThis as any).Zotero?.Reader?.getByTabID?.(tabID);
		if (typeof reader?.reload === 'function') await reader.reload();
		return true;
	}

	moveTabRelative(win: Window, draggedTabID: string, targetTabID: string, after: boolean): boolean {
		const tabsApi = (win as any).Zotero_Tabs;
		if (!tabsApi?.move) return false;
		const ids: string[] = getHostTabs(win).map((t) => String(t?.id || ''));
		const targetIdx = computeTabMoveTarget(ids, draggedTabID, targetTabID, after);
		if (targetIdx < 0) return false;
		tabsApi.move(draggedTabID, targetIdx);
		return true;
	}

	openVirtualOrItem(win: Window, itemID: number, groupId?: string, openInBackground = false): Promise<boolean> {
		return openItemAttachmentOrNote(win, this.store, itemID, groupId, openInBackground);
	}

	async restoreSession(win: Window, session: WorkspaceSession, merge = true): Promise<number> {
		const keys = this.openKeys(win);
		const mode = this.prefs.get('workspace.restorePreview') ? previewRestore(win, this.store, session, keys, merge) : merge;
		if (mode === null) return 0;
		if (Array.isArray(mode)) return restoreSessionTabsAndLayout(win, this.store, { openKeys: mode });
		this.store.restoreSessionLayout(session, mode, keys);
		return restoreSessionTabsAndLayout(win, this.store, session);
	}

	getRecentlyClosed(win: Window): ClosedTabRecord[] {
		const openKeys = new Set(this.buildTrackedTabs(win).filter((t) => !t.virtual).map((t) => t.key));
		return collectRecentlyClosed(win, this.closedHistory(win), openKeys);
	}

	getPublicationSuggestions(win: Window): PublicationGroupSuggestion[] {
		return buildPublicationSuggestions(this.buildTrackedTabs(win));
	}

	async openGroupVirtuals(win: Window, groupId: string): Promise<number> {
		const virtuals = this.buildTrackedTabs(win).filter((t) => t.virtual && t.groupId === groupId);
		let opened = 0;
		for (const v of virtuals) {
			if (await this.openVirtualOrItem(win, v.itemID, groupId, true)) opened++;
		}
		return opened;
	}

	revealTabAttachment(win: Window, itemID: number): Promise<boolean> {
		return revealAttachmentFile(win, itemID);
	}

	showInLibrary(win: Window, itemID: number, switchCollection = false): Promise<boolean> {
		return selectItemInLibrary(win, itemID, switchCollection);
	}

	async closeGroup(win: Window, groupId: string): Promise<number> {
		return this.archiveAndCloseGroup(win, groupId);
	}

	async archiveAndCloseGroup(win: Window, groupId: string): Promise<number> {
		const group = this.store.state.groups.find((g) => g.id === groupId);
		if (!group) return 0;
		if (this.prefs.get('workspace.enableSessions')) {
			this.saveGroupSnapshot(win, groupId);
		}
		const ids = this.buildTrackedTabs(win).filter((t) => !t.virtual && t.groupId === groupId && t.tabID).map((t) => t.tabID);
		const closed = await this.closeTabs(win, ids, { preserveVirtual: false, protectPinned: true, skipBackupSync: true });
		const remainingLive = this.buildTrackedTabs(win).some((t) => !t.virtual && t.groupId === groupId);
		if (!remainingLive) {
			this.store.removeGroup(groupId);
		}
		return closed;
	}

	autoGroupByCollection(win: Window, onlyTabIDs?: ReadonlySet<string>): number {
		return autoGroupTrackedByCollection(
			win,
			this.store,
			this.prefs.get('workspace.multiCollectionStrategy'),
			this.buildTrackedTabs(win).filter(tab => !onlyTabIDs || onlyTabIDs.has(tab.tabID)),
		);
	}

	collectionToGroup(win: Window, collectionName: string): number {
		const targetCols = this.buildTrackedTabs(win).filter((t) => (t.collection || '未分类') === collectionName);
		if (!targetCols.length) return 0;
		const group = this.store.state.groups.find((g) => g.name === collectionName) ?? this.store.createGroup(collectionName);
		return this.store.assignToGroupBatch(targetCols.map((tab) => tab.key), group.id);
	}

	getDisplayTitle(tab: { key?: string; title: string; shortTitle?: string; filename?: string; remark?: string }): string {
		const titleMode = this.prefs.get('workspace.verticalTabTitleMode');
		const base = titleMode === 'shortTitle' && tab.shortTitle
			? tab.shortTitle
			: titleMode === 'filename' && tab.filename
				? tab.filename
				: tab.title;
		if (!this.prefs.get('workspace.enableTabRemarks') || !tab.remark) return base;
		const perTabMode = tab.key ? this.store.state.remarkModes[tab.key] : undefined;
		const mode = perTabMode || this.prefs.get('workspace.remarkDisplayMode');
		if (mode === 'remark') return tab.remark;
		if (mode === 'title') return base;
		return `${tab.remark} · ${base}`;
	}

	async copyTabCitation(win: Window, tabID: string): Promise<boolean> {
		const tracked = this.buildTrackedTabs(win).find((t) => t.tabID === tabID);
		if (!tracked) return false;
		const item = (globalThis as any).Zotero?.Items?.get?.(tracked.parentItemID || tracked.itemID);
		if (!item) return false;
		return this.clipboard.copyItems([item], { source: 'tab-menu' });
	}

	async copyTabPdfFile(win: Window, itemID: number): Promise<boolean> {
		if (!(itemID > 0)) return false;
		const res = await this.clipboard.copyPdfAttachment(itemID, { win, showToast: true });
		return res.ok;
	}

	async copyItemsCitations(itemIDs: readonly number[]): Promise<boolean> {
		const hostItems = (globalThis as any).Zotero?.Items;
		const items = itemIDs.map((id) => hostItems?.get?.(id)).filter(Boolean);
		if (!items.length) return false;
		return this.clipboard.copyItems(items, { source: 'tab-menu' });
	}

	focusOrOpenItem(win: Window, req: OpenItemRequestPayload): Promise<'focused' | 'opened' | 'not-found'> {
		return focusOrOpenTrackedItem(
			win,
			this.store,
			this.buildTrackedTabs(win),
			req,
			(tabID) => this.selectTab(win, tabID),
		);
	}

	groupOpenTabsByItemIDs(win: Window, groupName: string, itemIDs: readonly number[]): { groupId: string; count: number } | null {
		const idSet = new Set(itemIDs);
		if (!idSet.size) return null;
		const matching = this.buildTrackedTabs(win).filter(
			(t) => !t.virtual && (idSet.has(t.parentItemID) || idSet.has(t.itemID)),
		);
		if (!matching.length) return null;
		const group = this.store.state.groups.find((g) => g.name === groupName) ?? this.store.createGroup(groupName);
		const count = this.store.assignToGroupBatch(matching.map((tab) => tab.key), group.id);
		return { groupId: group.id, count };
	}

	findStaleTabs(win: Window, now = Date.now(), precomputed?: readonly TrackedTab[]): TrackedTab[] {
		const days = this.prefs.get('workspace.staleSuggestDays');
		const cutoff = now - days * 86_400_000;
		return (precomputed ?? this.buildTrackedTabs(win)).filter(
			(t) => !t.virtual && !t.pinned && t.lastViewedAt > 0 && t.lastViewedAt < cutoff,
		);
	}

	resolveActiveReaderSnapshot(win: Window): { tabID: string; key: string; page: number; total: number } | null {
		const selectedID = String((win as any).Zotero_Tabs?.selectedID || '');
		if (!selectedID || selectedID === 'zotero-pane') return null;
		const current = this.buildTrackedTabs(win).find((t) => !t.virtual && t.tabID === selectedID);
		if (!current || current.key.startsWith('tab:') || !current.type.startsWith('reader')) return null;
		const { page, total } = readReaderPageMetrics(selectedID);
		return { tabID: selectedID, key: current.key, page, total };
	}

	trackReadingProgress(win: Window, elapsedSeconds: number, options?: ReadingTrackOptions): boolean {
		return trackActiveReaderProgress(win, this.store, this.buildTrackedTabs(win), elapsedSeconds, options);
	}

	openGroupAnnotationMatrix(win: Window, groupId?: string): void {
		const group = groupId ? this.store.state.groups.find((g) => g.id === groupId) : null;
		const tracked = this.buildTrackedTabs(win).filter((t) => (!groupId || t.groupId === groupId) && (t.parentItemID > 0 || t.itemID > 0));
		const itemIDs = [...new Set(tracked.map((t) => t.parentItemID || t.itemID))];
		this.bus?.emit('visual-notes:open-matrix', {
			win,
			title: group?.name || '已开文献',
			itemIDs,
		});
	}
}
