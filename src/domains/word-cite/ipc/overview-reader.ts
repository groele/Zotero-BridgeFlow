import type { CitationBadgeInfo, CitationSnapshotPayload } from '../../../kernel/types.ts';
import { extractSessionCitationsWithOrphans } from '../orphan/orphan-extraction.ts';
import { lockWordRead } from './word-command.ts';
import { openWordFieldReader } from './word-field-reader.ts';

type MaybeAsync<T> = T | Promise<T>;
interface ReadDocument {
	getDocumentData(): MaybeAsync<string>;
	getFields(type: string): MaybeAsync<Iterable<{ getCode(): MaybeAsync<string> }>>;
	cleanup(): MaybeAsync<void>;
	complete?(): MaybeAsync<void>;
}
interface WordHost {
	isWin?: boolean;
	isMac?: boolean;
	Integration?: {
		currentDoc?: unknown;
		DocumentData: new (text: string) => { sessionID: string; prefs: { fieldType: string; delayCitationUpdates?: boolean } };
		getApplication(agent: string, command: string, path: string | null): {
			getDocument?(path: string): MaybeAsync<ReadDocument>;
			getActiveDocument(): MaybeAsync<ReadDocument>;
		};
	};
}

export type ReadFailure = 'busy' | 'different' | 'invalid' | 'unavailable' | 'changed' | 'metadata' | 'timeout';
export class OverviewReadError extends Error {
	readonly reason: ReadFailure;
	constructor(reason: ReadFailure) { super(reason); this.reason = reason; }
}

function parseField(code: string) {
	const raw = code.trim().replace(/^(?:ADDIN\s+)?ZOTERO_/i, '');
	if (/^BIBL\b/i.test(raw)) return;
	if (/^(?:ITEM|CITATION)\b/i.test(raw)) {
		try {
			const citation = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
			if (Array.isArray(citation.citationItems) && citation.citationItems.length
				&& citation.citationItems.every((item: Record<string, unknown>) =>
					item && (item.id || item.itemID || item.uris || item.uri || item.itemData))) return citation;
		} catch { /* A partial field must not silently reduce the totals. */ }
	}
	throw new OverviewReadError('invalid');
}

// Read the adapter directly. Integration.execCommand('refresh') also writes the bibliography and document data.
export async function readOverviewSnapshot(base: CitationSnapshotPayload, signal: AbortSignal,
	host: WordHost = (globalThis as { Zotero?: WordHost }).Zotero ?? {}): Promise<CitationSnapshotPayload> {
	const integration = host.Integration;
	const sessionID = base.activeSessionID;
	if (!sessionID || !integration?.getApplication || !integration.DocumentData || (!host.isWin && !host.isMac)) {
		throw new OverviewReadError('unavailable');
	}
	const check = () => {
		if (signal.aborted) throw new OverviewReadError('changed');
		if (integration.currentDoc) throw new OverviewReadError('busy');
	};
	check();
	const unlock = lockWordRead(integration);
	if (!unlock) throw new OverviewReadError('busy');
	let doc: ReadDocument | undefined;
	try {
		if (host.isWin) doc = await openWordFieldReader(signal);
		else {
			const path = '/Applications/Microsoft Word.app/';
			const app = integration.getApplication('MacWord16', 'citationOverview', path);
			doc = await (app.getDocument ? app.getDocument(path) : app.getActiveDocument());
		}
		const verify = async (document: ReadDocument) => {
			check();
			const data = new integration.DocumentData(await document.getDocumentData());
			if (data.sessionID !== sessionID) throw new OverviewReadError('different');
			if (!data.prefs?.fieldType || (host.isWin && data.prefs.fieldType !== 'Field')) throw new OverviewReadError('invalid');
			check();
			return data.prefs;
		};
		const prefs = await verify(doc);
		const citationsByIndex = [];
		for (let attempt = 0; attempt < 2; attempt++) {
			const fields = await doc.getFields(prefs.fieldType);
			for (const field of fields) {
				check();
				const citation = parseField(await field.getCode());
				if (citation) citationsByIndex.push(citation);
			}
			await verify(doc);
			if (citationsByIndex.length || !base.byItemID.size) break;
		}
		const { citations, orphans } = extractSessionCitationsWithOrphans({ sessionID, citationsByIndex });
		const byItemID = new Map<number, CitationBadgeInfo>();
		// A direct field read has no live citeproc registry. Its ordinals describe field order.
		for (const entry of citations) {
			byItemID.set(entry.itemID, { ...entry, sessionID, documentName: base.activeDocumentName });
		}
		return {
			activeSessionID: sessionID, activeDocumentName: base.activeDocumentName, byItemID, orphans,
			citedItemIDs: [...byItemID.keys()], totalCitedCount: byItemID.size,
			delayCitationUpdates: Boolean(prefs.delayCitationUpdates), isSyncing: false,
		};
	} finally {
		try {
			try { await doc?.cleanup(); } finally { await doc?.complete?.(); }
		} finally { unlock(); }
	}
}
