import { validCitationItem } from '../orphan/citation-item-validation.ts';
import type { CitationBadgeInfo, CitationSnapshotPayload } from '../../../kernel/types.ts';
import { extractSessionCitationsWithOrphans } from '../orphan/orphan-extraction.ts';
import { lockWordRead } from './word-command.ts';
import { openWordFieldReader, WordDocumentChanged } from './word-field-reader.ts';
import { extractDocumentBaseName } from './session-tracker.ts';
import { projectedSource, rememberSource } from './session-record.ts';

type MaybeAsync<T> = T | Promise<T>;
interface ReadDocument {
	readonly documentName?: string;
	readonly fullName?: string;
	getDocumentData(expectedPath?: string): MaybeAsync<string>;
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
	if (typeof code !== 'string') throw new OverviewReadError('invalid');
	const raw = code.trim().replace(/^ADDIN\s+/i, '').replace(/^ZOTERO_/i, '');
	if (/^BIBL\b/i.test(raw)) return;
	const match = /^(?:ITEM|CITATION)\s+(?:CSL_CITATION\s+)?(\{[\s\S]*\})(?:\s+\\\*\s+(?:MERGEFORMAT|CHARFORMAT))?$/i.exec(raw);
	if (match) {
		try {
			const citation = JSON.parse(match[1]);
			if (Array.isArray(citation.citationItems) && citation.citationItems.length
				&& citation.citationItems.every(validCitationItem)) return citation;
		} catch { /* A partial field must not silently reduce the totals. */ }
	}
	throw new OverviewReadError('invalid');
}

// An unresponsive adapter must not retain the command lock after the UI aborts.
// If opening a document completes late, only release its resources.
function interruptible<T>(work: MaybeAsync<T>, signal: AbortSignal, late?: (value: T) => Promise<void>): MaybeAsync<T> {
	if (!work || typeof (work as Promise<T>).then !== 'function') return work;
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(new OverviewReadError('changed'));
		if (signal.aborted) onAbort();
		else signal.addEventListener('abort', onAbort, { once: true });
		Promise.resolve(work).then(value => {
			if (signal.aborted && late) void late(value).catch(() => {});
			else resolve(value);
		}, reject).finally(() => signal.removeEventListener('abort', onAbort));
	});
}

async function closeDocument(doc: ReadDocument) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const close = async () => { try { await doc.cleanup(); } finally { await doc.complete?.(); } };
	try {
		await Promise.race([close(), new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new OverviewReadError('timeout')), 2000);
		})]);
	} finally { clearTimeout(timer); }
}

// Read the adapter directly. Integration.execCommand('refresh') also writes the bibliography and document data.
export async function readOverviewSnapshot(base: CitationSnapshotPayload, signal: AbortSignal,
	host: WordHost = (globalThis as { Zotero?: WordHost }).Zotero ?? {}): Promise<CitationSnapshotPayload> {
	const integration = host.Integration;
	const sessionID = base.activeSessionID;
	const source = projectedSource(base.byItemID);
	const winPath = source && /^(?:[a-z]:[\\/]|\\\\)/i.test(source) ? source.replace(/\//g, '\\') : undefined;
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
		if (host.isWin) doc = await interruptible(openWordFieldReader(signal), signal, closeDocument);
		else {
			const path = '/Applications/Microsoft Word.app/';
			const app = integration.getApplication('MacWord16', 'citationOverview', path);
			doc = await interruptible(app.getDocument ? app.getDocument(path) : app.getActiveDocument(), signal, closeDocument);
		}
		let initial: { raw: string; name?: string; fullName?: string } | undefined;
		const verify = async (document: ReadDocument) => {
			check();
			const raw = await interruptible(host.isWin ? document.getDocumentData(winPath) : document.getDocumentData(), signal);
			check();
			if (typeof raw !== 'string' || !raw.trim()) throw new OverviewReadError('invalid');
			const data = new integration.DocumentData(raw);
			if (data.sessionID !== sessionID) throw new OverviewReadError('different');
			const fullName = document.fullName;
			const name = document.documentName || fullName;
			if (initial && (initial.name !== name || initial.fullName !== fullName)) throw new OverviewReadError('different');
			if (initial && initial.raw !== raw) throw new OverviewReadError('changed');
			initial ??= { raw, name, fullName };
			if (host.isWin && !name) throw new OverviewReadError('invalid');
			const macPath = host.isMac && source?.startsWith('/') && fullName?.startsWith('/');
			if (macPath && source?.normalize('NFC') !== fullName?.normalize('NFC')) throw new OverviewReadError('different');
			const expected = source && ((host.isWin && winPath) || macPath)
				? extractDocumentBaseName(source) : base.activeDocumentName;
			if (name && expected && !/^(?:Word 文档（名称待识别）|Word document \(name pending\)|Untitled Word Document)(?:\s|$)/i.test(expected)
				&& extractDocumentBaseName(name).normalize('NFC') !== expected.normalize('NFC')) throw new OverviewReadError('different');
			if (!data.prefs?.fieldType || (host.isWin && data.prefs.fieldType !== 'Field')) throw new OverviewReadError('invalid');
			check();
			return data.prefs;
		};
		const prefs = await verify(doc);
		const citationsByIndex = [];
		for (let attempt = 0; attempt < 2; attempt++) {
			const fields = await interruptible(doc.getFields(prefs.fieldType), signal);
			check();
			let scanned = 0, started = Date.now();
			for (const field of fields) {
				check();
				const value = field.getCode();
				const code = typeof value === 'string' ? value : await interruptible(value, signal);
				check();
				const citation = parseField(code);
				if (citation) citationsByIndex.push(citation);
				// The Windows transport returns synchronous getters. Microtasks alone
				// cannot dispatch cancellation, a window close or the read deadline.
				if (++scanned >= 512 || (scanned % 32 === 0 && Date.now() - started >= 5)) {
					await new Promise<void>(resolve => setTimeout(resolve, 0));
					scanned = 0;
					started = Date.now();
				}
			}
			const after = await verify(doc);
			if (after.fieldType !== prefs.fieldType || Boolean(after.delayCitationUpdates) !== Boolean(prefs.delayCitationUpdates)) {
				throw new OverviewReadError('changed');
			}
			if (citationsByIndex.length || !base.byItemID.size) break;
		}
		const { citations, orphans } = extractSessionCitationsWithOrphans({ sessionID, citationsByIndex });
		const byItemID = new Map<number, CitationBadgeInfo>();
		// A direct field read has no live citeproc registry. Its ordinals describe field order.
		for (const entry of citations) {
			byItemID.set(entry.itemID, { ...entry, sessionID, documentName: base.activeDocumentName });
		}
		if (source) rememberSource(byItemID, source);
		await closeDocumentOnce();
		check();
		return {
			activeSessionID: sessionID, activeDocumentName: base.activeDocumentName, byItemID, orphans,
			citedItemIDs: [...byItemID.keys()], totalCitedCount: byItemID.size,
			delayCitationUpdates: Boolean(prefs.delayCitationUpdates), isSyncing: false,
		};
	} catch (error) {
		if (error instanceof WordDocumentChanged) throw new OverviewReadError('different');
		throw error;
	} finally {
		try { await closeDocumentOnce(); } finally { unlock(); }
	}

	async function closeDocumentOnce() {
		const current = doc;
		doc = undefined;
		if (current) await closeDocument(current);
	}
}
