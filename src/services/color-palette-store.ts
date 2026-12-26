import { readSwatches, type PaletteColorSwatch } from './color-values.ts';
import { FigurePaletteCache } from './figure-palette-cache.ts';
import { DurableCacheFile } from './durable-cache-file.ts';

export type StoredPaletteSwatch = PaletteColorSwatch;

export interface SavedColorPalette {
	readonly id: string;
	readonly sourceKey: string;
	readonly name: string;
	readonly paperTitle: string;
	readonly figureLabel: string;
	readonly pageNumber: number;
	readonly itemID: number;
	readonly attachmentID: number;
	readonly swatches: readonly StoredPaletteSwatch[];
	readonly createdAt: number;
	readonly updatedAt: number;
}

export interface SavePaletteInput {
	readonly sourceKey: string;
	readonly name: string;
	readonly paperTitle: string;
	readonly figureLabel: string;
	readonly pageNumber: number;
	readonly itemID: number;
	readonly attachmentID: number;
	readonly swatches: readonly StoredPaletteSwatch[];
}

const MAX_SAVED = 300;
const MAX_IMPORT = 8 * 1024 * 1024;
const positive = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
const text = (s: unknown, max: number) => typeof s === 'string' ? s.trim().slice(0, max) : '';
const newID = () => 'pal-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

function parsePalette(raw: unknown): SavedColorPalette {
	if (!raw || typeof raw !== 'object') throw new Error('Invalid palette');
	const o = raw as Record<string, unknown>;
	const id = text(o.id, 512);
	const sourceKey = text(o.sourceKey, 512) || id;
	const swatches = readSwatches(o.swatches);
	if (!id || id !== o.id || !swatches || (o.sourceKey && o.sourceKey !== sourceKey)) throw new Error('Invalid palette data');
	return {
		id, sourceKey, swatches,
		name: text(o.name, 140) || text(o.figureLabel, 80) || 'Palette',
		paperTitle: text(o.paperTitle, 220), figureLabel: text(o.figureLabel, 80),
		pageNumber: positive(o.pageNumber), itemID: positive(o.itemID), attachmentID: positive(o.attachmentID),
		createdAt: positive(o.createdAt) || Date.now(), updatedAt: positive(o.updatedAt) || Date.now(),
	};
}

export function parseLibrary(raw: string, allowShared = false): SavedColorPalette[] {
	const data = JSON.parse(raw);
	if (allowShared && data?.format === 'bridgeflow-hex' && Array.isArray(data.colors)) {
		if (data.colors.length > MAX_SAVED) throw new Error('Too many palettes');
		return data.colors.map((row: unknown, index: number) => {
			if (!Array.isArray(row) || row.length > 64) throw new Error('Invalid colors');
			return parsePalette({ id: newID(), name: 'Palette ' + (index + 1), swatches: row.map(hex => ({ hex })) });
		});
	}
	const list = Array.isArray(data) ? data : data?.palettes;
	if (!Array.isArray(list) || (data?.version !== undefined && data.version !== 1)) throw new Error('Invalid palette backup');
	if (allowShared && list.length > MAX_SAVED) throw new Error('Too many palettes');
	const parsed = list.map(parsePalette) as SavedColorPalette[];
	if (new Set(parsed.map(p => p.id)).size !== parsed.length) throw new Error('Duplicate palette identifiers');
	return parsed;
}

export class ColorPaletteStore {
	private readonly savedFile: DurableCacheFile;
	readonly figures: FigurePaletteCache;
	private saved: SavedColorPalette[] = [];
	private loading?: Promise<void>;
	private operations: Promise<unknown> = Promise.resolve();
	private readonly listeners = new Set<() => void>();
	private blocked = false;

	constructor(root?: string) {
		this.savedFile = new DurableCacheFile('color-palette', 'saved-palettes', root);
		this.figures = new FigurePaletteCache(root);
	}

	get readOnly(): boolean { return this.blocked; }

	async ensureLoaded(): Promise<void> {
		this.loading ??= this.loadSaved();
		await this.loading;
	}

	private async loadSaved(): Promise<void> {
		let invalid = false;
		const data = await this.savedFile.load(raw => {
			try { return parseLibrary(raw); }
			catch (error) { invalid = true; throw error; }
		});
		this.blocked = Boolean(this.savedFile.lastError || (invalid && !data));
		if (data) this.saved = data;
	}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	private notify(): void {
		for (const fn of [...this.listeners]) {
			try { fn(); } catch { /* ignore */ }
		}
	}

