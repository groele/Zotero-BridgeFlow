import { serializeCacheOperation } from '../../../services/cache-transactions.ts';
import * as v from 'valibot';
import { DurableCacheFile } from '../../../services/durable-cache-file.ts';
import type { CitationVersion } from './citation-version-model.ts';

const MAX_VERSIONS = 128;
const MAX_ENTRIES = 50_000;
const MAX_LENGTH = 16 * 1024 * 1024;
const positive = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const name = (limit: number) => v.pipe(v.string(), v.check(s => s.length <= limit && Boolean(s.trim())));

// Validate each row in one pass. Parsed JSON is already detached from the caller.
function validEntries(value: unknown): boolean {
	if (!Array.isArray(value) || value.length > 10_000) return false;
	const seen = new Set<string>();
	for (const row of value as Partial<CitationVersion['entries'][number]>[]) {
		if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== 5
			|| !Object.hasOwn(row, 'libraryID') || !Object.hasOwn(row, 'key') || !Object.hasOwn(row, 'count')
			|| !Object.hasOwn(row, 'title') || !Object.hasOwn(row, 'doi')
			|| !positive(row.libraryID) || !positive(row.count)
			|| typeof row.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(row.key)
			|| typeof row.title !== 'string' || row.title.length > 500
			|| typeof row.doi !== 'string' || row.doi.length > 512) return false;
		const key = row.libraryID + ':' + row.key;
		if (seen.has(key)) return false;
		seen.add(key);
	}
	return true;
}

const snapshot = v.strictObject({
	session: name(256),
	document: name(512),
	label: name(80),
	savedAt: v.pipe(v.number(), v.check(n => positive(n) && Number.isFinite(new Date(n).getTime()))),
	entries: v.custom<CitationVersion['entries']>(validEntries),
});
const schema = v.strictObject({
	version: v.literal(1),
	versions: v.custom<unknown[]>(items => Array.isArray(items) && items.length <= MAX_VERSIONS),
});

function identical(a: CitationVersion, b: CitationVersion): boolean {
	return a.savedAt === b.savedAt && a.label === b.label && a.document === b.document && a.session === b.session
		&& a.entries.length === b.entries.length && a.entries.every((row, i) => {
			const other = b.entries[i];
			return row.libraryID === other.libraryID && row.key === other.key && row.title === other.title
				&& row.doi === other.doi && row.count === other.count;
		});
}

function checkLimits(versions: readonly CitationVersion[]): void {
	if (versions.length > MAX_VERSIONS || versions.reduce((count, version) => count + version.entries.length, 0) > MAX_ENTRIES) {
		throw new Error('Citation version capacity reached');
	}
	if (new Set(versions.map(version => version.savedAt)).size !== versions.length) {
		throw new Error('Duplicate citation version timestamp');
	}
}

// A standard JSON envelope with one compact line per version permits bounded parsing
// and reuse of validated, unchanged records. Also read the original pretty-printed JSON.
const HEADER = '{"version":1,"versions":[\n';
const FOOTER = '\n]}\n';
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function assertActive(valid?: () => boolean): void {
	if (valid && !valid()) throw new Error('Citation version operation cancelled');
}

async function decode(text: string, valid?: () => boolean, raw?: Map<number, string>): Promise<CitationVersion[]> {
	if (text.length > MAX_LENGTH) throw new Error('Citation version file too large');
	let lines: string[] | undefined;
	if (text.startsWith(HEADER) && text.endsWith(FOOTER)) {
		const body = text.slice(HEADER.length, -FOOTER.length);
		const parts = body ? body.split(',\n', MAX_VERSIONS + 1) : [];
		if (parts.length <= MAX_VERSIONS && parts.every(line =>
			line.startsWith('{') && line.endsWith('}') && !line.includes('\n'))) lines = parts;
	}
	const items = lines ?? v.parse(schema, JSON.parse(text), { abortEarly: true }).versions;
	const versions: CitationVersion[] = [];
	let rows = 0;
	for (const item of items) {
		const encoded = lines?.[versions.length];
		const current = v.parse(snapshot, encoded === undefined ? item : JSON.parse(encoded), { abortEarly: true });
		if (encoded !== undefined) raw?.set(current.savedAt, encoded);
		versions.push(current);
		rows += current.entries.length;
		if (rows >= 5_000) {
			await pause();
			assertActive(valid);
			rows = 0;
		}
	}
	checkLimits(versions);
	return versions;
}

interface ArchiveIO {
	exists(path: string): Promise<boolean>;
	stat?(path: string): Promise<{ size: number }>;
	readUTF8(path: string): Promise<string>;
	writeUTF8(path: string, text: string, options: { tmpPath: string; flush: boolean }): Promise<unknown>;
	makeDirectory?(path: string, options: { ignoreExisting: boolean; createAncestors: boolean }): Promise<unknown>;
}

