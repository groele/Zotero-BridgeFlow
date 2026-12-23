import {
	buildBriefNoteItemIdentity,
	extractReplacedItemKeys,
	MAX_BRIEF_NOTE_LENGTH,
	normalizeBriefNoteText,
} from '../../../services/brief-note-codec.ts';
import { getSharedBriefNoteUndoBuffer } from '../../../services/brief-note-migration.ts';
import { isRegularValidItem } from '../../../services/item-resolution.ts';
import type { BriefNoteEntry, BriefNotesState, WorkspaceState } from './workspace-schema.ts';

interface HostZoteroItems {
	get?: (id: number) => any;
	getByLibraryAndKey?: (libraryID: number, key: string) => any;
}

function getHostZotero(): { Items?: HostZoteroItems; Groups?: { getLibraryIDFromGroupID?: (gid: number) => number } } | undefined {
	return (globalThis as unknown as {
		Zotero?: { Items?: HostZoteroItems; Groups?: { getLibraryIDFromGroupID?: (gid: number) => number } };
	}).Zotero;
}
function childAttachmentIDs(item: any): number[] {
	return isRegularValidItem(item) ? item.getAttachments?.() || [] : [];
}

function ensureEntriesMap(
	state: Pick<WorkspaceState, 'briefNoteEntries'>,
): Record<string, BriefNoteEntry> {
	if (!state.briefNoteEntries) state.briefNoteEntries = {};
	return state.briefNoteEntries;
}

function isForeignItemCollision(
	entries: Readonly<Record<string, BriefNoteEntry>> | undefined,
	canonicalID: number,
	localItemKey?: string,
): boolean {
	if (!entries || !localItemKey) return false;
	for (const entry of Object.values(entries)) {
		if (entry.itemID === canonicalID && entry.itemKey && entry.itemKey !== localItemKey) {
			return true;
		}
	}
	return false;
}

function findPortableMatch(
	entries: Readonly<Record<string, BriefNoteEntry>> | undefined,
	identity: ReturnType<typeof buildBriefNoteItemIdentity>,
	replacedKeys: readonly string[],
): BriefNoteEntry | undefined {
	if (!entries) return undefined;
	if (identity.itemKey) {
		const direct = entries[identity.uid];
		if (direct?.text) return direct;
		// Fallback across libraryID renumbering if groupID was offline when saved
		for (const entry of Object.values(entries)) {
			if (entry.itemKey === identity.itemKey && entry.text) return entry;
		}
	}
	if (replacedKeys.length) {
		let newest: BriefNoteEntry | undefined;
		for (const entry of Object.values(entries)) {
			if (entry.itemKey && replacedKeys.includes(entry.itemKey) && entry.text) {
				if (!newest || entry.updatedAt > newest.updatedAt) newest = entry;
			}
		}
		if (newest) return newest;
	}
	if (identity.doi) {
		let newest: BriefNoteEntry | undefined;
		for (const entry of Object.values(entries)) {
			if (entry.doi && entry.doi === identity.doi && entry.text) {
				if (!newest || entry.updatedAt > newest.updatedAt) newest = entry;
			}
		}
		if (newest) return newest;
	}
	if (identity.titleYear) {
		const matches = Object.values(entries).filter((e) => e.titleYear === identity.titleYear && e.text);
		if (matches.length === 1) return matches[0];
	}
	return undefined;
}

export function getPortableItemRemark(state: WorkspaceState, itemID: number): string {
	if (!Number.isInteger(itemID) || itemID <= 0) return '';
	const hostItems = getHostZotero()?.Items;
	const item = hostItems?.get?.(itemID);
	const canonicalID = item && (item.isAttachment?.() || item.isNote?.()) && Number(item.parentItemID) > 0
		? Number(item.parentItemID)
		: itemID;
	const parentObj = canonicalID === itemID ? item : hostItems?.get?.(canonicalID);
	const identity = buildBriefNoteItemIdentity(parentObj ?? item, canonicalID);
	const replacedKeys = extractReplacedItemKeys(parentObj ?? item);
	const portable = findPortableMatch(state.briefNoteEntries, identity, replacedKeys);
	if (portable) {
		// Self-heal local itemID cache and canonical uid on merge/rebind
		if (canonicalID > 0 && state.remarks[`item:${canonicalID}`] !== portable.text) {
			state.remarks[`item:${canonicalID}`] = portable.text;
		}
		if (identity.itemKey && state.briefNoteEntries && !state.briefNoteEntries[identity.uid]) {
			state.briefNoteEntries[identity.uid] = {
				...portable,
				uid: identity.uid,
				itemID: canonicalID,
				libraryID: identity.libraryID,
				groupID: identity.groupID,
				itemKey: identity.itemKey,
				doi: identity.doi ?? portable.doi,
				titleYear: identity.titleYear ?? portable.titleYear,
			};
		}
		return portable.text;
	}

	const foreignCollision = isForeignItemCollision(state.briefNoteEntries, canonicalID, identity.itemKey);
	if (!foreignCollision) {
		const direct = state.remarks[`item:${itemID}`];
		if (direct) return direct;
		if (canonicalID !== itemID) {
			const parentRemark = state.remarks[`item:${canonicalID}`];
			if (parentRemark) return parentRemark;
		}
		for (const attID of childAttachmentIDs(parentObj ?? item)) {
			const childRemark = state.remarks[`item:${attID}`];
			if (childRemark) return childRemark;
		}
		for (const [k, vm] of Object.entries(state.virtualMembers)) {
			if (vm.parentItemID === canonicalID && state.remarks[k]) return state.remarks[k];
		}
	}
	return '';
}

