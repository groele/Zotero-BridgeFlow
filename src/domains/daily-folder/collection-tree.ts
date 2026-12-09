import { resolveActivePaneLibraryID } from '../../services/host/host-queries.ts';
import { reconcileDailyFolderTree } from './daily-reconcile.ts';

export type DailyHierarchyMode = 'year-month-day' | 'year-week-day' | 'year-day';

export interface DailyCollectionOptions {
	readonly rootName: string;
	readonly dateFormat: string;
	readonly hierarchyMode?: DailyHierarchyMode;
}

export function formatIsoWeek(date: Date): string {
	const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const dayNum = d.getUTCDay() || 7;
	d.setUTCDate(d.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
	const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
	return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function buildDailyPathSegments(date: Date, _dateFormat = 'YYYY-MM-DD', _mode: DailyHierarchyMode = 'year-month-day'): string[] {
	const yyyy = String(date.getFullYear());
	const mm = String(date.getMonth() + 1).padStart(2, '0');
	const dd = String(date.getDate()).padStart(2, '0');
	return [yyyy, `${yyyy}-${mm}`, `${yyyy}-${mm}-${dd}`];
}

export function formatDailyDate(date: Date, format = 'YYYY-MM-DD'): string {
	const yyyy = String(date.getFullYear());
	const mm = String(date.getMonth() + 1).padStart(2, '0');
	const dd = String(date.getDate()).padStart(2, '0');
	const tpl = (format || 'YYYY-MM-DD').trim() || 'YYYY-MM-DD';
	return tpl.replace(/YYYY/g, yyyy).replace(/MM/g, mm).replace(/DD/g, dd);
}

export function formatIsoDateKey(date: Date): string {
	return formatDailyDate(date, 'YYYY-MM-DD');
}

function parseDayKeyFromName(name: string, dateFormat: string): string | null {
	const trimmed = name.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
	const escaped = (dateFormat || 'YYYY-MM-DD')
		.trim()
		.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
		.replace('YYYY', '(\\d{4})')
		.replace('MM', '(\\d{2})')
		.replace('DD', '(\\d{2})');
	const m = new RegExp(`^${escaped}$`).exec(trimmed);
	if (!m || m.length < 4) return null;
	const tokens = [...(dateFormat || 'YYYY-MM-DD').matchAll(/YYYY|MM|DD/g)].map((t) => t[0]);
	const map: Record<string, string> = {};
	tokens.forEach((tok, idx) => {
		if (m[idx + 1]) map[tok] = m[idx + 1];
	});
	if (!map.YYYY || !map.MM || !map.DD) return null;
	return `${map.YYYY}-${map.MM}-${map.DD}`;
}

const inFlightCollections = new Map<string, Promise<any | null>>();

function getWindowPane(win: Window): any {
	return (win as any).ZoteroPane || (win as any).Zotero?.getActiveZoteroPane?.();
}

export function isDailyLibraryWritable(win: Window, libraryID: number): boolean {
	const lib = (win as any).Zotero?.Libraries?.get?.(libraryID);
	if (!lib) return true;
	return lib.editable !== false && lib.libraryType !== 'feed';
}

export function resolveDailyLibraryID(win: Window): number {
	const z = (win as any).Zotero;
	const pane = getWindowPane(win);
	const id = resolveActivePaneLibraryID(pane);
	if (typeof id === 'number' && id > 0) return id;
	return Number(z?.Libraries?.userLibraryID || 1);
}

export async function ensureCollection(
	win: Window,
	name: string,
	parentID: number | null,
	libraryID: number,
): Promise<any | null> {
	const z = (win as any).Zotero;
	const cleanName = String(name || '').trim();
	if (!cleanName || !z?.Collections || !isDailyLibraryWritable(win, libraryID)) return null;
	const key = `${libraryID}:${parentID ?? 0}:${cleanName}`;
	const pending = inFlightCollections.get(key);
	if (pending) return pending;

	const task = (async () => {
		const list: any[] = parentID
			? (z.Collections.getByParent?.(parentID) || [])
			: (z.Collections.getByLibrary?.(libraryID) || []).filter((c: any) => !c.parentID);
		const existing = list.find((c) => String(c?.name || '').trim() === cleanName);
		if (existing) return existing;

		const coll = new z.Collection();
		coll.name = cleanName;
		coll.libraryID = libraryID;
		if (parentID) coll.parentID = parentID;
		await coll.saveTx();
		return coll;
	})();
	inFlightCollections.set(key, task);
	try {
		return await task;
	} finally {
		if (inFlightCollections.get(key) === task) inFlightCollections.delete(key);
	}
}

export async function scanExistingDailyDates(
	win: Window,
	rootName: string,
	dateFormat: string,
): Promise<Map<string, number>> {
	const found = new Map<string, number>();
	const z = (win as any).Zotero;
	if (!z?.Collections) return found;
	const cleanRoot = String(rootName || 'Daily Folder').trim() || 'Daily Folder';
	const libraryID = resolveDailyLibraryID(win);
	await reconcileDailyFolderTree(win, cleanRoot, libraryID);
	const roots: any[] = (z.Collections.getByLibrary?.(libraryID) || []).filter(
		(c: any) => !c.parentID && String(c?.name || '').trim() === cleanRoot,
	);
	const root = roots[0];
	if (!root) return found;

	const collectFromNode = async (node: any, depth: number) => {
		if (!node || depth > 3) return;
		const children: any[] = (await node.getChildCollections?.()) || [];
		for (const child of children) {
			const key = parseDayKeyFromName(String(child?.name || ''), dateFormat);
			if (key) {
				const count = typeof child.getChildItems === 'function'
					? Number(child.getChildItems(true)?.length || 0)
					: 0;
				found.set(key, (found.get(key) ?? 0) + count);
			} else if (depth < 3) {
				await collectFromNode(child, depth + 1);
			}
		}
	};
	await collectFromNode(root, 1);
	return found;
}

export async function ensureDailyCollectionOnly(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
	explicitLibraryID?: number,
): Promise<{ path: any[]; target: any; createdCount: number } | null> {
	const z = (win as any).Zotero;
	if (!z?.Collections) return null;
	const libraryID = explicitLibraryID && explicitLibraryID > 0 ? explicitLibraryID : resolveDailyLibraryID(win);
	if (!isDailyLibraryWritable(win, libraryID)) return null;
	const segments = [options.rootName, ...buildDailyPathSegments(date, options.dateFormat, options.hierarchyMode)];
	let parentID: number | null = null;
	const path: any[] = [];
	let createdCount = 0;
	for (const seg of segments) {
		const list: any[] = parentID
			? (z.Collections.getByParent?.(parentID) || [])
			: (z.Collections.getByLibrary?.(libraryID) || []).filter((c: any) => !c.parentID);
		const had = list.some((c) => String(c?.name || '') === seg);
		const node = await ensureCollection(win, seg, parentID, libraryID);
		if (!node) return null;
		if (!had) createdCount++;
		path.push(node);
		parentID = node.id;
	}
	return { path, target: path[path.length - 1], createdCount };
}

export async function getDailyCollectionItems(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
): Promise<any[]> {
	const path = await findDailyCollectionPath(win, date, options.rootName, options.dateFormat, options.hierarchyMode);
	const target = path?.[path.length - 1];
	if (!target || typeof target.getChildItems !== 'function') return [];
	const items: any[] = target.getChildItems(false) || [];
	return items.filter((it) => it && (typeof it.isRegularItem === 'function' ? it.isRegularItem() : !it.parentItemID && Boolean(it.id)));
}

export async function fileItemsToDailyCollection(
	win: Window,
	items: readonly any[],
	date: Date,
	options: DailyCollectionOptions,
	explicitLibraryID?: number,
): Promise<{ added: number; totalSelected: number; collection: any | null }> {
	const topItems = items.filter((it) =>
		it && (typeof it.isRegularItem === 'function' ? it.isRegularItem() : !it.parentItemID && Boolean(it.id))
		&& isDailyLibraryWritable(win, Number(it.libraryID || 0)),
	);
	if (!topItems.length) {
		return { added: 0, totalSelected: 0, collection: null };
	}
	const targetLibID = explicitLibraryID && explicitLibraryID > 0
		? explicitLibraryID
		: (Number(topItems[0]?.libraryID || 0) || resolveDailyLibraryID(win));
	const ensured = await ensureDailyCollectionOnly(win, date, options, targetLibID);
	const target = ensured?.target ?? null;
	if (!target) {
		return { added: 0, totalSelected: topItems.length, collection: null };
	}
	let added = 0;
	for (const item of topItems) {
		try {
			if (item.libraryID && Number(item.libraryID) !== targetLibID) continue;
			const inColl = typeof item.inCollection === 'function' ? item.inCollection(target.id) : false;
			if (!inColl && typeof item.addToCollection === 'function') {
				item.addToCollection(target.id);
				if (typeof item.saveTx === 'function') await item.saveTx();
				added++;
			}
		} catch { /* ignore individual item lock */ }
	}
	return { added, totalSelected: topItems.length, collection: target };
}

export async function addSelectedItemsToDailyCollection(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
): Promise<{ added: number; totalSelected: number; collection: any | null }> {
	const pane = getWindowPane(win);
	const selected: any[] = pane?.getSelectedItems?.() || [];
	return fileItemsToDailyCollection(win, selected, date, options);
}

export async function findDailyCollectionPath(
	win: Window,
	date: Date,
	rootName: string,
	dateFormat: string,
	hierarchyMode: DailyHierarchyMode = 'year-month-day',
): Promise<any[] | null> {
	const z = (win as any).Zotero;
	if (!z?.Collections) return null;
	const cleanRoot = String(rootName || 'Daily Folder').trim() || 'Daily Folder';
	const libraryID = resolveDailyLibraryID(win);
	let current = (z.Collections.getByLibrary?.(libraryID) || []).find(
		(c: any) => !c.parentID && String(c?.name || '').trim() === cleanRoot,
	);
	if (!current) return null;
	const path: any[] = [current];
	for (const seg of buildDailyPathSegments(date, dateFormat, hierarchyMode)) {
		const next = ((await current.getChildCollections?.()) || []).find((c: any) => String(c?.name || '').trim() === seg);
		if (!next) return null;
		path.push(next);
		current = next;
	}
	return path;
}

export async function gotoDailyCollection(
	win: Window,
	date: Date,
	options: DailyCollectionOptions & { createIfMissing: boolean },
): Promise<any | null> {
	const z = (win as any).Zotero;
	const pane = getWindowPane(win);
	if (!pane) return null;

	await reconcileDailyFolderTree(win, options.rootName);
	let path = await findDailyCollectionPath(win, date, options.rootName, options.dateFormat, options.hierarchyMode);
	if (!path && options.createIfMissing) {
		path = (await ensureDailyCollectionOnly(win, date, options))?.path ?? null;
	}
	if (!path) return null;

	const target = path[path.length - 1];
	const view = pane.collectionsView;
	if (typeof view?.selectCollection === 'function') {
		await view.selectCollection(target.id);
		return target;
	}
	if (typeof view?.selectByID === 'function') {
		await view.selectByID(target.id, true);
		return target;
	}
	if (typeof pane.setSelectedCollection === 'function') {
		await pane.setSelectedCollection(target.id);
		return target;
	}
	if (!view?.getRow || !view?.selection) return target;

	let cursor = 0;
	for (let p = 0; p < path.length; p++) {
		const node = path[p];
		for (let i = cursor; i < view.rowCount; i++) {
			const row = view.getRow(i);
			if (row?.ref?.id === node.id || row?.ref?.name === node.name) {
				if (p < path.length - 1 && view.isContainer?.(i) && !view.isContainerOpen?.(i)) {
					view.toggleOpenState(i);
					await z.Promise?.delay?.(160);
				}
				if (p === path.length - 1) {
					view.selection.select(i);
					return target;
				}
				cursor = i + 1;
				break;
			}
		}
	}
	return target;
}
