import { tLocale } from '../../../kernel/locale.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { WorkspaceHoverCard } from '../sidebar/hover-card.ts';
import { openTextPromptModal } from './popup-menu-helpers.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import type { WorkspaceTabController } from './tab-controller.ts';
import type { TabGroup, TrackedTab } from '../types.ts';
import { openContextMenu, type ActiveMenuHandle } from './xul-menu-helpers.ts';

export class WorkspaceTabContextMenu {
	private readonly win: Window;
	private readonly prefs: UnifiedPrefService;
	private readonly store: WorkspaceStateStore;
	private readonly tabs: WorkspaceTabController;
	private readonly onRefresh: () => void;
	private readonly hoverCard?: WorkspaceHoverCard | null;
	private activeMenu: ActiveMenuHandle | null = null;

	constructor(
		win: Window,
		prefs: UnifiedPrefService,
		store: WorkspaceStateStore,
		tabs: WorkspaceTabController,
		onRefresh: () => void,
		hoverCard?: WorkspaceHoverCard | null,
	) {
		this.win = win;
		this.prefs = prefs;
		this.store = store;
		this.tabs = tabs;
		this.onRefresh = onRefresh;
		this.hoverCard = hoverCard;
	}

	private t(zh: string, en: string): string { return tLocale(zh, en, this.win.document); }

	openTabMenu(anchor: HTMLElement, tab: TrackedTab, event?: MouseEvent): boolean {
		this.hoverCard?.hide();
		if (tab.virtual) { return this.openVirtualMenu(anchor, tab, event); }
		this.close();
		this.activeMenu = openContextMenu(this.win, anchor, event, 232, (menu) => {
			if (this.prefs.get('workspace.enablePinnedTabs')) {
				menu.addItem(tab.pinned ? this.t('取消固定', 'Unpin Tab') : this.t('固定标签', 'Pin Tab'), () => {
					this.store.setPinned(tab.key, !tab.pinned);
					this.onRefresh();
				}, { icon: 'pin' });
			}
			if (this.prefs.get('workspace.enableTabRemarks')) {
				menu.addItem(tab.remark ? this.t('编辑备注…', 'Edit Note…') : this.t('标签备注…', 'Tab Note…'), () => {
					openTextPromptModal(
						this.win,
						this.t('设置标签备注', 'Set Tab Note'),
						this.t('输入备注（≤300 字，留空清除）：', 'Enter note (<= 300 chars, blank to clear):'),
						tab.remark || '',
						(val) => { this.store.setRemark(tab.key, val); this.onRefresh(); },
						anchor,
					);
				}, { icon: 'edit' });
				if (tab.remark) {
					menu.addSubmenu(this.t('标签显示模式', 'Display Mode'), 'eye', (sub) => {
						const curMode = this.store.state.remarkModes[tab.key] || '';
						const modes = [
							['', this.t('跟随全局设置', 'Follow Global')],
							['both', this.t('备注 + 原标题', 'Note + Title')],
							['remark', this.t('仅显示备注', 'Note Only')],
							['title', this.t('仅显示原标题', 'Title Only')],
						] as const;
						for (const [m, lbl] of modes) {
							sub.addItem(lbl, () => { this.store.setRemarkMode(tab.key, m); this.onRefresh(); }, { checked: curMode === m });
						}
					});
				}
			}
			if (this.prefs.get('workspace.enableTabSleep') && !tab.pinned) {
				menu.addItem(tab.sleeping ? this.t('唤醒标签', 'Wake Tab') : this.t('休眠标签', 'Sleep Tab'), () => {
					if (tab.sleeping) void this.tabs.reloadTab(this.win, tab.tabID);
					else this.tabs.sleepTab(this.win, tab.tabID);
					this.onRefresh();
				}, { icon: 'sleep' });
			}

			menu.addSeparator();

			const currentGroup = tab.groupId ? this.store.state.groups.find((g) => g.id === tab.groupId) : undefined;
			menu.addSubmenu(this.t('加入分组', 'Add to Group'), 'folder', (sub) => {
				for (const group of this.store.state.groups) {
					const inThis = tab.groupId === group.id;
					sub.addItem(group.name, () => {
						if (!inThis) { this.store.assignToGroup(tab.key, group.id); this.onRefresh(); }
					}, { checked: inThis, dotColor: group.color });
				}
				sub.addItem(this.t('新建分组并加入…', 'New Group & Add…'), () => {
					openTextPromptModal(this.win, this.t('新建分组', 'New Group'), this.t('输入分组名称...', 'Group name...'), this.t('新分组', 'New Group'), (name) => {
						if (!name.trim()) return;
						const grp = this.store.createGroup(name);
						this.store.assignToGroup(tab.key, grp.id);
						this.onRefresh();
					}, anchor);
				}, { icon: 'plus' });
				if (tab.groupId) {
					sub.addSeparator();
					sub.addItem(this.t('移出当前分组', 'Remove from Group'), () => {
						this.store.assignToGroup(tab.key, null);
						this.onRefresh();
					}, { icon: 'close' });
				}
			}, currentGroup?.color);

			menu.addSeparator();

			if (tab.itemID > 0) {
				menu.addItem(this.t('在文献库中定位', 'Show in Library'), () => { void this.tabs.showInLibrary(this.win, tab.itemID, false); }, { icon: 'locate' });
			}
			if (this.prefs.get('workspace.enableCopyReference')) {
				menu.addItem(this.t('复制引文', 'Copy Citation'), () => { void this.tabs.copyTabCitation(this.win, tab.tabID); }, { icon: 'copy' });
			}
			if (tab.itemID > 0 && this.prefs.get('workspace.enableCopyReference')) {
				menu.addItem(this.t('复制 PDF 文件', 'Copy PDF File'), () => { void this.tabs.copyTabPdfFile(this.win, tab.itemID); }, { icon: 'copy' });
			}
			if (tab.itemID > 0 && this.prefs.get('modules.wordCite.enable') && this.prefs.get('wordCite.tabContextMenu.enable')) {
				menu.addItem(this.t('插入引文到 Word', 'Insert Citation in Word'), () => {
					this.tabs.citeItemsInWord(this.win, [tab.parentItemID || tab.itemID]);
				}, { icon: 'word' });
			}
			if (tab.itemID > 0 && this.prefs.get('workspace.enableShowInFilesystem')) {
				menu.addItem(this.t('打开文件所在位置', 'Show File Location'), () => { void this.tabs.revealTabAttachment(this.win, tab.itemID); }, { icon: 'folder' });
			}

			menu.addSeparator();

			if (this.prefs.get('workspace.enableVirtualMembers') && tab.groupId) {
				menu.addItem(this.t('关闭标签（保留在分组）', 'Close Tab (Keep Virtual)'), () => {
					void this.tabs.closeTabs(this.win, [tab.tabID], { preserveVirtual: true });
				}, { icon: 'virtual' });
			}
			menu.addItem(this.t('关闭标签页', 'Close Tab'), () => {
				void this.tabs.closeTabs(this.win, [tab.tabID], { preserveVirtual: false });
			}, { icon: 'close', danger: true });
			const recentClosed = this.tabs.getRecentlyClosed?.(this.win) || [];
			if (recentClosed.length > 0) {
				menu.addItem(this.t('恢复最近关闭的标签页', 'Reopen Closed Tab'), () => {
					void this.tabs.undoCloseTab(this.win).then(() => this.onRefresh()).catch(() => {});
				}, { icon: 'undo', badge: String(recentClosed.length) });
			}
		});
		return Boolean(this.activeMenu);
	}

