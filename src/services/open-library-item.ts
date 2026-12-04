import type { WorkspacePort } from '../kernel/domain-ports.ts';
import { locateItemInZoteroLibrary } from './item-resolution.ts';

export async function openLibraryItem(itemID: number, win: Window, workspace?: WorkspacePort | null): Promise<boolean> {
	if (workspace) {
		try {
			const result = await workspace.focusOrOpenItem({ itemID, preferExistingTab: true }, win);
			if (result === 'focused' || result === 'opened') return true;
		} catch { /* Use the host entry point when the workspace is unavailable. */ }
	}
	try {
		const items = (globalThis as any).Zotero?.Items;
		const item = items?.get?.(itemID) || await items?.getAsync?.(itemID);
		if (!item || item.deleted) return false;
		const pane = (win as Window & { ZoteroPane?: { viewItems?: (items: unknown[]) => Promise<void> } }).ZoteroPane;
		if (pane?.viewItems) { await pane.viewItems([item]); return true; }
		return await locateItemInZoteroLibrary(item, { win });
	} catch { return false; }
}
