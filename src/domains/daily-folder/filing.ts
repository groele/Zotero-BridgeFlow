import { tLocale } from '../../kernel/locale.ts';

interface Member {
	id: number;
	libraryID?: number;
	deleted?: boolean;
	inTrash?: boolean;
	isEditable?(): boolean;
	inCollection(id: number): boolean;
	addToCollection(id: number): void;
	removeFromCollection?(id: number): void;
	saveTx(): Promise<unknown>;
}

// A second filing must not treat a first writer's uncommitted membership as
// durable. Serialize per item, including rollback, across windows and dates.
const writers = new Map<string, Promise<boolean>>();

async function fileOnce(item: Member, target: number, library: number, canWrite: () => boolean) {
	if (!canWrite() || item.deleted || item.inTrash || item.isEditable?.() === false ||
		(item.libraryID !== undefined && item.libraryID !== library)) throw new Error('Item unavailable');
	if (item.inCollection(target)) return false;
	item.addToCollection(target);
	try {
		await item.saveTx();
		return true;
	} catch (error) {
		item.removeFromCollection?.(target);
		throw error;
	}
}

export async function fileMembers(items: readonly Member[], target: number, library: number, canWrite = () => true) {
	let added = 0;
	const failed: number[] = [];
	for (const item of items) {
		const key = library + ':' + item.id;
		const write = () => fileOnce(item, target, library, canWrite);
		const pending = (writers.get(key) ?? Promise.resolve(false)).then(write, write);
		writers.set(key, pending);
		try {
			if (await pending) added++;
		} catch {
			failed.push(item.id);
		} finally {
			if (writers.get(key) === pending) writers.delete(key);
		}
	}
	return { added, failed };
}

export function retryFiling(win: Window, ids: number[]): boolean {
	if (!ids.length || !win.confirm) return false;
	const detail = ids.join(', ');
	return win.confirm(tLocale(`归档失败 ${ids.length} 项（ID）：${detail}。重试失败项？`,
		`Failed to file ${ids.length} item(s): ${detail}. Retry these items?`, win.document));
}
