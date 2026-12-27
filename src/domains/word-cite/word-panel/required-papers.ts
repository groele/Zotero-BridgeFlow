import type { ManuscriptTargets } from '../../../services/research-data-store.ts';
import type { CitationVersion, VersionChange } from './citation-version-model.ts';

export function projectRequirements(targets: ManuscriptTargets) {
	const projects = new Map<string, Set<string>>();
	for (const { project, item } of targets) {
		if (!project.trim() || !/^[1-9]\d*:[A-Za-z0-9_]+$/.test(item)) continue;
		let keys = projects.get(project);
		if (!keys) projects.set(project, keys = new Set());
		keys.add(item);
	}
	return projects;
}

// A commitment is explicit and project-scoped. Never infer it from a DOI or
// from merely citing a reference in a response letter. A relink is ambiguous.
export function checkRequiredPapers(base: CitationVersion, target: CitationVersion,
	rows: readonly VersionChange[], keys?: ReadonlySet<string>) {
	const removed = new Set<VersionChange>();
	const review = new Set<VersionChange>();
	if (keys?.size && base.savedAt < target.savedAt && base.session && base.session === target.session
		&& base.document && base.document === target.document && base.entries.length && target.entries.length) {
		for (const row of rows) {
			const old = row.before;
			if (!old || !keys.has(old.libraryID + ':' + old.key)) continue;
			if (row.kind === 'removed') removed.add(row);
			else if (row.kind === 'review') review.add(row);
		}
	}
	return { removed, review };
}