	openVirtualMenu(anchor: HTMLElement, tab: TrackedTab, event?: MouseEvent): boolean {
		this.hoverCard?.hide();
		this.close();
		this.activeMenu = openContextMenu(this.win, anchor, event, 215, (menu) => {
			menu.addItem(this.t('加载并打开文献', 'Open Paper'), () => {
				void this.tabs.openVirtualOrItem(this.win, tab.itemID, tab.groupId).then(() => this.onRefresh());
			}, { icon: 'play' });
			if (tab.itemID > 0) {
				menu.addItem(this.t('在文献库中定位', 'Show in Library'), () => { void this.tabs.showInLibrary(this.win, tab.itemID, true); }, { icon: 'locate' });
				if (this.prefs.get('modules.wordCite.enable') && this.prefs.get('wordCite.tabContextMenu.enable')) {
					menu.addItem(this.t('插入引文到 Word 光标处', 'Insert Citation in Word'), () => {
						this.tabs.citeItemsInWord(this.win, [tab.parentItemID || tab.itemID]);
					}, { icon: 'word' });
				}
			}
			menu.addSeparator();
			menu.addItem(this.t('从分组移除虚拟成员', 'Remove Virtual Member'), () => {
				this.store.removeVirtualMember(tab.key);
				this.store.assignToGroup(tab.key, null);
				this.onRefresh();
			}, { icon: 'trash', danger: true });
		});
		return Boolean(this.activeMenu);
	}

