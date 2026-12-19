import { decodeRemarkFromExtra, encodeRemarkForExtra, normalizeBriefNoteText } from './brief-note-codec.ts';
import { isItemWritable } from './item-resolution.ts';

const REMARK_PREFIX = 'BridgeFlow-Remark:';
const REMARK_LINE_RE = /^BridgeFlow-Remark:\s*(.*)$/i;
const OBSERVED_EXTRA_LIMIT = 5000;
const SUPPRESSED_EXTRA_LIMIT = 5000;
const inFlightRemarkOverrides = new Map<number, string>();
const suppressedExtraItemIDs = new Set<number>();
const lastObservedExtraRemarks = new Map<number, string>();

function recordSuppressedExtraItemID(itemID: number): void {
	if (itemID <= 0) return;
	if (suppressedExtraItemIDs.has(itemID)) suppressedExtraItemIDs.delete(itemID);
	else if (suppressedExtraItemIDs.size >= SUPPRESSED_EXTRA_LIMIT) {
		const oldest = suppressedExtraItemIDs.values().next().value;
		if (oldest !== undefined) suppressedExtraItemIDs.delete(oldest);
	}
	suppressedExtraItemIDs.add(itemID);
}

function recordObservedExtraRemark(itemID: number, remark: string): void {
	if (itemID <= 0) return;
	if (lastObservedExtraRemarks.has(itemID)) lastObservedExtraRemarks.delete(itemID);
	else if (lastObservedExtraRemarks.size >= OBSERVED_EXTRA_LIMIT) {
		const oldest = lastObservedExtraRemarks.keys().next().value;
		if (oldest !== undefined) lastObservedExtraRemarks.delete(oldest);
	}
	lastObservedExtraRemarks.set(itemID, remark);
}

export function hasInFlightRemarkSync(itemID: number): boolean {
	return itemID > 0 && inFlightRemarkOverrides.has(itemID);
}

export function resetObservedExtraRemarks(): void {
	lastObservedExtraRemarks.clear();
}

export function reconcileRemarkFromExtra(
	item: { id?: number; deleted?: boolean; isRegularItem?: () => boolean; getField?: (field: string) => unknown } | null | undefined,
	getCurrentRemark: (itemID: number) => string,
	applyRemark: (itemID: number, remark: string) => void,
): boolean {
	const itemID = Number(item?.id || 0);
	if (!item || itemID <= 0 || item.deleted || !item.isRegularItem?.() || typeof item.getField !== 'function') return false;
	if (hasInFlightRemarkSync(itemID)) return false;
	let extraText = '';
	try { extraText = String(item.getField('extra') || ''); } catch { return false; }
	const extraRemark = readRemarkFromExtra(extraText);
	const hadObserved = lastObservedExtraRemarks.has(itemID);
	const prevObserved = lastObservedExtraRemarks.get(itemID) ?? '';
	recordObservedExtraRemark(itemID, extraRemark);
	const current = String(getCurrentRemark(itemID) || '').trim();
	if (hadObserved) {
		if (extraRemark === prevObserved || extraRemark === current) return false;
		if (extraRemark) suppressedExtraItemIDs.delete(itemID);
		else recordSuppressedExtraItemID(itemID);
		applyRemark(itemID, extraRemark);
		return true;
	}
	if (!extraRemark || suppressedExtraItemIDs.has(itemID) || extraRemark === current) return false;
	applyRemark(itemID, extraRemark);
	return true;
}

export function markItemRemarkClearedLocally(itemID: number): void {
	recordSuppressedExtraItemID(itemID);
}

export function clearItemRemarkLocalSuppression(itemID?: number): void {
	if (itemID === undefined) suppressedExtraItemIDs.clear();
	else if (itemID > 0) suppressedExtraItemIDs.delete(itemID);
}

