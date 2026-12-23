export interface PageItem {
	id: number;
	key: string;
	libraryID: number;
	deleted?: boolean;
	isRegularItem?(): boolean;
}
interface ResultView {
	isConnected?: boolean;
	loaded?: boolean;
	itemsView?: { getSortedItems?(asIDs: false): PageItem[] };
}

export function readPageItems(win: Window, id: string) {
	const pane = (win as Window & { ZoteroPane?: { getLibraryView?(id: string): ResultView } }).ZoteroPane;
	const view = pane?.getLibraryView?.(id);
	// The tree contains every sorted row, including those outside the DOM viewport.
	// Child rows, notes, deleted items and collection headings are excluded below.
	if (!view?.isConnected || !view.loaded) return;
	return view.itemsView?.getSortedItems?.(false);
}

function indexItems(items: PageItem[]) {
	const byKey = new Map<string, PageItem>();
	for (const item of items) {
		if (!item?.isRegularItem?.() || item.deleted || !item.key || !Number.isSafeInteger(item.id)
			|| item.id <= 0 || !Number.isSafeInteger(item.libraryID) || item.libraryID <= 0) continue;
		byKey.set(item.libraryID + '/' + item.key, item);
	}
	return byKey;
}

export function comparePageItems(first: PageItem[], second: PageItem[]) {
	const a = indexItems(first), b = indexItems(second);
	const groups: [PageItem[], PageItem[], PageItem[]] = [[], [], []];
	for (const [key, item] of a) groups[b.has(key) ? 1 : 0].push(item);
	for (const [key, item] of b) if (!a.has(key)) groups[2].push(item);
	return groups;
}

export function openPageSelection(win: Window, items: PageItem[]) {
	const tabs = (win as Window & { Zotero_Tabs?: {
		addLibraryTab?(params: { state: { collections: string[]; items: number[] } }): string;
	} }).Zotero_Tabs;
	if (!items.length || !tabs?.addLibraryTab || win.closed) return false;
	const collections = [...new Set(items.map(item => 'L' + item.libraryID))];
	tabs.addLibraryTab({ state: { collections, items: items.map(item => item.id) } });
	return true;
}
