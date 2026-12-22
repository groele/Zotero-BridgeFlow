import { DisposableStack } from '../../kernel/disposable.ts';
import type {
	FigureBookmarkInput,
	FigureBookmarkQuery,
	FigureBookmarkToggleResult,
	FigureLibrarySeed,
} from '../../kernel/domain-ports.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { Disposable, DomainModule } from '../../kernel/types.ts';
import {
	FigureBookmarksStore,
	resolveQuerySourceKey,
} from '../../services/figure-bookmarks-store.ts';
import type {
	FigureLibraryToolbarLike,
	FigureLibraryViewAdapter,
} from '../../services/figure-library-host.ts';
import { itemRef, ResearchStore } from '../../services/research-data-store.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import {
	countFallbackVisualFigures,
	getHostFigureItem,
	resolveFigureBookmarkTarget,
} from './bookmark-resolver.ts';
import {
	closeAllFigureAssetBackupModals,
	closeFigureAssetBackupModal,
	openFigureAssetBackupModal,
} from './backup-modal.ts';
import {
	isAssetBackupPrefEnabled,
	observeAssetBackupPref,
} from './backup-pref.ts';
import {
	closeAllFigureHealthModals,
	closeFigureHealthModal,
	openFigureHealthModal,
	type OpenFigureHealthModalOptions,
} from './health-modal.ts';
import {
	isHealthCheckPrefEnabled,
	observeHealthCheckPref,
} from './health-pref.ts';

export class ImagesDomainModule implements DomainModule {
	public readonly id = 'images' as const;
	public readonly enabledPref = 'modules.images.enable' as const;
	public readonly figureBookmarks: FigureBookmarksStore;
	public readonly research: ResearchStore;

	private readonly kernel: PluginKernel;
	private readonly viewAdapter: FigureLibraryViewAdapter | null;
	private readonly disposables = new DisposableStack();
	private readonly windows = new Set<Window>();
	private toolbarBtn: FigureLibraryToolbarLike | null = null;
	private active = false;

	constructor(
		kernel: PluginKernel,
		services?: Pick<ServiceContainer, 'figureBookmarks' | 'research'> | null,
		viewAdapter?: FigureLibraryViewAdapter | null,
	) {
		this.kernel = kernel;
		const cacheDir = kernel.prefs.get('inspector.lookup.cacheDirectory');
		this.figureBookmarks = services?.figureBookmarks ?? new FigureBookmarksStore(cacheDir);
		this.research = services?.research ?? new ResearchStore(cacheDir);
		this.viewAdapter = viewAdapter ?? null;
	}

	isActive(): boolean {
		return this.active;
	}

	isFiguresEnabled(): boolean {
		return this.active && Boolean(
			this.kernel.prefs.get('modules.images.enable')
			&& this.kernel.prefs.get('workspace.research.figures'),
		);
	}

	isToolbarButtonVisible(): boolean {
		return this.isFiguresEnabled() && Boolean(this.kernel.prefs.get('workspace.research.figuresToolbarButton'));
	}

	isAssetBackupEnabled(): boolean {
		return this.isFiguresEnabled() && isAssetBackupPrefEnabled(this.kernel);
	}

	isHealthCheckEnabled(): boolean {
		return this.isFiguresEnabled() && isHealthCheckPrefEnabled(this.kernel);
	}

