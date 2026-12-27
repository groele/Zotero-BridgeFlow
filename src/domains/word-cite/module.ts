import { WordCiteSectionController } from './word-panel/word-cite-section.ts';
import { DisposableStack } from '../../kernel/disposable.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { CitationSnapshotPayload, DomainModule } from '../../kernel/types.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import type { Win32BridgeService } from '../../services/win32-bridge.ts';
import { WordCitationCollectionManager } from './governance/citation-collections.ts';
import { CitationColumnController } from './governance/citation-column.ts';
import { DragCiteController } from './ipc/drag-cite-controller.ts';
import { clearRelinkedItemUris } from './orphan/orphan-identity.ts';
import { WordSessionTracker } from './ipc/session-tracker.ts';
import { CitationTagGovernance } from './governance/tag-governance.ts';
import {
	buildWordCitationSnapshot,
	createWordCitePort,
	registerWordCiteBusHandlers,
	type WordCiteBusHost,
} from './word-cite-bus.ts';
import { resolveActiveSelectionForWord } from './ipc/word-inserter.ts';
import { WordIntegrationPoller } from './ipc/word-poller.ts';

export class WordCiteDomainModule implements DomainModule {
	public readonly id = 'word-cite' as const;
	public readonly enabledPref = 'modules.wordCite.enable';
	public readonly tracker: WordSessionTracker;
	public readonly tagGovernance: CitationTagGovernance;
	public readonly dragCite: DragCiteController;
	public readonly collections: WordCitationCollectionManager;

	private readonly wordCiteSection: WordCiteSectionController;
	private readonly column: CitationColumnController;
	private readonly poller: WordIntegrationPoller;
	private readonly win32: Win32BridgeService;
	private readonly disposables = new DisposableStack();
	private readonly notifiedOrphanSigs = new Map<string, string>();
	private tagDebounceTimer: number | null = null;
	private collectionDebounceTimer: number | null = null;
	private recoveringOrphans = false;
	private active = false;
	private generation = 0;

	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;

	constructor(kernel: PluginKernel, services: ServiceContainer) {
		this.kernel = kernel;
		this.wordCiteSection = new WordCiteSectionController(kernel, services);
		this.services = services;
		this.win32 = services.win32;
		this.tracker = new WordSessionTracker(kernel.bus, services.win32);
		this.tagGovernance = new CitationTagGovernance(kernel.prefs);
		this.collections = new WordCitationCollectionManager(kernel);
		this.poller = new WordIntegrationPoller(kernel, this.tracker, services.win32);
		this.dragCite = new DragCiteController(kernel, services.win32, (session) => {
			void this.poller.notifyCommittedSession(session).catch((err) => this.kernel.logger.error('word-cite:poll', err));
		});
		this.column = new CitationColumnController(kernel, this.tracker, this.collections);
	}

	isActive(): boolean { return this.active; }

	getSnapshot(): CitationSnapshotPayload | null {
		return this.active ? buildWordCitationSnapshot(this.tracker) : null;
	}

	async citeCurrentSelection(win?: Window): Promise<void> {
		const items = resolveActiveSelectionForWord(win);
		if (items.length) await this.dragCite.insertItems(items, undefined, win);
	}

