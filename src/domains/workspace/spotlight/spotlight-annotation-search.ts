import { tLocale } from '../../../kernel/locale.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import { normalizeHexColor, parseColorSemantics, resolveColorLabel } from '../../../services/annotation-utils.ts';
import { getHostReaders, getHostTabs, openAttachmentReaderTab } from '../../../services/host/index.ts';
import { stripItemTitleMarkup } from '../../../services/item-resolution.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import type { WorkspaceTabController } from '../tabs/tab-controller.ts';

function parsePageIndex(ann: { annotationPosition?: unknown; annotationPageLabel?: unknown }): number {
	try {
		const raw = ann.annotationPosition;
		const pos = typeof raw === 'string' ? JSON.parse(raw) : raw;
		const idx = Number((pos as { pageIndex?: unknown })?.pageIndex);
		if (Number.isFinite(idx) && idx >= 0) return Math.floor(idx);
	} catch { /* ignore */ }
	const lbl = Number(ann.annotationPageLabel);
	return Number.isFinite(lbl) && lbl > 0 ? Math.floor(lbl) - 1 : 0;
}

function jumpToReaderAnnotation(win: Window, tabID: string, attachmentID: number, pageIndex: number, annotationKey: string): void {
	const tabsApi = (win as unknown as { Zotero_Tabs?: { select?: (id: string) => void } }).Zotero_Tabs;
	tabsApi?.select?.(tabID);
	const reader = getHostReaders().find((r) => r.tabID === tabID || Number(r.itemID) === attachmentID);
	const loc: Record<string, unknown> = annotationKey ? { pageIndex, annotationID: annotationKey } : { pageIndex };
	if (reader && typeof reader.navigate === 'function') {
		try { reader.navigate(loc); return; } catch { /* fallback below */ }
	}
	if (attachmentID > 0) void openAttachmentReaderTab(attachmentID, loc);
}

export function searchOpenTabAnnotations(
	rawQuery: string,
	win: Window,
	prefs: UnifiedPrefService,
	store: WorkspaceStateStore,
	tabs: WorkspaceTabController,
	limit: number,
): SpotlightItemResult[] {
	const query = rawQuery.trim().toLowerCase();
	const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
	const candidateTabs = getHostTabs(win).filter((t) => t.type !== 'library' && Number(t.data?.itemID || 0) > 0).slice(0, 200);
	if (!candidateTabs.length) return [];
	const hostItems = (globalThis as unknown as { Zotero?: { Items?: { get?: (id: number) => any } } }).Zotero?.Items;
	const semantics = parseColorSemantics(prefs.get('inspector.annotations.colorLabels'));
	const out: SpotlightItemResult[] = [];
	const cap = Math.max(1, Math.min(24, limit));

	for (const tab of candidateTabs) {
		const attID = Number(tab.data?.itemID || 0);
		const att = hostItems?.get?.(attID);
		if (!att || att.deleted) continue;
		const title = stripItemTitleMarkup(tab.title || '') || `#${attID}`;
		const parentID = Number(att.parentItemID || attID);

		const remark = prefs.get('workspace.enableTabRemarks')
			? (store.getItemRemark(attID) || (parentID !== attID ? store.getItemRemark(parentID) : ''))
			: '';
		if (remark && (!tokens.length || tokens.every((tk) => `${title} ${remark}`.toLowerCase().includes(tk)))) {
			out.push({
				id: `ann-remark:${attID}`,
				category: 'tab',
				title: remark.slice(0, 88),
				subtitle: title,
				badge: tLocale('简记', 'Note', win.document),
				itemID: parentID,
				action: () => { tabs.selectTab(win, tab.id); },
			});
			if (out.length >= cap) return out;
		}

		if (typeof att.getAnnotations !== 'function') continue;
		for (const ann of att.getAnnotations() || []) {
			if (!ann || ann.deleted) continue;
			const text = String(ann.annotationText || '').replace(/\s+/g, ' ').trim();
			const comment = String(ann.annotationComment || '').replace(/\s+/g, ' ').trim();
			if (!text && !comment) continue;
			const color = normalizeHexColor(ann.annotationColor) || '#ffd400';
			const colorLabel = resolveColorLabel(color, semantics);
			const pageIndex = parsePageIndex(ann);
			const pageLabel = String(ann.annotationPageLabel || pageIndex + 1);
			const hay = `${title} ${colorLabel} p.${pageLabel} ${text} ${comment}`.toLowerCase();
			if (tokens.length && !tokens.every((tk) => hay.includes(tk))) continue;
			const annKey = String(ann.key || '').toUpperCase();
			const snippet = (comment || text).slice(0, 96);
			out.push({
				id: `ann:${attID}:${annKey || pageIndex}`,
				category: 'tab',
				title: snippet,
				subtitle: `${title} · p.${pageLabel}`,
				badge: colorLabel,
				itemID: parentID,
				action: () => jumpToReaderAnnotation(win, tab.id, attID, pageIndex, annKey),
			});
			if (out.length >= cap) return out;
		}
	}
	return out;
}

export function filterOpenTabsByTagOrStatus(
	rawQuery: string,
	win: Window,
	prefs: UnifiedPrefService,
	store: WorkspaceStateStore,
	tabs: WorkspaceTabController,
	limit: number,
): SpotlightItemResult[] {
	const needle = rawQuery.trim().toLowerCase();
	const hostItems = (globalThis as unknown as { Zotero?: { Items?: { get?: (id: number) => any } } }).Zotero?.Items;
	const semantics = parseColorSemantics(prefs.get('inspector.annotations.colorLabels'));
	const out: SpotlightItemResult[] = [];
	for (const tab of getHostTabs(win)) {
		if (tab.type === 'library') continue;
		const attID = Number(tab.data?.itemID || 0);
		const att = attID > 0 ? hostItems?.get?.(attID) : null;
		const parentID = Number(att?.parentItemID || attID);
		const reg = parentID > 0 ? (hostItems?.get?.(parentID) || att) : att;
		const tags: string[] = typeof reg?.getTags === 'function'
			? (reg.getTags() || []).map((t: { tag?: string }) => String(t?.tag || t || '').trim()).filter(Boolean)
			: [];
		const annLabels = new Set<string>();
		if (typeof att?.getAnnotations === 'function') {
			for (const ann of att.getAnnotations() || []) {
				if (!ann || ann.deleted) continue;
				const color = normalizeHexColor(ann.annotationColor);
				if (color) annLabels.add(resolveColorLabel(color, semantics));
			}
		}
		const group = store.state.groups.find((g) => g.memberKeys.includes(attID > 0 ? `item:${attID}` : `tab:${tab.id}`));
		const bag = [...tags, ...annLabels, group?.name || ''].filter(Boolean);
		if (needle && !bag.some((b) => b.toLowerCase().includes(needle))) continue;
		const title = stripItemTitleMarkup(tab.title || '') || tab.id;
		out.push({
			id: `tag-tab:${tab.id}`,
			category: 'tab',
			title,
			subtitle: bag.slice(0, 4).join(' · ') || tLocale('无标签', 'No tags', win.document),
			badge: group?.name || tLocale('标签筛选', 'Tagged', win.document),
			itemID: parentID || undefined,
			action: () => { tabs.selectTab(win, tab.id); },
		});
		if (out.length >= limit) break;
	}
	return out;
}
