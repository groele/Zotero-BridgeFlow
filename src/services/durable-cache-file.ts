import { cacheFile, cacheReadPaths, cacheSection } from './cache-directory.ts';
import { serializeCacheOperation } from './cache-transactions.ts';
import { cacheIO, quarantineFile, readTextOutcome, type CacheIO } from './safe-io.ts';

interface Baseline {
	// Only valid primary text can rotate into the backup. Unparseable primary
	// text may be replaced after quarantine, but must never be rotated.
	primary?: string;
	valid: boolean;
	recovery?: { path: string; text: string };
}

interface ClearWrites {
	primary?: string;
	backup?: string;
}

export interface StagedCacheClear {
	readonly saved: boolean;
	restore(serialize: () => string): Promise<boolean>;
}

async function checkContent(io: Partial<CacheIO>, path: string, expected?: string): Promise<void> {
	// Known files need a single read, not a separate existence roundtrip.
	// An unexpectedly present file need not be loaded into memory at all.
	const matches = expected === undefined
		? await io.exists?.(path) === false
		: await io.readUTF8?.(path) === expected;
	if (!matches) {
		throw new Error('Cache content changed or write unconfirmed. Reload before saving.');
	}
}

/** Shared per-path serialization plus an instance-local optimistic read baseline. */
export class DurableCacheFile {
	private baseline?: Baseline;
	private backedUpAt?: number;
	private writeBlocked = false;
	// Bind a partial clear to its primary content. A failed or abandoned clear
	// must never make a later unrelated edit overwrite the recovery copy.
	private pendingReplacement?: string;
	readonly directory: string;
	readonly path: string;
	readonly backup: string;
	readonly paths: readonly string[];
	needsMigration = false;
	lastError = '';

	constructor(section: string, name: string, root?: string) {
		const file = name + '.json', backup = name + '.bak.json';
		this.directory = cacheSection(section, root);
		this.path = cacheFile(this.directory, file);
		this.backup = cacheFile(this.directory, backup);
		this.paths = cacheReadPaths(section, file, backup, root);
	}

	load<T>(parse: (text: string, path: string) => T, legacyPaths: readonly string[] = []): Promise<T | null> {
		return serializeCacheOperation(this.path, () => this.read(parse, legacyPaths));
	}

	private block(reason: string) {
		this.writeBlocked = true;
		this.lastError = reason;
	}

	private async read<T>(parse: (text: string, path: string) => T, legacyPaths: readonly string[]): Promise<T | null> {
		this.writeBlocked = false;
		this.needsMigration = false;
		this.lastError = '';
		this.backedUpAt = undefined;
		const baseline: Baseline = { valid: false };
		this.baseline = baseline;
		const io = cacheIO();
		if (!io?.exists || !io.readUTF8) {
			this.block('Cache reads unavailable');
			return null;
		}
		for (const path of new Set([...this.paths, ...legacyPaths])) {
			const outcome = await readTextOutcome(path, io);
			if (outcome.status === 'missing') continue;
			if (outcome.status === 'error') {
				// A fallback may be safe to display, but not to promote over an
				// unreadable file, even if the next access no longer fails.
				this.block('Cache could not be read');
				continue;
			}
			const main = path === this.path;
			if (main) baseline.primary = outcome.text;
			try {
				const value = parse(outcome.text, path);
				if (value == null) {
					this.block('Unrecognized cache format');
					return null;
				}
				if (main) baseline.valid = true;
				else baseline.recovery = { path, text: outcome.text };
				this.needsMigration = !main || (outcome.text.length > 24 && !outcome.text.trimEnd().includes('\n'));
				return value;
			} catch {
				if ((main || path === this.backup) && !await quarantineFile(path, outcome.text)) {
					this.block('Damaged cache could not be preserved');
				}
			}
		}
		return null;
	}

	write(serialize: () => string, backupInterval = 0, replaceBackup = false): Promise<boolean> {
		return this.persist(serialize, backupInterval, replaceBackup);
	}

	/** A multi-file clear may need to undo even a fully verified replacement. */
	async stageClear(serialize: () => string): Promise<StagedCacheClear> {
		const writes: ClearWrites = {};
		const saved = await this.persist(serialize, 0, true, writes);
		return { saved, restore: original => this.restoreClear(writes, original) };
	}

