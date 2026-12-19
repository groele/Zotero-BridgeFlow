import { tLocale } from '../../kernel/locale.ts';
import { ensureCollection, isDailyLibraryWritable, resolveDailyLibraryID } from './collection-tree.ts';

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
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
	if (!coll.getChildItems || !coll.getChildCollections) return false;
	const items = typeof coll.getChildItems === 'function' ? (coll.getChildItems(true) || []) : [];
	if (items.length > 0) return false;
	const subs = await getChildren(coll);
	return subs.length === 0;
}

async function moveItemsBetween(source: any, target: any): Promise<void> {
	if (!source || !target || source.id === target.id) return;
	const items: any[] = typeof source.getChildItems === 'function' ? (source.getChildItems(false) || []) : [];
	for (const item of items) {
		if (!item.inCollection || !item.saveTx || !item.addToCollection || !item.removeFromCollection ||
			(item.libraryID && item.libraryID !== target.libraryID)) throw new Error('Invalid collection membership');
		if (!item.inCollection(target.id)) {
			item.addToCollection(target.id);
			await item.saveTx();
		}
		if (!item.inCollection(target.id)) throw new Error('Target membership unconfirmed');
		item.removeFromCollection(source.id);
		await item.saveTx();
	}
}

function isoWeekOfDay(day: string): string {
	const d = new Date(day + 'T00:00:00Z');
	const dayNum = d.getUTCDay() || 7;
	d.setUTCDate(d.getUTCDate() + 4 - dayNum);
	const weekYear = d.getUTCFullYear();
	const yearStart = new Date(Date.UTC(weekYear, 0, 1));
	const weekNum = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
	return `${weekYear}-W${String(weekNum).padStart(2, '0')}`;
}

function validWeekDay(weekPrefix: string, day: string): boolean {
	return ISO_WEEK_RE.test(weekPrefix) && validDay(day) && isoWeekOfDay(day) === weekPrefix;
}

function validChild(parent: any, name: string): boolean {
	const prefix = String(parent.name).trim();
	if (!parent.parentID) return ISO_YEAR_RE.test(name);
	if (ISO_YEAR_RE.test(prefix)) return name.startsWith(prefix + '-') && (ISO_MONTH_RE.test(name) || ISO_WEEK_RE.test(name) || validDay(name));
	if (ISO_MONTH_RE.test(prefix)) return name.startsWith(prefix + '-') && validDay(name);
	if (ISO_WEEK_RE.test(prefix)) return validWeekDay(prefix, name);
	return false;
}

function validDay(day: string): boolean {
	const date = new Date(day + 'T00:00:00Z');
	return ISO_DAY_RE.test(day) && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day;
}

async function mergeCollectionInto(z: any, source: any, target: any): Promise<void> {
	if (!source || !target || source.id === target.id) return;
	await moveItemsBetween(source, target);
	const sourceSubs = await getChildren(source);
	const targetSubs = await getChildren(target);
	for (const sub of sourceSubs) {
		const subName = String(sub?.name || '').trim();
		if (!validChild(target, subName)) continue;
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
		await source.eraseTx();
	}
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

async function relocateMisplacedDay(win: Window, z: any, yearNode: any, dayNode: any, dayKey: string, libraryID: number): Promise<void> {
	const dayYear = dayKey.slice(0, 4);
	const targetYearNode = dayYear === String(yearNode?.name || '').trim()
		? yearNode
		: (yearNode?.parentID ? await ensureCollection(win, dayYear, yearNode.parentID, libraryID) : null);
	if (!targetYearNode) return;
	const monthName = dayKey.slice(0, 7);
	const monthNode = await ensureCollection(win, monthName, targetYearNode.id, libraryID);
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

		const yearNodes = await dedupeSiblings(z, (await getChildren(root)).filter(c => validChild(root, String(c.name).trim())));
		for (const yearNode of yearNodes) {
			const yName = String(yearNode?.name || '').trim();
			if (!ISO_YEAR_RE.test(yName)) continue;
			const yearChildren = await dedupeSiblings(z, (await getChildren(yearNode)).filter(c => validChild(yearNode, String(c.name).trim())));
			for (const child of yearChildren) {
				const cName = String(child?.name || '').trim();
				if (ISO_DAY_RE.test(cName)) {
					await relocateMisplacedDay(win, z, yearNode, child, cName, libraryID);
				} else if (ISO_WEEK_RE.test(cName)) {
					for (const wChild of await getChildren(child)) {
						const wName = String(wChild?.name || '').trim();
						if (validChild(child, wName)) {
							await relocateMisplacedDay(win, z, yearNode, wChild, wName, libraryID);
						}
					}
					if ((await isCollectionEmpty(child)) && typeof child.eraseTx === 'function') {
						await child.eraseTx();
					}
				}
			}
			const refreshedMonths = await dedupeSiblings(z, (await getChildren(yearNode)).filter(c => validChild(yearNode, String(c.name).trim())));
			for (const mNode of refreshedMonths) {
				if (ISO_MONTH_RE.test(String(mNode?.name || '').trim())) {
					await dedupeSiblings(z, (await getChildren(mNode)).filter(c => validChild(mNode, String(c.name).trim())));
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

export async function reviewDailyRepair(win: Window, rootName: string) {
	const libraryID = resolveDailyLibraryID(win);
	const t = (zh:string,en:string) => tLocale(zh,en,win.document);
	if (!isDailyLibraryWritable(win,libraryID)) return win.alert(t('当前文库只读','Read-only library'));
	const z = (win as unknown as { Zotero: { Collections: {getByLibrary(id:number): {name:string;parentID:number;id:number}[]} } }).Zotero;
	const root = rootName.trim() || 'Daily Folder';
	const roots = (z.Collections.getByLibrary(libraryID) || []).filter(c => !c.parentID && c.name.trim() === root);
	const lines:string[]=[];
	async function inspect(nodes: typeof roots, prefix:string) {
		const seen=new Map<string,number>();
		for (const node of [...nodes].sort((a,b)=>a.id-b.id)) {
			const name=node.name.trim();
			const path=prefix+'/'+name;
			const previous=seen.get(name);
			if(previous) lines.push(path+' #'+node.id+' → #'+previous);
			else seen.set(name,node.id);
			if(validDay(name) && !prefix.endsWith('/'+name.slice(0,7))) lines.push(path+' → '+name.slice(0,7)+'/'+name);
			if(ISO_WEEK_RE.test(name)) lines.push(path+' → '+t('迁移日期后移除空周目录','Remove week if empty after migration'));
			if(!validDay(name)) await inspect((await getChildren(node)).filter(c=>validChild(node,String(c.name).trim())),path);
		}
	}
	await inspect(roots,'');
	if(!lines.length) return win.alert(t('没有发现需要整理的目录','No repairs needed'));
	if(!win.confirm(t('合并同名日期目录并移除空壳。请先备份 Zotero 文库。','Merge duplicate date folders and remove empty shells. Back up Zotero first.')+'\n'+lines.join('\n'))) return;
	try {
		await reconcileDailyFolderTree(win,root,libraryID);
		win.alert(t('整理结束，请复核目录。','Repair finished. Review the folders.'));
	} catch(error) {win.alert(t('整理中断，请核对已完成的操作。','Repair interrupted. Check completed changes.')+String(error));}
}
