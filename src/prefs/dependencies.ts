import type { PrefKey } from '../kernel/pref-schema.ts';
import type { UnifiedPrefService } from '../kernel/pref-service.ts';

export function setSubtreeDisabled(el: Element | null, disabled: boolean): void {
	if (!el) return;
	el.setAttribute('data-disabled', disabled ? 'true' : 'false');
	el.querySelectorAll('checkbox, menulist, input, button').forEach((ctrl: Element) => {
		setControlDisabled(ctrl, disabled);
	});
}

export function setControlDisabled(el: Element | null, disabled: boolean): void {
	if (!el) return;
	try { (el as unknown as { disabled?: boolean }).disabled = disabled; } catch { /* ignore */ }
	if (disabled) el.setAttribute('disabled', 'true');
	else el.removeAttribute('disabled');
}

export function syncMenulistLabels(doc: Document): void {
	doc.querySelectorAll('#zotero-prefpane-zotero-bridgeflow menulist').forEach((ml: Element) => {
		const hostMl = ml as unknown as { value?: unknown; selectedItem?: Element };
		const val = String(hostMl.value ?? ml.getAttribute('value') ?? '');
		const items = Array.from(ml.querySelectorAll('menuitem'));
		const matched = items.find((it) => it.getAttribute('value') === val) || hostMl.selectedItem || items[0];
		if (matched) {
			try { hostMl.selectedItem = matched; } catch { /* ignore */ }
			const lbl = matched.getAttribute('label') || (matched.textContent || '').trim();
			if (lbl) ml.setAttribute('label', lbl);
		}
	});
}

export function setStatusFeedback(doc: Document, l10nId: string, fallbackText: string): void {
	const el = doc.getElementById('zbf-prefs-status');
	if (!el) return;
	if (l10nId) el.setAttribute('data-l10n-id', l10nId);
	else el.removeAttribute('data-l10n-id');
	el.textContent = fallbackText;
}

export function setRawStatusFeedback(doc: Document, text: string): void {
	setStatusFeedback(doc, '', text);
}