	private restoreClear(writes: ClearWrites, serialize: () => string): Promise<boolean> {
		return serializeCacheOperation(this.path, async () => {
			if (writes.primary === undefined || this.writeBlocked) return false;
			const io = cacheIO();
			try {
				if (!io?.writeUTF8 || !io.readUTF8) throw new Error('Cache storage is unavailable');
				// A write can complete before its verification read fails. Use only
				// the bytes this clear actually wrote, never adopt arbitrary disk data.
				await checkContent(io, this.path, writes.primary);
				const text = serialize();
				await io.writeUTF8(this.path, text, { tmpPath: this.path + '.tmp', flush: true });
				await checkContent(io, this.path, text);
				this.pendingReplacement = undefined;
				this.baseline = { primary: text, valid: true };
				if (writes.backup !== undefined) {
					await checkContent(io, this.backup, writes.backup);
					await io.writeUTF8(this.backup, text, { tmpPath: this.backup + '.tmp', flush: true });
					await checkContent(io, this.backup, text);
					this.backedUpAt = Date.now();
				}
				this.lastError = '';
				return true;
			} catch (err) {
				this.lastError = String(err);
				return false;
			}
		});
	}

	private persist(serialize: () => string, backupInterval: number, replaceBackup: boolean, clear?: ClearWrites): Promise<boolean> {
		return serializeCacheOperation(this.path, async () => {
			if (this.writeBlocked) return false;
			const io = cacheIO();
			if (!io?.writeUTF8 || !io.exists || !io.readUTF8) {
				this.lastError = 'Cache storage is unavailable';
				return false;
			}
			try {
				const text = serialize();
				if (typeof text !== 'string') throw new Error('Invalid cache serialization');
				const previous = this.baseline;
				const valid = previous?.valid ? previous.primary : undefined;
				const replace = replaceBackup || (valid !== undefined && valid === this.pendingReplacement);
				if (valid === text && !replace) {
					await checkContent(io, this.path, text);
					this.lastError = '';
					return true;
				}
				await io.makeDirectory?.(this.directory, { ignoreExisting: true, createAncestors: true });
				if (!previous || (replace && previous.primary === undefined && !previous.recovery)) {
					// A first-use save must not mask existing data. After a successful load,
					// restore workflows can stage a new recovery file before committing
					// the primary. A clear may not overwrite that new file.
					await Promise.all([...new Set(this.paths)].filter(path => path !== this.path)
						.map(path => checkContent(io, path)));
				} else if (previous.recovery) {
					await checkContent(io, previous.recovery.path, previous.recovery.text);
				}
				const rotate = !replace && valid !== undefined
					&& (this.backedUpAt === undefined || Date.now() - this.backedUpAt >= backupInterval);
				if (rotate) {
					await checkContent(io, this.path, valid);
					await io.writeUTF8(this.backup, valid, { tmpPath: this.backup + '.tmp', flush: true });
					await checkContent(io, this.backup, valid);
					this.backedUpAt = Date.now();
				}
				const backup = clear && await readTextOutcome(this.backup, io);
				if (backup?.status === 'error') throw new Error('Cache backup could not be read');
				await checkContent(io, this.path, previous?.primary);
				await io.writeUTF8(this.path, text, { tmpPath: this.path + '.tmp', flush: true });
				if (clear) clear.primary = text;
				this.pendingReplacement = replace ? text : undefined;
				await checkContent(io, this.path, text);
				this.baseline = { primary: text, valid: true };
				if (replace) {
					if (backup) await checkContent(io, this.backup, backup.status === 'ok' ? backup.text : undefined);
					await io.writeUTF8(this.backup, text, { tmpPath: this.backup + '.tmp', flush: true });
					if (clear) clear.backup = text;
					await checkContent(io, this.backup, text);
					this.pendingReplacement = undefined;
					this.backedUpAt = Date.now();
				}
				this.needsMigration = false;
				this.lastError = '';
				return true;
			} catch (err) {
				this.lastError = String(err);
				return false;
			}
		});
	}
}
