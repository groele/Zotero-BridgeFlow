import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { cleanCitationText, normalizeDoi } from '../orphan/orphan-identity.ts';

export interface VersionEntry {
	libraryID: number;
	key: string;
	title: string;
	doi: string;
	count: number;
}

export interface CitationVersion {
	session: string;
	document: string;
	label: string;
	savedAt: number;
	entries: VersionEntry[];
}

export interface VersionChange {
	kind: 'added' | 'removed' | 'frequency' | 'review';
	before?: VersionEntry;
	after?: VersionEntry;
	reason?: 'doi' | 'identity';
}

interface SourceItem {
	id: number;
	libraryID: number;
	key: string;
	deleted?: boolean;
	isTrashed?(): boolean;
	isRegularItem?(): boolean;
	getField(name: string): unknown;
}

interface VersionHost {
	Items?: { getAsync(ids: number[]): Promise<SourceItem[] | SourceItem> };
}

function positive(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function identity(entry: VersionEntry): string {
	return entry.libraryID + ':' + entry.key;
}

function doiOf(value: unknown): string {
	const doi = normalizeDoi(value);
	return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : '';
}

// This check runs during panel rendering. The expensive ID-by-ID checks only run
// on an explicit capture, never on each change of selection in the library.
export function versionBlock(snap: CitationSnapshotPayload | null): 'inactive' | 'busy' | 'delayed' | 'broken' | 'invalid' | null {
	if (!snap?.activeSessionID?.trim()) return 'inactive';
	if (snap.isSyncing) return 'busy';
	const active = snap.sessions?.find(s => s.sessionID === snap.activeSessionID);
	if (snap.delayCitationUpdates || active?.delayCitationUpdates) return 'delayed';
	if (snap.orphans?.length || active?.orphans?.length) return 'broken';
	const name = snap.activeDocumentName;
	if (!name?.trim() || name.length > 512 || snap.activeSessionID.length > 256
		|| /^(?:Word 文档（名称待识别）|Word document \(name pending\)|Untitled Word Document)(?:\s|$)/i.test(name)
		|| !snap.byItemID || !Array.isArray(snap.citedItemIDs) || snap.byItemID.size > 10_000
		|| snap.totalCitedCount !== snap.byItemID.size || snap.citedItemIDs.length !== snap.byItemID.size
		|| (active && (active.documentName !== name || active.totalCitedCount !== snap.totalCitedCount))) return 'invalid';
	return null;
}

export function countsFrom(snap: CitationSnapshotPayload): Map<number, number> {
	const counts = new Map<number, number>();
	for (const id of snap.citedItemIDs) {
		const badge = snap.byItemID.get(id);
		if (!positive(id) || counts.has(id) || badge?.itemID !== id || badge.sessionID !== snap.activeSessionID
			|| badge.documentName !== snap.activeDocumentName || !positive(badge.occurrences)) throw new Error('invalid');
		counts.set(id, badge.occurrences);
	}
	return counts;
}

export async function captureVersion(snap: CitationSnapshotPayload, label: string, signal: AbortSignal): Promise<CitationVersion> {
	signal.throwIfAborted();
	const reason = versionBlock(snap);
	if (reason) throw new Error(reason);
	const session = snap.activeSessionID!;
	const document = snap.activeDocumentName;
	const name = cleanCitationText(label);
	if (!name || name.length > 80) throw new Error('invalid');
	const counts = countsFrom(snap);
	const ids = [...counts.keys()];
	const host = (globalThis as { Zotero?: VersionHost }).Zotero;
	const fetched = new Map<number, SourceItem>();
	for (let i = 0; i < ids.length; i += 100) {
		if (!host?.Items?.getAsync) throw new Error('invalid');
		if (i && i % 500 === 0) {
			await new Promise<void>(resolve => setTimeout(resolve, 0));
			signal.throwIfAborted();
		}
		const batch = await host.Items.getAsync(ids.slice(i, i + 100));
		signal.throwIfAborted();
		for (const item of Array.isArray(batch) ? batch : [batch]) {
			if (!item || !counts.has(item.id) || fetched.has(item.id)) throw new Error('invalid');
			fetched.set(item.id, item);
		}
	}
	if (versionBlock(snap) || snap.activeSessionID !== session || snap.activeDocumentName !== document
		|| snap.byItemID.size !== counts.size) throw new Error('invalid');
	const latest = countsFrom(snap);
	const entries: VersionEntry[] = [];
	const seen = new Set<string>();
	for (const [id, count] of counts) {
		if (entries.length && entries.length % 500 === 0) {
			await new Promise<void>(resolve => setTimeout(resolve, 0));
			signal.throwIfAborted();
		}
		const item = fetched.get(id);
		if (!item || item.id !== id || item.deleted || item.isTrashed?.() || item.isRegularItem?.() === false
			|| !positive(item.libraryID) || typeof item.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(item.key)
			|| latest.get(id) !== count) throw new Error('invalid');
		const entry = {
			libraryID: item.libraryID, key: item.key, count,
			title: cleanCitationText(item.getField('title')).slice(0, 500),
			doi: doiOf(item.getField('DOI')),
		};
		const key = identity(entry);
		if (seen.has(key) || entry.doi.length > 512) throw new Error('invalid');
		seen.add(key);
		entries.push(entry);
	}
	signal.throwIfAborted();
	return { session, document, label: name, savedAt: Date.now(), entries };
}

// Multiple library records can represent the same paper. DOI is a warning
// signal only. Never silently merge records or transfer their citation counts.
export function compareVersions(base: CitationVersion, current: CitationVersion): {
	blocked: 'session' | 'document' | null; rows: VersionChange[];
} {
	if (!base.session || base.session !== current.session) return { blocked: 'session', rows: [] };
	if (!base.document || base.document !== current.document) return { blocked: 'document', rows: [] };
	// Most DOIs have just one owner. Store a key directly and allocate a set only
	// for an actual collision. Reuse unchanged normalized DOIs across revisions.
	const owners = new Map<string, string | Set<string>>();
	const index = (version: CitationVersion, previous?: Map<string, { entry: VersionEntry; doi: string }>) => {
		const items = new Map<string, { entry: VersionEntry; doi: string }>();
		for (const entry of version.entries) {
			const key = identity(entry);
			const prior = previous?.get(key);
			if (prior && prior.entry.doi === entry.doi) {
				items.set(key, { entry, doi: prior.doi });
				continue;
			}
			const doi = doiOf(entry.doi);
			items.set(key, { entry, doi });
			if (!doi) continue;
			const holder = owners.get(doi);
			if (!holder) owners.set(doi, key);
			else if (typeof holder !== 'string') holder.add(key);
			else if (holder !== key) owners.set(doi, new Set([holder, key]));
		}
		return items;
	};
	const beforeByKey = index(base);
	const afterByKey = index(current, beforeByKey);
	const rows: VersionChange[] = [];
	const paired = new Set<string>();
	for (const [key, { entry: after, doi: currentDoi }] of afterByKey) {
		const previous = beforeByKey.get(key);
		const before = previous?.entry;
		const oldDoi = previous?.doi;
		if (oldDoi && currentDoi && oldDoi !== currentDoi) {
			rows.push({ kind: 'review', before, after, reason: 'identity' });
			continue;
		}
		if (before?.count === after.count) continue;
		const keys = owners.get(currentDoi || oldDoi || '');
		if (keys && typeof keys !== 'string') {
			// Show both halves of a one-to-one record switch together. For a
			// many-way collision no pairing can be inferred safely.
			if (!before && keys.size === 2) {
				const other = [...keys].find(k => !afterByKey.has(k));
				if (other) {
					paired.add(other);
					rows.push({ kind: 'review', before: beforeByKey.get(other)?.entry, after, reason: 'doi' });
					continue;
				}
			}
			rows.push({ kind: 'review', before, after, reason: 'doi' });
		} else if (before) rows.push({ kind: 'frequency', before, after });
		else rows.push({ kind: 'added', after });
	}
	for (const [key, { entry: before, doi }] of beforeByKey) {
		if (afterByKey.has(key) || paired.has(key)) continue;
		if (owners.get(doi) instanceof Set) rows.push({ kind: 'review', before, reason: 'doi' });
		else rows.push({ kind: 'removed', before });
	}
	return { blocked: null, rows };
}
