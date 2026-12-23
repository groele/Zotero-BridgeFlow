import type { CitationSessionSummary } from '../../../kernel/types.ts';
import { itemRef } from '../store/research-data.ts';
import type { Paper, Sources } from './sources.ts';

export const roles = ['main', 'supplement', 'response'] as const;
export type Role = typeof roles[number];
export type DocumentSet = Partial<Record<Role, CitationSessionSummary>>;
type Lookup = Pick<Sources, 'byId' | 'find'>;
interface PaperRow {
	ref: string;
	title: string;
	doi: string;
	counts: Partial<Record<Role, number>>;
	required: boolean;
	unavailable: boolean;
	conflict: boolean;
	missing: boolean;
	pending: boolean;
}

function safePaper(get: () => Paper | undefined) {
	try {
		const item = get();
		if (item && !item.deleted && !item.parentItemID && itemRef(item)) return item;
	} catch { /* not loaded in this library */ }
	return undefined;
}

function field(item: Paper | undefined, key: string): string {
	try { return String(item?.getField?.(key) || '').trim(); }
	catch { return ''; }
}

// Only confirmed Zotero identities establish coverage. DOI collisions require review.
export function compareManuscripts(docs: DocumentSet, targets: readonly string[], api: Lookup) {
	const byRef = new Map<string, PaperRow>();
	const incomplete = new Set<Role>();
	const seen = new Set<string>();
	const owners = new Map<string, PaperRow>();
	function add(ref: string, paper?: Paper) {
		const existing = byRef.get(ref);
		if (existing) return existing;
		const doi = field(paper, 'DOI').replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').toLowerCase();
		const row: PaperRow = {
			ref, title: field(paper, 'title') || ref, doi, counts: {}, required: false,
			unavailable: !paper, conflict: false, missing: false, pending: false,
		};
		if (/^10\.\d{4,9}\//.test(doi)) {
			const other = owners.get(doi);
			if (other) other.conflict = row.conflict = true;
			else owners.set(doi, row);
		}
		byRef.set(ref, row);
		return row;
	}
	for (const role of roles) {
		const doc = docs[role];
		if (!doc) continue;
		if (!doc.sessionID || seen.has(doc.sessionID)) return undefined;
		seen.add(doc.sessionID);
		if (doc.delayCitationUpdates || doc.orphans?.length || doc.totalCitedCount !== doc.byItemID.size)
			incomplete.add(role);
		for (const [id, hit] of doc.byItemID) {
			const paper = safePaper(() => api.byId(id));
			if (!paper || paper.id !== id) { incomplete.add(role); continue; }
			const row = add(itemRef(paper), paper);
			row.counts[role] = (row.counts[role] ?? 0) + (hit.occurrences || 1);
		}
	}
	for (const ref of targets) {
		const item = byRef.has(ref) ? undefined : safePaper(() => api.find(ref));
		add(ref, itemRef(item) === ref ? item : undefined).required = true;
	}
	const rows = Array.from(byRef.values());
	for (const row of rows) {
		row.pending = row.conflict || row.unavailable || (row.required && (!docs.main || incomplete.has('main')));
		row.missing = row.required && !row.pending && !row.counts.main;
	}
	const rank = (r: PaperRow) => r.missing ? 2 : r.pending ? 1 : 0;
	rows.sort((a, b) => rank(b) - rank(a));
	return { rows, incomplete };
}
