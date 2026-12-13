import { DurableCacheFile } from './durable-cache-file.ts';

export interface StoredPaletteSwatch {
	readonly r: number;
	readonly g: number;
	readonly b: number;
	readonly hex: string;
	readonly rgb: string;
	readonly hsl: string;
	readonly ratio: number;
	readonly luminance: number;
	readonly pixelCount: number;
}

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

export interface CachedFigurePaletteEntry {
	readonly id: string;
	readonly swatches: readonly StoredPaletteSwatch[];
}

interface CachedPaperPaletteRecord {
	readonly filterKey: string;
	readonly updatedAt: number;
	readonly entries: Record<string, readonly StoredPaletteSwatch[]>;
}

const MAX_SAVED_PALETTES = 300;
const MAX_CACHED_PAPERS = 60;

function sanitizeSwatch(raw: unknown): StoredPaletteSwatch | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const hex = typeof o.hex === 'string' && /^#[0-9A-F]{6}$/i.test(o.hex) ? o.hex.toUpperCase() : '';
	if (!hex) return null;
	const r = Number.isFinite(Number(o.r)) ? Math.max(0, Math.min(255, Math.round(Number(o.r)))) : parseInt(hex.slice(1, 3), 16);
	const g = Number.isFinite(Number(o.g)) ? Math.max(0, Math.min(255, Math.round(Number(o.g)))) : parseInt(hex.slice(3, 5), 16);
	const b = Number.isFinite(Number(o.b)) ? Math.max(0, Math.min(255, Math.round(Number(o.b)))) : parseInt(hex.slice(5, 7), 16);
	return {
		r,
		g,
		b,
		hex,
		rgb: typeof o.rgb === 'string' && o.rgb ? o.rgb : `rgb(${r}, ${g}, ${b})`,
		hsl: typeof o.hsl === 'string' && o.hsl ? o.hsl : 'hsl(0, 0%, 0%)',
		ratio: Math.max(0, Math.min(1, Number(o.ratio) || 0)),
		luminance: Math.max(0, Math.min(1, Number(o.luminance) || 0)),
		pixelCount: Math.max(0, Math.round(Number(o.pixelCount) || 0)),
	};
}

function sanitizeSavedPalette(raw: unknown): SavedColorPalette | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const id = String(o.id || '').trim();
	const swatches = Array.isArray(o.swatches) ? o.swatches.map(sanitizeSwatch).filter((s): s is StoredPaletteSwatch => Boolean(s)) : [];
	if (!id || !swatches.length) return null;
	const now = Date.now();
	return {
		id,
		sourceKey: String(o.sourceKey || id),
		name: String(o.name || o.figureLabel || 'Palette').trim().slice(0, 140),
		paperTitle: String(o.paperTitle || '').trim().slice(0, 220),
		figureLabel: String(o.figureLabel || '').trim().slice(0, 80),
		pageNumber: Math.max(0, Math.round(Number(o.pageNumber) || 0)),
		itemID: Math.max(0, Math.round(Number(o.itemID) || 0)),
		attachmentID: Math.max(0, Math.round(Number(o.attachmentID) || 0)),
		swatches,
		createdAt: Number(o.createdAt) > 0 ? Number(o.createdAt) : now,
		updatedAt: Number(o.updatedAt) > 0 ? Number(o.updatedAt) : now,
	};
}

export class ColorPaletteStore {
	private readonly savedFile: DurableCacheFile;
	private readonly cacheFile: DurableCacheFile;
	private saved: SavedColorPalette[] = [];
	private paperCache = new Map<string, CachedPaperPaletteRecord>();
	private loaded = false;
	private loadPromise: Promise<void> | null = null;
	private readonly listeners = new Set<() => void>();

	constructor(root?: string) {
		this.savedFile = new DurableCacheFile('color-palette', 'saved-palettes', root);
		this.cacheFile = new DurableCacheFile('color-palette', 'figure-cache', root);
	}

