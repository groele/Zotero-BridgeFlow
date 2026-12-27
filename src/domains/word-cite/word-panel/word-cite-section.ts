import { CitedItemLoader } from './cited-item-loader.ts';
import { setPanelText, setPanelProperty } from './panel-text.ts';
import { DisposableStack } from '../../../kernel/disposable.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { CitationSnapshotPayload, WorkspaceGroupSummary } from '../../../kernel/types.ts';
import { normalizePanePosition } from '../../../services/pane-positioner.ts';
import type { ServiceContainer } from '../../../services/service-container.ts';
import {
	assembleWordCiteViewModel, formatInsertReceipt,
	formatPendingReceipt, formatRefreshReceipt, resolveWordCiteTargetItems,
} from './word-cite-panel-model.ts';
import {
	createWordCiteBodyState, formatRecoverReceipt, OrphanSelectionState, renderWordCitePanel,
	type OrphanDomCallbacks, type ReceiptState, type WordCiteBodyState,
} from './word-cite-panel-ui.ts';
import { CitationVersionPanels } from './citation-version-panel.ts';
import { CitationOverviewTabs } from './citation-overview-tabs.ts';
import { clearReminderFieldsCache, ReminderUiState } from './word-cite-reminders-model.ts';
import {
	cycleWordCiteSession, dispatchWordCiteInsert, handleWordCiteIgnoreReminder, handleWordCiteLocateReminder,
	handleWordCiteReceiptAction, openWordCiteGroupMatrix, openWordCiteItemInWorkspace, openWordCiteLookup,
	requestWordCiteRecoverOrphans, requestWordCiteRefresh, selectWordCiteCollection, type WordCiteActionHost,
} from './word-cite-requests.ts';
const WORD_CITE_ICON = 'item-pane-sidenav .btn[data-l10n-id="zbf-pane-word-cite-sidenav"]';
export class WordCiteSectionController {
	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;
	private readonly disposables = new DisposableStack();
	private readonly loader: CitedItemLoader;
	private readonly versions: CitationVersionPanels;
	private readonly overviews = new CitationOverviewTabs();
	private readonly states = new Map<HTMLElement, WordCiteBodyState>();
	private readonly buttonListeners = new Map<HTMLElement, AbortController>();
	private readonly docListeners = new Map<Document, AbortController>();
	private readonly orphanState = new OrphanSelectionState();
	private readonly reminderState = new ReminderUiState();
	private unregisterFn: (() => void) | null = null;
	private snapshot: CitationSnapshotPayload | null = null;
	private groups: readonly WorkspaceGroupSummary[] = [];
	private receiptOwner?: WordCiteBodyState;
	private receipt: ReceiptState = { text: '', tone: 'none' };
	private requestSeq = 0;
	private pendingRequest: string | undefined;
	private pendingTimer: ReturnType<typeof setTimeout> | null = null;
	private notifierRenderTimer: ReturnType<typeof setTimeout> | null = null;
	constructor(kernel: PluginKernel, services: ServiceContainer) {
		this.kernel = kernel;
		this.services = services;
		this.versions = new CitationVersionPanels(kernel, services.research);
		this.loader = new CitedItemLoader(kernel.prefs, () => { this.reminderState.scan.cancel(); this.renderAllBodies(); });
	}
	register(): void {
		if (this.unregisterFn) return;
		this.disposables.reset();
		this.disposables.add(this.kernel.bus.on('citation:snapshot-updated', (snap) => this.applySnapshot(snap)));
		this.disposables.add(this.kernel.bus.on('workspace:groups-updated', ({ groups }) => {
			this.groups = groups;
			this.renderAllBodies();
		}));
		this.disposables.add(this.kernel.bus.on('notifier:event', (ev) => {
			if (ev.type === 'item-tag') {
				if (this.kernel.prefs.get('inspector.wordCite.showKeywords') && ev.ids.some(key => {
					const id = Number(String(key).split('-')[0]);
					return [...this.states.values()].some(st => st.lastItemIDs.includes(id));
				})) this.scheduleNotifierRender();
				return;
			}
			if (ev.type !== 'item') return;
			const numIDs = ev.ids.map((v) => Number(v)).filter((n) => n > 0);
			if (this.snapshot) this.overviews.sync(this.snapshot, numIDs);
			clearReminderFieldsCache(numIDs.length ? numIDs : undefined);
			const relevant = !numIDs.length || numIDs.some((id) =>
				this.snapshot?.byItemID.has(id) || [...this.states.values()].some((st) => st.lastItemIDs.includes(id) || Number(st.activeItem?.id || 0) === id));
			if (relevant) this.scheduleNotifierRender();
		}));
		this.disposables.add(this.kernel.bus.on('word:insert-result', (res) => this.finishRequest(res.requestId, formatInsertReceipt(res, isChineseLocale()))));
		this.disposables.add(this.kernel.bus.on('word:refresh-result', (res) => this.finishRequest(res.requestId, formatRefreshReceipt(res, isChineseLocale()))));
		this.disposables.add(this.kernel.bus.on('word:recover-orphans-result', (res) => this.finishRequest(res.requestId, formatRecoverReceipt(res, isChineseLocale()))));
		const icon = `${this.kernel.info.rootURI}assets/word-cite.svg`;
		const reg = this.services.itemPanes.register({
			paneID: 'bridgeflow-word-cite', pluginID: this.kernel.info.id,
			header: { l10nID: 'zbf-pane-word-cite-header', icon }, sidenav: { l10nID: 'zbf-pane-word-cite-sidenav', icon, orderable: true },
			onInit: ({ doc, body, item, setEnabled, setSectionSummary }: { doc?: Document; body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.initBody(doc || body.ownerDocument!, body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
			},
			onDestroy: ({ doc, body }: { doc?: Document; body: HTMLElement }) => this.onDestroy(doc || body.ownerDocument, body),
			onItemChange: ({ body, item, setEnabled, setSectionSummary }: { body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				const isSticky = Boolean(this.receipt.stickyUntil && Date.now() < this.receipt.stickyUntil);
				if (this.states.get(body) === this.receiptOwner && !this.pendingRequest && !isSticky) this.receipt = { text: '', tone: 'none' };
				this.updateState(body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
				return this.isSectionEnabled() && (Boolean(item) || Boolean(this.snapshot?.activeSessionID) || Boolean(this.snapshot?.orphans?.length));
			},
			onRender: ({ body, item, setEnabled, setSectionSummary }: { body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.updateState(body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
			},
			onToggle: ({ body, item, setEnabled, setSectionSummary }: { body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.updateState(body, item, setEnabled, setSectionSummary);
				this.pullSnapshotAndGroups();
			},
		});
		this.unregisterFn = reg.dispose;
		if (reg.sectionID) {
			this.services.panePositions.setTarget('word-cite', { sectionID: reg.sectionID, getPosition: () => normalizePanePosition(this.kernel.prefs.get('inspector.wordCite.position'), 'zotero-editpane-related') });
		}
		this.pullSnapshotAndGroups();
	}
	private applySnapshot(snap: CitationSnapshotPayload): void {
		this.snapshot = snap;
		this.overviews.sync(snap);
		const autoExpand = Boolean(this.kernel.prefs.get('inspector.wordCite.orphanAutoExpand') && this.kernel.prefs.get('inspector.wordCite.showOrphanRecovery'));
		if (this.orphanState.syncSnapshot(snap.activeSessionID, snap.orphans, autoExpand)) {
			for (const st of this.states.values()) {
				const col = st.root.closest?.('collapsible-section') as (Element & { open?: boolean }) | null;
				if (col && !col.open) col.open = true;
			}
		}
		this.renderAllBodies();
		this.loader.load(snap.citedItemIDs);
	}
	private pullSnapshotAndGroups(): void {
		const wordPort = this.kernel.ports.get('word-cite');
		if (wordPort) {
			const snap = wordPort.getSnapshot();
			if (snap) this.applySnapshot(snap);
		} else {
			this.kernel.bus.emit('word:snapshot-query', { requester: 'word-cite' });
		}
		const wsPort = this.kernel.ports.get('workspace');
		if (wsPort) {
			this.groups = wsPort.getGroupSummaries();
			this.renderAllBodies();
		} else {
			this.kernel.bus.emit('workspace:groups-query', { requester: 'word-cite' });
		}
	}
	refreshAll(): void {
		if (!this.kernel.prefs.get('inspector.wordCite.showOverview')) this.overviews.closeAll();
		this.renderAllBodies();
		this.loader.load(this.snapshot?.citedItemIDs);
	}
	unregister(): void {
		this.loader.cancel();
		this.snapshot = null;
		this.overviews.closeAll();
		this.clearPendingTimer();
		this.services.panePositions.setTarget('word-cite', null);
		this.disposables.disposeAll();
		for (const c of this.buttonListeners.values()) c.abort();
		this.buttonListeners.clear();
		for (const c of this.docListeners.values()) c.abort();
		this.docListeners.clear();
		this.unregisterFn?.();
		this.unregisterFn = null;
		this.states.clear();
		this.orphanState.reset();
		this.reminderState.reset();
		clearReminderFieldsCache();
		this.receiptOwner = undefined;
		this.pendingRequest = undefined;
		this.receipt = { text: '', tone: 'none' };
	}
	citeItemsInWord(itemIDs: readonly number[], win?: Window, owner?: WordCiteBodyState): boolean {
		const valid = [...new Set(itemIDs.filter((id) => Number.isSafeInteger(id) && id > 0))];
		if (!valid.length || !this.isSectionEnabled() || this.pendingRequest) return false;
		const requestId = this.beginRequest('insert', owner);
		dispatchWordCiteInsert(this.actionHost, valid, requestId, win);
		return true;
	}
	private clearPendingTimer(): void {
		if (this.pendingTimer !== null) { clearTimeout(this.pendingTimer); this.pendingTimer = null; }
		if (this.notifierRenderTimer !== null) { clearTimeout(this.notifierRenderTimer); this.notifierRenderTimer = null; }
	}
	private scheduleNotifierRender(): void { if (this.notifierRenderTimer === null) this.notifierRenderTimer = setTimeout(() => { this.notifierRenderTimer = null; if (this.unregisterFn) this.renderAllBodies(); }, 32); }
	private finishRequest(requestId: string | undefined, nextReceipt: ReceiptState): void {
		if (!this.pendingRequest || requestId !== this.pendingRequest) return;
		this.clearPendingTimer();
		this.pendingRequest = undefined;
		this.receipt = nextReceipt;
		this.renderAllBodies();
	}
	private beginRequest(kind: 'insert' | 'refresh' | 'recover', owner?: WordCiteBodyState): string {
		this.clearPendingTimer();
		const requestId = `word-${++this.requestSeq}`;
		this.pendingRequest = requestId;
		this.receiptOwner = owner;
		this.receipt = formatPendingReceipt(kind, isChineseLocale());
		this.pendingTimer = setTimeout(() => {
			if (this.pendingRequest !== requestId) return;
			this.pendingTimer = null;
			const zh = isChineseLocale();
			if (kind === 'insert') {
				this.receipt = { tone: 'warn', text: zh ? '⌛ Word 尚未确认写入，请检查 Word 是否有等待处理的对话框' : '⌛ Word has yet to confirm the insertion. Check for a Word dialog.' };
				this.pendingTimer = setTimeout(() => {
					if (this.pendingRequest !== requestId) return;
					this.pendingTimer = null;
					this.pendingRequest = undefined;
					this.receipt = { tone: 'warn', text: zh ? '⌛ Word 插入超时已解锁，请核对文档光标处引文后重试' : '⌛ Word insertion timed out and unlocked; check the document before retrying' };
					this.renderAllBodies();
				}, 30_000);
			} else {
				this.pendingRequest = undefined;
				this.receipt = { tone: 'warn', text: zh ? '⌛ 未收到 Word 响应，请检查 Word 后重试' : '⌛ Word request timed out; retry when ready' };
			}
			this.renderAllBodies();
		}, kind === 'insert' ? 12_000 : 25_000);
		this.renderAllBodies();
		return requestId;
	}
	private isSectionEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('inspector.wordCite.enable') && this.kernel.prefs.get('modules.wordCite.enable'));
	}
	private initBody(doc: Document | null, body: HTMLElement, item?: any, setEnabled?: (v: boolean) => void, setSectionSummary?: (s: string) => void): void {
		if (!doc) return;
		this.onDestroy(null, body);
		const win = body.ownerDocument.defaultView;
		const controller = new (win?.AbortController ?? AbortController)();
		this.buttonListeners.set(body, controller);
		const st = createWordCiteBodyState(doc, body, {
			onToggleAccordion: () => { this.reminderState.expanded = !this.reminderState.expanded; this.renderAllBodies(); },
			onSelectFilter: (f) => { this.reminderState.filter = f; this.renderAllBodies(); },
		}, controller.signal);
		st.setSectionSummary = setSectionSummary;
		this.states.set(body, st);
		this.versions.attach(st.overviewBtn, controller.signal);
		const click = (button: HTMLButtonElement, action: () => void) => {
			button.addEventListener('click', () => { if (!button.disabled && !button.hidden) action(); }, { signal: controller.signal });
		};
		click(st.insertBtn, () => this.citeItemsInWord(st.lastItemIDs, win ?? undefined, st));
		click(st.refreshBtn, () => requestWordCiteRefresh(this.actionHost, this.snapshot?.activeSessionID || undefined, st, win ?? undefined));
		click(st.overviewBtn, () => {
			if (!this.snapshot?.activeSessionID || !this.kernel.prefs.get('inspector.wordCite.showOverview')) return;
			const opened = this.overviews.open(doc, this.snapshot, isChineseLocale(doc), text => this.services.clipboard.writePayload('', text, true));
			if (!opened) this.kernel.logger.error('word-cite:overview', new Error('Unable to open Zotero tab'));
		});
		click(st.docSwitchBtn, () => cycleWordCiteSession(this.kernel, this.snapshot));
		click(st.groupBtn, () => this.citeItemsInWord(st.lastGroup?.itemIDs || [], win ?? undefined, st));
		click(st.uncitedGroupBtn, () => this.citeItemsInWord(st.lastUncitedGroupIDs, win ?? undefined, st));
		click(st.groupMatrixBtn, () => openWordCiteGroupMatrix(this.kernel, st.lastGroup, win));
		click(st.openWorkspaceBtn, () => openWordCiteItemInWorkspace(this.kernel, st.lastItemIDs[0], win ?? undefined));
		click(st.colBtn, () => selectWordCiteCollection(this.kernel, this.snapshot?.activeSessionID || undefined, win ?? undefined));
		const onActivate = (el: HTMLElement, fn: () => void) => {
			el.addEventListener('click', fn, { signal: controller.signal });
			el.addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); fn(); } }, { signal: controller.signal });
		};
		onActivate(st.citedCell, () => { if (!st.colBtn.hidden) st.colBtn.click(); });
		onActivate(st.orphanCell, () => {
			if (st.orphanRefs.box.hidden) return;
			this.orphanState.accordionOpen = true;
			this.renderAllBodies();
			st.orphanRefs.box.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
		});
		click(st.orphanRefs.accHeadBtn, () => { this.orphanState.accordionOpen = !this.orphanState.accordionOpen; this.renderAllBodies(); });
		click(st.orphanRefs.toggleBtn, () => { this.orphanState.expanded = !this.orphanState.expanded; this.renderAllBodies(); });
		click(st.orphanRefs.actionBtn, () => {
			const keys = this.orphanState.getSelectedRecoverableKeys(this.snapshot?.orphans);
			requestWordCiteRecoverOrphans(this.actionHost, { sessionID: this.snapshot?.activeSessionID || undefined, keys, win: win ?? undefined }, st);
		});
		this.bindDocumentEvents(doc);
		this.updateState(body, item, setEnabled, setSectionSummary);
		this.loader.load(this.snapshot?.citedItemIDs);
	}
	private get actionHost(): WordCiteActionHost {
		return {
			kernel: this.kernel,
			services: this.services,
			reminderState: this.reminderState,
			hasPendingRequest: () => Boolean(this.pendingRequest),
			beginRequest: (kind, owner) => this.beginRequest(kind, owner),
			finishRequest: (requestId, nextReceipt) => this.finishRequest(requestId, nextReceipt),
			setReceipt: (receipt, owner) => { this.receipt = receipt; if (owner) this.receiptOwner = owner; },
			renderAllBodies: () => this.renderAllBodies(),
		};
	}
	private bindDocumentEvents(doc: Document): void {
		if (this.docListeners.has(doc)) return;
		const ac = new (doc.defaultView?.AbortController ?? AbortController)();
		this.docListeners.set(doc, ac);
		doc.addEventListener('click', (event: Event) => {
			const me = event as MouseEvent;
			if (typeof me.button === 'number' && me.button !== 0) return;
			const target = event.target as Element | null;
			const path = (event as { composedPath?: () => EventTarget[] }).composedPath?.();
			const hitIcon = path?.some((n) => (n as Element)?.matches?.(WORD_CITE_ICON)) ?? Boolean(target?.closest?.(WORD_CITE_ICON));
			if (hitIcon) {
				for (const st of this.states.values()) {
					if (st.root.ownerDocument !== doc) continue;
					const collapsible = st.root.closest?.('collapsible-section') as (Element & { open?: boolean }) | null;
					if (collapsible && !collapsible.open) collapsible.open = true;
					this.renderBodyState(st);
				}
			}
		}, { capture: true, signal: ac.signal });
	}
	private onDestroy(doc: Document | null, body: HTMLElement): void {
		this.buttonListeners.get(body)?.abort();
		this.buttonListeners.delete(body);
		if (this.states.get(body) === this.receiptOwner) this.receiptOwner = undefined;
		this.states.delete(body);
		body.textContent = '';
		if (doc && ![...this.states.keys()].some((b) => b.ownerDocument === doc)) {
			this.docListeners.get(doc)?.abort();
			this.docListeners.delete(doc);
		}
	}
	private renderAllBodies(): void { for (const st of this.states.values()) this.renderBodyState(st); }
	private updateState(body: HTMLElement, item: any, setEnabled?: (v: boolean) => void, setSectionSummary?: (s: string) => void): void {
		const st = this.states.get(body);
		if (!st) return;
		if (setSectionSummary) st.setSectionSummary = setSectionSummary;
		st.activeItem = item ?? null;
		const items = resolveWordCiteTargetItems(body.ownerDocument?.defaultView || null, item);
		const enabled = this.isSectionEnabled() && (items.length > 0 || Boolean(this.snapshot?.activeSessionID) || Boolean(this.snapshot?.orphans?.length));
		setEnabled?.(enabled);
		st.lastItemIDs = this.isSectionEnabled() ? items.map((it) => Number(it.id)) : [];
		this.renderBodyState(st, items);
	}
	private renderBodyState(st: WordCiteBodyState, resolvedItems?: any[]): void {
		const items = resolvedItems ?? resolveWordCiteTargetItems(st.root.ownerDocument?.defaultView || null, st.activeItem);
		const zh = isChineseLocale(st.root.ownerDocument);
		const { vm, matchedGroup, summary } = assembleWordCiteViewModel({
			zh, snap: this.snapshot, items, itemIDs: st.lastItemIDs, groups: this.groups,
			getPref: (k) => this.kernel.prefs.get(k), sectionEnabled: this.isSectionEnabled(), pending: Boolean(this.pendingRequest),
			orphanState: this.orphanState, reminderState: this.reminderState,
			onReviewUpdate: () => this.renderAllBodies(),
			ignoreRevision: this.services.reminders.revision, isReminderIgnored: (it) => this.services.reminders.isIgnored(it),
			retire: (prefix, keys, keep) => this.services.reminders.retire(prefix, keys, keep),
			receipt: st === this.receiptOwner ? this.receipt : { text: '', tone: 'none' },
		});
		this.versions.sync(st.overviewBtn, this.snapshot, Boolean(this.pendingRequest));
		const single = items.length === 1 && st.lastItemIDs.length === 1 && Number(items[0].id) === st.lastItemIDs[0];
		st.keywords.render(single && this.isSectionEnabled() && this.kernel.prefs.get('inspector.wordCite.showKeywords') ? items[0] : undefined,
			String(this.kernel.prefs.get('wordCite.citationTags.text') || '/Citations'), zh);
		setPanelProperty(st.overviewBtn, 'hidden', !(this.isSectionEnabled() && this.snapshot?.activeSessionID && this.kernel.prefs.get('inspector.wordCite.showOverview')));
		setPanelText(st.overviewBtn, zh ? '引文概览' : 'Overview');
		setPanelProperty(st.overviewBtn, 'title', zh ? '在新标签页中查看引文的期刊与年份分布' : 'Explore cited journals and years in a new tab');
		st.lastGroup = matchedGroup;
		st.lastUncitedGroupIDs = vm.uncitedGroupItemIDs;
		st.setSectionSummary?.(summary);
		const host = this.actionHost;
		const orphanCb: OrphanDomCallbacks = {
			onToggleAccordion: () => { this.orphanState.accordionOpen = !this.orphanState.accordionOpen; this.renderAllBodies(); },
			onToggleItem: (key) => { this.orphanState.toggleKey(key); this.renderAllBodies(); },
			onToggleExpand: () => { this.orphanState.expanded = !this.orphanState.expanded; this.renderAllBodies(); },
			onLookupOrphan: (query) => openWordCiteLookup(this.kernel, query, st.root.ownerDocument?.defaultView ?? undefined),
			onReceiptAction: (act) => handleWordCiteReceiptAction(host, act, st),
			onDismissReceipt: () => { this.receipt = { text: '', tone: 'none' }; this.renderAllBodies(); },
		};
		renderWordCitePanel(st, vm, orphanCb, {
			onLocateItem: (id) => handleWordCiteLocateReminder(host, id, st, zh),
			onOpenItem: (id) => openWordCiteItemInWorkspace(this.kernel, id, st.root.ownerDocument?.defaultView ?? undefined),
			onIgnoreItem: (rec) => handleWordCiteIgnoreReminder(host, rec, st, zh),
			onRestoreItem: (rec) => { for (const key of rec.ignoreKeys) this.services.reminders.setIgnored(key === rec.cacheKey ? rec.item || key : key, false); this.renderAllBodies(); },
		});
	}
}
