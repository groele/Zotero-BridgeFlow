import { openLibraryItem } from '../../services/open-library-item.ts';
import { loadStatusOwnership } from '../../services/status-ownership.ts';
import { closeHubPage } from './hub/hub-page.ts';
import { closeVisualColumnPopover } from './columns/column-popover-styles.ts';
import { closeStatusPickerPopover } from './columns/status-rating-popover.ts';
import { DisposableStack } from '../../kernel/disposable.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { DomainModule } from '../../kernel/types.ts';
import { syncNativeStatusTagDots } from '../../services/item-status-rating.ts';
import { reconcileRemarkFromExtra } from '../../services/item-remark-sync.ts';
import { invalidatePdfCover } from '../../services/pdf-cover-service.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import { bindCustomStatusColorPersistence, loadCustomStatusColors } from '../../services/status-tag-colors.ts';
import { buildVisualNotesCommands, collectCurrentMatrixItemIDs } from './visual-notes-commands.ts';
import { openAnnotationMatrixModal } from './hub/annotation-matrix-modal.ts';
import { clearFigureIndexCache } from './reader/figure-index-extract.ts';
import { ReaderAnnotationTools } from './reader/annotation-tools.ts';
import { ReaderMarginController } from './reader/margin-controller.ts';
import { openCollectionNotesHubModal } from './hub/collection-notes-hub.ts';
import { clearExtraRemarkCache, type VisualNotesDataSource } from './data-source.ts';
import { clearGalleryCardCache } from './gallery/gallery-board-helpers.ts';
import { GalleryBoardController } from './gallery/gallery-view.ts';
import { resolveAffectedVisualItemIDs } from './hub/hub-cache.ts';
import { InfoBriefNoteController } from './reader/info-brief-note.ts';
import { ReadingColumnsController, RemarkColumnController } from './columns/library-columns.ts';
import { StatusRatingColumnsController } from './columns/status-rating-columns.ts';
import { TitleHeatmapController } from './columns/title-heatmap.ts';
import { handleVisualNotesPrefChange, VISUAL_NOTES_WATCHED_PREFS } from './visual-notes-prefs.ts';

export class VisualNotesDomainModule implements DomainModule {
	public readonly id = 'visual-notes' as const;
	public readonly enabledPref = 'modules.visualNotes.enable' as const;

	public readonly infoBriefNote: InfoBriefNoteController;
	public readonly remarkColumn: RemarkColumnController;
	public readonly readingColumns: ReadingColumnsController;
	public readonly statusRatingColumns: StatusRatingColumnsController;
	public readonly galleryBoard: GalleryBoardController;
	public readonly titleHeatmap: TitleHeatmapController;
	public readonly annotationTools: ReaderAnnotationTools;
	public readonly marginController: ReaderMarginController;

	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;
	private readonly disposables = new DisposableStack();
	private readonly windows = new Set<Window>();
	private dataSource?: VisualNotesDataSource;
	private active = false;
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private readingRefreshTimer: ReturnType<typeof setTimeout> | null = null;
	private pendingReadingRefresh = false;
	private dirtyItemIDs: Set<number> | null = new Set();

	constructor(kernel: PluginKernel, services: ServiceContainer) {
		this.kernel = kernel;
		this.services = services;
		this.remarkColumn = new RemarkColumnController(kernel, undefined, (itemID, live) => {
			clearGalleryCardCache([itemID]);
			this.galleryBoard.refreshWindows();
			if (!live) this.infoBriefNote.refresh([itemID]);
		});
		this.readingColumns = new ReadingColumnsController(kernel, undefined, {
			onOpenItem: (itemID, win) => { void openLibraryItem(itemID, win, this.kernel.ports.get('workspace')); },
			onOpenMatrix: (win, title, itemIDs) => this.openMatrixModal(win, title, itemIDs),
			onOpenHub: (win) => this.openCollectionHub(win, 'annotations'),
		});
		this.statusRatingColumns = new StatusRatingColumnsController(kernel, (ids) => {
			clearGalleryCardCache(ids);
			this.galleryBoard.refreshWindows();
		});
		this.infoBriefNote = new InfoBriefNoteController(kernel, (ids, liveTyping) => {
			clearGalleryCardCache(ids);
			this.remarkColumn.refresh(ids);
			this.galleryBoard.refreshWindows();
			if (!liveTyping) this.infoBriefNote.refresh(ids);
		});
		this.titleHeatmap = new TitleHeatmapController(kernel, (item) => this.readingColumns.getReadProgressForItem(item));
		this.galleryBoard = new GalleryBoardController({
			kernel,
			clipboard: services?.clipboard,
			getReadProgress: (item) => this.readingColumns.getReadProgressForItem(item),
			onOpenHub: (win) => this.openCollectionHub(win),
			onMutated: (ids) => { clearGalleryCardCache(ids); this.statusRatingColumns.refreshColumns(ids); this.remarkColumn.refresh(); },
		});
		this.annotationTools = new ReaderAnnotationTools(kernel, services?.clipboard);
		this.marginController = new ReaderMarginController(kernel, services?.clipboard, services?.csl);
		this.setDataSource(undefined);
	}