	async resyncNow(): Promise<boolean> {
		if (!this.active) return false;
		return this.poller.notifyCommittedSession();
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		const generation = ++this.generation;
		this.disposables.reset();
		this.notifiedOrphanSigs.clear();
		void this.collections.purgeStaleCollections();
		if (this.kernel.prefs.get('wordCite.column.enable')) this.column.register();
		this.poller.start();
		this.disposables.add(this.kernel.prefs.observeKeys(['wordCite.dragCite.enable'], () => {
			this.dragCite.cancelDrags();
		}));
		this.disposables.add(this.kernel.prefs.observeKeys(['wordCite.column.showChildren','wordCite.column.scope'], () => {
			if (!this.kernel.prefs.get('wordCite.column.scope')) this.column.setScope('');
			this.poller.scheduleItemsViewRefresh();
		}));

		this.disposables.add(
			this.kernel.prefs.observeKeys(['wordCite.column.enable'], () => {
				if (!this.active) return;
				if (this.kernel.prefs.get('wordCite.column.enable')) this.column.register();
				else this.column.unregister();
			}),
		);

		this.disposables.add(
			this.kernel.bus.on('citation:snapshot-updated', (snap) => {
				this.scheduleTagSync();
				this.scheduleCollectionSync();
				this.notifyOrphansIfNeeded(snap);
			}),
		);

		this.disposables.add(
			this.kernel.prefs.observeKeys(['wordCite.citationTags.enable', 'wordCite.citationTags.text'], () => this.scheduleTagSync()),
		);

		this.disposables.add(
			this.kernel.prefs.observeKeys(['wordCite.collections.enable'], () => this.scheduleCollectionSync()),
		);

		const busHost: WordCiteBusHost = {
			kernel: this.kernel,
			tracker: this.tracker,
			collections: this.collections,
			poller: this.poller,
			dragCite: this.dragCite,
			win32: this.win32,
			isActive: () => this.active && generation === this.generation,
			isRecovering: () => this.recoveringOrphans,
			setRecovering: (v) => { this.recoveringOrphans = v; },
			resyncNow: () => this.resyncNow(),
		};
		registerWordCiteBusHandlers(busHost, this.disposables);
		this.disposables.add(
			this.kernel.ports.register('word-cite', createWordCitePort(busHost, (win) => this.citeCurrentSelection(win))),
		);
		// Keep legacy inspector.wordCite preference keys, with a single Word lifecycle.
		const syncPanel = () => {
			if (this.active && this.kernel.prefs.get('inspector.wordCite.enable')) this.wordCiteSection.register();
			else this.wordCiteSection.unregister();
			this.services.panePositions.queueAll();
		};
		this.disposables.add(this.kernel.prefs.observeKeys(['inspector.wordCite.enable'], syncPanel));
		this.disposables.add(this.kernel.prefs.observeKeys(['inspector.wordCite.position'], () => this.services.panePositions.queueAll()));
		syncPanel();
		this.disposables.add(
			this.kernel.prefs.observeKeys(
				[
					'inspector.wordCite.showDocSwitcher',
					'inspector.wordCite.showSummaryCounts',
					'inspector.wordCite.showOverview',
					'wordCite.versionComparison.enable',
					'wordCite.versionComparison.requiredPapers',
					'modules.workspace.enable', 'workspace.research.enable', 'workspace.research.manuscripts',
					'inspector.wordCite.showKeywords',
					'inspector.wordCite.showGroupSynergy',
					'inspector.wordCite.showCollectionLink',
					'inspector.wordCite.showOrphanRecovery',
					'inspector.wordCite.orphanAutoExpand',
					'inspector.wordCite.showMetadataReminders',
					'inspector.wordCite.reminderScope',
					'inspector.wordCite.ignoreByIssue',
					'inspector.wordCite.reminderAutoExpand',
					'inspector.wordCite.reminderCheckCreatorsYear',
					'inspector.wordCite.reminderCheckVenue',
					'inspector.wordCite.reminderCheckPagination',
					'inspector.wordCite.reminderShowSuggested',
					'inspector.wordCite.reminderStrictOnlineFirst',
					'wordCite.collections.enable',
					'wordCite.citationTags.text',
				],
				() => this.wordCiteSection.refreshAll(),
			),
		);

		this.disposables.add(
			this.kernel.commands.register({
				id: 'word-cite-commands',
				owner: 'word-cite',
				priority: 70,
				isEnabled: () => this.active && Boolean(this.kernel.prefs.get('fusion.spotlightCrossDomain')),
				build: (win, doc) => [{
					id: 'cmd:word-column-scope',
					title: tLocale('> 切换 Word 引用列范围', '> Change Word column scope', doc),
					subtitle: tLocale('当前、指定或全部文档（仅本次会话）','Current, pinned or all documents for this session',doc),
					keywords: 'word scope 文档 范围',
					action: () => {
						const sessions = this.tracker.getAllSessions();
						const choice = win.prompt([tLocale('0 当前或所选文档 · * 所有文档','0 Current or selected · * All',doc),
							...sessions.map((s,i) => (i+1)+' '+s.displayName)].join('\n'),'0');
						if (choice === null) return;
						const id = choice === '0' ? '' : choice === '*' ? '*' : sessions[Number(choice)-1]?.sessionID;
						if (id === undefined) return;
						this.column.setScope(id);
						this.poller.scheduleItemsViewRefresh();
					},
				},{
					id: 'cmd:cite-selected-word',
					title: tLocale('> 插入当前文献到 Word 光标处', '> Insert Selected Citation at Word Cursor', doc),
					subtitle: tLocale('在当前 Word 光标处生成原生 Zotero 可编辑引文域', 'Insert a native editable Zotero citation field at the Word cursor', doc),
					badge: 'Word',
					keywords: 'word cite insert 插入 引文',
					action: async () => { await this.citeCurrentSelection(win); },
				}].filter(cmd => cmd.id !== 'cmd:word-column-scope' || (this.kernel.prefs.get('wordCite.column.enable') && this.kernel.prefs.get('wordCite.column.scope'))),
			}),
		);
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active) return;
		this.dragCite.attachWindow(win);
		this.collections.attachWindow(win);
	}

	onMainWindowUnload(win: Window): void {
		this.dragCite.detachWindow(win);
		this.collections.detachWindow(win);
	}

	refreshPanel(): void {
		if (this.active) this.wordCiteSection.refreshAll();
	}

	async finishPendingWrites(): Promise<void> {
		await Promise.all([this.collections.whenIdle(), this.tagGovernance.whenIdle()]);
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		this.wordCiteSection.unregister();
		if (this.tagDebounceTimer !== null) {
			clearTimeout(this.tagDebounceTimer);
			this.tagDebounceTimer = null;
		}
		if (this.collectionDebounceTimer !== null) {
			clearTimeout(this.collectionDebounceTimer);
			this.collectionDebounceTimer = null;
		}
		this.notifiedOrphanSigs.clear();
		clearRelinkedItemUris();
		this.disposables.disposeAll();
		this.poller.stop();
		this.column.unregister();
		this.dragCite.disposeAll();
		void this.collections.clearAll();
		if (!this.kernel.prefs.get('modules.wordCite.enable')) {
			void this.tagGovernance.stripAllManagedTags().catch(error => this.kernel.logger.error('word-cite:tag-cleanup', error));
		}
		this.tracker.clear();
	}

	private scheduleCollectionSync(): void {
		if (!this.active) return;
		if (this.collectionDebounceTimer !== null) clearTimeout(this.collectionDebounceTimer);
		this.collectionDebounceTimer = setTimeout(() => {
			this.collectionDebounceTimer = null;
			if (!this.active) return;
			void this.collections.sync(this.tracker.getAllSessions());
		}, 80) as unknown as number;
	}

	private scheduleTagSync(): void {
		if (this.tagDebounceTimer !== null) clearTimeout(this.tagDebounceTimer);
		const delay = this.kernel.prefs.get('wordCite.citationTagDebounceMs');
		this.tagDebounceTimer = setTimeout(() => {
			this.tagDebounceTimer = null;
			if (!this.active) return;
			void this.tagGovernance.syncCitedItems(this.tracker.getUnionCitedItemIDs())
				.catch(error => this.kernel.logger.error('word-cite:tag-sync', error));
		}, Math.max(0, delay));
	}

	private notifyOrphansIfNeeded(snap: CitationSnapshotPayload): void {
		if (!this.active || this.recoveringOrphans || !this.kernel.prefs.get('wordCite.orphans.toastEnable')) return;
		const sessions = snap.sessions || [];
		const openIDs = new Set(sessions.map((s) => s.sessionID));
		for (const sid of this.notifiedOrphanSigs.keys()) {
			if (!openIDs.has(sid)) this.notifiedOrphanSigs.delete(sid);
		}
		for (const ses of sessions) {
			const orphans = ses.orphans || [];
			if (!orphans.length) {
				this.notifiedOrphanSigs.delete(ses.sessionID);
				continue;
			}
			const sig = orphans.map((o) => `${o.key}:${o.kind}`).sort().join('|');
			if (this.notifiedOrphanSigs.get(ses.sessionID) === sig) continue;
			this.notifiedOrphanSigs.set(ses.sessionID, sig);
			try {
				const PW = (globalThis as any).Zotero?.ProgressWindow;
				if (typeof PW !== 'function') continue;
				const ordText = orphans.slice(0, 4).map((o) => `[${o.ordinal}]`).join(' ') + (orphans.length > 4 ? '…' : '');
				const pw = new PW();
				pw.changeHeadline(tLocale('Zotero BridgeFlow · 缺失引文提示', 'Zotero BridgeFlow · Missing Citations'));
				pw.addDescription(tLocale(
					`「${ses.documentName}」检测到 ${orphans.length} 篇缺失/回收站引文（${ordText}），可在右侧「Word 引用」面板或按 Ctrl+P（输入 >）一键找回并重连。`,
					`"${ses.documentName}" has ${orphans.length} broken citation(s) (${ordText}). Recover via Word Cite panel or Ctrl+P (>).`,
				));
				pw.show();
				pw.startCloseTimer(5500);
			} catch { /* headless safe */ }
		}
	}
}
