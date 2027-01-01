import { createWorkspaceElement } from './workspace-elements.ts';
import type { UnifiedPrefService } from '../../kernel/pref-service.ts';
import type { CitationBadgeInfo } from '../../kernel/types.ts';
import { getHostTabs, getReaderPrimaryDocument } from '../../services/host/index.ts';
import type { TrackedTab } from './types.ts';
import { WorkspaceHorizontalBar } from './topbar/horizontal-bar.ts';
import { WorkspaceToolbarActions } from './topbar/horizontal-toolbar.ts';
import { WorkspaceHoverCard } from './sidebar/hover-card.ts';
import type { WorkspaceSpotlightEngine } from './spotlight/spotlight-engine.ts';
import { closePageComparison } from './spotlight/page-comparison.ts';
import { WorkspaceSpotlightPanel } from './spotlight/spotlight-panel.ts';
import type { WorkspaceStateStore } from './store/state-store.ts';
import { WorkspaceTabContextMenu } from './tabs/tab-context-menu.ts';
import type { WorkspaceTabController } from './tabs/tab-controller.ts';
import { WorkspaceVerticalSidebar } from './sidebar/vertical-sidebar.ts';
import { WorkspacePopover } from './topbar/workspace-popover.ts';
import { WORKSPACE_CSS } from './styles/workspace-styles.ts';

export class WorkspaceWindowUI {
	private readonly win: Window;
	private readonly doc: Document | undefined;
	private readonly prefs: UnifiedPrefService;
	private readonly tabs: WorkspaceTabController;
	private styleEl: HTMLStyleElement | null = null;
	private readonly hoverCard: WorkspaceHoverCard | null = null;
	private readonly tabMenu: WorkspaceTabContextMenu | null = null;
	private readonly popover: WorkspacePopover | null = null;
	private readonly toolbar: WorkspaceToolbarActions | null = null;
	private readonly horizontal: WorkspaceHorizontalBar | null = null;
	private readonly sidebar: WorkspaceVerticalSidebar | null = null;
	private readonly spotlightPanel: WorkspaceSpotlightPanel | null = null;
	private tabObserver: MutationObserver | null = null;
	private renderTimer = 0;
	private readerBindTimer = 0;
	private destroyed = false;
	private readonly lifetime: AbortController | null;
	private readonly onActivity?: () => void;
	private readonly onWindowBlur?: () => void;
	private readonly readerListeners = new Map<Document, AbortController>();
	private readonly readerBindRetries = new Map<string, number>();
	private lastActivitySentAt = 0;
	private lastBlurSentAt = 0;

	private readonly onInputActivity = () => {
		const now = Date.now();
		if (now - this.lastActivitySentAt < 1500) return;
		this.lastActivitySentAt = now;
		this.onActivity?.();
	};

	private readonly onBlur = () => {
		const now = Date.now();
		if (now - this.lastBlurSentAt < 1500) return;
		this.lastBlurSentAt = now;
		this.onWindowBlur?.();
	};

