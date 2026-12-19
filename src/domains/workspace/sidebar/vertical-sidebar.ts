import { tLocale } from '../../../kernel/locale.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { CitationBadgeInfo } from '../../../kernel/types.ts';
import type { WorkspaceHoverCard } from './hover-card.ts';
import { openTextPromptModal } from '../tabs/popup-menu-helpers.ts';
import { bindSidebarKeyboardNavigation } from './sidebar-keyboard.ts';
import {
	bindSidebarSplitter,
} from './sidebar-list-helpers.ts';
import {
	renderSidebarGroupsList,
	renderSidebarStatusSections,
} from './sidebar-batch-bar.ts';
import {
	renderSidebarCollectionsList,
	renderSidebarEmptyBox,
	renderSidebarStatusBar,
} from './sidebar-sections-helpers.ts';
import { SidebarSelection } from './sidebar-selection.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import type { WorkspaceTabContextMenu } from '../tabs/tab-context-menu.ts';
import type { WorkspaceTabController } from '../tabs/tab-controller.ts';
import type { TrackedTab } from '../types.ts';
import { createWorkspaceIcon } from '../workspace-icons.ts';
import type { WorkspacePopover } from '../topbar/workspace-popover.ts';

type SidebarViewMode = 'groups' | 'collections' | 'status';

export class WorkspaceVerticalSidebar {
	private readonly win: Window;
	private readonly doc: Document;
	private readonly prefs: UnifiedPrefService;
	private readonly store: WorkspaceStateStore;
	private readonly tabs: WorkspaceTabController;
	private readonly menus: WorkspaceTabContextMenu;
	private readonly hover: WorkspaceHoverCard;
	private readonly popover: WorkspacePopover;
	private readonly onToggleSpotlight: (anchor?: HTMLElement) => void;
	private readonly onRefresh: () => void;

	private asideEl: HTMLElement | null = null;
	private listEl: HTMLElement | null = null;
	private statusEl: HTMLElement | null = null;
	private viewButtons = new Map<SidebarViewMode, HTMLButtonElement>();
	private selection: SidebarSelection | null = null;

	private viewMode: SidebarViewMode = 'groups';
	private searchTerm = '';
	private lastRenderKey = '';
	private wordCiteMap = new Map<number, CitationBadgeInfo>();

	constructor(
		win: Window, prefs: UnifiedPrefService, store: WorkspaceStateStore, tabs: WorkspaceTabController,
		menus: WorkspaceTabContextMenu, hover: WorkspaceHoverCard, popover: WorkspacePopover,
		onToggleSpotlight: (anchor?: HTMLElement) => void, onRefresh: () => void,
	) {
		this.win = win; this.doc = win.document; this.prefs = prefs; this.store = store; this.tabs = tabs;
		this.menus = menus; this.hover = hover; this.popover = popover;
		this.onToggleSpotlight = onToggleSpotlight; this.onRefresh = onRefresh;
	}

	setWordCitationBadges(badges: ReadonlyMap<number, CitationBadgeInfo>): void {
		this.wordCiteMap = new Map(badges);
	}

	render(snapshot?: TrackedTab[]): void {
		const mainDeck: Element | null = (this.win as any).Zotero_Tabs?.deck || this.doc.getElementById('zotero-main-window-deck')
			|| this.doc.querySelector('#main-deck, #zotero-pane-stack')?.parentElement
			|| this.doc.getElementById('zotero-pane')?.parentElement;
		if (!mainDeck) return;

		if (!this.asideEl || !this.asideEl.isConnected) {
			this.doc.getElementById('zbf-sidebar')?.remove();
			this.buildShell(mainDeck);
		}
		if (!this.asideEl) return;

		const enabled = this.prefs.get('workspace.enableVerticalSidebar') && !this.prefs.get('workspace.verticalSidebarCollapsed');
		this.asideEl.toggleAttribute('hidden', !enabled);
		this.asideEl.setAttribute('data-collapsed', enabled ? 'false' : 'true');
		if (!enabled) return;

		const savedW = this.prefs.get('workspace.verticalSidebarWidth');
		if (savedW >= 200 && savedW <= 440) this.asideEl.style.width = `${savedW}px`;
		const fontSize = this.prefs.get('workspace.verticalTabFontSize');
		if (fontSize >= 11 && fontSize <= 18) this.asideEl.style.fontSize = `${fontSize}px`;

		for (const [mode, btn] of this.viewButtons) {
			btn.classList.toggle('active', mode === this.viewMode);
		}
		this.renderList(snapshot);
	}

	destroy(): void {
		this.asideEl?.remove();
		this.asideEl = null;
		this.listEl = null;
		this.statusEl = null;
		this.selection = null;
		this.viewButtons.clear();
	}

