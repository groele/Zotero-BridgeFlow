import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { ensureCustomTabIconStyle } from '../../../services/custom-tab-icon.ts';
import { locateItemInZoteroLibrary } from '../../../services/item-resolution.ts';
import { mountCitationOverview } from './citation-overview-panel.ts';
import { OverviewReadError, readOverviewSnapshot } from '../ipc/overview-reader.ts';

const TAB_TYPE = 'bridgeflow-citation-overview';
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="1" y="8" width="3.5" height="7" rx="1" fill="#699bea"/><rect x="6.25" y="1" width="3.5" height="14" rx="1" fill="#3973cd"/><rect x="11.5" y="5" width="3.5" height="10" rx="1" fill="#39a98c"/></svg>';

interface TabHost {
	add(options: { type: string; title: string; data: { icon: string }; select: boolean; onClose(): void }): { id: string; container?: HTMLElement };
	close(id: string): void;
	select(id: string): void;
	rename?(id: string, title: string): Promise<void> | void;
}

type OverviewPage = {
	win: Window;
	session: string;
	container: HTMLElement;
	focus(): void;
	update(snapshot: CitationSnapshotPayload, force?: boolean): void;
	contains(id: number): boolean;
	close(): void;
};

function snapshotFor(snapshot: CitationSnapshotPayload, session: string): CitationSnapshotPayload | undefined {
	if (snapshot.activeSessionID === session) return snapshot;
	const other = snapshot.sessions?.find(doc => doc.sessionID === session);
	if (!other) return undefined;
	return {
		activeSessionID: session, activeDocumentName: other.documentName, byItemID: other.byItemID,
		totalCitedCount: other.totalCitedCount, citedItemIDs: [...other.byItemID.keys()],
		orphans: other.orphans, delayCitationUpdates: other.delayCitationUpdates, isSyncing: snapshot.isSyncing,
	};
}

function sameData(a: CitationSnapshotPayload, b: CitationSnapshotPayload): boolean {
	if (a.activeDocumentName !== b.activeDocumentName || a.byItemID.size !== b.byItemID.size
		|| a.orphans?.length !== b.orphans?.length || a.isSyncing !== b.isSyncing
		|| a.delayCitationUpdates !== b.delayCitationUpdates) return false;
	for (const [id, entry] of a.byItemID) {
		const next = b.byItemID.get(id);
		if (!next || entry.ordinal !== next.ordinal || entry.occurrences !== next.occurrences || entry.shortText !== next.shortText) return false;
	}
	return true;
}

// Pages belong to the Word module, not to a library sidebar that Zotero can recreate.
export class CitationOverviewTabs {
	private readonly pages = new Set<OverviewPage>();
	private readonly mount: typeof mountCitationOverview;

	constructor(mount = mountCitationOverview) { this.mount = mount; }

	open(doc: Document, snapshot: CitationSnapshotPayload, zh: boolean, copy: (text: string) => boolean): boolean {
		const win = doc.defaultView as (Window & typeof globalThis & { Zotero_Tabs?: TabHost }) | null;
		const tabs = win?.Zotero_Tabs;
		const session = snapshot.activeSessionID;
		if (!win || win.closed || !tabs?.add || !tabs.close || !tabs.select || !session) return false;
		for (const old of this.pages) {
			if (old.win !== win || old.session !== session) continue;
			if (old.container.isConnected !== false) {
				try { old.focus(); old.update(snapshot); return true; } catch { /* stale native tab */ }
			}
			old.close();
		}
		const title = (s: CitationSnapshotPayload) => (zh ? '引文概览' : 'Citation overview') + ' · ' + (s.activeDocumentName || 'Word');
		const life = new (win.AbortController ?? AbortController)();
		let view: ReturnType<typeof mountCitationOverview> | undefined;
		let page: OverviewPage | undefined;
		let id = '';
		const dispose = (closeTab: boolean) => {
			if (life.signal.aborted) return;
			life.abort();
			if (page) this.pages.delete(page);
			view?.dispose();
			if (closeTab && id && !win.closed) {
				try { tabs.close(id); } catch { /* tab already removed */ }
			}
		};
		try {
			ensureCustomTabIconStyle(doc, TAB_TYPE, ICON);
			const tab = tabs.add({ type: TAB_TYPE, title: title(snapshot), data: { icon: TAB_TYPE }, select: true, onClose: () => dispose(false) });
			id = tab?.id;
			if (!id || !tab.container || life.signal.aborted) { dispose(true); return false; }
			const container = tab.container;
			Object.assign(container.style, { display: 'flex', minWidth: '0', minHeight: '0', overflow: 'hidden' });
			const locate = async (itemID: number) => await locateItemInZoteroLibrary(itemID, { win })
				|| (!life.signal.aborted && await locateItemInZoteroLibrary(itemID, { win, switchCollection: true }));
			let last = snapshot;
			let displayed = snapshot;
			let readAt: string | undefined;
			let revision = 0;
			const reload = async (signal: AbortSignal) => {
				const before = revision;
				const next = await readOverviewSnapshot(displayed, signal);
				if (life.signal.aborted || signal.aborted || before !== revision || !view) throw new OverviewReadError('changed');
				const time = new Date().toLocaleTimeString(zh ? 'zh-CN' : 'en-US');
				await view.refresh({ snapshot: next, zh, locate, copy, reload, readAt: time }, signal);
				if (life.signal.aborted || signal.aborted || before !== revision) throw new OverviewReadError('changed');
				displayed = next;
				readAt = time;
			};
			view = this.mount(container, { snapshot, zh, locate, copy, reload });
			page = {
				win, session, container,
				contains: id => displayed.byItemID.has(id),
				close: () => dispose(true),
				focus: () => tabs.select(id),
				update: (next, force) => {
					const same = sameData(last, next);
					if (!force && same) return;
					revision++;
					if (next.activeDocumentName !== last.activeDocumentName) {
						void Promise.resolve(tabs.rename?.(id, title(next))).catch(() => {});
					}
					if (!same) { displayed = next; readAt = undefined; }
					last = next;
					void view?.refresh({ snapshot: displayed, zh, locate, copy, reload, readAt });
				},
			};
			this.pages.add(page);
			win.addEventListener('unload', () => dispose(false), { once: true, signal: life.signal });
			return true;
		} catch { dispose(true); return false; }
	}

	sync(snapshot: CitationSnapshotPayload, changed?: readonly number[]): void {
		for (const page of this.pages) {
			const next = snapshotFor(snapshot, page.session);
			if (!next) { page.close(); continue; }
			if (changed?.length && !changed.some(id => page.contains(id))) continue;
			page.update(next, changed !== undefined);
		}
	}

	closeAll(): void {
		for (const page of this.pages) page.close();
	}
}