	openGroupMenu(anchor: HTMLElement, group: TabGroup, event?: MouseEvent): void {
		this.hoverCard?.hide();
		this.close();
		this.activeMenu = openContextMenu(this.win, anchor, event, 236, (menu) => {
			menu.addItem(this.t('重命名分组…', 'Rename Group…'), () => {
				openTextPromptModal(this.win, this.t('重命名分组', 'Rename Group'), this.t('分组名称：', 'Group name:'), group.name, (val) => {
					if (this.store.renameGroup(group.id, val)) this.onRefresh();
				}, anchor);
			}, { icon: 'edit' });

			menu.addSubmenu(this.t('分组颜色', 'Group Color'), 'palette', (sub) => {
				sub.addColorPicker?.(
					group.color,
					(hex) => { this.store.setGroupColor(group.id, hex); this.onRefresh(); },
					() => {
						openTextPromptModal(this.win, this.t('自定义颜色', 'Custom Color'), this.t('输入 3 位或 6 位 Hex 颜色（如 #3b82f6）：', 'Enter Hex color (e.g. #3b82f6):'), group.color, (hex) => {
							if (/^#[0-9a-fA-F]{3,8}$/.test(hex.trim())) { this.store.setGroupColor(group.id, hex.trim()); this.onRefresh(); }
						}, anchor);
					},
				);
			}, group.color);

			menu.addSeparator();
			const tracked = this.tabs.buildTrackedTabs(this.win);

			if (this.prefs.get('workspace.enableAnnotationMatrix')) {
				menu.addItem(this.t('生成本组文献对比矩阵…', 'Annotation Matrix…'), () => {
					this.tabs.openGroupAnnotationMatrix(this.win, group.id);
				}, { icon: 'layers' });
			}

			const isCollapsed = this.store.state.collapsed.includes(group.id);
			menu.addItem(isCollapsed ? this.t('展开此分组', 'Expand Group') : this.t('折叠此分组', 'Collapse Group'), () => {
				this.store.setCollapsed(group.id, !isCollapsed);
				this.onRefresh();
			}, { icon: 'collapse' });

			if (this.store.state.groups.length > 1) {
				menu.addItem(this.t('折叠其他分组', 'Collapse Other Groups'), () => {
					this.store.collapseOtherGroups(group.id);
					this.onRefresh();
				}, { icon: 'collapse' });
			}

			const virtualCount = tracked.filter((t) => t.virtual && t.groupId === group.id).length;
			if (virtualCount > 0) {
				menu.addItem(this.t('打开组内全部虚拟文献', 'Open Virtual Tabs'), () => {
					void this.tabs.openGroupVirtuals(this.win, group.id).then(() => this.onRefresh());
				}, { icon: 'play', badge: String(virtualCount) });
			}

			if (this.prefs.get('modules.wordCite.enable') && this.prefs.get('wordCite.tabContextMenu.enable')) {
				const groupItemIDs = [...new Set(
					tracked.filter((t) => t.groupId === group.id && (t.parentItemID > 0 || t.itemID > 0)).map((t) => t.parentItemID || t.itemID),
				)];
				if (groupItemIDs.length > 0) {
					menu.addItem(this.t('插入本组引文到 Word', 'Insert Group to Word'), () => {
						this.tabs.citeItemsInWord(this.win, groupItemIDs);
					}, { icon: 'word', badge: String(groupItemIDs.length) });
				}
			}

			menu.addSeparator();

			const otherOpenTabs = tracked.filter((t) => !t.virtual && t.groupId !== group.id);
			menu.addItem(this.t('仅打开本组（关闭其他标签）', 'Keep Only This Group'), () => {
				const ids = otherOpenTabs.map((t) => t.tabID);
				void this.tabs.closeTabs(this.win, ids, { preserveVirtual: true, protectPinned: true }).then(() => this.onRefresh());
			}, { icon: 'layers', disabled: otherOpenTabs.length === 0, badge: otherOpenTabs.length > 0 ? String(otherOpenTabs.length) : undefined });

			const groupOpenCount = tracked.filter((t) => !t.virtual && t.groupId === group.id).length;
			menu.addItem(this.t('关闭组', 'Close Group'), () => {
				void this.tabs.closeGroup(this.win, group.id).then(() => this.onRefresh());
			}, { icon: 'close', badge: groupOpenCount > 0 ? String(groupOpenCount) : undefined });

			menu.addItem(this.t('解散此分组', 'Ungroup'), () => {
				this.store.removeGroup(group.id);
				this.onRefresh();
			}, { icon: 'trash', danger: true });
		});
	}

	openAddGroupMenu(anchor: HTMLElement, event?: MouseEvent): void {
		this.hoverCard?.hide();
		this.close();
		this.activeMenu = openContextMenu(this.win, anchor, event, 224, (menu) => {
			menu.addItem(this.t('新建空白分组…', 'New Empty Group…'), () => {
				openTextPromptModal(this.win, this.t('新建分组', 'New Group'), this.t('输入分组名称...', 'Group name...'), this.t('新分组', 'New Group'), (name) => {
					if (!name.trim()) return;
					this.store.createGroup(name);
					this.onRefresh();
				}, anchor);
			}, { icon: 'plus' });
			menu.addItem(this.t('按当前 Zotero 集合自动分组', 'Auto-Group by Collection'), () => {
				this.tabs.autoGroupByCollection(this.win);
				this.onRefresh();
			}, { icon: 'folder' });
		});
	}

	close(): void { this.activeMenu?.close(); this.activeMenu = null; }
	destroy(): void { this.close(); }
}
