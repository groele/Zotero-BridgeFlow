import type { UnifiedPrefService } from '../kernel/pref-service.ts';

export function setSubtreeDisabled(el: Element | null, disabled: boolean): void {
	if (!el) return;
	el.setAttribute('data-disabled', disabled ? 'true' : 'false');
	el.querySelectorAll('checkbox, menulist, input, button').forEach((ctrl: Element) => {
		try { (ctrl as any).disabled = disabled; } catch { /* ignore */ }
		if (disabled) ctrl.setAttribute('disabled', 'true');
		else ctrl.removeAttribute('disabled');
	});
}

export function setControlDisabled(el: Element | null, disabled: boolean): void {
	if (!el) return;
	try { (el as any).disabled = disabled; } catch { /* ignore */ }
	if (disabled) el.setAttribute('disabled', 'true');
	else el.removeAttribute('disabled');
}

export function syncMenulistLabels(doc: Document): void {
	doc.querySelectorAll('#zotero-prefpane-zotero-bridgeflow menulist').forEach((ml: Element) => {
		const hostMl = ml as any;
		const val = String(hostMl.value ?? ml.getAttribute('value') ?? '');
		const items = Array.from(ml.querySelectorAll('menuitem')) as Element[];
		const matched = items.find((it) => it.getAttribute('value') === val) || hostMl.selectedItem || items[0];
		if (matched) {
			try { hostMl.selectedItem = matched; } catch { /* ignore */ }
			const lbl = matched.getAttribute('label') || (matched.textContent || '').trim();
			if (lbl) ml.setAttribute('label', lbl);
		}
	});
}

export function setStatusFeedback(doc: Document, l10nId: string, fallbackText: string): void {
	const statusEl = doc.getElementById('zbf-prefs-status');
	if (!statusEl) return;
	statusEl.setAttribute('data-l10n-id', l10nId);
	statusEl.textContent = fallbackText;
}

export function setRawStatusFeedback(doc: Document, text: string): void {
	const statusEl = doc.getElementById('zbf-prefs-status');
	if (!statusEl) return;
	statusEl.removeAttribute('data-l10n-id');
	statusEl.textContent = text;
}

