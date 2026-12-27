import * as v from 'valibot';
import { cacheFile } from './cache-directory.ts';
import { readTextOutcome } from './safe-io.ts';
import { DurableCacheFile } from './durable-cache-file.ts';
import { mergeResearchMetadata, mergeResearchRows, type ResearchRestoreReport } from './research-backup.ts';

const text = v.string();
const revision = v.strictObject({ at: v.number(), text });
const evidence = v.strictObject({
	project: text, item: text, title: text, attachment: text, page: text, annotation: text,
	field: text, value: text, unit: text, source: text, excerpt: text, figure: text,
	claim: text, relation: text, reviewer: text, section: text, document: text,
	interpretation: v.optional(text), filename: v.optional(text), pageLabel: v.optional(text), capturedAt: v.optional(text),
	fileStamp: v.optional(text), figureNote: v.optional(v.literal('figure')),
});
const data = v.strictObject({
	version: v.picklist([1, 2]), revisions: v.record(text, v.array(revision)),
	rows: v.array(evidence), views: v.record(text, text),
	manuscriptTargets: v.optional(v.array(v.strictObject({ project: text, item: v.pipe(text, v.regex(/^\d+:[a-zA-Z0-9_]+$/)) }))),
});

export type ResearchData = v.InferOutput<typeof data>;
export type ManuscriptTargets = ReadonlyArray<Readonly<{ project: string; item: string }>>;
export type Evidence = v.InferOutput<typeof evidence>;

function extended(row: Evidence) {
	return row.interpretation !== undefined || row.figureNote !== undefined;
}

function validSnapshot(row: Evidence): boolean {
	// Ordinary manual and figure records predate text capture. Their source fields can be blank.
	if (row.interpretation === undefined) {
		return [row.filename, row.pageLabel, row.capturedAt, row.fileStamp].every(value => value === undefined);
	}
	if (row.figureNote || !row.project.trim() || row.filename === undefined || row.pageLabel === undefined ||
		!row.capturedAt || !Number.isFinite(Date.parse(row.capturedAt)) || !/^[1-9]\d*$/.test(row.page) ||
		!Number.isSafeInteger(Number(row.page))) return false;
	const refs = [row.item, row.attachment, row.annotation];
	const library = row.item.split(':')[0];
	return Number.isSafeInteger(Number(library)) && new Set(refs).size === refs.length &&
		refs.every(ref => /^[1-9]\d*:[a-zA-Z0-9_]+$/.test(ref) && ref.startsWith(library + ':'));
}

export function parseResearch(raw: string): ResearchData {
	const result = v.parse(data, JSON.parse(raw));
	if (result.rows.some(row => (result.version === 1 && extended(row)) || !validSnapshot(row))) {
		throw new Error('Invalid evidence snapshot');
	}
	return result;
}

export function itemRef(item?: { libraryID?: number; key?: string }): string {
	return item?.libraryID && item.key ? item.libraryID + ':' + item.key : '';
}

export class ResearchStore {
	private file: DurableCacheFile;
	private root: string | undefined;
	private loaded = false;
	private committedTargets: ManuscriptTargets = [];
	private targetSource?: ManuscriptTargets;
	private readonly targetListeners = new Set<() => void>();
	private readOnly = false;
	private legacyRaw = '';
	private writes: Promise<unknown> = Promise.resolve();
	whenIdle() { return this.writes; }
	private loadPromise: Promise<void> | null = null;
	value: ResearchData = { version: 1, revisions: {}, rows: [], views: {} };

	constructor(root?: string) {
		this.root = root;
		this.file = new DurableCacheFile('reading', 'research-data', root);
	}

	configure(root?: string): void {
		if (this.loaded || this.loadPromise || root === this.root) return;
		this.root = root;
		this.file = new DurableCacheFile('reading', 'research-data', root);
	}

	async load(): Promise<void> {
		this.readOnly = false;
		const loaded = await this.file.load((raw) => {
			try {
				const current = parseResearch(raw);
				this.legacyRaw = current.version === 1 ? raw : '';
				return current;
			} catch {
				// A newer schema must never be replaced with an older backup or an empty file.
				this.readOnly = true;
				return null;
			}
		});
		if (loaded) this.value = loaded;
		if (this.file.lastError) this.readOnly = true;
		this.loaded = true;
		this.publishTargets(this.readOnly ? undefined : this.value.manuscriptTargets);
	}

	// Editors may stage a new array while disk IO is pending. Never use an uncommitted
	// project selection to report missing citations, including during a failed save.
	savedTargets(): ManuscriptTargets | undefined {
		return this.loaded && !this.readOnly ? this.committedTargets : undefined;
	}

	onTargetsChanged(listener: () => void) {
		this.targetListeners.add(listener);
		return () => { this.targetListeners.delete(listener); };
	}

	private publishTargets(source?: ManuscriptTargets): void {
		if (this.targetSource === source) return;
		this.targetSource = source;
		this.committedTargets = Object.freeze((source ?? []).map(({ project, item }) => Object.freeze({ project, item })));
		for (const notify of this.targetListeners) {
			try { notify(); } catch { /* A closed panel cannot invalidate a completed write. */ }
		}
	}

	ensureLoaded(): Promise<void> {
		if (this.loaded) return Promise.resolve();
		if (!this.loadPromise) {
			this.loadPromise = this.load().finally(() => { this.loadPromise = null; });
		}
		return this.loadPromise;
	}

	isLoaded(): boolean { return this.loaded; }

	isReadOnly(): boolean { return this.readOnly; }

	private enqueue<T>(run: () => Promise<T>): Promise<T> {
		const result = this.writes.then(run);
		this.writes = result.catch(() => {});
		return result;
	}

