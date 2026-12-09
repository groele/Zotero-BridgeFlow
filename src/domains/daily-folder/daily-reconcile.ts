import { isDailyLibraryWritable, resolveDailyLibraryID } from './collection-tree.ts';

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_RE = /^\d{4}-\d{2}$/;
const ISO_WEEK_RE = /^\d{4}-W\d{2}$/;
const ISO_YEAR_RE = /^\d{4}$/;

const inFlightReconcile = new Map<string, Promise<void>>();

async function getChildren(node: any): Promise<any[]> {
	if (!node) return [];
	if (typeof node.getChildCollections === 'function') {
		return (await node.getChildCollections()) || [];
	}
	return [];
}

async function isCollectionEmpty(coll: any): Promise<boolean> {
	const items = typeof coll.getChildItems === 'function' ? (coll.getChildItems(true) || []) : [];
	if (items.length > 0) return false;
	const subs = await getChildren(coll);
	return subs.length === 0;
}

async function moveItemsBetween(source: any, target: any): Promise<void> {
	if (!source || !target || source.id === target.id) return;
	const items: any[] = typeof source.getChildItems === 'function' ? (source.getChildItems(false) || []) : [];
	for (const item of items) {
		try {
			const inTarget = typeof item.inCollection === 'function' ? item.inCollection(target.id) : false;
			if (!inTarget && typeof item.addToCollection === 'function') {
				item.addToCollection(target.id);
			}
			if (typeof item.removeFromCollection === 'function') {
				item.removeFromCollection(source.id);
			}
			if (typeof item.saveTx === 'function') await item.saveTx();
		} catch { /* ignore individual item lock */ }
	}
}

async function mergeCollectionInto(z: any, source: any, target: any): Promise<void> {
	if (!source || !target || source.id === target.id) return;
	await moveItemsBetween(source, target);
	const sourceSubs = await getChildren(source);
	const targetSubs = await getChildren(target);
	for (const sub of sourceSubs) {
		const subName = String(sub?.name || '').trim();
		const match = targetSubs.find((t: any) => String(t?.name || '').trim() === subName);
		if (match) {
			await mergeCollectionInto(z, sub, match);
		} else if (sub && typeof sub.saveTx === 'function') {
			sub.parentID = target.id;
			await sub.saveTx();
			targetSubs.push(sub);
		}
	}
	if ((await isCollectionEmpty(source)) && typeof source.eraseTx === 'function') {
		try { await source.eraseTx(); } catch { /* ignore */ }
	}
}

async function ensureChild(z: any, parent: any, name: string, libraryID: number): Promise<any | null> {
	const kids = await getChildren(parent);
	const existing = kids.find((c: any) => String(c?.name || '').trim() === name);
	if (existing) return existing;
	if (typeof z?.Collection !== 'function') return null;
	const coll = new z.Collection();
	coll.name = name;
	coll.libraryID = libraryID;
	coll.parentID = parent.id;
	await coll.saveTx();
	return coll;
}

async function dedupeSiblings(z: any, nodes: any[]): Promise<any[]> {
	const byName = new Map<string, any>();
	const kept: any[] = [];
	const sorted = [...nodes].sort((a, b) => Number(a?.id || 0) - Number(b?.id || 0));
	for (const node of sorted) {
		const key = String(node?.name || '').trim();
		if (!key) continue;
		const canonical = byName.get(key);
		if (!canonical) {
			byName.set(key, node);
			kept.push(node);
		} else {
			await mergeCollectionInto(z, node, canonical);
		}
	}
	return kept;
}

async function relocateMisplacedDay(z: any, yearNode: any, dayNode: any, dayKey: string, libraryID: number): Promise<void> {
	const monthName = dayKey.slice(0, 7);
	const monthNode = await ensureChild(z, yearNode, monthName, libraryID);
	if (!monthNode) return;
	const monthDays = await getChildren(monthNode);
	const existingDay = monthDays.find((c: any) => String(c?.name || '').trim() === dayKey);
	if (existingDay) {
		await mergeCollectionInto(z, dayNode, existingDay);
	} else if (typeof dayNode.saveTx === 'function') {
		dayNode.parentID = monthNode.id;
		await dayNode.saveTx();
	}
}

export async function reconcileDailyFolderTree(
	win: Window,
	rootName = 'Daily Folder',
	explicitLibraryID?: number,
): Promise<void> {
	const z = (win as unknown as { Zotero?: { Collections?: any; Collection?: any } }).Zotero;
	if (!z?.Collections) return;
	const cleanRoot = String(rootName || 'Daily Folder').trim() || 'Daily Folder';
	const libraryID = explicitLibraryID && explicitLibraryID > 0 ? explicitLibraryID : resolveDailyLibraryID(win);
	if (!isDailyLibraryWritable(win, libraryID)) return;

	const lockKey = `${libraryID}:${cleanRoot}`;
	const pending = inFlightReconcile.get(lockKey);
	if (pending) return pending;

	const task = (async () => {
		const roots = (z.Collections.getByLibrary?.(libraryID) || []).filter(
			(c: any) => !c.parentID && String(c?.name || '').trim() === cleanRoot,
		);
		if (!roots.length) return;
		const [root] = await dedupeSiblings(z, roots);
		if (!root) return;

		const yearNodes = await dedupeSiblings(z, await getChildren(root));
		for (const yearNode of yearNodes) {
			const yName = String(yearNode?.name || '').trim();
			if (!ISO_YEAR_RE.test(yName)) continue;
			const yearChildren = await dedupeSiblings(z, await getChildren(yearNode));
			for (const child of yearChildren) {
				const cName = String(child?.name || '').trim();
				if (ISO_DAY_RE.test(cName)) {
					await relocateMisplacedDay(z, yearNode, child, cName, libraryID);
				} else if (ISO_WEEK_RE.test(cName)) {
					for (const wChild of await getChildren(child)) {
						const wName = String(wChild?.name || '').trim();
						if (ISO_DAY_RE.test(wName)) {
							await relocateMisplacedDay(z, yearNode, wChild, wName, libraryID);
						}
					}
					if ((await isCollectionEmpty(child)) && typeof child.eraseTx === 'function') {
						try { await child.eraseTx(); } catch { /* ignore */ }
					}
				}
			}
			const refreshedMonths = await dedupeSiblings(z, await getChildren(yearNode));
			for (const mNode of refreshedMonths) {
				if (ISO_MONTH_RE.test(String(mNode?.name || '').trim())) {
					await dedupeSiblings(z, await getChildren(mNode));
				}
			}
		}
	})();

	inFlightReconcile.set(lockKey, task);
	try {
		await task;
	} finally {
		if (inFlightReconcile.get(lockKey) === task) inFlightReconcile.delete(lockKey);
	}
}
