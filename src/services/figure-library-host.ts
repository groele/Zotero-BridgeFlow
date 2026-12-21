import type { FigureLibrarySeed } from '../kernel/domain-ports.ts';
import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import type { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import type { ResearchStore } from './research-data-store.ts';

export interface FigureLibraryStoreLike {
	readonly figureBookmarks: FigureBookmarksStore;
	readonly research: ResearchStore;
}

export interface FigureLibraryToolbarLike {
	attachWindow(win: Window): void;
	detachWindow(win: Window): void;
	syncAll(): void;
	dispose(): void;
}

export interface FigureLibraryViewAdapter {
	openPage(opts: {
		readonly win: Window;
		readonly kernel: PluginKernel;
		readonly store: FigureLibraryStoreLike;
		readonly seed?: FigureLibrarySeed;
		readonly onOpenResearchDesk: (seed?: FigureLibrarySeed) => void;
	}): boolean;
	closePage(win: Window | null | undefined): void;
	closeAllPages(): void;
	countItems(store: FigureLibraryStoreLike): number;
	createToolbarController(opts: {
		readonly isVisible: () => boolean;
		readonly onOpen: (win: Window) => void;
	}): FigureLibraryToolbarLike;
}
