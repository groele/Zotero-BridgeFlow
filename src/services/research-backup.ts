import type { Evidence, ResearchData } from './research-data-store.ts';

export interface ResearchRestoreReport {
	added: number;
	duplicates: number;
	conflicts: number;
	viewConflicts: number;
	skippedRevisions: number;
}

function sourceKey(row: Evidence): string {
	return row.annotation ? JSON.stringify([row.project, row.annotation]) : '';
}

// Flat records may have been created by different versions with different property order.
function signature(row: Evidence): string {
	return JSON.stringify(row, Object.keys(row).sort());
}

export function mergeResearchRows(current: Evidence[], incoming: Evidence[]) {
	const report: ResearchRestoreReport = { added: 0, duplicates: 0, conflicts: 0, viewConflicts: 0, skippedRevisions: 0 };
	const rows = current.slice();
	const known = new Set(current.map(signature));
	const occupied = new Set(current.map(sourceKey).filter(Boolean));
	const pending = new Map<string, Evidence | null>();
	const additions: Evidence[] = [];
	for (const row of incoming) {
		const identical = signature(row);
		if (known.has(identical)) { report.duplicates++; continue; }
		known.add(identical);
		const key = sourceKey(row);
		if (!key) { additions.push(row); continue; }
		if (occupied.has(key)) { report.conflicts++; continue; }
		if (pending.has(key)) {
			// Two different snapshots in the incoming file with no local baseline:
			// neither can be elected by file order. Keep both in the original backup.
			report.conflicts += pending.get(key) ? 2 : 1;
			pending.set(key, null);
		} else {
			pending.set(key, row);
			additions.push(row);
		}
	}
	for (const row of additions) if (!row.annotation || pending.get(sourceKey(row))) rows.push(row);
	report.added = rows.length - current.length;
	return { rows, report };
}

export function mergeResearchMetadata(current: ResearchData, incoming: ResearchData, report?: ResearchRestoreReport) {
	const revisions = { ...current.revisions };
	for (const [key, entries] of Object.entries(incoming.revisions)) {
		const existing = revisions[key] || [];
		const seen = new Set(existing.map(entry => JSON.stringify([entry.at, entry.text])));
		const additions = entries.filter(entry => {
			const id = JSON.stringify([entry.at, entry.text]);
			if (seen.has(id)) return false;
			seen.add(id);
			return true;
		}).sort((a, b) => b.at - a.at);
		const room = Math.max(0, 30 - existing.length);
		if (report) report.skippedRevisions += Math.max(0, additions.length - room);
		if (room && additions.length) revisions[key] = [...existing, ...additions.slice(0, room)].sort((a, b) => b.at - a.at);
	}
	if (report) {
		for (const [name, query] of Object.entries(incoming.views)) {
			if (Object.hasOwn(current.views, name) && current.views[name] !== query) report.viewConflicts++;
		}
	}
	const targets = [...(current.manuscriptTargets || [])];
	const seen = new Set(targets.map(row => JSON.stringify([row.project, row.item])));
	for (const target of incoming.manuscriptTargets ?? []) {
		const key = JSON.stringify([target.project, target.item]);
		if (!seen.has(key)) { seen.add(key); targets.push(target); }
	}
	return { revisions, views: { ...incoming.views, ...current.views }, manuscriptTargets: targets };
}
