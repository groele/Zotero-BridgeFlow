import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { FIGURE_EXTRACT_DEFAULTS } from '../services/pdf-figures/figure-extract-config.ts';
import { setStatusFeedback, syncMenulistLabels } from './dependencies.ts';

interface ImagesAppLike {
	readonly images?: {
		openFigureLibrary?(win?: Window | null): boolean;
	};
	readonly kernel?: {
		readonly ports?: {
			get?(id: 'images'): { openFigureLibrary?(win?: Window | null): boolean } | undefined;
		};
	};
}

export interface ImagesPrefToolsContext {
	readonly doc: Document;
	readonly targetWin: Window | null;
	readonly prefs: UnifiedPrefService;
	readonly bindActionBtn: (el: Element | null, handler: () => unknown) => void;
	readonly getApp: () => ImagesAppLike | undefined;
	readonly getMainWin: () => Window | null;
	readonly syncAll: () => void;
}

export function bindImagesPreferenceTools(ctx: ImagesPrefToolsContext): void {
	const { doc, targetWin, prefs, bindActionBtn, getApp, getMainWin, syncAll } = ctx;

	bindActionBtn(doc.getElementById('zbf-btn-open-figure-library'), () => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		if (typeof app.images?.openFigureLibrary === 'function') {
			app.images.openFigureLibrary(mw);
			return;
		}
		app.kernel?.ports?.get?.('images')?.openFigureLibrary?.(mw);
	});

	bindActionBtn(doc.getElementById('zbf-btn-images-reset-extract'), () => {
		prefs.set('images.extract.scope', FIGURE_EXTRACT_DEFAULTS.scope);
		prefs.set('images.extract.thumbnailMaxSide', FIGURE_EXTRACT_DEFAULTS.thumbnailMaxSide);
		prefs.set('images.extract.snapshotMaxSide', FIGURE_EXTRACT_DEFAULTS.snapshotMaxSide);
		prefs.set('images.extract.autoCrop', FIGURE_EXTRACT_DEFAULTS.autoCrop);
		prefs.set('images.extract.trimWhitespace', FIGURE_EXTRACT_DEFAULTS.trimWhitespace);
		prefs.set('images.extract.fallbackFullPage', FIGURE_EXTRACT_DEFAULTS.fallbackFullPage);
		syncAll();
		targetWin?.setTimeout?.(() => syncMenulistLabels(doc), 0);
		setStatusFeedback(doc, 'zbf-prefs-status-images-extract-reset', '✓ Restored default image extraction parameters');
	});
}