function archiveIO(): ArchiveIO {
	const io = (globalThis as unknown as { IOUtils?: ArchiveIO }).IOUtils;
	if (!io?.exists || !io.readUTF8) throw new Error('Citation version storage unavailable');
	return io;
}

// A UTF-16 code unit requires at most three UTF-8 bytes. Refuse oversized files
// before allocating their text when the host provides stat() and recheck after I/O.
async function read(io: ArchiveIO, path: string, valid?: () => boolean): Promise<string | undefined> {
	const exists = await io.exists(path);
	assertActive(valid);
	if (exists === false) return undefined;
	if (exists !== true) throw new Error('Citation version file existence unknown');
	if (io.stat) {
		const size = (await io.stat(path))?.size;
		assertActive(valid);
		if (!Number.isSafeInteger(size) || size < 0) throw new Error('Citation version file size unknown');
		if (size > MAX_LENGTH * 3) throw new Error('Citation version file too large');
	}
	const text = await io.readUTF8(path);
	assertActive(valid);
	if (typeof text !== 'string') throw new Error('Cannot read citation versions');
	if (text.length > MAX_LENGTH) throw new Error('Citation version file too large');
	return text;
}

interface Archive {
	primary?: string;
	backup?: string;
	versions: CitationVersion[];
}

// Only this root is eligible. Never quarantine or replace a damaged or newer archive.
async function load(file: DurableCacheFile, valid?: () => boolean, raw?: Map<number, string>): Promise<Archive> {
	assertActive(valid);
	const io = archiveIO();
	const primary = await read(io, file.path, valid);
	const backup = primary === undefined || raw ? await read(io, file.backup, valid) : undefined;
	if (backup !== undefined && primary !== undefined) await decode(backup, valid);
	const source = primary ?? backup;
	return { primary, backup, versions: source === undefined ? [] : await decode(source, valid, raw) };
}

// A synchronous serializer cannot check for cancellation while the host prepares
// the directory and recovery copy. Recheck both files and the caller before each
// atomic replacement. The queue coordinates windows in this plugin instance.
async function commit(file: DurableCacheFile, source: Archive, text: string, valid: () => boolean): Promise<void> {
	const io = archiveIO();
	const active = () => assertActive(valid);
	const verify = async (path: string, expected?: string) => {
		if (await read(io, path) !== expected) throw new Error('Could not verify citation versions');
	};
	const write = (path: string, value: string) => {
		active();
		return io.writeUTF8(path, value, { tmpPath: path + '.tmp', flush: true });
	};
	active();
	await io.makeDirectory?.(file.directory, { ignoreExisting: true, createAncestors: true });
	active();
	await Promise.all([verify(file.path, source.primary), verify(file.backup, source.backup)]);
	if (source.primary !== undefined) {
		await write(file.backup, source.primary);
		active();
		await Promise.all([verify(file.backup, source.primary), verify(file.path, source.primary)]);
	}
	await write(file.path, text);
	await verify(file.path, text);
}

/** A local, on-demand archive of explicitly saved citation snapshots. No automatic pruning. */
export class CitationVersionStore {
	private readonly customDir?: string;

	constructor(customDir?: string) {
		this.customDir = customDir;
	}

	private open(): DurableCacheFile {
		// Start with a clean backup baseline even if a previous primary disappeared.
		return new DurableCacheFile('citations', 'word-versions', this.customDir);
	}

	async list(valid?: () => boolean): Promise<readonly CitationVersion[]> {
		const file = this.open();
		return serializeCacheOperation(file.path, async () => (await load(file, valid)).versions.sort((a, b) => b.savedAt - a.savedAt));
	}

	add(version: CitationVersion, valid: () => boolean): Promise<void> {
		return this.change(version, valid, false);
	}

	remove(version: CitationVersion, valid: () => boolean): Promise<void> {
		return this.change(version, valid, true);
	}

	private async change(version: CitationVersion, valid: () => boolean, remove: boolean): Promise<void> {
		// Validate and detach the caller's data before waiting behind earlier writes.
		const requested = v.parse(snapshot, version, { abortEarly: true });
		requested.entries = requested.entries.map(({ libraryID, key, title, doi, count }) => ({ libraryID, key, title, doi, count }));
		const file = this.open();
		return serializeCacheOperation(file.path, async () => {
			const raw = new Map<number, string>();
			const source = await load(file, valid, raw);
			const { versions } = source;
			if (remove) {
				const index = versions.findIndex(row => row.savedAt === requested.savedAt);
				if (index < 0 || !identical(versions[index], requested)) {
					throw new Error('Citation version changed');
				}
				versions.splice(index, 1);
			} else {
				versions.push(requested);
			}
			checkLimits(versions);
			const text = HEADER + versions.map(row => raw.get(row.savedAt) ?? JSON.stringify(row)).join(',\n') + FOOTER;
			if (text.length > MAX_LENGTH) throw new Error('Citation version file too large');
			await commit(file, source, text, valid);
		});
	}
}