	async start(): Promise<void> {
		if (this.active) return;
		this.active = true;
		this.disposables.reset();
		await Promise.all([
			this.figureBookmarks.ensureLoaded(),
			this.research.ensureLoaded(),
		]);
		if (!this.active || this.kernel.isDisposed || !this.kernel.prefs.get(this.enabledPref)) {
			this.active = false;
			return;
		}

		this.toolbarBtn = this.viewAdapter?.createToolbarController({
			isVisible: () => this.isToolbarButtonVisible(),
			onOpen: (win) => { this.openFigureLibrary(win); },
		}) ?? null;

		this.disposables.add(this.kernel.ports.register('images', {
			openFigureLibrary: (win, seed) => this.openFigureLibrary(win, seed),
			openAssetBackup: (win) => this.openAssetBackup(win),
			isFigureBookmarked: (query) => this.isFigureBookmarked(query),
			toggleFigureBookmark: (input) => this.toggleFigureBookmark(input),
			getFigureBookmarkCount: () => this.getFigureBookmarkCount(),
			subscribeFigureBookmarks: (listener) => this.subscribeFigureBookmarks(listener),
		}));

		this.disposables.add(this.kernel.prefs.observeKeys(
			['workspace.research.figures', 'workspace.research.figuresToolbarButton'],
			(key) => {
				if (!this.active) return;
				if (key === 'workspace.research.figures' && !this.isFiguresEnabled()) {
					this.viewAdapter?.closeAllPages();
					closeAllFigureAssetBackupModals();
					closeAllFigureHealthModals();
				}
				this.toolbarBtn?.syncAll();
				if (key === 'workspace.research.figures') {
					this.kernel.bus.emit('images:availability', { active: this.isFiguresEnabled() });
				}
			},
		));

		this.disposables.add(observeAssetBackupPref(this.kernel, () => {
			if (!this.active || !this.isAssetBackupEnabled()) {
				closeAllFigureAssetBackupModals();
			}
		}));

		this.disposables.add(observeHealthCheckPref(this.kernel, () => {
			if (!this.active || !this.isHealthCheckEnabled()) {
				closeAllFigureHealthModals();
			}
		}));

		this.disposables.add(this.kernel.commands.register({
			id: 'images.commands',
			owner: 'images',
			priority: 66,
			build: (win, doc) => {
				if (!this.isFiguresEnabled()) return [];
				return [{
					id: 'cmd:research-figures',
					title: '> ' + tLocale('图表素材库', 'Figure library', doc),
					subtitle: tLocale('科研图像与图表收藏', 'Scientific images and figure library', doc),
					badge: 'BridgeFlow',
					keywords: '图表素材库 科研图像 Figure library images',
					action: () => { this.openFigureLibrary(win); },
				}];
			},
		}));

		this.disposables.add(this.kernel.commands.register({
			id: 'images.assetBackup.command',
			owner: 'images',
			priority: 64,
			isEnabled: () => this.isAssetBackupEnabled(),
			build: (win, doc) => {
				if (!this.isAssetBackupEnabled()) return [];
				return [{
					id: 'cmd:images-asset-backup',
					title: '> ' + tLocale('科研图像独立备份与恢复', 'Figure assets backup & restore', doc),
					subtitle: tLocale('导出可校验目录包或执行同库无损恢复', 'Export verifiable directory bundle or restore safely into same library', doc),
					badge: 'BridgeFlow',
					keywords: '科研图像 备份 恢复 校验 SHA256 figure assets backup restore verify',
					action: () => { this.openAssetBackup(win); },
				}];
			},
		}));

		this.disposables.add(this.kernel.commands.register({
			id: 'images.healthCheck.command',
			owner: 'images',
			priority: 63,
			isEnabled: () => this.isHealthCheckEnabled(),
			build: (win, doc) => {
				if (!this.isHealthCheckEnabled()) return [];
				return [{
					id: 'cmd:images-health-check',
					title: '> ' + tLocale('科研图像收藏健康检查', 'Figure collection health check', doc),
					subtitle: tLocale('只读分批扫描原图、子图、来源条目、附件、缓存与专辑关联', 'Read-only batched scan of originals, subfigures, sources, attachments, cache, and albums', doc),
					badge: 'BridgeFlow',
					keywords: '科研图像 健康检查 体检 缺失 缓存 专辑 figure health check audit scan missing cache albums',
					action: () => { this.openHealthCheck(win); },
				}];
			},
		}));

		for (const win of this.getMainWindows()) {
			this.onMainWindowLoad(win);
		}
		this.kernel.bus.emit('images:availability', { active: this.isFiguresEnabled() });
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		for (const win of [...this.windows]) {
			this.toolbarBtn?.detachWindow(win);
			this.viewAdapter?.closePage(win);
			closeFigureAssetBackupModal(win);
			closeFigureHealthModal(win);
		}
		this.windows.clear();
		this.toolbarBtn?.dispose();
		this.toolbarBtn = null;
		this.viewAdapter?.closeAllPages();
		closeAllFigureAssetBackupModals();
		closeAllFigureHealthModals();
		this.disposables.disposeAll();
		this.kernel.bus.emit('images:availability', { active: false });
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active || !win || (win as Window & { closed?: boolean }).closed || this.windows.has(win)) return;
		this.windows.add(win);
		this.toolbarBtn?.attachWindow(win);
	}

	onMainWindowUnload(win: Window): void {
		if (!win) return;
		this.windows.delete(win);
		this.toolbarBtn?.detachWindow(win);
		this.viewAdapter?.closePage(win);
		closeFigureAssetBackupModal(win);
		closeFigureHealthModal(win);
	}

	openHealthCheck(
		win?: Window | null,
		opts?: Omit<OpenFigureHealthModalOptions, 'win' | 'store' | 'kernel'>,
	): boolean {
		const targetWin = win || this.getTargetWindow();
		if (!targetWin || !this.isHealthCheckEnabled()) return false;
		return openFigureHealthModal({
			win: targetWin,
			store: this.figureBookmarks,
			kernel: this.kernel,
			...opts,
		});
	}

	openAssetBackup(
		win?: Window | null,
		opts?: { readonly pickFolder?: (title: string) => Promise<string | null> },
	): boolean {
		const targetWin = win || this.getTargetWindow();
		if (!targetWin || !this.isAssetBackupEnabled()) return false;
		return openFigureAssetBackupModal({
			win: targetWin,
			store: this.figureBookmarks,
			pluginVersion: this.kernel.info.version,
			pickFolder: opts?.pickFolder,
		});
	}

	openFigureLibrary(win?: Window | null, seed?: FigureLibrarySeed): boolean {
		const targetWin = win || this.getTargetWindow();
		if (!targetWin || !this.isFiguresEnabled() || !this.viewAdapter) return false;
		return this.viewAdapter.openPage({
			win: targetWin,
			kernel: this.kernel,
			store: {
				figureBookmarks: this.figureBookmarks,
				research: this.research,
			},
			seed,
			onOpenResearchDesk: (deskSeed) => {
				if (!this.kernel.prefs.get('modules.workspace.enable') || !this.kernel.prefs.get('workspace.research.enable')) return;
				this.kernel.ports.get('workspace')?.openResearchDesk?.(targetWin, deskSeed);
			},
		});
	}

	isFigureBookmarked(query: FigureBookmarkQuery): boolean {
		if (!this.isFiguresEnabled()) return false;
		const key = resolveQuerySourceKey(query, (id) => itemRef(getHostFigureItem(id)));
		return Boolean(key && this.figureBookmarks.hasBySourceKey(key));
	}

	async toggleFigureBookmark(input: FigureBookmarkInput): Promise<FigureBookmarkToggleResult> {
		if (!this.isFiguresEnabled()) {
			return { ok: false, saved: false, error: 'Figure library disabled' };
		}
		const resolved = await resolveFigureBookmarkTarget(input);
		if (!resolved) return { ok: false, saved: false, error: 'Source item unavailable' };
		return this.figureBookmarks.toggle(resolved.sourceKey, resolved.meta, input);
	}

	getFigureBookmarkCount(): number {
		if (!this.isFiguresEnabled()) return 0;
		if (this.viewAdapter) {
			return this.viewAdapter.countItems({
				figureBookmarks: this.figureBookmarks,
				research: this.research,
			});
		}
		return countFallbackVisualFigures(this.figureBookmarks, this.research);
	}

	subscribeFigureBookmarks(listener: () => void): Disposable {
		return this.figureBookmarks.onChange(listener);
	}

	private getTargetWindow(): Window | null {
		const hostWin = (globalThis as { Zotero?: { getMainWindow?: () => Window | null } }).Zotero?.getMainWindow?.();
		if (hostWin && !(hostWin as Window & { closed?: boolean }).closed) return hostWin;
		return this.windows.values().next().value ?? null;
	}

	private getMainWindows(): Window[] {
		const wins = (globalThis as { Zotero?: { getMainWindows?: () => Window[] } }).Zotero?.getMainWindows?.();
		return Array.isArray(wins) ? wins : [];
	}
}
