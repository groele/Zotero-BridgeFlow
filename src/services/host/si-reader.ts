import { findHostTab, isReaderClosedOrUninitialized } from './host-queries.ts';

interface TabWindow extends Window {
	Zotero_Tabs?: {
		selectedID?: string;
		select?(tab: string, reopening: boolean): unknown;
		getTabIDByItemID?(id: number): string | undefined;
		getLoadPromise?(tab: string): Promise<unknown> | null;
	};
}

interface ReaderInstance {
	itemID: number;
	tabID?: string;
	_window?: TabWindow;
	_initPromise?: Promise<unknown>;
	_waitForReader?(): Promise<unknown>;
	navigate?(location: { pageIndex: number }): unknown;
}

interface ReaderHost {
	getMainWindows?(): TabWindow[];
	Reader?: {
		getByTabID?(tab: string): ReaderInstance | undefined;
		open(id: number, location: { pageIndex: number }, options: {
			window: Window; openInWindow: false; openInBackground: true;
		}): Promise<ReaderInstance | undefined | false | null>;
	};
}

interface Destination { win: Window; tab: string; reader: object }

/** Open a single numbered page and keep the actual reader identity for SI return navigation. */
export async function openSiPage(
	origin: Window, fromTab: string, id: number, pageIndex: number, signal: AbortSignal, enabled: () => boolean,
): Promise<Destination | null> {
	const host = (globalThis as unknown as { Zotero?: ReaderHost }).Zotero;
	const api = host?.Reader;
	const tabs = (origin as TabWindow).Zotero_Tabs;
	if (!api?.open || !fromTab || !tabs || !Number.isSafeInteger(id) || id < 1 ||
		!Number.isSafeInteger(pageIndex) || pageIndex < 0) return null;

	let expired = false;
	const live = () => !expired && !signal.aborted && !origin.closed && enabled();
	if (!live() || tabs.selectedID !== fromTab) return null;
	const run = async (): Promise<Destination | null> => {
		const location = { pageIndex };
		const unloaded = tabs.getTabIDByItemID?.(id);
		const windows = host?.getMainWindows?.() ?? [];
		const selectedBefore = new Map(windows.map(win => [win, win.Zotero_Tabs?.selectedID]));
		let reader = await api.open(id, location, { window: origin, openInWindow: false, openInBackground: true });
		if (!live() || reader === false || reader === null) return null;

		// Zotero can select an unloaded tab, schedule its load and return undefined.
		// Only accept that selected tab after the load, never an arbitrary reader of this item.
		if (reader === undefined) {
			const selected = tabs.selectedID;
			if (!selected || (unloaded && unloaded !== selected) || (selected === fromTab && !unloaded)) return null;
			await tabs.getLoadPromise?.(selected);
			if (!live() || tabs.selectedID !== selected) return null;
			reader = api.getByTabID?.(selected);
			if (reader?.tabID !== selected || (reader._window && reader._window !== origin)) return null;
		}

		const tab = reader.tabID;
		if (!tab || reader.itemID !== id || isReaderClosedOrUninitialized(reader)) return null;
		const win = reader._window ?? windows.find(w => findHostTab(w, tab)) ?? (origin as TabWindow);
		const targetTabs = win.Zotero_Tabs;
		let selectedTarget = false;
		const valid = () => {
			if (!live() || win.closed || !targetTabs || isReaderClosedOrUninitialized(reader) ||
				reader.itemID !== id || reader.tabID !== tab || (reader._window && reader._window !== win)) return false;
			if (tabs.selectedID !== fromTab && !(origin === win && tabs.selectedID === tab)) return false;
			if (win !== origin && targetTabs.selectedID !== tab && targetTabs.selectedID !== selectedBefore.get(win)) return false;
			if (selectedTarget && targetTabs.selectedID !== tab) return false;
			selectedTarget ||= targetTabs.selectedID === tab;
			return !api.getByTabID || api.getByTabID(tab) === reader;
		};
		if (!targetTabs || !valid()) return null;
		await (reader._initPromise ?? reader._waitForReader?.());
		if (!valid()) return null;
		if (targetTabs.selectedID !== tab) {
			await targetTabs.select?.(tab, true);
			if (!valid() || targetTabs.selectedID !== tab) return null;
		}
		if (reader.navigate && await reader.navigate(location) === false) return null;
		return valid() && targetTabs.selectedID === tab ? { win, tab, reader } : null;
	};

	let cancel: () => void = () => {};
	const cancelled = new Promise<null>(resolve => { cancel = () => { expired = true; resolve(null); }; });
	const timer = setTimeout(cancel, 15000);
	signal.addEventListener('abort', cancel, { once: true });
	try { return await Promise.race([run(), cancelled]); }
	catch { return null; }
	finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', cancel);
	}
}
