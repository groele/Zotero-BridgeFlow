import { tLocale } from '../../kernel/locale.ts';

interface Member {
	id: number;
	libraryID?: number;
	deleted?: boolean;
	inTrash?: boolean;
	isEditable?(): boolean;
	hasChanged?(): boolean;
	inCollection(id: number): boolean;
	addToCollection(id: number): void;
	removeFromCollection?(id: number): void;
	save?(options: { skipDateModifiedUpdate: true }): Promise<unknown>;
	saveTx(): Promise<unknown>;
}

interface FilingDatabase {
	executeTransaction<T>(action: () => Promise<T>): Promise<T>;
}

export interface AutomaticFiling {
	readonly signal: AbortSignal;
	active(item?: Member): boolean;
}

const RETRY_DELAYS = [60, 180, 450, 900, 1800, 3000];

function pauseForEdit(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise(resolve => {
		if (signal.aborted) { resolve(); return; }
		const finish = () => {
			clearTimeout(timer);
			signal.removeEventListener('abort', finish);
			resolve();
		};
		const timer = setTimeout(finish, ms);
		signal.addEventListener('abort', finish, { once: true });
	});
}

// A second filing must not treat a first writer's uncommitted membership as
// durable. Serialize per item, including rollback, across windows and dates.
const writers = new Map<string, Promise<boolean>>();

/** Observe the current queue tail only. Call outside any database transaction. */
export async function waitForFiling(libraryID: number, itemID: number): Promise<boolean> {
	if (!Number.isSafeInteger(libraryID) || libraryID < 1 || !Number.isSafeInteger(itemID) || itemID < 1) return false;
	const pending = writers.get(libraryID + ':' + itemID);
	if (!pending) return true;
	try {
		await pending;
		return true;
	} catch { return false; }
}

async function fileOnce(item: Member, target: number, library: number, canWrite: () => boolean, db?: FilingDatabase, auto?: AutomaticFiling) {
	const needsWrite = () => {
		if (auto && (auto.signal.aborted || !auto.active(item))) throw new Error('Filing cancelled');
		if (!canWrite() || item.deleted || item.inTrash || item.isEditable?.() === false ||
			(item.libraryID !== undefined && item.libraryID !== library)) throw new Error('Item unavailable');
		return !item.inCollection(target);
	};
	let added = false;
	const write = async (save: () => Promise<unknown>) => {
		if (!needsWrite()) return false;
		// Never commit someone else's pending changes along with the membership.
		if (item.hasChanged?.()) return null;
		item.addToCollection(target);
		added = true;
		await save();
		return true;
	};
	try {
		for (let attempt = 0; ; attempt++) {
			// Avoid empty transactions for already filed items and during an edit.
			if (!needsWrite()) return false;
			if (!auto || !item.hasChanged?.()) {
				const save = item.save?.bind(item);
				const result = db?.executeTransaction && save
					? await db.executeTransaction(() => write(() => save({ skipDateModifiedUpdate: true })))
					: await write(() => item.saveTx());
				if (result !== null) return result;
			}
			// Only a pending edit may retry. Yield outside the database transaction
			// while retaining this item's queue slot until success or cancellation.
			const delay = RETRY_DELAYS[attempt];
			if (!auto || delay === undefined) throw new Error('Item has unsaved changes');
			await pauseForEdit(delay, auto.signal);
		}
	} catch (error) {
		if (added && item.inCollection(target)) item.removeFromCollection?.(target);
		throw error;
	}
}

export async function fileMembers(items: readonly Member[], target: number, library: number, canWrite = () => true,
	db?: FilingDatabase, auto?: AutomaticFiling) {
	let added = 0;
	const failed: number[] = [];
	for (const item of items) {
		if (auto && (auto.signal.aborted || !auto.active())) break;
		const key = library + ':' + item.id;
		const write = () => fileOnce(item, target, library, canWrite, db, auto);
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
