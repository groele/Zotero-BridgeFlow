import { parseLibrary } from './color-palette-store.ts';
import { parseFigureBookmarks } from './figure-bookmarks-schema.ts';
import { parseResearch } from './research-data-store.ts';

export const workspaceFile = 'workspace/workspace-snapshots.json';
export const citationFile = 'citations/citation-history.json';
export const backupFiles = [
	workspaceFile, 'reading/reading-progress.json', 'reading/brief-notes.json', 'reading/research-data.json',
	'reading/figure-bookmarks.json', 'reading/annotation-links.json', 'ratings/item-ratings.json',
	'color-palette/saved-palettes.json', 'citations/ignored-reminders.json', citationFile,
] as const;
export type Payload = Record<string, string>;
export type WorkspaceValidator = (path: string, raw: string) => void;

export function validateBridgeBackup(files: Payload, validateWorkspace: WorkspaceValidator): void {
	if (!Object.keys(files).length) throw new Error('Empty BridgeFlow snapshot');
	for (const [path, raw] of Object.entries(files)) {
		if (!backupFiles.includes(path as typeof backupFiles[number]) || typeof raw !== 'string') throw new Error('Unexpected BridgeFlow file');
		const data = JSON.parse(raw, (key, value: unknown) => {
			if (/^(?:__proto__|prototype|constructor|authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|cookie)$/i.test(key)) throw new Error('Unexpected field');
			return value;
		});
		if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid file');
		switch (path) {
			case 'reading/research-data.json': parseResearch(raw); break;
			case 'reading/figure-bookmarks.json': parseFigureBookmarks(raw); break;
			case 'color-palette/saved-palettes.json': parseLibrary(raw); break;
			case 'reading/annotation-links.json':
				if (data.schemaVersion !== 1 || !Array.isArray(data.edges) ||
					data.edges.some((edge: { fromKey?: string; toKey?: string }) =>
						typeof edge?.fromKey !== 'string' || typeof edge.toKey !== 'string')) throw new Error('Invalid links');
				break;
			case 'ratings/item-ratings.json':
				if (data.format !== 'zotero-bridgeflow-item-ratings' || data.version !== 1 || !data.ratings ||
					typeof data.ratings !== 'object' || Array.isArray(data.ratings) ||
					Object.entries(data.ratings).some(([key, n]) => !/^(?:\d+:[A-Z0-9]+|item:\d+)$/i.test(key) ||
						typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 5)) throw new Error('Invalid ratings');
				break;
			case 'citations/ignored-reminders.json':
				if (data.format !== 'zotero-bridgeflow-ignored-reminders' || data.version !== 1 ||
					!Array.isArray(data.ignored) || data.ignored.some((k: unknown) => typeof k !== 'string')) throw new Error('Invalid reminders');
				break;
			case citationFile:
				if (data.version !== 1 || !Array.isArray(data.records) ||
					data.records.some((r: { itemID?: number; text?: string }) =>
						typeof r?.text !== 'string' || !Number.isSafeInteger(r.itemID) || Number(r.itemID) <= 0)) throw new Error('Invalid citations');
				break;
			default: validateWorkspace(path, raw);
		}
	}
}
