import { writeVerifiedBackup } from './safe-io.ts';
import { NativeWordWindows } from './native-word-windows.ts';
import { tLocale } from '../kernel/locale.ts';
import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import { CitationHistoryStore } from './citation-history-store.ts';
import { UnifiedClipboardService } from './clipboard-service.ts';
import { CslFormattingEngine } from './csl-engine.ts';
import { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import { invalidateResolvedItemCache } from './item-resolution.ts';
import { ItemRatingsDiskCache, setActiveRatingsCache } from './item-ratings-cache.ts';
import { MetadataRemindersDiskCache } from './metadata-reminders-cache.ts';
import { ItemPanePositionCoordinator } from './pane-positioner.ts';
import { ItemPaneRegistryService } from './item-pane-registry.ts';
import { ResearchStore } from './research-data-store.ts';
import { resetSharedAnnotationLinkIndex } from './annotations/annotation-link-index.ts';
import { BriefNoteUndoBuffer, getSharedBriefNoteUndoBuffer } from './brief-note-migration.ts';
import { clearPdfCoverCache, configurePdfCoverCacheDirectory, disposePdfCoverService } from './pdf-cover-service.ts';
import type { VisualNotesDataSource } from './shared-reading-notes.ts';
import { Win32BridgeService } from './win32-bridge.ts';

export class ServiceContainer {
	public readonly writeVerifiedBackup = writeVerifiedBackup;
	public readonly csl: CslFormattingEngine;
	public readonly clipboard: UnifiedClipboardService;
	public readonly history: CitationHistoryStore;
	public readonly ratings: ItemRatingsDiskCache;
	public readonly reminders: MetadataRemindersDiskCache;
	public readonly figureBookmarks: FigureBookmarksStore;
	public readonly research: ResearchStore;
	public readonly itemPanes: ItemPaneRegistryService;
	public readonly panePositions: ItemPanePositionCoordinator;
	public readonly win32: Win32BridgeService;
	public readonly briefNoteUndo: BriefNoteUndoBuffer;

	private readonly kernel: PluginKernel;
	private cacheRootApplied = false;
	private disposed = false;
	private initialization?: Promise<void>;
	private fallbackDataSource?: VisualNotesDataSource;

	constructor(kernel: PluginKernel) {
		this.kernel = kernel;
		this.csl = new CslFormattingEngine(kernel.prefs);
		this.clipboard = new UnifiedClipboardService(this.csl, kernel.bus);
		this.history = new CitationHistoryStore();
		this.ratings = new ItemRatingsDiskCache();
		setActiveRatingsCache(this.ratings);
		this.reminders = new MetadataRemindersDiskCache();
		const initialCacheDir = kernel.prefs.get('inspector.lookup.cacheDirectory');
		this.figureBookmarks = new FigureBookmarksStore(initialCacheDir);
		this.research = new ResearchStore(initialCacheDir);
		this.itemPanes = new ItemPaneRegistryService();
		this.panePositions = new ItemPanePositionCoordinator();
		this.win32 = new NativeWordWindows();
		this.briefNoteUndo = getSharedBriefNoteUndoBuffer();
	}

	setFallbackReadingDataSource(source?: VisualNotesDataSource): void {
		this.fallbackDataSource = source;
	}

	getFallbackReadingDataSource(): VisualNotesDataSource | undefined {
		return this.fallbackDataSource;
	}

	init(): Promise<void> {
		if (this.disposed || this.kernel.isDisposed) return Promise.resolve();
		return this.initialization ??= this.initialize();
	}

	private async initialize(): Promise<void> {
		this.syncHistoryConfig();
		await Promise.all([
			this.history.init(),
			this.ratings.init(),
			this.reminders.init(),
			this.figureBookmarks.ensureLoaded(),
			this.research.ensureLoaded(),
		]);
		if (this.disposed || this.kernel.isDisposed) return;

		this.kernel.disposables.add(
			this.kernel.notifier.subscribe(['item'], (ev) => {
				const ids = ev.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
				if (ids.length) {
					this.csl.invalidateItems(ids);
					invalidateResolvedItemCache(ids);
				}
			}),
		);

		this.kernel.disposables.add(
			this.kernel.prefs.observeKeys(
				['inspector.lookup.cacheDirectory', 'inspector.lookup.cacheMaxEntries', 'inspector.lookup.cacheTtlDays'],
				() => this.syncHistoryConfig(),
			),
		);

		this.kernel.disposables.add(
			this.kernel.bus.on('inspector:clear-cache', ({ target }) => {
				if (target === 'memory' || target === 'all') this.csl.clearCache();
				if (target === 'disk' || target === 'all') this.history.clear();
			}),
		);
	}

	async confirmClearCitationHistory(win?: Window | null): Promise<'cancelled' | 'cleared' | 'failed'> {
		if (!win?.confirm?.(tLocale('清空所有已复制的引文历史和反查缓存？', 'Clear all copied citation history and lookup caches?', win.document))) return 'cancelled';
		this.kernel.bus.emit('inspector:clear-cache', { target: 'memory' });
		return await this.history.clear() ? 'cleared' : 'failed';
	}

	syncHistoryConfig(): void {
		const customDir = this.kernel.prefs.get('inspector.lookup.cacheDirectory');
		this.history.configure({
			customDir,
			maxEntries: this.kernel.prefs.get('inspector.lookup.cacheMaxEntries'),
			ttlDays: this.kernel.prefs.get('inspector.lookup.cacheTtlDays'),
		});
		// The cache root is resolved once per startup (the settings text says "takes effect after restart").
		if (!this.cacheRootApplied) {
			this.cacheRootApplied = true;
			this.ratings.configure(customDir);
			this.reminders.configure(customDir);
			this.figureBookmarks.configure(customDir);
			this.research.configure(customDir);
			configurePdfCoverCacheDirectory(customDir);
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		const actions = [
			() => this.panePositions.dispose(), () => this.itemPanes.unregisterAll(),
			() => this.history.dispose(), () => this.ratings.dispose(), () => this.reminders.dispose(),
			() => this.csl.clearCache(), () => this.win32.dispose(), disposePdfCoverService,
			resetSharedAnnotationLinkIndex, () => this.briefNoteUndo.clear(),
		];
		for (const release of actions) {
			try { release(); } catch (err) { this.kernel.logger.error('services:dispose', err); }
		}
		this.fallbackDataSource = undefined;
	}

	async finishPendingWrites() {
		const results = await Promise.allSettled([
			this.history.whenIdle(), this.research.whenIdle(), this.figureBookmarks.whenIdle(),
		]);
		for (const result of results) {
			if (result.status === 'rejected') this.kernel.logger.error('services:flush', result.reason);
		}
	}

	clearPdfCoverCache(): Promise<boolean> {
		return clearPdfCoverCache();
	}
}