export function updatePreferenceDependencies(doc: Document, prefs: UnifiedPrefService, refresh = true): void {
	if (refresh) prefs.invalidate();
	const on = (k: PrefKey) => Boolean(prefs.get(k));
	const mod = (s: string) => on(`modules.${s}.enable` as PrefKey);
	const ws = (k: string) => on(`workspace.${k}` as PrefKey);
	const vn = (k: string) => on(`visualNotes.${k}` as PrefKey);
	const ins = (k: string) => on(`inspector.${k}` as PrefKey);
	const wc = (k: string) => on(`wordCite.${k}` as PrefKey);
	const byId = (id: string) => doc.getElementById(id);
	const wsOn = mod('workspace');
	const insOn = mod('inspector');
	const hostZ = (doc.defaultView as unknown as { Zotero?: { isMac?: boolean; isWin?: boolean } })?.Zotero
		|| (globalThis as unknown as { Zotero?: { isMac?: boolean; isWin?: boolean } }).Zotero;
	const wordSup = hostZ?.isMac === true || hostZ?.isWin !== false;
	const wcOn = wordSup && mod('wordCite');
	const vnOn = mod('visualNotes');
	const dfOn = mod('dailyFolder');
	const prOn = mod('pdfReader');
	const csOn = mod('colorStudio');
	const imgOn = mod('images');
	const vSideOn = wsOn && ws('enableVerticalSidebar');

	const mods: Array<[string, boolean]> = [
		['workspace', wsOn], ['visualnotes', vnOn], ['inspector', insOn], ['wordcite', wcOn],
		['dailyfolder', dfOn], ['pdfreader', prOn], ['colorstudio', csOn], ['images', imgOn],
	];
	for (const [slug, enabled] of mods) {
		const banner = byId(`zbf-off-${slug}`) as HTMLElement | null;
		if (banner) banner.hidden = enabled || (slug === 'wordcite' && !wordSup);
		setSubtreeDisabled(byId('zbf-group-' + slug), !enabled);
	}
	setControlDisabled(byId('zbf-chk-mod-wordcite'), !wordSup);
	const wordBanner = byId('zbf-word-unsupported-banner') as HTMLElement | null;
	if (wordBanner) wordBanner.hidden = wordSup;

	const cslOn = insOn && ins('cslPreview.enable');
	const lookupOn = insOn && ins('lookup.enable');
	const historyOn = lookupOn && ins('lookup.historyEnable');
	const wordPanelOn = wcOn && ins('wordCite.enable');
	const columnOn = wcOn && wc('column.enable');
	const remCardOn = wordPanelOn && ins('wordCite.showMetadataReminders');
	const spotOn = wsOn && ws('enableSpotlight');
	const hGrp = wsOn && ws('enableHorizontalGroups');
	const sessOn = wsOn && ws('enableSessions');
	const resOn = wsOn && ws('research.enable');
	const figInsOn = imgOn && vn('figureInspector.enable');
	const figLibOn = imgOn && ws('research.figures');
	const pdfPreviewOn = prOn && ins('pdfPreview.enable');
	const imgExtOn = figInsOn || figLibOn;
	// Caption search has its own reader and needs neither the inspector nor the gallery.
	const siAvailable = imgOn && prOn;
	const siOff = !siAvailable || !on('images.gallery.siNavigation');
	const galleryOff = !vnOn || !vn('gallery.enable');

	const imageTools = ['health-check','handout','asset-backup','project-view','large-library'];
	const subtrees: Array<[string, boolean]> = [
		['sub-reading-heatmap', !vnOn || !ws('readingTitleHeatmap.enable')],
		['sub-rating-cfg', !vnOn || !vn('ratingColumn.enable')],
		['card-covers', galleryOff],
		['sub-gallery-cfg', galleryOff],
		['sub-toc-online', galleryOff || !vn('gallery.tocOnline')],
		['card-vn-hub', !vnOn],
		['sub-hub-cfg', !vnOn || !vn('collectionHub.enable')],
		['sub-status-cfg', !vnOn || !vn('statusColumn.enable')],
		['group-word-perf', !wcOn],
		['card-annotations', !prOn],
		['card-reader-assist', !prOn],
		['sub-reader-switcher-cfg', !prOn || !ws('enableReaderAttachmentSwitcher')],
		['sub-margin-comments', !prOn || !vn('marginComments.enable')],
		['sub-margin-notes', !prOn || !vn('marginNotes.enable')],
		['sub-fs-palette', !csOn || !vn('colorPalette.enable')],
		['sub-images-si-navigation', !siAvailable],
		['sub-research-figures-toolbar', !figLibOn],
		['sub-images-gallery', !figLibOn],
		['sub-images-view-controls', !figLibOn || !on('images.gallery.viewControls')],
		['sub-images-presentation', !figLibOn],
		['sub-images-palette-link', !figLibOn || !csOn],

		['sub-images-maintenance', !figLibOn],
		['sub-images-extract', !imgExtOn],
		['sub-images-scope', !figInsOn],
		['sub-images-thumb-side', !figInsOn],
		['sub-images-snap-side', !figLibOn],
		['sub-images-autocrop', !imgExtOn || !on('images.extract.autoCrop')],
		['sub-hcompact', !hGrp],
		['sub-hcompact-threshold', !hGrp || prefs.get('workspace.horizontalTabCompactMode') !== 'auto'],
		['sub-compactTop', !vSideOn || !hGrp],
		['sub-vsidebar-cfg', !vSideOn],
		['sub-vsidebar-typo', !vSideOn],
		['sub-pinnedIcon', !wsOn || !ws('enablePinnedTabs')],
		['sub-multicol', !wsOn || prefs.get('workspace.newTabMode') !== 'collection'],
		['session-actions', !sessOn],
		['sub-rolling', !sessOn],
		['sub-rolling-interval', !sessOn || !ws('enableRollingSnapshots')],
		['sub-reading-tracker-cfg', !wsOn || !ws('enableReadingTracker')],
		['sub-sleep-cfg', !wsOn || !ws('enableTabSleep')],
		['sub-stale-days', !wsOn || !ws('enableStaleSuggestions')],
		['sub-remark-cfg', !wsOn || !ws('enableTabRemarks')],
		['sub-hover-cfg', !wsOn || !ws('enableHoverPreview')],
		['sub-spotlight-cfg', !spotOn],
		['sub-tabmenu', !wsOn || !ws('enableTabContextMenu')],
		['sub-csl', !cslOn],
		['sub-csl-layout', !cslOn],
		['sub-lookup-history', !lookupOn],
		['sub-lookup-quota', !historyOn],
		['sub-pdf-preview', !pdfPreviewOn],
		['sub-pdf-folder', !prOn || !ins('pdfFolder.enable')],
		['research-options', !resOn],
		['sub-word-panel-card', !wcOn],
		['sub-word-panel', !wordPanelOn],
		['sub-wc-required-papers', !wordPanelOn || !wc('versionComparison.enable') || !resOn || !ws('research.manuscripts')],
		['card-word-reminders', !wordPanelOn],
		['sub-word-reminders', !remCardOn],
		['sub-wc-tag-text', !wcOn || !wc('citationTags.enable')],
	];
	for (const name of imageTools)
		subtrees.push(['sub-images-'+name,!figLibOn]);
	for (const [id, off] of subtrees) setSubtreeDisabled(byId(`zbf-${id}`), off);

	const hint = (name: string, show: boolean) => {
		const el = byId('zbf-need-' + name);
		if (el) el.hidden = !show;
	};
	hint('covers', vnOn && !vn('gallery.enable'));
	hint('reminders', wcOn && !wordPanelOn);
	const links: Array<[string, string, boolean]> = [
		['copy-history', 'history', insOn && ins('lookup.historyEnable')],
		['sidebar-badge', 'badge', wsOn && wcOn],
		['spotlight', 'search', spotOn && (wcOn || lookupOn)],
		['lookup-jump', 'jump', lookupOn],
	];
	for (const [key, name, available] of links) {
		setControlDisabled(byId('zbf-chk-fusion-' + key), !available);
		hint(name, !available);
	}

	const research = 'option-workspace-research-';
	const controls: Array<[string, boolean]> = [
		['chk-pdf-neighbor', !pdfPreviewOn || !wsOn],
		['chk-reader-att-switcher', !prOn],
		['btn-open-palette-studio', !csOn],
		['btn-export-palettes', !csOn],
		['btn-open-figure-library', !figLibOn],
		['chk-images-si-navigation', !siAvailable],
		['chk-images-si-include-local', siOff],
		['chk-images-si-selection', siOff],
		['chk-smart-locate', !wsOn],
		['chk-images-palette-link', !figLibOn || !csOn],

		['btn-open-matrix', !vnOn || !ws('enableAnnotationMatrix')],
		['btn-open-collection-hub', !vnOn || !vn('collectionHub.enable')],
		[research + 'capture', !resOn || !prOn],
		[research + 'quick-find', !resOn || !spotOn],
		[research + 'manuscripts', !resOn || !wcOn],
		[research + 'compare', !resOn || !prOn],
		['option-wordcite-column-scope', !columnOn],
		['option-inspector-lookup-batchword', !wcOn || !lookupOn || !ins('lookup.batch')],
		['chk-wc-drag', !wcOn],
		['chk-wc-children', !columnOn],
		['chk-wc-overview', !wordPanelOn],
		['chk-wc-keywords', !wordPanelOn],
		['chk-orphan-expand', !wordPanelOn || !ins('wordCite.showOrphanRecovery')],
		['chk-rem-strict-online', !remCardOn || !ins('wordCite.reminderCheckPagination')],
	];
	for (const name of imageTools)
		controls.push(['chk-images-'+name,!figLibOn]);
	for (const [id, off] of controls) setControlDisabled(byId(`zbf-${id}`), off);

	syncMenulistLabels(doc);
}