export function updatePreferenceDependencies(doc: Document, prefs: UnifiedPrefService): void {
	prefs.invalidate();
	const wsOn = Boolean(prefs.get('modules.workspace.enable'));
	const insOn = Boolean(prefs.get('modules.inspector.enable'));
	const hostZotero = (doc.defaultView as any)?.Zotero || (globalThis as any).Zotero;
	const wordSupported = hostZotero?.isMac === true || hostZotero?.isWin !== false;
	const wcOn = wordSupported && Boolean(prefs.get('modules.wordCite.enable'));
	const vnOn = Boolean(prefs.get('modules.visualNotes.enable'));
	const dfOn = Boolean(prefs.get('modules.dailyFolder.enable'));
	const prOn = Boolean(prefs.get('modules.pdfReader.enable'));
	const csOn = Boolean(prefs.get('modules.colorStudio.enable'));
	const vSideOn = wsOn && Boolean(prefs.get('workspace.enableVerticalSidebar'));

	const modMap: Array<[string, boolean]> = [
		['workspace', wsOn],
		['visualnotes', vnOn],
		['inspector', insOn],
		['wordcite', wcOn],
		['dailyfolder', dfOn],
		['pdfreader', prOn],
		['colorstudio', csOn],
	];
	for (const [slug, enabled] of modMap) {
		const offBanner = doc.getElementById(`zbf-off-${slug}`) as HTMLElement | null;
		if (offBanner) offBanner.hidden = enabled;
	}

	const wordUnsupportedBanner = doc.getElementById('zbf-word-unsupported-banner') as HTMLElement | null;
	if (wordUnsupportedBanner) wordUnsupportedBanner.hidden = wordSupported;

	const cslOn = insOn && Boolean(prefs.get('inspector.cslPreview.enable'));
	const lookupOn = insOn && Boolean(prefs.get('inspector.lookup.enable'));
	const historyOn = lookupOn && Boolean(prefs.get('inspector.lookup.historyEnable'));
	const wordPanelOn = wcOn && Boolean(prefs.get('inspector.wordCite.enable'));
	const remCardOn = wordPanelOn && Boolean(prefs.get('inspector.wordCite.showMetadataReminders'));

	const subtrees: Array<[string, boolean]> = [
		['zbf-group-workspace', !wsOn],
		['zbf-group-visualnotes', !vnOn],
		['zbf-sub-reading-heatmap', !vnOn || !prefs.get('workspace.readingTitleHeatmap.enable')],
		['zbf-sub-rating-cfg', !vnOn || !prefs.get('visualNotes.ratingColumn.enable')],
		['zbf-sub-gallery-cfg', !vnOn || !prefs.get('visualNotes.gallery.enable')],
		['zbf-card-vn-hub', !vnOn],
		['zbf-sub-hub-cfg', !vnOn || !prefs.get('visualNotes.collectionHub.enable')],
		['zbf-sub-status-cfg', !vnOn || !prefs.get('visualNotes.statusColumn.enable')],
		['zbf-group-inspector', !insOn],
		['zbf-group-wordcite', !wcOn],
		['zbf-group-word-perf', !wcOn],
		['zbf-group-dailyfolder', !dfOn],
		['zbf-group-pdfreader', !prOn],
		['zbf-card-annotations', !prOn],
		['zbf-card-reader-assist', !prOn],
		['zbf-sub-reader-switcher-cfg', !prOn || !prefs.get('workspace.enableReaderAttachmentSwitcher')],
		['zbf-sub-margin-comments', !prOn || !prefs.get('visualNotes.marginComments.enable')],
		['zbf-sub-margin-notes', !prOn || !prefs.get('visualNotes.marginNotes.enable')],
		['zbf-group-colorstudio', !csOn],
		['zbf-sub-fs-palette', !csOn || !prefs.get('visualNotes.colorPalette.enable')],
		['zbf-sub-hcompact', !wsOn || !prefs.get('workspace.enableHorizontalGroups')],
		['zbf-sub-hcompact-threshold', !wsOn || !prefs.get('workspace.enableHorizontalGroups') || prefs.get('workspace.horizontalTabCompactMode') !== 'auto'],
		['zbf-sub-compactTop', !vSideOn || !prefs.get('workspace.enableHorizontalGroups')],
		['zbf-sub-vsidebar-cfg', !vSideOn],
		['zbf-sub-vsidebar-typo', !vSideOn],
		['zbf-sub-pinnedIcon', !wsOn || !prefs.get('workspace.enablePinnedTabs')],
		['zbf-sub-multicol', !wsOn || prefs.get('workspace.newTabMode') !== 'collection'],
		['zbf-session-actions', !wsOn || !prefs.get('workspace.enableSessions')],
		['zbf-sub-rolling', !wsOn || !prefs.get('workspace.enableSessions')],
		['zbf-sub-rolling-interval', !wsOn || !prefs.get('workspace.enableSessions') || !prefs.get('workspace.enableRollingSnapshots')],
		['zbf-sub-reading-tracker-cfg', !wsOn || !prefs.get('workspace.enableReadingTracker')],
		['zbf-sub-sleep-cfg', !wsOn || !prefs.get('workspace.enableTabSleep')],
		['zbf-sub-stale-days', !wsOn || !prefs.get('workspace.enableStaleSuggestions')],
		['zbf-sub-remark-cfg', !wsOn || !prefs.get('workspace.enableTabRemarks')],
		['zbf-sub-hover-cfg', !wsOn || !prefs.get('workspace.enableHoverPreview')],
		['zbf-sub-spotlight-cfg', !wsOn || !prefs.get('workspace.enableSpotlight')],
		['zbf-sub-tabmenu', !wsOn || !prefs.get('workspace.enableTabContextMenu')],
		['zbf-sub-csl', !cslOn],
		['zbf-sub-csl-layout', !cslOn],
		['zbf-sub-lookup-history', !lookupOn],
		['zbf-sub-lookup-quota', !historyOn],
		['zbf-sub-pdf-preview', !prOn || !prefs.get('inspector.pdfPreview.enable')],
		['zbf-sub-pdf-folder', !prOn || !prefs.get('inspector.pdfFolder.enable')],
		['zbf-research-options', !wsOn || !prefs.get('workspace.research.enable')],
		['zbf-sub-word-panel-card', !wcOn],
		['zbf-sub-word-panel', !wordPanelOn],
		['zbf-card-word-reminders', !wordPanelOn],
		['zbf-sub-word-reminders', !remCardOn],
		['zbf-sub-wc-tag-text', !wcOn || !prefs.get('wordCite.citationTags.enable')],
	];
	for (const [id, off] of subtrees) setSubtreeDisabled(doc.getElementById(id), off);

	const controls: Array<[string, boolean]> = [
		['zbf-chk-fusion-copy-history', !insOn],
		['zbf-chk-fusion-sidebar-badge', !wsOn || !wcOn],
		['zbf-chk-fusion-spotlight', !wsOn || !prefs.get('workspace.enableSpotlight')],
		['zbf-chk-fusion-lookup-jump', !wsOn || !insOn],
		['zbf-chk-pdf-neighbor', !prOn || !wsOn || !prefs.get('inspector.pdfPreview.enable')],
		['zbf-chk-reader-att-switcher', !prOn],
		['zbf-btn-open-palette-studio', !csOn],
		['zbf-btn-export-palettes', !csOn],
		['zbf-btn-open-matrix', !vnOn || !prefs.get('workspace.enableAnnotationMatrix')],
		['zbf-btn-open-collection-hub', !vnOn || !prefs.get('visualNotes.collectionHub.enable')],
		['zbf-option-workspace-research-compare', !wsOn || !prOn || !prefs.get('workspace.research.enable')],
		['zbf-option-wordcite-column-scope', !wcOn || !prefs.get('wordCite.column.enable')],
		['zbf-option-inspector-lookup-batchword', !wcOn || !lookupOn || !prefs.get('inspector.lookup.batch')],
		['zbf-chk-wc-drag', !wcOn || hostZotero?.isMac === true || hostZotero?.isWin === false],
		['zbf-chk-wc-children', !wcOn || !prefs.get('wordCite.column.enable')],
		['zbf-chk-orphan-expand', !wordPanelOn || !prefs.get('inspector.wordCite.showOrphanRecovery')],
		['zbf-chk-rem-strict-online', !remCardOn || !prefs.get('inspector.wordCite.reminderCheckPagination')],
	];
	for (const [id, off] of controls) setControlDisabled(doc.getElementById(id), off);

	syncMenulistLabels(doc);
}
