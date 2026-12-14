import { DurableCacheFile } from './durable-cache-file.ts';
import { readSwatches, type PaletteColorSwatch } from './color-values.ts';

type Colors = Map<string, PaletteColorSwatch[]>;
interface Paper {
	filterKey: string;
	updatedAt: number;
	entries: Record<string, PaletteColorSwatch[]>;
}

const MAX_PAPERS = 60;
const MAX_AGE = 30 * 86400_000;
const validAge = (at: number) => Number.isSafeInteger(at) && at <= Date.now() && Date.now() - at < MAX_AGE;

function cleanEntries(entries: Iterable<[string, unknown]>): Paper['entries'] {
	const result: Paper['entries'] = Object.create(null);
	let n = 0;
	for (const [id, value] of entries) {
		if (++n > 256) break;
		if (!/^[\p{L}\d_.:-]{1,120}$/u.test(id)) continue;
		const colors = readSwatches(value);
		if (colors) result[id] = colors;
	}
	return result;
}

function parseCache(text: string): Map<string, Paper> {
	const data = JSON.parse(text);
	if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid figure cache');
	const valid = Object.entries(data as Record<string, Paper>)
		.filter(([id, p]) => /^[1-9]\d*$/.test(id) && p && validAge(p.updatedAt)
			&& typeof p.filterKey === 'string' && p.filterKey.length <= 200
			&& p.entries && typeof p.entries === 'object' && !Array.isArray(p.entries))
		.sort((a,b) => a[1].updatedAt - b[1].updatedAt).slice(-MAX_PAPERS);
	return new Map(valid.map(([id, p]) => [id, {
		filterKey: p.filterKey, updatedAt: p.updatedAt, entries: cleanEntries(Object.entries(p.entries)),
	}]));
}

/** Derived colors only. Never merge session-only activity into an opted-in file. */
export class FigurePaletteCache {
	private readonly file: DurableCacheFile;
	private records = new Map<string, Paper>();
	private disk = false;
	private loading?: Promise<void>;
	private generation = 0;

	constructor(root?: string) { this.file = new DurableCacheFile('color-palette', 'figure-cache', root); }
	get revision(): number { return this.generation; }

	configure(enabled: boolean, reset = false): void {
		if (enabled === this.disk && !reset) return;
		this.disk = enabled;
		this.invalidate();
	}

	private invalidate(): void {
		this.generation++;
		this.records.clear();
		this.loading = undefined;
	}

	async ready(): Promise<void> {
		if (!this.disk) return;
		const generation = this.generation;
		this.loading ??= this.file.load(parseCache).then(data => {
			if (data && this.generation === generation) this.records = data;
		});
		await this.loading;
	}

	get(id: number, key: string): Colors | null {
		const record = this.records.get(String(id));
		if (!record || record.filterKey !== key || !validAge(record.updatedAt)) return null;
		const entries = Object.entries(record.entries);
		return entries.length ? new Map(entries.map(([k, v]) => [k, v.slice()])) : null;
	}

	async put(id: number, key: string, colors: ReadonlyMap<string, readonly PaletteColorSwatch[]>, generation = this.generation): Promise<boolean> {
		if (!Number.isSafeInteger(id) || id <= 0 || !key || key.length > 200) return false;
		await this.ready();
		if (generation !== this.generation) return false;
		const entries = cleanEntries(colors);
		if (!Object.keys(entries).length) return false;
		this.records.delete(String(id));
		this.records.set(String(id), { filterKey: key, updatedAt: Date.now(), entries });
		for (const [k, v] of this.records) {
			if (!validAge(v.updatedAt) || this.records.size > MAX_PAPERS) this.records.delete(k);
		}
		return !this.disk || this.flush(false);
	}

	async clear(id?: number): Promise<boolean> {
		if (id === undefined) {
			this.invalidate();
			// Explicit maintenance also clears prior opt-in files when disk caching is off.
			return this.file.write(() => '{}', 0, true);
		}
		const generation = this.generation;
		await this.ready();
		if (generation !== this.generation) return false;
		this.records.delete(String(id));
		return !this.disk || this.flush(true);
	}

	private flush(replace: boolean): Promise<boolean> {
		const snapshot = JSON.stringify(Object.fromEntries(this.records));
		return this.file.write(() => snapshot, 60_000, replace);
	}
}
