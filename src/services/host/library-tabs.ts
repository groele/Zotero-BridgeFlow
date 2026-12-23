import { readPageItems } from './library-results.ts';
import { getHostTabs, type HostTabRecord } from './host-queries.ts';

interface LibraryWindow extends Window {
	Zotero_Tabs?: {
		selectedID?: string;
		selectedIsLibrary?: boolean;
		isLibraryTab?(id: string): boolean;
		select?(id: string): void;
		selectLibraryTab?(): void;
		setPinned?(id: string, pinned: boolean): void;
	};
	ZoteroPane?: {
		getLibraryView?(id: string): { getElement?(id: string): { value?: string } | null } | undefined;
	};
}

export function isLibraryRecord(tab: HostTabRecord): boolean {
	return tab.type === 'library' || tab.type === 'library-unloaded';
}

export function librarySelected(win: LibraryWindow): boolean {
	const tabs = win?.Zotero_Tabs;
	if (typeof tabs?.selectedIsLibrary === 'boolean') return tabs.selectedIsLibrary;
	const id = tabs?.selectedID;
	return !!id && (tabs?.isLibraryTab?.(id) ?? (id === 'zotero-pane'));
}

export function returnToLibrary(win: LibraryWindow): void {
	const tabs = win?.Zotero_Tabs;
	if (!tabs || librarySelected(win)) return;
	if (tabs.selectLibraryTab) tabs.selectLibraryTab();
	else tabs.select?.('zotero-pane');
}

export function hasLibraryTabs(win: Window & Pick<LibraryWindow, 'Zotero_Tabs'>): boolean {
	return typeof win.Zotero_Tabs?.isLibraryTab === 'function';
}

function searchText(win: LibraryWindow, tab: HostTabRecord): string {
	try {
		const saved = tab.data?.state as { quickSearch?: string } | undefined;
		const view = win.ZoteroPane?.getLibraryView?.(tab.id);
		return String(view?.getElement?.('zotero-tb-search')?.value ?? saved?.quickSearch ?? '').trim();
	} catch { return ''; }
}

export function libraryDestinations(current: LibraryWindow) {
	const host = globalThis as { Zotero?: { getMainWindows?(): LibraryWindow[] } };
	const windows = new Set([current, ...(host.Zotero?.getMainWindows?.() ?? [])]);
	return [...windows].flatMap((win, index) => {
		if (!win || win.closed || !hasLibraryTabs(win)) return [];
		const tabs = win.Zotero_Tabs!;
		return getHostTabs(win).filter(isLibraryRecord).map((tab, position) => {
			const id = tab.id;
			return {
				id, windowNumber: index + 1, position: position + 1, title: tab.title || '',
				query: searchText(win, tab), pinned: Boolean(tab.pinned), unloaded: tab.type === 'library-unloaded',
				active: current === win && id === tabs.selectedID,
				items() {
					if (win.closed || win.Zotero_Tabs !== tabs || !getHostTabs(win).includes(tab) || tab.type !== 'library') return;
					return readPageItems(win, id);
				},
				open() {
					if (win.closed || win.Zotero_Tabs !== tabs || !getHostTabs(win).includes(tab) || !tabs.isLibraryTab?.(id)) return;
					tabs.select?.(id);
					win.focus();
				},
			};
		});
	});
}

export function activeLibraryPin(win: LibraryWindow) {
	const tabs = win.Zotero_Tabs;
	if (!tabs?.setPinned || !librarySelected(win)) return;
	const tab = getHostTabs(win).find(t => t.id === tabs.selectedID && isLibraryRecord(t));
	if (!tab) return;
	const pinned = Boolean(tab.pinned);
	return {
		pinned,
		toggle() {
			if (!win.closed && win.Zotero_Tabs === tabs && tabs.selectedID === tab.id
				&& getHostTabs(win).includes(tab) && Boolean(tab.pinned) === pinned)
				tabs.setPinned?.(tab.id, !pinned);
		},
	};
}
