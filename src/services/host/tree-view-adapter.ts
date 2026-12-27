import type { NativeRuntime } from '../../kernel/native-runtime.ts';
import type { Disposable } from '../../kernel/types.ts';

export type HostTreeMethod = (this: any, ...args: unknown[]) => any;
export type HostTreeMethodWrapper = (orig: HostTreeMethod) => HostTreeMethod;

export interface CollectionsViewHooks {
	getIcon?: HostTreeMethodWrapper;
	expandRow?: HostTreeMethodWrapper;
	addSortedRow?: HostTreeMethodWrapper;
}

/**
 * Safely patch `itemsView._renderCell` through NativeRuntime.
 * Returns `null` when the host surface is unavailable so callers can defer or degrade gracefully.
 */
export function patchItemsViewRenderCell(
	runtime: NativeRuntime,
	itemsView: any,
	wrapper: HostTreeMethodWrapper,
): Disposable | null {
	if (!itemsView || typeof itemsView !== 'object' || typeof itemsView._renderCell !== 'function') {
		return null;
	}
	return runtime.patch(itemsView, '_renderCell', 'itemsView', (orig) => wrapper(orig as HostTreeMethod));
}

/**
 * Safely patch `collectionsView` private hooks (`_getIcon`, `_expandRow`, `_addSortedRow`)
 * through NativeRuntime, returning an idempotent composite disposer.
 */
export function patchCollectionsViewHooks(
	runtime: NativeRuntime,
	collectionsView: any,
	hooks: CollectionsViewHooks,
): Disposable {
	if (!collectionsView || typeof collectionsView !== 'object') {
		return () => {};
	}
	const disposers: Disposable[] = [];
	const bindHook = (methodName: '_getIcon' | '_expandRow' | '_addSortedRow', wrapper?: HostTreeMethodWrapper) => {
		if (!wrapper || typeof collectionsView[methodName] !== 'function') return;
		disposers.push(
			runtime.patch(collectionsView, methodName, 'collectionsView', (orig) => wrapper(orig as HostTreeMethod)),
		);
	};

	const release = () => {
		while (disposers.length) {
			try { disposers.pop()?.(); } catch { /* continue releasing earlier hooks */ }
		}
	};
	try {
		bindHook('_getIcon', hooks.getIcon);
		bindHook('_expandRow', hooks.expandRow);
		bindHook('_addSortedRow', hooks.addSortedRow);
		return release;
	} catch (error) {
		release();
		throw error;
	}
}

/**
 * Invalidate cached row display data and redraw only affected rows in open main windows,
 * avoiding full column rebuilds that disrupt focus or scroll during real-time edits.
 */
export function refreshItemTreeRows(itemIDs?: Iterable<number>): boolean {
	const zotero = (globalThis as { Zotero?: { getMainWindows?: () => Window[] } }).Zotero;
	let wins: Window[];
	try { wins = zotero?.getMainWindows?.() ?? []; } catch { return false; }
	const ids = itemIDs ? [...new Set(Array.from(itemIDs, (n) => Number(n)).filter((n) => n > 0))] : null;
	let handled = false;
	for (const win of wins) {
		try {
			if (win.closed) continue;
			const view = (win as {
				ZoteroPane?: {
					itemsView?: {
						invalidateRowCache?: (targets: number[] | true) => void;
						getRowIndexByID?: (id: number) => number;
						tree?: { invalidateRow?: (row: number) => void; invalidate?: () => void };
					};
				};
			})?.ZoteroPane?.itemsView;
			if (!view || typeof view.invalidateRowCache !== 'function') continue;
			if (ids && ids.length > 0) {
				view.invalidateRowCache(ids);
				if (typeof view.getRowIndexByID === 'function' && typeof view.tree?.invalidateRow === 'function') {
					let drewAny = false;
					for (const id of ids) {
						const row = view.getRowIndexByID(id);
						if (typeof row === 'number' && row >= 0) {
							view.tree.invalidateRow(row);
							drewAny = true;
						}
					}
					if (drewAny || typeof view.tree?.invalidate === 'function') {
						handled = true;
						continue;
					}
				}
				if (typeof view.tree?.invalidate === 'function') {
					view.tree.invalidate();
					handled = true;
				}
			} else if (typeof view.tree?.invalidate === 'function') {
				view.invalidateRowCache(true);
				view.tree.invalidate();
				handled = true;
			}
		} catch { /* fall back to ItemTreeManager */ }
	}
	return handled;
}