	async ensureLoaded(): Promise<void> {
		if (this.loaded) return;
		if (this.loadPromise) return this.loadPromise;
		this.loadPromise = (async () => {
			const savedData = await this.savedFile.load<SavedColorPalette[]>((text) => {
				const parsed = JSON.parse(text);
				const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.palettes) ? parsed.palettes : [];
				return list.map(sanitizeSavedPalette).filter((p: SavedColorPalette | null): p is SavedColorPalette => Boolean(p));
			});
			if (savedData) this.saved = savedData.slice(0, MAX_SAVED_PALETTES);

			const cacheData = await this.cacheFile.load<Record<string, CachedPaperPaletteRecord>>((text) => {
				const parsed = JSON.parse(text);
				return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedPaperPaletteRecord>) : {};
			});
			if (cacheData) {
				this.paperCache.clear();
				for (const [k, rec] of Object.entries(cacheData)) {
					if (rec && typeof rec === 'object' && rec.entries && typeof rec.entries === 'object') {
						this.paperCache.set(k, rec);
					}
				}
			}
			this.loaded = true;
		})().finally(() => {
			this.loadPromise = null;
		});
		return this.loadPromise;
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

	async savePalette(input: SavePaletteInput): Promise<SavedColorPalette | null> {
		await this.ensureLoaded();
		const swatches = input.swatches.map(sanitizeSwatch).filter((s): s is StoredPaletteSwatch => Boolean(s));
		if (!swatches.length) return null;
		const now = Date.now();
		const existingIdx = this.saved.findIndex((p) => p.sourceKey === input.sourceKey);
		const record: SavedColorPalette = {
			id: existingIdx >= 0 ? this.saved[existingIdx].id : `pal-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
			sourceKey: input.sourceKey,
			name: (input.name || input.figureLabel || 'Palette').trim().slice(0, 140),
			paperTitle: (input.paperTitle || '').trim().slice(0, 220),
			figureLabel: (input.figureLabel || '').trim().slice(0, 80),
			pageNumber: Math.max(0, Math.round(input.pageNumber || 0)),
			itemID: Math.max(0, Math.round(input.itemID || 0)),
			attachmentID: Math.max(0, Math.round(input.attachmentID || 0)),
			swatches,
			createdAt: existingIdx >= 0 ? this.saved[existingIdx].createdAt : now,
			updatedAt: now,
		};
		if (existingIdx >= 0) this.saved.splice(existingIdx, 1, record);
		else this.saved.unshift(record);
		if (this.saved.length > MAX_SAVED_PALETTES) this.saved = this.saved.slice(0, MAX_SAVED_PALETTES);
		await this.persistSaved();
		this.notify();
		return record;
	}

	async removePalette(id: string): Promise<boolean> {
		await this.ensureLoaded();
		const before = this.saved.length;
		this.saved = this.saved.filter((p) => p.id !== id && p.sourceKey !== id);
		if (this.saved.length === before) return false;
		await this.persistSaved();
		this.notify();
		return true;
	}

	async renamePalette(id: string, nextName: string): Promise<boolean> {
		await this.ensureLoaded();
		const clean = nextName.trim().slice(0, 140);
		if (!clean) return false;
		const idx = this.saved.findIndex((p) => p.id === id);
		if (idx < 0) return false;
		this.saved[idx] = { ...this.saved[idx], name: clean, updatedAt: Date.now() };
		await this.persistSaved();
		this.notify();
		return true;
	}

	exportSavedJson(): string {
		return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), palettes: this.listSaved() }, null, 2);
	}

	async importSavedJson(raw: string): Promise<number> {
		await this.ensureLoaded();
		const parsed = JSON.parse(raw);
		const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.palettes) ? parsed.palettes : [];
		let added = 0;
		for (const item of list) {
			const clean = sanitizeSavedPalette(item);
			if (!clean) continue;
			const exists = this.saved.findIndex((p) => p.sourceKey === clean.sourceKey || p.id === clean.id);
			if (exists >= 0) this.saved[exists] = { ...clean, updatedAt: Date.now() };
			else this.saved.unshift(clean);
			added++;
		}
		if (added > 0) {
			if (this.saved.length > MAX_SAVED_PALETTES) this.saved = this.saved.slice(0, MAX_SAVED_PALETTES);
			await this.persistSaved();
			this.notify();
		}
		return added;
	}

	getCachedPaper(attachmentID: number, filterKey: string): Map<string, StoredPaletteSwatch[]> | null {
		const rec = this.paperCache.get(String(attachmentID));
		if (!rec || rec.filterKey !== filterKey) return null;
		const map = new Map<string, StoredPaletteSwatch[]>();
		for (const [entryID, list] of Object.entries(rec.entries)) {
			const clean = list.map(sanitizeSwatch).filter((s): s is StoredPaletteSwatch => Boolean(s));
			if (clean.length) map.set(entryID, clean);
		}
		return map.size ? map : null;
	}

	async setCachedPaper(
		attachmentID: number,
		filterKey: string,
		entries: ReadonlyMap<string, readonly StoredPaletteSwatch[]>,
	): Promise<void> {
		if (!(attachmentID > 0)) return;
		await this.ensureLoaded();
		const obj: Record<string, readonly StoredPaletteSwatch[]> = {};
		for (const [id, list] of entries.entries()) {
			if (list.length) obj[id] = list;
		}
		if (!Object.keys(obj).length) return;
		const key = String(attachmentID);
		this.paperCache.delete(key);
		this.paperCache.set(key, { filterKey, updatedAt: Date.now(), entries: obj });
		while (this.paperCache.size > MAX_CACHED_PAPERS) {
			const oldest = this.paperCache.keys().next().value;
			if (oldest === undefined) break;
			this.paperCache.delete(oldest);
		}
		await this.cacheFile.write(() => JSON.stringify(Object.fromEntries(this.paperCache)), 60_000);
	}

	async clearPaperCache(attachmentID?: number): Promise<void> {
		await this.ensureLoaded();
		if (attachmentID) this.paperCache.delete(String(attachmentID));
		else this.paperCache.clear();
		await this.cacheFile.write(() => JSON.stringify(Object.fromEntries(this.paperCache)), 0, true);
	}

	async clearAll(): Promise<boolean> {
		await this.ensureLoaded();
		this.saved = [];
		this.paperCache.clear();
		const okSaved = await this.savedFile.write(() => JSON.stringify({ version: 1, palettes: [] }, null, 2), 0, true);
		await this.cacheFile.write(() => JSON.stringify({}), 0, true);
		this.notify();
		return okSaved;
	}

	private persistSaved(): Promise<boolean> {
		return this.savedFile.write(() => JSON.stringify({ version: 1, palettes: this.saved }, null, 2), 60_000);
	}
}

let sharedStore: ColorPaletteStore | null = null;

export function getSharedColorPaletteStore(): ColorPaletteStore {
	if (!sharedStore) sharedStore = new ColorPaletteStore();
	return sharedStore;
}
