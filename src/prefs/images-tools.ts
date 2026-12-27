import type { PrefKey } from '../kernel/pref-schema.ts';
import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { FIGURE_EXTRACT_DEFAULTS } from '../services/pdf-figures/figure-extract-config.ts';
import { setStatusFeedback, syncMenulistLabels, updatePreferenceDependencies } from './dependencies.ts';

function switches(...ns:string[]): ReadonlyArray<readonly [string,PrefKey]> {
 return ns.map(n=>['zbf-chk-images-'+n.replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),('images.gallery.'+n) as PrefKey] as const);
}
export const IMAGES_GALLERY_TOOL_SWITCH_CONTROLS = /* @__PURE__ */ switches('paletteLink','assetBackup');
export const IMAGES_GALLERY_WORKFLOW_SWITCH_CONTROLS = /* @__PURE__ */ switches('healthCheck','handout');
function galleryControls() {
	return [
		...IMAGES_GALLERY_TOOL_SWITCH_CONTROLS,
		...IMAGES_GALLERY_WORKFLOW_SWITCH_CONTROLS,
		...switches('siNavigation', 'siSelection', 'siIncludeLocal', 'projectView', 'largeLibrary'),
	];
}

interface ImagesAppLike {
	readonly images?: {
		openFigureLibrary?(win?: Window | null): boolean;
		openAssetBackup?(win?: Window | null): boolean;
		openHealthCheck?(win?: Window | null): boolean;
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

export function syncImagesGallerySwitchControls(doc: Document, prefs: UnifiedPrefService): void {
	prefs.invalidate();
	for (const [id, k] of galleryControls()) {
		const c = doc.getElementById(id) as (Element & { checked?: boolean }) | null;
		if (!c) continue;
		const on = Boolean(prefs.get(k));
		try { c.checked = on; } catch {}
		on ? c.setAttribute('checked', 'true') : c.removeAttribute('checked');
	}
	updatePreferenceDependencies(doc, prefs);
}

export function bindImagesPreferenceTools(c: ImagesPrefToolsContext): void {
	const syncKeys: readonly PrefKey[] = [
		'modules.images.enable', 'modules.colorStudio.enable', 'visualNotes.figureInspector.enable',
		'workspace.research.figures', ...galleryControls().map(([, key]) => key),
	];
	c.prefs.observeKeys(syncKeys, () => syncImagesGallerySwitchControls(c.doc, c.prefs));
	bindImagesActions(c);
}

/** The full preference pane already observes all bound controls. */
export function bindImagesActions(c: ImagesPrefToolsContext): void {
	const { doc, targetWin, prefs, bindActionBtn: b, getApp, getMainWin, syncAll } = c;
	const g = (id: string) => doc.getElementById(id);
	const run = (id: string, fn: (mw: Window, app: ImagesAppLike) => void) => b(g(id), () => {
		const mw = getMainWin(), app = getApp();
		if (mw && app) { mw.focus?.(); fn(mw, app); }
	});
	run('zbf-btn-open-figure-library', (mw, app) => (app.images?.openFigureLibrary ? app.images : app.kernel?.ports?.get?.('images'))?.openFigureLibrary?.(mw));
	run('zbf-btn-maint-figure-backup', (mw, app) => app.images?.openAssetBackup?.(mw));
	run('zbf-btn-maint-figure-health', (mw, app) => app.images?.openHealthCheck?.(mw));
	b(g('zbf-btn-images-reset-extract'), () => {
		for (const [k, v] of Object.entries(FIGURE_EXTRACT_DEFAULTS)) prefs.set(('images.extract.' + k) as PrefKey, v);
		syncAll();
		targetWin?.setTimeout?.(() => syncMenulistLabels(doc), 0);
		setStatusFeedback(doc, 'zbf-prefs-status-images-extract-reset', '✓ Restored default image extraction parameters');
	});
}
