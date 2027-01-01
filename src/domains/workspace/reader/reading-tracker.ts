import { librarySelected } from '../../../services/host/library-tabs.ts';
import { findHostTab, readReaderPageMetricsByTabID } from '../../../services/host/index.ts';
import { formatReadingProgress as sharedFormatReadingProgress } from '../../../services/reading-stats.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

export interface ReadingTrackOptions {
	overrideKey?: string;
	overrideLastPage?: number;
	overrideTotalPages?: number;
	idleCutoffMs?: number;
	lastActivityAt?: number;
	now?: number;
	allowUnfocused?: boolean;
	onPageChanged?: (page: number) => void;
}

export function readReaderPageMetrics(tabID: string): { page: number; total: number } {
	const { page, total } = readReaderPageMetricsByTabID(tabID);
	return { page, total };
}

// A timer tick needs only the selected attachment, not a projection of all tabs and notes.
export function selectedReader(win: Window & { Zotero_Tabs?: { selectedID?: string } }) {
	const tabID = win.Zotero_Tabs?.selectedID;
	if (!tabID || librarySelected(win)) return null;
	const tab = findHostTab(win, tabID);
	const id = Number(tab?.data?.itemID);
	if (!tab?.type.startsWith('reader') || !Number.isSafeInteger(id) || id <= 0) return null;
	return { tabID, key: 'item:' + id, type: tab.type, virtual: false };
}

export function trackActiveReaderProgress(
	win: Window,
	store: WorkspaceStateStore,
	tracked: readonly { tabID: string; key: string; type: string; virtual: boolean }[] | undefined,
	elapsedSeconds: number,
	options: ReadingTrackOptions = {},
): boolean {
	const doc = win.document as Document | undefined;
	if (!options.allowUnfocused && typeof doc?.hasFocus === 'function' && !doc.hasFocus()) return false;
	const now = options.now ?? Date.now();
	const idleExpired = Boolean(
		options.idleCutoffMs && options.idleCutoffMs > 0
		&& options.lastActivityAt && (now - options.lastActivityAt) > options.idleCutoffMs,
	);

	if (options.overrideKey) {
		if (idleExpired || options.overrideKey.startsWith('tab:')) return false;
		const prevText = sharedFormatReadingProgress(store.state.readingProgress[options.overrideKey]).text;
		store.touchViewed(options.overrideKey, now);
		const next = store.updateReadingProgress(
			options.overrideKey,
			elapsedSeconds,
			options.overrideLastPage,
			options.overrideTotalPages,
		);
		return elapsedSeconds > 0 || sharedFormatReadingProgress(next).text !== prevText;
	}

	const selectedID = String((win as any).Zotero_Tabs?.selectedID || '');
	if (!selectedID || librarySelected(win)) return false;
	const current = tracked ? tracked.find((t) => !t.virtual && t.tabID === selectedID) : selectedReader(win);
	if (!current || current.key.startsWith('tab:') || !current.type.startsWith('reader')) return false;

	const prevProg = store.state.readingProgress[current.key];
	const prevText = sharedFormatReadingProgress(prevProg).text;
	const { page, total } = readReaderPageMetrics(selectedID);
	const pageFlipped = page > 0 && prevProg?.lastPage !== page;
	if (pageFlipped) options.onPageChanged?.(page);
	if (idleExpired && !pageFlipped) return false;

	store.touchViewed(current.key, now);
	const next = store.updateReadingProgress(current.key, elapsedSeconds, page, total);
	return elapsedSeconds > 0 || sharedFormatReadingProgress(next).text !== prevText;
}
