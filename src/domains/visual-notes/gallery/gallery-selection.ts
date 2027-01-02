interface ItemView {
	tree?: unknown;
	rowProvider?: unknown;
	collectionTreeRows?: { id?: string }[];
	getSelectedItems?(asIDs: true): number[];
	selectItems?(ids: number[], noRecurse: boolean, noScroll: boolean): Promise<number> | number;
	selectItem?(id: number): unknown;
	selection?: { clearSelection?(): unknown };
}

interface Pane {
	itemsView?: ItemView;
	libraryView?: { isConnected?: boolean };
	getSelectedItems?(asIDs: true): number[];
}

export function galleryTabGuard(win: Window): () => boolean {
	const tabs = () => (win as Window & { Zotero_Tabs?: { selectedID?: string; selectedType?: string } }).Zotero_Tabs;
	const id = tabs()?.selectedID;
	return () => !win.closed && tabs()?.selectedID === id && (tabs()?.selectedType ?? 'library') === 'library';
}

function matches(ids: readonly number[], selected: readonly number[]): boolean {
	if (ids.length !== selected.length) return false;
	const expected = new Set(ids);
	return selected.every(id => expected.has(id));
}

// A React ref can be detached while Zotero still exposes the row map and a
// no-op selection stub. Even selectItems(..., true, true) can then report success.
function detached(view: ItemView): boolean {
	return 'tree' in view && view.tree == null;
}

export function createGallerySelection(win: Window, notify: () => void, report: (error: unknown) => void) {
	const pane = () => (win as Window & { ZoteroPane?: Pane }).ZoteroPane;
	let epoch = 0;
	let pending = false;
	let wake: (() => void) | undefined;
	let last: number[] = [];

	function cancel() {
		epoch++;
		pending = false;
		wake?.();
		wake = undefined;
	}

	function read(): number[] {
		const view = pane()?.itemsView;
		if (!view || detached(view)) return last;
		last = view.getSelectedItems?.(true) ?? pane()?.getSelectedItems?.(true) ?? [];
		return last;
	}

	async function sync(ids?: readonly number[]): Promise<boolean> {
		cancel();
		const token = epoch;
		const view = pane()?.itemsView;
		const library = pane()?.libraryView;
		if (win.closed) return false;
		if (!view) { last = []; notify(); return false; }
		const provider = view.rowProvider;
		const scope = () => view.collectionTreeRows?.map(row => row.id).join(',');
		const collection = scope();
		const sameTab = galleryTabGuard(win);
		const current = () => token === epoch && sameTab() && library?.isConnected !== false
			&& pane()?.libraryView === library && pane()?.itemsView === view
			&& view.rowProvider === provider && scope() === collection;
		// Share one bounded wait budget across dispatch and acknowledgement.
		// A timer also runs in background windows without animation frames.
		let remaining = 8;
		const waitForTree = async () => {
			while (current() && detached(view) && remaining-- > 0) {
				await new Promise<void>(resolve => {
					const timer = setTimeout(resolve, 16);
					wake = () => { clearTimeout(timer); resolve(); };
				});
				if (token === epoch) wake = undefined;
			}
		};
		pending = true;
		let success = false;
		try {
			if (detached(view)) await waitForTree();
			if (!current() || detached(view) || !ids) return false;
			if (matches(ids, read())) { success = true; return true; }
			if (!ids.length) await view.selection?.clearSelection?.();
			else if (view.selectItems) await view.selectItems([...ids], true, true);
			else if (ids.length === 1) await view.selectItem?.(ids[0]);
			if (current() && detached(view)) await waitForTree();
			success = current() && !detached(view) && matches(ids, read());
			return success;
		} catch (error) {
			if (token === epoch) report(error);
			return false;
		} finally {
			if (token === epoch) {
				pending = false;
				if (!success && !win.closed) notify();
			}
		}
	}

	return {
		select: (ids: readonly number[]) => sync(ids),
		read,
		reset() { cancel(); last = []; },
		onHostSelection() {
			if (pending) return;
			const view = pane()?.itemsView;
			if (view && detached(view)) void sync();
			else notify();
		},
	};
}
