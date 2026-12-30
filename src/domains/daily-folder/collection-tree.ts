import { tLocale } from '../../kernel/locale.ts';
import { fileMembers, retryFiling, type AutomaticFiling } from './filing.ts';
import { resolveActivePaneLibraryID } from '../../services/host/host-queries.ts';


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
	if (!Number.isFinite(libraryID) || libraryID <= 0) return false;
	const libraries = (win as any).Zotero?.Libraries;
	if (!libraries?.get) return libraryID === libraries?.userLibraryID;
	try {
		const lib = libraries.get(libraryID);
		return !!lib && lib.editable !== false && lib.libraryType !== 'feed';
	} catch { return false; }
}

export function resolveDailyLibraryID(win: Window): number {
	const z = (win as any).Zotero;
	const pane = getWindowPane(win);
	const id = resolveActivePaneLibraryID(pane);
	if (typeof id === 'number' && id > 0) return id;
	return Number(z?.Libraries?.userLibraryID || 1);
}

function availableNode(node: any, libraryID: number): boolean {
	return !!node && !node.deleted && !node.inTrash && (node.libraryID === undefined || node.libraryID === libraryID);
}

/** Keep the original route across async saves, even if a collaborator moves or replaces a folder. */
export function dailyPathGuard(win: Window, libraryID: number, path: any[]) {
	const expected = path.map(node => ({
		node, id: node.id, key: node.key, name: node.name, parentID: node.parentID || false,
	}));
	return () => {
		if (win.closed || !isDailyLibraryWritable(win, libraryID)) return false;
		const collections = (win as any).Zotero?.Collections;
		return expected.every(entry => {
			const current = typeof collections?.get === 'function' ? collections.get(entry.id) : entry.node;
			return availableNode(current, libraryID) && current.id === entry.id && current.key === entry.key
				&& current.name === entry.name && (current.parentID || false) === entry.parentID;
		});
	};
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
		const existing = [...list].sort((a,b) => a.id-b.id).find((c) => availableNode(c, libraryID) && String(c.name || '').trim() === cleanName);
		if (existing) return existing;

		const coll = new z.Collection();
		coll.name = cleanName;
		coll.libraryID = libraryID;
		if (parentID) coll.parentID = parentID;
		// Selecting every new parent rebuilds the main tree during bulk imports.
		// Explicit navigation is handled once by the caller after the path exists.
		await coll.saveTx({ skipSelect: true });
		return coll;
	})();
	inFlightCollections.set(key, task);
	try {
		return await task;
	} finally {
		if (inFlightCollections.get(key) === task) inFlightCollections.delete(key);
	}
}

async function dailyPaths(win: Window, rootName: string, format: string, only?: string) {
	const library = resolveDailyLibraryID(win);
	const collections = (win as any).Zotero?.Collections;
	const roots = (collections?.getByLibrary?.(library) || []).filter((c: any) =>
		!c.parentID && String(c.name).trim() === (rootName.trim() || 'Daily Folder'));
	const paths = new Map<string, any[][]>();
	async function visit(path: any[]): Promise<void> {
		const children = await path.at(-1).getChildCollections?.() || [];
		for (const child of [...children].sort((a,b) => a.id-b.id)) {
			const name = String(child.name).trim();
			const day = parseDayKeyFromName(name, format);
			if (day) {
				if (only && only !== day) continue;
				const parsed = new Date(day + 'T00:00:00Z');
				if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== day) continue;
				const list = paths.get(day) ?? [];
				list.push([...path, child]);
				paths.set(day, list);
			} else if ((path.length === 1 && /^\d{4}$/.test(name) && (!only || only.startsWith(name))) ||
				(path.length === 2 && /^\d{4}-(?:W\d\d|\d\d)$/.test(name) && (!only || name.includes('W') || only.startsWith(name)))) {
				await visit([...path, child]);
			}
		}
	}
	for (const root of [...roots].sort((a,b) => a.id-b.id)) await visit([root]);
	return paths;
}

export async function scanExistingDailyDates(win: Window, rootName: string, dateFormat: string): Promise<Map<string, number>> {
	const found = new Map<string, number>();
	for (const [day, paths] of await dailyPaths(win, rootName, dateFormat)) {
		const ids = new Set<number>();
		for (const path of paths) for (const item of path.at(-1).getChildItems?.(true) || []) ids.add(item.id ?? item);
		found.set(day, ids.size);
	}
	return found;
}