export function setPortableItemRemark(
	state: WorkspaceState,
	itemID: number,
	remark: string,
	maxLen = MAX_BRIEF_NOTE_LENGTH,
): boolean {
	if (!Number.isInteger(itemID) || itemID <= 0) return false;
	const clean = normalizeBriefNoteText(remark, maxLen);
	const hostItems = getHostZotero()?.Items;
	const item = hostItems?.get?.(itemID);
	const canonicalID = item && (item.isAttachment?.() || item.isNote?.()) && Number(item.parentItemID) > 0
		? Number(item.parentItemID)
		: itemID;
	const parentObj = canonicalID === itemID ? item : hostItems?.get?.(canonicalID);
	const identity = buildBriefNoteItemIdentity(parentObj ?? item, canonicalID);
	const replacedKeys = extractReplacedItemKeys(parentObj ?? item);
	const previousText = getPortableItemRemark(state, canonicalID);

	const canonicalKey = `item:${canonicalID}`;
	const relatedKeys = new Set<string>();
	if (canonicalID !== itemID) relatedKeys.add(`item:${itemID}`);
	for (const attID of childAttachmentIDs(parentObj ?? item)) {
		if (Number(attID) > 0 && Number(attID) !== canonicalID) relatedKeys.add(`item:${attID}`);
	}
	for (const [k, vm] of Object.entries(state.virtualMembers)) {
		if (vm.parentItemID === canonicalID && k !== canonicalKey) relatedKeys.add(k);
	}

	let changed = false;
	if (clean) {
		if (state.remarks[canonicalKey] !== clean) {
			state.remarks[canonicalKey] = clean;
			changed = true;
		}
		const entries = ensureEntriesMap(state);
		const prevEntry = entries[identity.uid];
		if (!prevEntry || prevEntry.text !== clean || prevEntry.itemID !== canonicalID) {
			entries[identity.uid] = {
				uid: identity.uid,
				text: clean,
				updatedAt: Date.now(),
				itemID: canonicalID,
				libraryID: identity.libraryID,
				...(identity.groupID ? { groupID: identity.groupID } : {}),
				...(identity.itemKey ? { itemKey: identity.itemKey } : {}),
				...(identity.doi ? { doi: identity.doi } : {}),
				...(identity.titleYear ? { titleYear: identity.titleYear } : {}),
			};
			changed = true;
		}
	} else {
		if (canonicalKey in state.remarks) {
			delete state.remarks[canonicalKey];
			changed = true;
		}
		if (state.briefNoteEntries) {
			if (identity.uid in state.briefNoteEntries) {
				delete state.briefNoteEntries[identity.uid];
				changed = true;
			}
			const titleYearMatches = identity.titleYear
				? Object.entries(state.briefNoteEntries).filter(([, e]) => e.titleYear === identity.titleYear && e.text)
				: [];
			const singleTitleYearUid = titleYearMatches.length === 1 ? titleYearMatches[0][0] : '';
			for (const [uid, entry] of Object.entries(state.briefNoteEntries)) {
				const matchKey = identity.itemKey ? entry.itemKey === identity.itemKey : entry.itemID === canonicalID;
				const matchReplaced = Boolean(entry.itemKey && replacedKeys.includes(entry.itemKey));
				const matchDoi = Boolean(identity.doi && entry.doi && entry.doi === identity.doi);
				const matchTitleYear = Boolean(singleTitleYearUid && uid === singleTitleYearUid);
				if (matchKey || matchReplaced || matchDoi || matchTitleYear) {
					delete state.briefNoteEntries[uid];
					changed = true;
				}
			}
		}
	}

	for (const rk of relatedKeys) {
		if (rk in state.remarks) {
			delete state.remarks[rk];
			changed = true;
		}
	}

	if (changed && previousText !== clean && previousText) {
		getSharedBriefNoteUndoBuffer().record({
			itemID: canonicalID,
			uid: identity.uid,
			previousText,
			nextText: clean,
			timestamp: Date.now(),
		});
	}
	return changed;
}