	private buildShell(mainDeck: Element): void {
		const aside = createWorkspaceElement(this.doc, 'aside');
		aside.id = 'zbf-sidebar';

		const header = createWorkspaceElement(this.doc, 'div');
		header.className = 'zbf-sb-header';
		const title = createWorkspaceElement(this.doc, 'div');
		title.className = 'zbf-sb-title';
		title.appendChild(createWorkspaceIcon(this.doc, 'layers', 13));
		const titleText = createWorkspaceElement(this.doc, 'span');
		titleText.textContent = 'BridgeFlow';
		title.appendChild(titleText);

		const actions = createWorkspaceElement(this.doc, 'div');
		actions.className = 'zbf-sb-actions';
		header.append(title, actions);
		aside.appendChild(header);

		const searchWrap = createWorkspaceElement(this.doc, 'div');
		searchWrap.className = 'zbf-sb-search-wrap';
		const searchInput = createWorkspaceElement(this.doc, 'input') as HTMLInputElement;
		searchInput.type = 'search';
		searchInput.className = 'zbf-sb-search';
		searchInput.placeholder = tLocale('筛选标题、作者、备注、分组...', 'Filter title, author, note, group...', this.doc);
		searchInput.value = this.searchTerm;
		searchInput.addEventListener('input', () => {
			this.searchTerm = searchInput.value;
			this.renderList();
		});
		searchWrap.appendChild(searchInput);
		aside.appendChild(searchWrap);

		const views = createWorkspaceElement(this.doc, 'div');
		views.className = 'zbf-sb-views';
		const viewDefs: ReadonlyArray<readonly [SidebarViewMode, string]> = [
			['groups', tLocale('分组', 'Groups', this.doc)],
			['collections', tLocale('集合', 'Collections', this.doc)],
			['status', tLocale('状态', 'Status', this.doc)],
		];
		for (const [mode, label] of viewDefs) {
			const vBtn = createWorkspaceElement(this.doc, 'button');
			vBtn.type = 'button';
			vBtn.className = 'zbf-sb-view-btn';
			vBtn.setAttribute('data-view-mode', mode);
			vBtn.textContent = label;
			vBtn.addEventListener('click', () => {
				this.viewMode = mode;
				this.render();
			});
			this.viewButtons.set(mode, vBtn);
			views.appendChild(vBtn);
		}
		aside.appendChild(views);

		const list = createWorkspaceElement(this.doc, 'div');
		list.className = 'zbf-sb-list';
		aside.appendChild(list);

		const status = createWorkspaceElement(this.doc, 'div');
		status.className = 'zbf-sb-status';
		aside.appendChild(status);

		const splitter = createWorkspaceElement(this.doc, 'div');
		splitter.className = 'zbf-sb-splitter';
		bindSidebarSplitter(this.doc, aside, splitter, this.prefs);
		aside.appendChild(splitter);

		this.selection = new SidebarSelection(
			this.doc, this.prefs, this.store, actions, aside, list,
			() => this.onRefresh(),
			(ids) => void this.tabs.closeTabs(this.win, ids, { preserveVirtual: true, protectPinned: true }),
			(itemIDs) => void this.tabs.copyItemsCitations(itemIDs),
			(itemIDs) => { this.tabs.citeItemsInWord(this.win, itemIDs); },
		);
		bindSidebarKeyboardNavigation(aside, list, searchInput, () => {
			this.searchTerm = '';
			searchInput.value = '';
			this.renderList();
		});

		this.addHeaderBtn(actions, 'plus', tLocale('新建分组', 'New Group', this.doc), () => {
			openTextPromptModal(this.win, tLocale('新建分组', 'New Group', this.doc), tLocale('输入分组名称...', 'Group name...', this.doc), tLocale('新分组', 'New Group', this.doc), (val) => {
				if (!val.trim()) return;
				this.store.createGroup(val);
				this.onRefresh();
			});
		});
		this.addHeaderBtn(actions, 'sidebar', tLocale('折叠 / 展开侧边栏', 'Toggle Sidebar', this.doc), () => {
			this.prefs.set('workspace.verticalSidebarCollapsed', true);
			this.onRefresh();
		});

		mainDeck.parentElement?.insertBefore(aside, mainDeck);
		this.asideEl = aside;
		this.listEl = list;
		this.statusEl = status;
	}