export async function ensureDailyCollectionOnly(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
	explicitLibraryID?: number,
	auto?: AutomaticFiling,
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
		if (auto && (auto.signal.aborted || !auto.active())) return null;
		const list: any[] = parentID
			? (z.Collections.getByParent?.(parentID) || [])
			: (z.Collections.getByLibrary?.(libraryID) || []).filter((c: any) => !c.parentID);
		const had = list.some((c) => String(c?.name || '').trim() === seg.trim());
		const node = await ensureCollection(win, seg, parentID, libraryID);
		if (!availableNode(node, libraryID) || !isDailyLibraryWritable(win, libraryID)) return null;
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
	const key = formatIsoDateKey(date);
	const paths = (await dailyPaths(win, options.rootName, options.dateFormat, key)).get(key) ?? [];
	const unique = new Map<number, any>();
	for (const path of paths) for (const item of path.at(-1).getChildItems?.(false) || []) if (item?.id) unique.set(item.id, item);
	const items = [...unique.values()];
	return items.filter((it) => it && (typeof it.isRegularItem === 'function' ? it.isRegularItem() : !it.parentItemID && Boolean(it.id)));
}

export async function fileItemsToDailyCollection(
	win: Window,
	items: readonly any[],
	date: Date,
	options: DailyCollectionOptions,
	explicitLibraryID?: number,
	auto?: AutomaticFiling,
): Promise<{ failed: number[]; added: number; totalSelected: number; collection: any | null }> {
	const topItems = items.filter((it) =>
		it && (typeof it.isRegularItem === 'function' ? it.isRegularItem() : !it.parentItemID && Boolean(it.id))
		&& isDailyLibraryWritable(win, Number(it.libraryID || explicitLibraryID || 1)),
	);
	if (!topItems.length) {
		return { failed: [], added: 0, totalSelected: 0, collection: null };
	}
	const targetLibID = explicitLibraryID && explicitLibraryID > 0
		? explicitLibraryID
		: (Number(topItems[0]?.libraryID || 0) || resolveDailyLibraryID(win));
	if (!topItems.some(item => (item.libraryID === undefined || item.libraryID === targetLibID)
		&& !item.deleted && !item.inTrash && item.isEditable?.() !== false))
		return { failed: topItems.map(item => item.id), added: 0, totalSelected: topItems.length, collection: null };
	const ensured = await ensureDailyCollectionOnly(win, date, options, targetLibID, auto).catch(() => null);
	const target = ensured?.target ?? null;
	if (!target) {
		if (!auto) win.alert?.(tLocale('无法访问归档目录，未归档条目 ID ','Cannot access folder. Unfiled IDs ',win.document) + topItems.map(i=>i.id).join(', '));
		return { failed: topItems.map(i => i.id), added: 0, totalSelected: topItems.length, collection: null };
	}
	const canWrite = dailyPathGuard(win, targetLibID, ensured!.path);
	const db = (win as any).Zotero?.DB;
	const result = await fileMembers(topItems, target.id, targetLibID, canWrite, db, auto);
	if (!auto && retryFiling(win, result.failed)) {
		const failed = new Set(result.failed);
		const retry = await fileMembers(topItems.filter(i => failed.has(i.id)), target.id, targetLibID, canWrite, db);
		result.added += retry.added;
		result.failed = retry.failed;
		if (retry.failed.length) win.alert(retry.failed.join(', '));
	}
	return { ...result, totalSelected: topItems.length, collection: target };
}

export async function addSelectedItemsToDailyCollection(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
): Promise<{ failed: number[]; added: number; totalSelected: number; collection: any | null }> {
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
	const key = formatIsoDateKey(date);
	const paths = (await dailyPaths(win, rootName, dateFormat, key)).get(key) ?? [];
	return paths.find(path => path.length === 4 && path[1].name.trim() === key.slice(0,4)
		&& path[2].name.trim() === key.slice(0,7)) ?? paths[0] ?? null;
}

export async function gotoDailyCollection(
	win: Window,
	date: Date,
	options: DailyCollectionOptions & { createIfMissing: boolean },
): Promise<any | null> {
	const z = (win as any).Zotero;
	const pane = getWindowPane(win);
	if (!pane) return null;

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
			if (row?.ref?.id === node.id) {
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