	setDataSource(source?: VisualNotesDataSource): void {
		const effective = source ?? this.services?.getFallbackReadingDataSource?.();
		this.dataSource = effective;
		this.infoBriefNote.setDataSource(effective);
		this.remarkColumn.setDataSource(effective);
		this.readingColumns.setDataSource(effective);
		this.galleryBoard.setDataSource(effective);
		this.marginController.setDataSource(effective);
	}

	isActive(): boolean {
		return this.active;
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.disposables.reset();

		loadStatusOwnership(this.kernel.prefs.get('visualNotes.statusOwnership'), raw => this.kernel.prefs.set('visualNotes.statusOwnership', raw));
		loadCustomStatusColors(this.kernel.prefs.get('visualNotes.statusCustomColors'));
		bindCustomStatusColorPersistence((json) => {
			if (this.kernel.prefs.get('visualNotes.statusCustomColors') !== json) {
				this.kernel.prefs.set('visualNotes.statusCustomColors', json);
			}
		});

		this.syncFeatureStates();
		this.annotationTools.register();
		this.marginController.start();
		this.runStatusTagDotSync(Boolean(this.kernel.prefs.get('visualNotes.statusSyncZoteroTagColor')));

		this.disposables.add(
			this.kernel.prefs.observeKeys([...VISUAL_NOTES_WATCHED_PREFS], (key) => {
				if (!this.active) return;
				handleVisualNotesPrefChange(
					{
						kernel: this.kernel,
						windows: this.windows,
						readingColumns: this.readingColumns,
						statusRatingColumns: this.statusRatingColumns,
						galleryBoard: this.galleryBoard,
						annotationTools: this.annotationTools,
						marginController: this.marginController,
						syncFeatureStates: () => this.syncFeatureStates(),
						runStatusTagDotSync: (enable) => this.runStatusTagDotSync(enable),
					},
					key,
				);
			}),
		);

		this.disposables.add(this.kernel.ports.register('visual-notes', {
			openMatrix: (win, title, itemIDs) => this.kernel.bus.emit('visual-notes:open-matrix', { win, title, itemIDs }),
			openHub: (win, initialTab, initialScope) => this.openCollectionHub(win, initialTab, initialScope),
			toggleGallery: (win, mode) => this.toggleGalleryBoard(win, mode),
			refreshLibraryViews: (affectedIDs, readingOnly) => this.refreshLibraryViews(affectedIDs, readingOnly),
		}));

		this.disposables.add(this.kernel.commands.register({
			id: 'visual-notes-commands',
			owner: 'visual-notes',
			priority: 60,
			isEnabled: () => this.active && Boolean(this.kernel.prefs.get('fusion.spotlightCrossDomain')),
			build: (win, doc) => buildVisualNotesCommands(this.kernel, win, doc, {
				toggleGalleryBoard: (targetWin) => this.toggleGalleryBoard(targetWin),
				openCollectionHub: (targetWin) => this.openCollectionHub(targetWin),
				toggleFigureInspector: (tabID) => { this.annotationTools.figureInspector.toggleActiveReader(tabID); },
				toggleColorPalette: (tabID) => { this.annotationTools.colorPalette.toggleActiveReader(tabID); },
			}),
		}));

		this.disposables.add(this.kernel.bus.on('visual-notes:open-matrix', ({ win, title, itemIDs }) => { this.openMatrixModal(win, title, itemIDs); }));
		this.disposables.add(this.kernel.bus.on('citation:snapshot-updated', () => { if (this.active && this.galleryBoard.hasOpenGallery()) this.galleryBoard.refreshWindows(); }));

		this.disposables.add(
			this.kernel.notifier.subscribe(['item', 'tab'], ({ event, type, ids }) => {
				if (!this.active) return;
				if (type === 'tab') {
					if (event === 'select' && this.pendingReadingRefresh && this.hasVisibleLibraryView()) {
						this.pendingReadingRefresh = false;
						this.refreshLibraryViews(undefined, true);
					}
					return;
				}
				if (event === 'modify' || event === 'trash' || event === 'delete') {
					for (const raw of ids) { const n = Number(raw); if (n > 0) { invalidatePdfCover(n); clearFigureIndexCache(n); } }
				}
				if (event === 'modify' && this.dataSource && this.kernel.prefs.get('workspace.syncRemarkToExtra')) {
					const hostItems = (globalThis as { Zotero?: { Items?: { get?: (id: number) => unknown } } }).Zotero?.Items;
					for (const raw of ids) {
						const item = hostItems?.get?.(Number(raw)) as { id?: number; deleted?: boolean; isRegularItem?: () => boolean; getField?: (f: string) => unknown } | undefined;
						reconcileRemarkFromExtra(item, (id) => this.dataSource?.getRemark(id) || '', (id, val) => this.dataSource?.setRemark(id, val, true));
					}
				}
				if (event === 'modify' || event === 'add' || event === 'trash' || event === 'restore' || event === 'delete') {
					this.scheduleLibraryRefresh(50, event === 'delete' ? undefined : resolveAffectedVisualItemIDs(ids));
				}
			}),
		);

		for (const win of this.getMainWindows()) {
			this.onMainWindowLoad(win);
		}
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active || !win || this.windows.has(win)) return;
		this.windows.add(win);
		this.infoBriefNote.attachWindow(win);
		this.titleHeatmap.attachWindow(win);
		this.galleryBoard.attachWindow(win);
	}

	onMainWindowUnload(win: Window): void {
		closeHubPage(win);
		closeStatusPickerPopover(win?.document);
		closeVisualColumnPopover(win?.document);
		this.windows.delete(win);
		this.infoBriefNote.detachWindow(win);
		this.titleHeatmap.detachWindow(win);
		this.galleryBoard.detachWindow(win);
	}

	scheduleLibraryRefresh(delayMs = 50, affectedIDs?: ReadonlySet<number>): void {
		if (!this.active) return;
		if (!affectedIDs) this.dirtyItemIDs = null;
		else if (this.dirtyItemIDs !== null) for (const id of affectedIDs) this.dirtyItemIDs.add(id);
		if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = null;
			const scoped = this.dirtyItemIDs ?? undefined;
			this.dirtyItemIDs = new Set();
			if (this.active) this.refreshLibraryViews(scoped);
		}, delayMs);
	}
	private hasVisibleLibraryView(): boolean {
		if (!this.windows.size || this.galleryBoard.hasOpenGallery()) return true;
		for (const w of this.windows) {
			const sel = (w as any)?.Zotero_Tabs?.selectedID;
			if (!sel || sel === 'zotero-pane') return true;
		}
		return false;
	}

	private flushReadingRefresh(): void {
		if (this.readingColumns.isReadTimeActive()) {
			try { (globalThis as any).Zotero?.ItemTreeManager?.refreshColumns?.(); } catch { /* ignore */ }
		}
		this.titleHeatmap.refreshWindows();
		this.galleryBoard.refreshWindows(true);
	}

	refreshLibraryViews(affectedIDs?: Iterable<number>, readingOnly = false): void {
		if (!this.active) return;
		if (readingOnly) {
			this.readingColumns.bumpReadingRevision();
			if (!this.hasVisibleLibraryView()) { this.pendingReadingRefresh = true; return; }
			if (this.readingRefreshTimer !== null) return;
			this.readingRefreshTimer = setTimeout(() => {
				this.readingRefreshTimer = null;
				if (this.active) this.flushReadingRefresh();
			}, 60);
			return;
		}
		if (this.hasVisibleLibraryView()) this.pendingReadingRefresh = false;
		if (this.readingRefreshTimer !== null) { clearTimeout(this.readingRefreshTimer); this.readingRefreshTimer = null; }
		if (this.refreshTimer !== null) { clearTimeout(this.refreshTimer); this.refreshTimer = null; }
		this.readingColumns.clearCache(affectedIDs);
		this.statusRatingColumns.clearCache(affectedIDs);
		clearGalleryCardCache(affectedIDs);
		clearExtraRemarkCache(affectedIDs);
		this.remarkColumn.refresh(affectedIDs);
		this.infoBriefNote.refresh(affectedIDs);
		this.titleHeatmap.refreshWindows();
		this.galleryBoard.refreshWindows();
	}

	private toggleGalleryBoard(win: Window, mode?: 'gallery' | 'board'): void {
		if (!this.active || !this.kernel.prefs.get('visualNotes.gallery.enable')) return;
		this.galleryBoard.toggleWindowGallery(win, mode);
		if (this.pendingReadingRefresh && this.hasVisibleLibraryView()) {
			this.pendingReadingRefresh = false;
			this.refreshLibraryViews(undefined, true);
		}
	}

	openCollectionHub(win: Window, initialTab?: 'annotations' | 'notes', initialScope?: 'collection' | 'selected' | 'tabs' | 'word' | 'group'): void {
		if (!this.active || !win || !this.kernel.prefs.get('visualNotes.collectionHub.enable')) return;
		const getWordBadges = () => this.kernel.ports.get('word-cite')?.getSnapshot()?.byItemID ?? null;
		const getScopeContext = () => {
			const snap = this.kernel.ports.get('word-cite')?.getSnapshot();
			const groups = this.kernel.ports.get('workspace')?.getGroupSummaries() || [];
			const selTabId = String((win as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID || '');
			const reader = selTabId ? (globalThis as { Zotero?: { Reader?: { getByTabID?: (id: string) => { itemID?: number } | null } } }).Zotero?.Reader?.getByTabID?.(selTabId) : null;
			const attId = Number(reader?.itemID || 0);
			const att = attId > 0 ? (globalThis as { Zotero?: { Items?: { get?: (id: number) => { parentItemID?: number } | null } } }).Zotero?.Items?.get?.(attId) : null;
			const activeItemId = Number(att?.parentItemID || attId || 0);
			const activeGroup = (activeItemId > 0 ? groups.find((g) => g.itemIDs.includes(activeItemId)) : null) ?? groups[0] ?? null;
			return { wordCitedIDs: snap?.citedItemIDs, wordDocName: snap?.activeDocumentName, activeGroup };
		};
		openCollectionNotesHubModal({
			win, openItem: id => openLibraryItem(id, win, this.kernel.ports.get('workspace')), prefs: this.kernel.prefs, bus: this.kernel.bus,
			clipboard: this.services.clipboard, csl: this.services.csl, dataSource: this.dataSource, initialTab, initialScope,
			getScopeContext, getWordBadges,
			onCiteWord: this.kernel.prefs.get('modules.wordCite.enable') ? (id) => {
				const wp = this.kernel.ports.get('word-cite');
				if (wp) void wp.insertItems([id], win);
				else this.kernel.bus.emit('word:insert-items-request', { itemIDs: [id], win });
			} : undefined,
			onRemarkMutated: () => { this.remarkColumn.refresh(); this.infoBriefNote.refresh(); this.galleryBoard.refreshWindows(); },
		});
	}

	openMatrixModal(win: Window, title: string, itemIDs: readonly number[]): void {
		if (!this.active || !this.kernel.prefs.get('workspace.enableAnnotationMatrix')) return;
		const wordBadges = this.kernel.ports.get('word-cite')?.getSnapshot()?.byItemID ?? null;
		openAnnotationMatrixModal({
			win, title, itemIDs, openItem: id => openLibraryItem(id, win, this.kernel.ports.get('workspace')),
			prefs: this.kernel.prefs, bus: this.kernel.bus, clipboard: this.services.clipboard, csl: this.services.csl, wordBadges,
		});
	}

	openCurrentMatrix(win: Window): void {
		if (!this.active || !win) return;
		const { ids, hasSelection } = collectCurrentMatrixItemIDs(win);
		this.openMatrixModal(win, hasSelection ? tLocale('已选与已开文献', 'Selected & Open Papers', win.document) : tLocale('已开文献', 'Open Papers', win.document), ids);
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		this.pendingReadingRefresh = false;
		bindCustomStatusColorPersistence(null);
		if (this.readingRefreshTimer !== null) { clearTimeout(this.readingRefreshTimer); this.readingRefreshTimer = null; }
		if (this.refreshTimer !== null) { clearTimeout(this.refreshTimer); this.refreshTimer = null; }
		this.infoBriefNote.unregister();
		this.remarkColumn.unregister();
		this.readingColumns.unregisterAll();
		this.statusRatingColumns.unregisterAll();
		this.galleryBoard.disposeAll();
		this.titleHeatmap.disposeAll();
		this.annotationTools.unregister(); clearFigureIndexCache();
		this.marginController.stop();
		for (const win of this.windows) closeHubPage(win);
		this.windows.clear();
		this.disposables.disposeAll();
	}

	private runStatusTagDotSync(enable: boolean): void {
		const excluded = String(this.kernel.prefs.get('wordCite.citationTags.text') || '/Citations');
		void syncNativeStatusTagDots(enable, excluded).then((changed) => {
			if (this.active && changed > 0) this.refreshLibraryViews();
		}).catch(() => {});
	}

	private syncFeatureStates(): void {
		if (this.kernel.prefs.get('visualNotes.infoBriefNote.enable')) this.infoBriefNote.register(); else this.infoBriefNote.unregister();
		if (this.kernel.prefs.get('workspace.remarkColumn.enable')) this.remarkColumn.register(); else this.remarkColumn.unregister();
		this.readingColumns.syncColumns();
		this.statusRatingColumns.syncColumns();
		this.titleHeatmap.sync(this.windows);
		this.galleryBoard.sync(this.windows);
	}

	private getMainWindows(): Window[] {
		const wins = (globalThis as any).Zotero?.getMainWindows?.(); return Array.isArray(wins) ? wins : [];
	}
}