	listSaved(): readonly SavedColorPalette[] {
		return [...this.saved].sort((a, b) => b.updatedAt - a.updatedAt);
	}

	findBySourceKey(sourceKey: string): SavedColorPalette | undefined {
		return this.saved.find((p) => p.sourceKey === sourceKey);
	}

	// Serialize the whole read/modify/write, not just IO. Publish only committed snapshots.
	private enqueue<T>(action: () => Promise<T>): Promise<T> {
		const task = this.operations.then(async () => {
			await this.ensureLoaded();
			return action();
		});
		this.operations = task.catch(() => {});
		return task;
	}

	private async commit(next: SavedColorPalette[], replaceBackup = false): Promise<boolean> {
		if (this.blocked) return false;
		const ok = await this.savedFile.write(() => JSON.stringify({ version: 1, palettes: next }, null, 2), 0, replaceBackup);
		if (!ok) return false;
		this.saved = next;
		this.notify();
		return true;
	}

	savePalette(input: SavePaletteInput): Promise<SavedColorPalette | null> {
		return this.enqueue(async () => {
			const existing = this.findBySourceKey(input.sourceKey);
			if (!existing && this.saved.length >= MAX_SAVED) return null;
			let record: SavedColorPalette;
			try {
				record = parsePalette({ ...input, id: existing?.id || newID(), createdAt: existing?.createdAt, updatedAt: Date.now() });
			} catch { return null; }
			const next = [record, ...this.saved.filter(p => p !== existing)];
			return await this.commit(next) ? record : null;
		});
	}

	removePalette(id: string): Promise<boolean> {
		return this.enqueue(async () => {
			const target = this.saved.find(p => p.id === id) ?? this.findBySourceKey(id);
			return Boolean(target) && this.commit(this.saved.filter(p => p !== target));
		});
	}

	renamePalette(id: string, nextName: string): Promise<boolean> {
		return this.enqueue(async () => {
			const name = text(nextName, 140);
			if (!name || !this.saved.some(p => p.id === id)) return false;
			return this.commit(this.saved.map(p => p.id === id ? { ...p, name, updatedAt: Date.now() } : p));
		});
	}

	exportSavedJson(): string {
		return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), palettes: this.listSaved() }, null, 2);
	}

	exportColorsJson(): string {
		return JSON.stringify({ format: 'bridgeflow-hex', colors: this.listSaved().map(p => p.swatches.map(s => s.hex)) });
	}

	importSavedJson(raw: string, restoreLinks = false): Promise<number> {
		return this.enqueue(async () => {
			if (raw.length > MAX_IMPORT) throw new Error('Palette import too large');
			const incoming = parseLibrary(raw, true);
			const ids = new Set(this.saved.map(p => p.id));
			const keys = new Set(this.saved.map(p => p.sourceKey));
			const additions: SavedColorPalette[] = [];
			for (const p of incoming) {
				if (ids.has(p.id) || keys.has(p.sourceKey)) continue;
				ids.add(p.id);
				keys.add(p.sourceKey);
				// Local numeric IDs are meaningful only for a trusted same-library restore.
				additions.push(restoreLinks ? p : { ...p, sourceKey: 'import:' + newID(), attachmentID: 0, itemID: 0 });
			}
			if (!additions.length) return 0;
			if (this.saved.length + additions.length > MAX_SAVED) return -1;
			return await this.commit([...additions, ...this.saved]) ? additions.length : -1;
		});
	}

	clearSaved(): Promise<boolean> { return this.enqueue(() => this.commit([], true)); }

	getCachedPaper(id: number, key: string) { return this.figures.get(id, key); }
	setCachedPaper(id: number, key: string, colors: ReadonlyMap<string, readonly StoredPaletteSwatch[]>, revision?: number) {
		return this.figures.put(id, key, colors, revision);
	}
	clearPaperCache(id?: number) { return this.figures.clear(id); }
}

let sharedStore: ColorPaletteStore | null = null;

export function getSharedColorPaletteStore(): ColorPaletteStore {
	if (!sharedStore) sharedStore = new ColorPaletteStore();
	return sharedStore;
}