	private renderList(snapshot?: TrackedTab[]): void {
		if (!this.listEl || !this.selection) return;
		const needle = this.searchTerm.trim().toLowerCase();
		const allTracked = snapshot ?? this.tabs.buildTrackedTabs(this.win);
		const selectedID = String((this.win as any).Zotero_Tabs?.selectedID || '');
		const badgeKey = [...this.wordCiteMap.entries()].map(([id, b]) => `${id}:${b.ordinal}`).join(',');
		const groupKey = this.store.state.groups.map((g) => `${g.id}:${g.name}:${g.color}:${g.memberKeys.length}`).join(',');
		const subtitleMode = this.prefs.get('workspace.verticalTabSubtitleMode');
		const tabKey = allTracked.map((t) => {
			const prog = this.store.state.readingProgress[t.key];
			const progTag = prog ? `~${Math.floor(prog.readSeconds / 60)}:${prog.lastPage || 0}:${prog.totalPages || 0}` : '';
			const viewedTag = subtitleMode === 'lastViewed' ? `@${Math.floor(t.lastViewedAt / 60_000)}` : '';
			const rMode = this.store.state.remarkModes[t.key] || '';
			return `${t.key}:${t.tabID}:${t.groupId}:${t.pinned ? 1 : 0}:${t.sleeping ? 1 : 0}:${t.virtual ? 1 : 0}:${t.remark}:${rMode}:${t.title}:${t.shortTitle}:${t.filename}${progTag}${viewedTag}`;
		}).join('|');
		const prefSig = `${this.prefs.get('workspace.verticalTabRowHeight')}|${this.prefs.get('workspace.verticalTabTitleMode')}|${subtitleMode}|${this.prefs.get('workspace.enableBatchSelection')}|${this.prefs.get('workspace.showSidebarProgressBar')}|${this.prefs.get('workspace.showSidebarRowActions')}|${this.prefs.get('workspace.enableTabRemarks')}|${this.prefs.get('workspace.remarkDisplayMode')}|${this.prefs.get('workspace.enableTabSleep')}|${this.prefs.get('workspace.enableShowInFilesystem')}|${this.prefs.get('workspace.enablePinnedTabs')}|${this.prefs.get('workspace.activeReaderBudget')}|${this.prefs.get('workspace.enableHoverPreview')}`;
		const renderKey = `${this.viewMode}|${this.selection.isActive ? 1 : 0}|${needle}|${selectedID}|${this.store.state.collapsed.join(',')}|${prefSig}|${groupKey}|${badgeKey}|${tabKey}`;
		if (renderKey === this.lastRenderKey && this.listEl.children.length > 0) return;
		this.lastRenderKey = renderKey;
		const prevScroll = this.listEl.scrollTop;
		this.listEl.textContent = '';

		this.selection.beginRender(allTracked);
		const filtered = needle
			? allTracked.filter((t) => `${t.title} ${t.shortTitle} ${t.creatorYear} ${t.collection} ${t.remark}`.toLowerCase().includes(needle))
			: allTracked;
		const rowDeps = {
			win: this.win, doc: this.doc, prefs: this.prefs, store: this.store, tabs: this.tabs, menus: this.menus,
			hover: this.hover, selection: this.selection, wordCiteMap: this.wordCiteMap, selectedID, onRefresh: this.onRefresh,
		};

		if (!filtered.length && !(this.viewMode === 'groups' && !this.searchTerm && this.store.state.groups.length)) {
			this.renderEmptyState(allTracked.length > 0);
		} else if (this.viewMode === 'groups') {
			renderSidebarGroupsList(
				this.win, this.doc, this.listEl, this.store, this.tabs, this.menus,
				filtered, rowDeps, () => this.renderList(), this.onRefresh,
			);
		} else if (this.viewMode === 'collections') {
			renderSidebarCollectionsList(this.listEl, rowDeps, filtered);
		} else {
			renderSidebarStatusSections(this.doc, this.listEl, filtered, this.wordCiteMap, rowDeps);
		}

		this.renderFooter(allTracked);
		this.selection.updateControls();
		if (prevScroll > 0) this.listEl.scrollTop = prevScroll;
	}

	private renderEmptyState(hasAnyTabs: boolean): void {
		if (!this.listEl) return;
		this.listEl.appendChild(renderSidebarEmptyBox(
			this.doc,
			this.win,
			hasAnyTabs,
			() => {
				this.searchTerm = '';
				const inp = this.asideEl?.querySelector('.zbf-sb-search') as HTMLInputElement | null;
				if (inp) inp.value = '';
				this.renderList();
			},
			() => {
				const latest = this.store.state.sessions[0] || this.store.state.rollingSessions[0];
				if (latest && this.prefs.get('workspace.enableSessions')) {
					void this.tabs.restoreSession(this.win, latest, true).then(() => this.onRefresh());
				} else {
					this.popover.openHub();
				}
			},
		));
	}

	private renderFooter(allTracked: readonly TrackedTab[]): void {
		if (this.statusEl) {
			renderSidebarStatusBar(this.doc, this.win, this.statusEl, this.prefs, this.tabs, allTracked, this.onRefresh);
		}
	}

	private addHeaderBtn(
		container: HTMLElement,
		icon: Parameters<typeof createWorkspaceIcon>[1],
		title: string,
		onClick: (btn: HTMLButtonElement) => void,
	): void {
		const btn = createWorkspaceElement(this.doc, 'button');
		btn.type = 'button';
		btn.className = 'zbf-sb-icon-btn';
		btn.title = title;
		btn.setAttribute('tooltiptext', title);
		btn.setAttribute('aria-label', title);
		btn.setAttribute('data-action', icon);
		btn.appendChild(createWorkspaceIcon(this.doc, icon, 13));
		btn.addEventListener('click', () => onClick(btn));
		container.appendChild(btn);
	}
}