	private async preserveLegacy(): Promise<boolean> {
		const io = (globalThis as unknown as { IOUtils?: {
			makeDirectory(path: string, options: object): Promise<void>;
			writeUTF8(path: string, raw: string, options: object): Promise<void>;
		} }).IOUtils;
		if (!io) return false;
		let path = cacheFile(this.file.directory, 'research-data.before-capture.json');
		try {
			const prior = await readTextOutcome(path);
			if (prior.status === 'error') return false;
			const legacy = this.legacyRaw || JSON.stringify({ ...this.value, version: 1, rows: this.value.rows.filter(r => !extended(r)) }, null, 2);
			if (prior.status === 'ok') {
				if (prior.text === legacy) return true;
				// A rollback followed by edits needs its own recovery copy. Keep the first one intact.
				path = cacheFile(this.file.directory, `research-data.before-capture.${Date.now()}.json`);
			}
			await io.makeDirectory?.(this.file.directory, { ignoreExisting: true, createAncestors: true });
			await io.writeUTF8(path, legacy, { tmpPath: path + '.tmp', noOverwrite: true });
			const copy = await readTextOutcome(path);
			return copy.status === 'ok' && copy.text === legacy;
		} catch { return false; }
	}

	private async persist(db: ResearchData, rows: Evidence[], replace: boolean, allowed: () => boolean,
		metadata?: Partial<ReturnType<typeof mergeResearchMetadata>>): Promise<boolean> {
		if (this.readOnly || !allowed() || db !== this.value || !rows.every(validSnapshot)) return false;
		const upgrade = db.version === 1 && rows.some(extended);
		if (upgrade && !await this.preserveLegacy()) return false;
		const version = upgrade ? 2 : db.version;
		let raw = '';
		let targets: ManuscriptTargets | undefined;
		const serialize = () => {
			if (!allowed() || db !== this.value) throw new Error('Research write cancelled');
			targets = metadata?.manuscriptTargets ?? db.manuscriptTargets;
			raw = JSON.stringify({ ...db, ...metadata, version, rows }, null, 2);
			return raw;
		};
		const clear = replace && metadata?.revisions ? await this.file.stageClear(serialize) : undefined;
		const saved = clear ? clear.saved : await this.file.write(serialize, 60_000, replace);
		if (clear && !saved && db === this.value) {
			await clear.restore(() => JSON.stringify(db, null, 2));
		}
		if (!saved || db !== this.value) return false;
		db.version = version;
		db.rows = rows;
		this.legacyRaw = version === 1 ? raw : '';
		this.publishTargets(targets);
		return true;
	}

	save(replaceBackup = false): Promise<boolean> {
		return this.enqueue(() => this.persist(this.value, this.value.rows, replaceBackup, () => true));
	}

	backupSnapshot(): Promise<string | undefined> {
		return this.enqueue(async () => {
			await this.ensureLoaded();
			return this.readOnly || !this.value.rows.every(validSnapshot) ? undefined : JSON.stringify(this.value);
		});
	}

	mergeBackup(incoming: ResearchData, allowed: () => boolean = () => true): Promise<ResearchRestoreReport | null> {
		return this.enqueue(async () => {
			await this.ensureLoaded();
			if (this.readOnly || !allowed() || !incoming.rows.every(validSnapshot)) return null;
			const db = this.value;
			const { rows, report } = mergeResearchRows(db.rows, incoming.rows);
			const metadata = mergeResearchMetadata(db, incoming, report);
			const before = db.revisions;
			if (!await this.persist(db, rows, false, allowed, metadata)) return null;
			// Note history, view and manuscript editors may enqueue synchronous changes
			// while IO is pending. Rebase the additions without replacing the shared db.
			const latest = mergeResearchMetadata(db, incoming);
			if (before !== db.revisions) latest.revisions = db.revisions;
			Object.assign(db, latest);
			return report;
		});
	}

	/** Recheck row identity in the shared queue. Publish a new collection only after a successful write. */
	changeRows(change: (rows: readonly Evidence[]) => Evidence[] | undefined, allowed: () => boolean = () => true): Promise<boolean> {
		return this.enqueue(async () => {
			if (this.readOnly || !allowed()) return false;
			const db = this.value;
			const next = change(db.rows);
			return next ? this.persist(db, next, false, allowed) : true;
		});
	}

	clearRevisions(clearNotes?: () => Promise<boolean>): Promise<boolean> {
		// Capture the requested revisions before waiting for a previous writer.
		const requested = this.loaded ? new Set(Object.values(this.value.revisions).flat()) : undefined;
		return this.enqueue(async () => {
			await this.ensureLoaded();
			if (this.readOnly) return false;
			const removed = requested ?? new Set(Object.values(this.value.revisions).flat());
			if (clearNotes && !await clearNotes()) return false;
			if (!removed.size) return true;
			const db = this.value;
			function remaining() {
				const revisions: ResearchData['revisions'] = {};
				for (const [key, entries] of Object.entries(db.revisions)) {
					const keep = entries.filter(entry => !removed.has(entry));
					if (keep.length) revisions[key] = keep;
				}
				return revisions;
			}
			if (!await this.persist(db, db.rows, true, () => !this.readOnly, { revisions: remaining() })) return false;
			db.revisions = remaining();
			return true;
		});
	}

	remember(id: number, previous: string): void {
		if (this.readOnly || !previous) return;
		const host = globalThis as unknown as { Zotero?: { Items?: { get?(id: number): { libraryID: number; key: string } } } };
		let ref = '';
		try { ref = itemRef(host.Zotero?.Items?.get?.(id)); } catch { return; }
		if (!ref) return;
		const revisions = this.value.revisions[ref] ??= [];
		if (revisions[0]?.text === previous) return;
		revisions.unshift({ at: Date.now(), text: previous });
		revisions.splice(30);
		void this.save();
	}
}
