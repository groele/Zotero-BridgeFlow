import { isItemWritable, isRegularValidItem } from './item-resolution.ts';
import { readRemarkFromExtra, syncItemRemarkToExtra, upsertRemarkInExtra } from './item-remark-sync.ts';

export interface BriefNoteUndoRecord {
	readonly itemID: number;
	readonly uid: string;
	readonly previousText: string;
	readonly nextText: string;
	readonly timestamp: number;
}

const MAX_UNDO_ENTRIES = 30;

export class BriefNoteUndoBuffer {
	private readonly stack: BriefNoteUndoRecord[] = [];

	record(entry: BriefNoteUndoRecord): void {
		if (entry.previousText === entry.nextText) return;
		const top = this.stack[this.stack.length - 1];
		if (top && top.itemID === entry.itemID && Math.abs(entry.timestamp - top.timestamp) < 1500) {
			this.stack[this.stack.length - 1] = {
				...top,
				nextText: entry.nextText,
				timestamp: entry.timestamp,
			};
			return;
		}
		this.stack.push(entry);
		if (this.stack.length > MAX_UNDO_ENTRIES) {
			this.stack.splice(0, this.stack.length - MAX_UNDO_ENTRIES);
		}
	}

	peekForItem(itemID: number): BriefNoteUndoRecord | undefined {
		for (let i = this.stack.length - 1; i >= 0; i -= 1) {
			if (this.stack[i].itemID === itemID) return this.stack[i];
		}
		return undefined;
	}

	popForItem(itemID: number): BriefNoteUndoRecord | undefined {
		for (let i = this.stack.length - 1; i >= 0; i -= 1) {
			if (this.stack[i].itemID === itemID) {
				const [removed] = this.stack.splice(i, 1);
				return removed;
			}
		}
		return undefined;
	}

	popLatest(): BriefNoteUndoRecord | undefined {
		return this.stack.pop();
	}

	size(): number {
		return this.stack.length;
	}

	clear(): void {
		this.stack.length = 0;
	}
}

let sharedUndoBuffer = new BriefNoteUndoBuffer();

export function getSharedBriefNoteUndoBuffer(): BriefNoteUndoBuffer {
	return sharedUndoBuffer;
}

export function resetSharedBriefNoteUndoBuffer(): void {
	sharedUndoBuffer = new BriefNoteUndoBuffer();
}

export interface BriefNoteMigrationStore {
	getItemRemark(itemID: number): string;
	setItemRemark(itemID: number, remark: string, silent?: boolean): void;
	persistBriefNotes(): Promise<boolean>;
	getAllRemarkItemEntries?(): ReadonlyArray<{ itemID: number; remark: string }>;
}

export interface ExtraMigrationResult {
	readonly scanned: number;
	readonly migrated: number;
	readonly cleanedExtra: number;
	readonly persisted: boolean;
	readonly failedStrip?: number;
}

async function collectAllRegularLibraryItems(): Promise<any[]> {
	const zotero = (globalThis as any).Zotero;
	const itemsApi = zotero?.Items;
	if (!itemsApi) return [];
	const libs: number[] = [];
	const userLib = Number(zotero?.Libraries?.userLibraryID || 1);
	libs.push(userLib);
	try {
		for (const lib of zotero?.Libraries?.getAll?.() || []) {
			const lid = Number(lib?.libraryID || 0);
			if (lid > 0 && !libs.includes(lid)) libs.push(lid);
		}
	} catch { /* single library fallback */ }
	const all: any[] = [];
	for (const libID of libs) {
		try {
			const list = typeof itemsApi.getAll === 'function' ? await itemsApi.getAll(libID, true) : [];
			for (const it of list || []) {
				if (isRegularValidItem(it)) all.push(it);
			}
		} catch { /* skip inaccessible library */ }
	}
	return all;
}

/**
 * Harvests all `BridgeFlow-Remark:` lines from Zotero Extra into `brief-notes.json`
 * and cleanly strips the `BridgeFlow-Remark:` line from writable items' Extra fields.
 */
export async function harvestAndCleanExtraRemarks(store: BriefNoteMigrationStore): Promise<ExtraMigrationResult> {
	const items = await collectAllRegularLibraryItems();
	let migrated = 0;
	let cleanedExtra = 0;
	const toClean: Array<{ item: any; extraText: string; stripped: string; save: () => Promise<unknown> }> = [];
	for (const item of items) {
		const id = Number(item?.id || 0);
		if (id <= 0 || typeof item.getField !== 'function') continue;
		let extraText = '';
		try { extraText = String(item.getField('extra') || ''); } catch { continue; }
		const extraRemark = readRemarkFromExtra(extraText);
		if (!extraRemark) continue;
		const existing = store.getItemRemark(id);
		if (!existing) {
			store.setItemRemark(id, extraRemark, true);
			migrated += 1;
		} else if (existing !== extraRemark) {
			continue;
		}
		if (isItemWritable(item) && typeof item.setField === 'function') {
			const stripped = upsertRemarkInExtra(extraText, '');
			if (stripped !== extraText) {
				const save = item.saveTx ?? item.save;
				if (typeof save === 'function') {
					toClean.push({ item, extraText, stripped, save });
				}
			}
		}
	}
	const persisted = await store.persistBriefNotes().catch(() => false);
	if (!persisted) {
		return { scanned: items.length, migrated, cleanedExtra: 0, persisted: false, failedStrip: 0 };
	}
	let failedStrip = 0;
	for (const { item, extraText, stripped, save } of toClean) {
		item.setField('extra', stripped);
		try {
			await save.call(item);
			cleanedExtra += 1;
		} catch (err) {
			failedStrip += 1;
			try { (globalThis as any).Zotero?.debug?.(`[BridgeFlow] Failed to strip Extra remark for item ${Number(item?.id || 0)}: ${String(err)}`); } catch { /* ignore debug error */ }
			if (item.getField('extra') === stripped) item.setField('extra', extraText);
		}
	}
	return { scanned: items.length, migrated, cleanedExtra, persisted, failedStrip };
}

/**
 * Pushes all non-empty local brief notes into writable Zotero items' Extra fields.
 */
export async function backfillLocalRemarksToExtra(
	entries: ReadonlyArray<{ readonly itemID: number; readonly remark: string }>,
): Promise<{ total: number; synced: number }> {
	let synced = 0;
	for (const entry of entries) {
		if (!entry.remark.trim() || entry.itemID <= 0) continue;
		if (await syncItemRemarkToExtra(entry.itemID, entry.remark)) {
			synced += 1;
		}
	}
	return { total: entries.length, synced };
}
