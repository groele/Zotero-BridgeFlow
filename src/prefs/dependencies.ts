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
	el.setAttribute('data-l10n-id', l10nId);
	el.textContent = fallbackText;
}

export function setRawStatusFeedback(doc: Document, text: string): void {
	const el = doc.getElementById('zbf-prefs-status');
	if (!el) return;
	el.removeAttribute('data-l10n-id');
	el.textContent = text;
}

export function updatePreferenceDependencies(doc: Document, prefs: UnifiedPrefService): void {
	prefs.invalidate();
	const on = (k: PrefKey) => Boolean(prefs.get(k));
	const byId = (id: string) => doc.getElementById(id);
	const wsOn = on('modules.workspace.enable');
	const insOn = on('modules.inspector.enable');
	const hostZ = (doc.defaultView as unknown as { Zotero?: { isMac?: boolean; isWin?: boolean } })?.Zotero
		|| (globalThis as unknown as { Zotero?: { isMac?: boolean; isWin?: boolean } }).Zotero;
	const wordSup = hostZ?.isMac === true || hostZ?.isWin !== false;
	const wcOn = wordSup && on('modules.wordCite.enable');
	const vnOn = on('modules.visualNotes.enable');
	const dfOn = on('modules.dailyFolder.enable');
	const prOn = on('modules.pdfReader.enable');
	const csOn = on('modules.colorStudio.enable');
	const imgOn = on('modules.images.enable');
	const vSideOn = wsOn && on('workspace.enableVerticalSidebar');

	const mods: Array<[string, boolean]> = [
		['workspace', wsOn], ['visualnotes', vnOn], ['inspector', insOn], ['wordcite', wcOn],
		['dailyfolder', dfOn], ['pdfreader', prOn], ['colorstudio', csOn], ['images', imgOn],
	];
	for (const [slug, enabled] of mods) {
		const banner = byId(`zbf-off-${slug}`) as HTMLElement | null;
		if (banner) banner.hidden = enabled;
	}
	const wordBanner = byId('zbf-word-unsupported-banner') as HTMLElement | null;
	if (wordBanner) wordBanner.hidden = wordSup;

	const cslOn = insOn && on('inspector.cslPreview.enable');
	const lookupOn = insOn && on('inspector.lookup.enable');
	const historyOn = lookupOn && on('inspector.lookup.historyEnable');
	const wordPanelOn = wcOn && on('inspector.wordCite.enable');
	const remCardOn = wordPanelOn && on('inspector.wordCite.showMetadataReminders');
	const hGrp = wsOn && on('workspace.enableHorizontalGroups');
	const sessOn = wsOn && on('workspace.enableSessions');
	const resOn = wsOn && on('workspace.research.enable');
	const figInsOn = imgOn && on('visualNotes.figureInspector.enable');
	const figLibOn = imgOn && on('workspace.research.figures');
	const imgExtOn = figInsOn || figLibOn;

	const subtrees: Array<[string, boolean]> = [
		['group-workspace', !wsOn],
		['group-visualnotes', !vnOn],
		['sub-reading-heatmap', !vnOn || !on('workspace.readingTitleHeatmap.enable')],
		['sub-rating-cfg', !vnOn || !on('visualNotes.ratingColumn.enable')],
		['sub-gallery-cfg', !vnOn || !on('visualNotes.gallery.enable')],
		['card-vn-hub', !vnOn],
		['sub-hub-cfg', !vnOn || !on('visualNotes.collectionHub.enable')],
		['sub-status-cfg', !vnOn || !on('visualNotes.statusColumn.enable')],
		['group-inspector', !insOn],
		['group-wordcite', !wcOn],
		['group-word-perf', !wcOn],
		['group-dailyfolder', !dfOn],
		['group-pdfreader', !prOn],
		['card-annotations', !prOn],
		['card-reader-assist', !prOn],
		['sub-reader-switcher-cfg', !prOn || !on('workspace.enableReaderAttachmentSwitcher')],
		['sub-margin-comments', !prOn || !on('visualNotes.marginComments.enable')],
		['sub-margin-notes', !prOn || !on('visualNotes.marginNotes.enable')],
		['group-colorstudio', !csOn],
		['sub-fs-palette', !csOn || !on('visualNotes.colorPalette.enable')],
		['group-images', !imgOn],
		['sub-research-figures-toolbar', !figLibOn],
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
		['sub-pinnedIcon', !wsOn || !on('workspace.enablePinnedTabs')],
		['sub-multicol', !wsOn || prefs.get('workspace.newTabMode') !== 'collection'],
		['session-actions', !sessOn],
		['sub-rolling', !sessOn],
		['sub-rolling-interval', !sessOn || !on('workspace.enableRollingSnapshots')],
		['sub-reading-tracker-cfg', !wsOn || !on('workspace.enableReadingTracker')],
		['sub-sleep-cfg', !wsOn || !on('workspace.enableTabSleep')],
		['sub-stale-days', !wsOn || !on('workspace.enableStaleSuggestions')],
		['sub-remark-cfg', !wsOn || !on('workspace.enableTabRemarks')],
		['sub-hover-cfg', !wsOn || !on('workspace.enableHoverPreview')],
		['sub-spotlight-cfg', !wsOn || !on('workspace.enableSpotlight')],
		['sub-tabmenu', !wsOn || !on('workspace.enableTabContextMenu')],
		['sub-csl', !cslOn],
		['sub-csl-layout', !cslOn],
		['sub-lookup-history', !lookupOn],
		['sub-lookup-quota', !historyOn],
		['sub-pdf-preview', !prOn || !on('inspector.pdfPreview.enable')],
		['sub-pdf-folder', !prOn || !on('inspector.pdfFolder.enable')],
		['research-options', !resOn],
		['sub-word-panel-card', !wcOn],
		['sub-word-panel', !wordPanelOn],
		['card-word-reminders', !wordPanelOn],
		['sub-word-reminders', !remCardOn],
		['sub-wc-tag-text', !wcOn || !on('wordCite.citationTags.enable')],
	];
	for (const [id, off] of subtrees) setSubtreeDisabled(byId(`zbf-${id}`), off);

	const controls: Array<[string, boolean]> = [
		['chk-fusion-copy-history', !insOn],
		['chk-fusion-sidebar-badge', !wsOn || !wcOn],
		['chk-fusion-spotlight', !wsOn || !on('workspace.enableSpotlight')],
		['chk-fusion-lookup-jump', !wsOn || !insOn],
		['chk-pdf-neighbor', !prOn || !wsOn || !on('inspector.pdfPreview.enable')],
		['chk-reader-att-switcher', !prOn],
		['btn-open-palette-studio', !csOn],
		['btn-export-palettes', !csOn],
		['btn-open-figure-library', !figLibOn],
		['btn-open-matrix', !vnOn || !on('workspace.enableAnnotationMatrix')],
		['btn-open-collection-hub', !vnOn || !on('visualNotes.collectionHub.enable')],
		['option-workspace-research-compare', !resOn || !prOn],
		['option-wordcite-column-scope', !wcOn || !on('wordCite.column.enable')],
		['option-inspector-lookup-batchword', !wcOn || !lookupOn || !on('inspector.lookup.batch')],
		['chk-wc-drag', !wcOn || hostZ?.isMac === true || hostZ?.isWin === false],
		['chk-wc-children', !wcOn || !on('wordCite.column.enable')],
		['chk-orphan-expand', !wordPanelOn || !on('inspector.wordCite.showOrphanRecovery')],
		['chk-rem-strict-online', !remCardOn || !on('inspector.wordCite.reminderCheckPagination')],
	];
	for (const [id, off] of controls) setControlDisabled(byId(`zbf-${id}`), off);

	syncMenulistLabels(doc);
}
