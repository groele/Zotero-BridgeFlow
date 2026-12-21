import type { FigureLibraryViewAdapter } from '../../../services/figure-library-host.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { buildVisualFigureItems } from './figure-gallery-model.ts';
import { closeAllFigureLibraryPages, closeFigureLibraryPage, openFigureLibraryPage } from './figure-gallery-page.ts';
import { FigureLibraryToolbarController } from './figure-toolbar-button.ts';

export function createFigureLibraryViewAdapter(): FigureLibraryViewAdapter {
	return {
		openPage: (opts) => openFigureLibraryPage({
			win: opts.win,
			kernel: opts.kernel,
			store: opts.store as unknown as WorkspaceStateStore,
			seed: opts.seed,
			onOpenResearchDesk: opts.onOpenResearchDesk,
		}),
		closePage: (win) => closeFigureLibraryPage(win),
		closeAllPages: () => closeAllFigureLibraryPages(),
		countItems: (store) => buildVisualFigureItems(store as unknown as WorkspaceStateStore).length,
		createToolbarController: (opts) => new FigureLibraryToolbarController(opts),
	};
}