function resolveLocalItemForImportedEntry(entry: BriefNoteEntry, candidatePool?: readonly any[]): any | null {
	const zotero = getHostZotero();
	const itemsApi = zotero?.Items;
	if (entry.itemKey && typeof itemsApi?.getByLibraryAndKey === 'function') {
		const targetLib = entry.groupID
			? Number(zotero?.Groups?.getLibraryIDFromGroupID?.(entry.groupID) || entry.libraryID || 1)
			: Number(entry.libraryID || 1);
		try {
			const hit = itemsApi.getByLibraryAndKey(targetLib, entry.itemKey);
			if (hit && !hit.deleted) return hit;
		} catch { /* ignore */ }
	}
	if (entry.itemID && typeof itemsApi?.get === 'function') {
		try {
			const byId = itemsApi.get(entry.itemID);
			if (byId && !byId.deleted) {
				if (!entry.itemKey || !byId.key || byId.key === entry.itemKey) return byId;
			}
		} catch { /* ignore */ }
	}
	if (candidatePool?.length) {
		if (entry.itemKey) {
			const byKey = candidatePool.find((it) => it?.key === entry.itemKey && !it.deleted);
			if (byKey) return byKey;
		}
		if (entry.doi) {
			const byDoi = candidatePool.find((it) => buildBriefNoteItemIdentity(it).doi === entry.doi);
			if (byDoi) return byDoi;
		}
		if (entry.titleYear) {
			const hits = candidatePool.filter((it) => buildBriefNoteItemIdentity(it).titleYear === entry.titleYear);
			if (hits.length === 1) return hits[0];
		}
	}
	return null;
}

// Editing limits apply to new input. Do not shorten existing notes during import or disk hydration.
function restoredNote(raw: string): string {
	return raw.length > MAX_BRIEF_NOTE_LENGTH ? (raw.trim() ? raw : '') : normalizeBriefNoteText(raw);
}

export function mergePortableBriefNotes(
	target: Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>,
	incoming: BriefNotesState,
	options: { overwriteNewer?: boolean; candidateItems?: readonly any[] } = {},
): boolean {
	const { overwriteNewer = false, candidateItems } = options;
	let changed = false;

	if (incoming.entries && Object.keys(incoming.entries).length) {
		const entries = ensureEntriesMap(target);
		const boundForeignIDs = new Set<number>();
		for (const inc of Object.values(incoming.entries)) {
			const normText = restoredNote(inc.text);
			if (!normText) continue;
			if (inc.itemID && inc.itemKey) boundForeignIDs.add(inc.itemID);
			const localItem = resolveLocalItemForImportedEntry(inc, candidateItems);
			const resolvedIdentity = localItem ? buildBriefNoteItemIdentity(localItem, Number(localItem.id || inc.itemID || 0)) : null;
			const uid = resolvedIdentity?.uid || inc.uid;
			const existing = entries[uid];
			const shouldApply = !existing
				|| (overwriteNewer ? inc.updatedAt >= existing.updatedAt : !existing.text);
			if (shouldApply) {
				const localID = resolvedIdentity?.itemID || (!inc.itemKey ? inc.itemID : undefined);
				const nextEntry: BriefNoteEntry = {
					...inc,
					uid,
					text: normText,
					...(localID ? { itemID: localID } : {}),
					...(resolvedIdentity?.libraryID ? { libraryID: resolvedIdentity.libraryID } : {}),
					...(resolvedIdentity?.groupID ? { groupID: resolvedIdentity.groupID } : {}),
					...(resolvedIdentity?.itemKey ? { itemKey: resolvedIdentity.itemKey } : {}),
				};
				if (!existing || existing.text !== nextEntry.text || existing.itemID !== nextEntry.itemID) {
					entries[uid] = nextEntry;
					changed = true;
				}
				if (localID && localID > 0 && target.remarks[`item:${localID}`] !== normText) {
					target.remarks[`item:${localID}`] = normText;
					changed = true;
				}
			}
		}
		for (const [k, rem] of Object.entries(incoming.remarks || {})) {
			const m = /^item:(\d+)$/.exec(k);
			if (m && boundForeignIDs.has(Number(m[1]))) continue;
			const norm = restoredNote(rem);
			if (norm && (overwriteNewer || !target.remarks[k])) {
				if (target.remarks[k] !== norm) {
					target.remarks[k] = norm;
					changed = true;
				}
			}
		}
	} else {
		for (const [k, rem] of Object.entries(incoming.remarks || {})) {
			const norm = restoredNote(rem);
			if (norm && (overwriteNewer ? target.remarks[k] !== norm : !target.remarks[k])) {
				target.remarks[k] = norm;
				changed = true;
			}
		}
	}

	for (const [k, mode] of Object.entries(incoming.remarkModes || {})) {
		if (overwriteNewer ? target.remarkModes[k] !== mode : !target.remarkModes[k]) {
			target.remarkModes[k] = mode;
			changed = true;
		}
	}
	return changed;
}
