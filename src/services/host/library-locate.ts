import { hasLibraryTabs } from './library-tabs.ts';

interface View {
	tabID: string;
	isConnected: boolean;
	loaded: boolean;
	itemsView?: {
		getRowIndexByID(id: number): number | false;
		getRow(index: number): { ref?: { id: number; libraryID: number } } | undefined;
		getSelectedObjects(): { id: number }[];
		selectItems(ids: number[]): Promise<number>;
	};
	getElement?(id: string): { value?: string } | undefined;
	getCollectionTreeRows?(): { id: string }[];
}
interface Target { id: number; libraryID: number }
type LocateWindow = Window & {
	ZoteroPane: { libraryViews: View[]; libraryView?: View; waitForLibraryView(id: string): Promise<View | null> };
	Zotero_Tabs: {
		selectedID: string;
		select(id: string): void;
		addLibraryTab(options: { state: { collections: string[]; items: number[] } }): string;
	};
};

export function chooseLibraryView(views: View[], active: View | undefined, item: Target) {
	let score = 0;
	let match: View | undefined;
	for (const view of views) {
		const tree = view.itemsView;
		if (!view.loaded || !view.isConnected || !tree?.getRowIndexByID) continue;
		const index = tree.getRowIndexByID(item.id);
		if (typeof index !== 'number' || index < 0) continue;
		const candidate = tree.getRow(index)?.ref;
		if (candidate?.id !== item.id || candidate.libraryID !== item.libraryID) continue;
		const selection = tree.getSelectedObjects();
		// Never replace a hand-picked multi-selection.
		if (selection.length > 1) continue;
		const selected = selection[0]?.id === item.id;
		const filtered = !!view.getElement?.('zotero-tb-search')?.value
			|| !!view.getCollectionTreeRows?.().some(row => row.id.startsWith('C'));
		const rank = (selected ? 4 : 0) + (view === active ? 2 : 0) + (filtered ? 1 : 0) + 1;
		if (rank > score) { score = rank; match = view; }
		else if (rank === score) match = undefined;
	}
	return match;
}

export async function locateInContext(win: LocateWindow, item: Target): Promise<boolean | undefined> {
	const prefs = (globalThis as { Zotero?: { zoterobridgeflow?: { kernel?: { prefs?: { get(key: string): unknown } } } } }).Zotero?.zoterobridgeflow?.kernel?.prefs;
	if (!hasLibraryTabs(win) || !prefs?.get('workspace.smartLocate') || !prefs.get('modules.workspace.enable')) return;
	const tabs = win.Zotero_Tabs;
	const pane = win.ZoteroPane;
	if (!item.libraryID || !pane.libraryViews || !tabs.addLibraryTab || !pane.waitForLibraryView) return;
	const view = chooseLibraryView(pane.libraryViews, pane.libraryView, item);
	if (view?.itemsView) {
		tabs.select(view.tabID);
		if (tabs.selectedID !== view.tabID || !view.isConnected) return false;
		await view.itemsView.selectItems([item.id]);
		return !!view.itemsView?.getSelectedObjects().some(row => row.id === item.id);
	}
	// No unique safe destination. Leave every collection, filter and selection alone.
	const id = tabs.addLibraryTab({ state: { collections: ['L' + item.libraryID], items: [item.id] } });
	const opened = await pane.waitForLibraryView(id);
	return !!opened?.isConnected && !!opened.itemsView?.getSelectedObjects().some(row => row.id === item.id);
}