export function readRemarkFromExtra(extraText: string | null | undefined): string {
	const raw = String(extraText || '');
	if (!raw) return '';
	for (const line of raw.split(/\r?\n/)) {
		const m = line.match(REMARK_LINE_RE);
		if (m) return decodeRemarkFromExtra(m[1]);
	}
	return '';
}

export function upsertRemarkInExtra(extraText: string | null | undefined, remark: string): string {
	const encoded = encodeRemarkForExtra(remark);
	const lines = String(extraText || '')
		.split(/\r?\n/)
		.filter((line) => !REMARK_LINE_RE.test(line));
	while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
	if (encoded) {
		lines.push(`${REMARK_PREFIX} ${encoded}`);
	}
	return lines.join('\n');
}

export function getItemBriefNote(item: any, cachedRemark = ''): string {
	const direct = String(cachedRemark || '').trim();
	if (direct) return direct;
	const itemID = Number(item?.id || 0);
	if (itemID > 0) {
		if (inFlightRemarkOverrides.has(itemID)) return inFlightRemarkOverrides.get(itemID) || '';
		if (suppressedExtraItemIDs.has(itemID)) return '';
	}
	if (!item || typeof item.getField !== 'function') return '';
	try {
		return readRemarkFromExtra(String(item.getField('extra') || ''));
	} catch {
		return '';
	}
}

const pendingSyncByItemID = new Map<number, Promise<boolean>>();

async function performExtraSync(item: any, remark: string): Promise<boolean> {
	try {
		if (!item || item.deleted || !isItemWritable(item) || !item.isRegularItem?.()
			|| typeof item.getField !== 'function' || typeof item.setField !== 'function') return false;
		const prevExtra = String(item.getField('extra') || '');
		const nextExtra = upsertRemarkInExtra(prevExtra, remark);
		const canonical = readRemarkFromExtra(nextExtra);
		const itemID = Number(item.id || 0);
		if (prevExtra === nextExtra) {
			recordObservedExtraRemark(itemID, canonical);
			return true;
		}
		const save = item.saveTx ?? item.save;
		if (typeof save !== 'function') return false;
		item.setField('extra', nextExtra);
		try {
			await save.call(item);
		} catch {
			if (item.getField('extra') === nextExtra) item.setField('extra', prevExtra);
			return false;
		}
		recordObservedExtraRemark(itemID, canonical);
		return true;
	} catch {
		return false;
	}
}

function getHostItem(id: number): any {
	const items = (globalThis as any).Zotero?.Items;
	try {
		const item = items?.get?.(id);
		if (item) return item;
	} catch { /* Item may not have loaded yet. */ }
	return items?.getAsync?.(id);
}

function enqueueRemark(item: any, remark: string): Promise<boolean> {
	const id = Number(item?.id || 0);
	if (!id) return performExtraSync(item, remark);
	inFlightRemarkOverrides.set(id, remark);
	const previous = pendingSyncByItemID.get(id) ?? Promise.resolve(true);
	const next = previous.then(() => performExtraSync(item, remark));
	pendingSyncByItemID.set(id, next);
	void next.finally(() => {
		if (pendingSyncByItemID.get(id) === next) {
			pendingSyncByItemID.delete(id);
			inFlightRemarkOverrides.delete(id);
		}
	});
	return next;
}

// Preserve submission order while resolving cold IDs, without serializing saves across items.
let resolvingTargets = Promise.resolve();
export function syncItemRemarkToExtra(itemOrID: any, remark: string): Promise<boolean> {
	const clean = normalizeBriefNoteText(remark);
	const queued = resolvingTargets.then(async () => {
		const item = typeof itemOrID === 'number' ? await getHostItem(itemOrID) : itemOrID;
		const target = item && !item.deleted && item.isAttachment?.() && item.parentItemID
			? await getHostItem(item.parentItemID) : item;
		return { saved: enqueueRemark(target, clean) };
	});
	resolvingTargets = queued.then(() => {}, () => {});
	return queued.then(({ saved }) => saved, () => false);
}