	private readonly onKeydown = (ev: Event) => {
		const e = ev as KeyboardEvent;
		if (e.defaultPrevented) return;
		const mod = e.ctrlKey || e.metaKey;
		if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p' && this.prefs.get('workspace.enableSpotlight')) {
			e.preventDefault();
			this.spotlightPanel?.toggle();
		} else if (mod && !e.altKey && e.shiftKey && e.key.toLowerCase() === 't') {
			e.preventDefault();
			void this.tabs.undoCloseTab(this.win).then(() => this.scheduleRender(30)).catch(() => {});
		}
	};

	private readonly onResize = () => {
		this.scheduleRender(140);
	};

	constructor(
		win: Window,
		prefs: UnifiedPrefService,
		store: WorkspaceStateStore,
		tabs: WorkspaceTabController,
		spotlightEngine: WorkspaceSpotlightEngine,
		onActivity?: () => void,
		onWindowBlur?: () => void,
	) {
		this.win = win;
		this.doc = win.document;
		this.prefs = prefs;
		this.tabs = tabs;
		this.onActivity = onActivity;
		this.onWindowBlur = onWindowBlur;
		this.lifetime = this.doc ? new ((win as Window & typeof globalThis).AbortController)() : null;
		if (!this.doc || !this.lifetime) return;

		this.mountStyle();
		const refresh = () => this.render();

		this.hoverCard = new WorkspaceHoverCard(this.doc, prefs, store);
		this.popover = new WorkspacePopover(win, prefs, store, tabs, refresh);
		this.spotlightPanel = new WorkspaceSpotlightPanel(win, spotlightEngine);
		this.tabMenu = new WorkspaceTabContextMenu(win, prefs, store, tabs, refresh, this.hoverCard);
		this.toolbar = new WorkspaceToolbarActions(win, prefs, store, tabs, this.popover, (btn) => this.spotlightPanel?.toggle(btn), refresh);
		this.horizontal = new WorkspaceHorizontalBar(win, prefs, store, tabs, this.tabMenu, this.hoverCard, this.toolbar, refresh);
		this.sidebar = new WorkspaceVerticalSidebar(win, prefs, store, tabs, this.tabMenu, this.hoverCard, this.popover, (btn) => this.spotlightPanel?.toggle(btn), refresh);

		this.attachObservers();
		this.bindNativeTabContextMenu();
		this.doc.addEventListener('keydown', this.onKeydown, { capture: true, signal: this.lifetime.signal });
		this.doc.addEventListener('pointerdown', this.onInputActivity, { capture: true, passive: true, signal: this.lifetime.signal });
		this.doc.addEventListener('keydown', this.onInputActivity, { capture: true, passive: true, signal: this.lifetime.signal });
		this.doc.addEventListener('wheel', this.onInputActivity, { capture: true, passive: true, signal: this.lifetime.signal });
		this.win.addEventListener('resize', this.onResize, { signal: this.lifetime.signal });
		this.win.addEventListener('focus', this.onInputActivity, { signal: this.lifetime.signal });
		this.win.addEventListener('blur', this.onBlur, { signal: this.lifetime.signal });
		this.render();
	}

	setCitationBadges(badges: ReadonlyMap<number, CitationBadgeInfo>): void {
		this.hoverCard?.setWordCitationBadges(badges);
		this.sidebar?.setWordCitationBadges(badges);
		this.scheduleRender(16);
	}

	openSpotlightWithQuery(initialQuery = ''): void {
		this.spotlightPanel?.open(initialQuery);
	}

	render(): TrackedTab[] {
		if (this.destroyed || !this.doc) return [];
		if (this.renderTimer && typeof this.win.clearTimeout === 'function') {
			this.win.clearTimeout(this.renderTimer);
			this.renderTimer = 0;
		}
		try {
			this.bindOpenReaderDocs();
			if (!this.prefs.get('workspace.enableHoverPreview')) this.hoverCard?.hide();
			const snapshot = this.tabs.buildTrackedTabs(this.win);
			this.sidebar?.render(snapshot);
			this.horizontal?.render(snapshot);
			return snapshot;
		} catch (error) {
			(globalThis as any).Zotero?.logError?.(error);
			return [];
		}
	}

	private bindOpenReaderDocs(): void {
		if (!this.lifetime) return;
		if (this.readerBindTimer && typeof this.win.clearTimeout === 'function') {
			this.win.clearTimeout(this.readerBindTimer);
			this.readerBindTimer = 0;
		}
		const nativeTabs = getHostTabs(this.win);
		const openIds = new Set<string>();
		const currentDocs = new Set<Document>();
		let needsRetry = false;
		for (const tab of nativeTabs) {
			if (!tab?.id || tab.type !== 'reader') continue;
			if (tab.sleeping || tab.data?.sleeping) continue;
			openIds.add(tab.id);
			let iframeDoc: Document | null = null;
			try { iframeDoc = getReaderPrimaryDocument((globalThis as any).Zotero?.Reader?.getByTabID?.(tab.id)); }
			catch { /* A reader can be between iframe documents during a tab reload. */ }
			if (!iframeDoc) {
				const retries = (this.readerBindRetries.get(tab.id) ?? 0) + 1;
				if (retries <= 20) { this.readerBindRetries.set(tab.id, retries); needsRetry = true; }
				continue;
			}
			this.readerBindRetries.delete(tab.id);
			currentDocs.add(iframeDoc);
			if (this.readerListeners.has(iframeDoc)) continue;
			const controller = new (this.win as Window & typeof globalThis).AbortController();
			this.readerListeners.set(iframeDoc, controller);
			const sig = controller.signal;
			iframeDoc.addEventListener('keydown', this.onKeydown, { capture: true, signal: sig });
			iframeDoc.addEventListener('pointerdown', this.onInputActivity, { capture: true, passive: true, signal: sig });
			iframeDoc.addEventListener('keydown', this.onInputActivity, { capture: true, passive: true, signal: sig });
			iframeDoc.addEventListener('wheel', this.onInputActivity, { capture: true, passive: true, signal: sig });
		}
		for (const [doc, ctrl] of this.readerListeners) {
			if (currentDocs.has(doc)) continue;
			ctrl.abort();
			this.readerListeners.delete(doc);
		}
		for (const prevId of [...this.readerBindRetries.keys()]) {
			if (!openIds.has(prevId)) this.readerBindRetries.delete(prevId);
		}
		if (needsRetry && !this.destroyed && !this.readerBindTimer && typeof this.win.setTimeout === 'function') {
			this.readerBindTimer = this.win.setTimeout(() => {
				this.readerBindTimer = 0;
				if (!this.destroyed) this.bindOpenReaderDocs();
			}, 250);
		}
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		if (this.readerBindTimer && typeof this.win.clearTimeout === 'function') {
			this.win.clearTimeout(this.readerBindTimer);
			this.readerBindTimer = 0;
		}
		if (this.renderTimer && typeof this.win.clearTimeout === 'function') {
			this.win.clearTimeout(this.renderTimer);
		}
		this.tabObserver?.disconnect();
		this.tabObserver = null;
		this.lifetime?.abort();
		for (const controller of this.readerListeners.values()) controller.abort();
		this.readerListeners.clear();
		this.readerBindRetries.clear();
		this.horizontal?.destroy();
		this.sidebar?.destroy();
		this.tabMenu?.destroy();
		this.popover?.destroy();
		this.hoverCard?.destroy();
		this.spotlightPanel?.destroy();
		closePageComparison(this.win);
		this.styleEl?.remove();
		this.styleEl = null;
	}

	private mountStyle(): void {
		if (!this.doc) return;
		this.doc.getElementById('zbf-workspace-style')?.remove();
		const style = createWorkspaceElement(this.doc, 'style');
		style.id = 'zbf-workspace-style';
		style.textContent = WORKSPACE_CSS;
		const target = this.doc.head || this.doc.documentElement;
		target?.appendChild(style);
		this.styleEl = style;
	}

	private bindNativeTabContextMenu(): void {
		if (!this.doc || !this.lifetime) return;
		const tabBar = this.doc.getElementById('tab-bar-container');
		if (!tabBar) return;
		tabBar.addEventListener('contextmenu', (ev: MouseEvent) => {
			// Leave ordinary clicks and shortcuts owned by other listeners alone.
			if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.defaultPrevented || ev.cancelBubble) return;
			if (
				this.destroyed
				|| !this.prefs.get('workspace.enableHorizontalGroups')
				|| !this.prefs.get('workspace.enableTabContextMenu')
			) return;
			const target = ev.target as Element | null;
			if (!target || typeof target.closest !== 'function') return;
			if (target.closest('#zbf-inline, #zbf-toolbar-actions')) return;
			const nativeTabEl = target.closest('.tabs-wrapper .tab, .pinned-tabs .tab') as HTMLElement | null;
			if (!nativeTabEl) return;
			try {
				const tracked = resolveNativeTabFromElement(this.win, nativeTabEl, this.tabs.buildTrackedTabs(this.win));
				if (!tracked || !this.tabMenu?.openTabMenu(nativeTabEl, tracked, ev)) return;
			} catch {
				return; // Let Zotero handle the original event if the enhanced menu failed.
			}
			ev.preventDefault();
			ev.stopPropagation();
		}, { capture: true, signal: this.lifetime.signal });
	}

	private attachObservers(): void {
		if (!this.doc) return;
		const tabBar = this.doc.getElementById('tab-bar-container');
		const ObserverCtor = (this.win as any).MutationObserver || (globalThis as any).MutationObserver;
		if (!tabBar || typeof ObserverCtor !== 'function') return;

		const obs = new ObserverCtor((mutations: MutationRecord[]) => {
			if (this.destroyed) return;
			const external = mutations.some((m) => !this.isOwnNode(m.target));
			if (external) this.scheduleRender(40);
		});
		obs.observe(tabBar, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected', 'class'] });
		this.tabObserver = obs;
	}

	private isOwnNode(node: Node | null): boolean {
		if (!node) return false;
		const el = typeof (node as any).closest === 'function' ? (node as unknown as Element) : (node as any).parentElement;
		if (!el || typeof el.closest !== 'function') return false;
		return Boolean(el.closest('#zbf-inline, #zbf-toolbar-actions, #zbf-sidebar'));
	}

	private scheduleRender(delayMs: number): void {
		if (this.destroyed) return;
		if (this.renderTimer && typeof this.win.clearTimeout === 'function') {
			this.win.clearTimeout(this.renderTimer);
		}
		this.renderTimer = this.win.setTimeout(() => {
			this.renderTimer = 0;
			this.render();
		}, delayMs);
	}
}

