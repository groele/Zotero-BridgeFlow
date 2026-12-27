import type { CitationBadgeInfo, CitationSessionSummary, OrphanCitationInfo } from '../../../kernel/types.ts';
import type { RawWordSession, WordSessionRecord } from './session-types.ts';

type Citation = RawWordSession['citations'][number];
type Hit = Omit<Citation, 'itemID'>;

function sameHit(old: Hit, next: Citation): boolean {
	return old.ordinal === next.ordinal && old.shortText === next.shortText
		&& old.occurrences === (next.occurrences ?? 1);
}

// Most polls have exactly the previous appearance order. No ID set or sorted
// array is needed on this path, and a late occurrence change still invalidates it.
function sameOrder(previous: WordSessionRecord['itemCitations'], raw: readonly Citation[]): boolean {
	if (previous.size !== raw.length) return false;
	const entries = previous.entries();
	for (const hit of raw) {
		const old = entries.next().value;
		if (!old || old[0] !== hit.itemID || !sameHit(old[1], hit)) return false;
	}
	return true;
}

function citationsFor(raw: readonly Citation[], previous?: WordSessionRecord['itemCitations']) {
	if (previous && sameOrder(previous, raw)) return previous;
	const next = new Map<number, Hit>();
	let changed = false;
	for (const hit of raw) {
		const id = hit.itemID;
		if (!Number.isInteger(id) || id <= 0 || next.has(id)) continue;
		const old = previous?.get(id);
		if (old && sameHit(old, hit)) next.set(id, old);
		else {
			changed = true;
			next.set(id, { ordinal: hit.ordinal, shortText: hit.shortText, occurrences: hit.occurrences ?? 1 });
		}
	}
	// Comparing unique IDs as well as size preserves first-hit semantics even
	// for repeated/invalid input IDs. Reordering alone is not a citation edit.
	return !changed && previous?.size === next.size ? previous : next;
}

function sameOrphans(a: readonly OrphanCitationInfo[], b: readonly OrphanCitationInfo[]) {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		const left = a[i], right = b[i];
		if (left.key !== right.key || left.kind !== right.kind || left.ordinal !== right.ordinal
			|| left.title !== right.title || left.shortText !== right.shortText || left.authorYear !== right.authorYear
			|| left.itemID !== right.itemID || JSON.stringify(left.uris) !== JSON.stringify(right.uris)
			|| JSON.stringify(left.itemData) !== JSON.stringify(right.itemData)) return false;
	}
	return true;
}

export function trackSession(raw: RawWordSession, displayName: string, previous?: WordSessionRecord): WordSessionRecord {
	const { sessionID, documentPath } = raw;
	const itemCitations = citationsFor(raw.citations, previous?.itemCitations);
	const delayCitationUpdates = Boolean(raw.delayCitationUpdates);
	const incoming = raw.orphans ?? [];
	// Word can mutate a CSL object in place. Detach JSON metadata once when it
	// changes so a later poll cannot edit an already published orphan snapshot.
	const orphans: readonly OrphanCitationInfo[] = previous && sameOrphans(previous.orphans, incoming)
		? previous.orphans : incoming.length ? JSON.parse(JSON.stringify(incoming)) : [];
	if (previous && previous.documentPath === documentPath && previous.displayName === displayName
		&& previous.delayCitationUpdates === delayCitationUpdates && previous.orphans === orphans
		&& previous.itemCitations === itemCitations) return previous;
	return { sessionID, documentPath, displayName, itemCitations, orphans, delayCitationUpdates };
}

interface Projection {
	summary: CitationSessionSummary;
	ids: readonly number[];
}

// The record's identity changes on every meaningful edit. Unchanged manuscripts
// can keep their readonly badge projection when the active document changes.
const projections = new WeakMap<WordSessionRecord, Projection>();
// A display name can include a parent directory or a numbered suffix. Carry
// the actual source privately across rereads without serializing it into a
// public snapshot, a saved revision, or a command line.
const sources = new WeakMap<CitationSessionSummary['byItemID'], string>();
export function projectedSource(items: CitationSessionSummary['byItemID']): string | undefined {
	return sources.get(items);
}
export function rememberSource(items: CitationSessionSummary['byItemID'], path: string): void {
	if (/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(path) && !/[\0\r\n]/.test(path)) sources.set(items, path);
}
export function projectSession(session: WordSessionRecord): Projection {
	const cached = projections.get(session);
	if (cached) return cached;
	const { sessionID, displayName: documentName, orphans, delayCitationUpdates } = session;
	const byItemID = new Map<number, CitationBadgeInfo>();
	for (const [itemID, info] of session.itemCitations) {
		byItemID.set(itemID, {
			itemID, sessionID, documentName, ordinal: info.ordinal,
			occurrences: info.occurrences ?? 1, shortText: info.shortText,
		});
	}
	const projection = {
		summary: { sessionID, documentName, totalCitedCount: byItemID.size, byItemID, orphans, delayCitationUpdates },
		ids: [...byItemID.keys()],
	};
	rememberSource(byItemID, session.documentPath);
	projections.set(session, projection);
	return projection;
}