export function resolveNativeTabFromElement(
	win: Window,
	tabEl: Element,
	trackedTabs: TrackedTab[],
): TrackedTab | null {
	const liveTabs = trackedTabs.filter((t) => !t.virtual && Boolean(t.tabID));
	if (!liveTabs.length) return null;

	const rawId = tabEl.getAttribute?.('data-tab-id')
		|| tabEl.getAttribute?.('tab-id')
		|| tabEl.getAttribute?.('data-id')
		|| '';
	if (rawId) {
		const byAttr = liveTabs.find((t) => t.tabID === rawId);
		if (byAttr) return byAttr;
	}

	const elId = tabEl.id || '';
	if (elId) {
		const stripped = elId.startsWith('tab-') ? elId.slice(4) : elId;
		const byId = liveTabs.find((t) => t.tabID === elId || t.tabID === stripped);
		if (byId) return byId;
	}

	const doc = win.document;
	const nativeTabs = getHostTabs(win);
	const isPinnedEl = Boolean(tabEl.closest?.('.pinned-tabs'));
	const containerSel = isPinnedEl ? '#tab-bar-container .pinned-tabs .tab' : '#tab-bar-container .tabs-wrapper .tab';
	const siblingTabs = doc?.querySelectorAll ? Array.from(doc.querySelectorAll(containerSel)) : [];
	const domIdx = siblingTabs.indexOf(tabEl);
	if (domIdx >= 0 && nativeTabs.length > 0) {
		const pool = isPinnedEl
			? nativeTabs.filter((nt) => Boolean(nt?.pinned))
			: nativeTabs.filter((nt) => !nt?.pinned);
		const candidate = pool[domIdx] || (isPinnedEl ? null : nativeTabs[domIdx]);
		if (candidate?.id) {
			const byIndex = liveTabs.find((t) => t.tabID === candidate.id);
			if (byIndex) return byIndex;
		}
	}

	const labelText = (
		tabEl.querySelector?.('.tab-name')?.textContent
		|| tabEl.getAttribute?.('title')
		|| tabEl.textContent
		|| ''
	).trim();
	if (labelText) {
		const byTitle = liveTabs.find((t) => t.title === labelText || t.shortTitle === labelText || t.filename === labelText);
		if (byTitle) return byTitle;
	}

	return null;
}
