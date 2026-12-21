import * as v from 'valibot';
import type {
	FigureBookmarkAnchor,
	FigureBookmarkInput,
	FigureBookmarkQuery,
	FigureBookmarkToggleResult,
} from '../kernel/domain-ports.ts';
import { DurableCacheFile } from './durable-cache-file.ts';
import { FigureImageCache, type LoadedFigureImage } from './figure-image-cache.ts';

const text = v.string();
const num = v.number();
const rectSchema = v.tuple([num, num, num, num]);
const anchorSchema = v.strictObject({
	kind: v.picklist(['figure', 'table', 'annotation']),
	pageNumber: num,
	pageLabel: v.optional(text),
	rect: v.optional(rectSchema),
	x: v.optional(num),
	endX: v.optional(num),
	y: v.optional(num),
	bottomY: v.optional(num),
});
const bookmarkSchema = v.strictObject({
	id: text,
	sourceKey: text,
	item: text,
	title: text,
	attachment: text,
	page: num,
	pageLabel: text,
	annotation: text,
	figure: text,
	kind: v.picklist(['figure', 'table', 'annotation']),
	caption: text,
	category: text,
	note: text,
	imageFile: text,
	width: num,
	height: num,
	anchor: v.optional(anchorSchema),
	createdAt: num,
	updatedAt: num,
});
const storeSchema = v.strictObject({
	version: v.literal(1),
	items: v.array(bookmarkSchema),
});

export type FigureBookmarkRecord = v.InferOutput<typeof bookmarkSchema>;
export type FigureBookmarksData = v.InferOutput<typeof storeSchema>;

export interface ResolvedBookmarkMeta {
	readonly item: string;
	readonly title: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly caption: string;
	readonly annotationCachePath?: string;
}

export function parseFigureBookmarks(raw: string): FigureBookmarksData {
	return v.parse(storeSchema, JSON.parse(raw));
}

export function normalizeFigureKeyPart(label: string): string {
	return String(label || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildFigureSourceKey(parts: {
	readonly annotationRef?: string;
	readonly attachmentRef?: string;
	readonly page?: number;
	readonly figure?: string;
}): string {
	const ann = String(parts.annotationRef || '').trim();
	if (ann) return `ann:${ann}`;
	const att = String(parts.attachmentRef || '').trim();
	const page = Number.isInteger(parts.page) && (parts.page as number) > 0 ? Number(parts.page) : 0;
	const fig = normalizeFigureKeyPart(parts.figure || '');
	if (!att || !page || !fig) return '';
	return `att:${att}|p:${page}|fig:${fig}`;
}

function makeBookmarkId(): string {
	return `fbm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

type StoredAnchor = v.InferOutput<typeof anchorSchema>;

function sanitizeAnchor(anchor?: FigureBookmarkAnchor): StoredAnchor | undefined {
	if (!anchor || !Number.isInteger(anchor.pageNumber) || anchor.pageNumber < 1) return undefined;
	const out: StoredAnchor = { kind: anchor.kind, pageNumber: anchor.pageNumber };
	if (anchor.pageLabel) out.pageLabel = anchor.pageLabel;
	if (anchor.rect && anchor.rect.length === 4 && anchor.rect.every((n) => Number.isFinite(n))) {
		out.rect = [anchor.rect[0], anchor.rect[1], anchor.rect[2], anchor.rect[3]];
	}
	if (Number.isFinite(anchor.x)) out.x = anchor.x;
	if (Number.isFinite(anchor.endX)) out.endX = anchor.endX;
	if (Number.isFinite(anchor.y)) out.y = anchor.y;
	if (Number.isFinite(anchor.bottomY)) out.bottomY = anchor.bottomY;
	return out;
}

export class FigureBookmarksStore {
	private file: DurableCacheFile;
	private root: string | undefined;
	images: FigureImageCache;
	value: FigureBookmarksData = { version: 1, items: [] };
	private readonly listeners = new Set<() => void>();
	private readonly inFlight = new Set<string>();
	private queue: Promise<unknown> = Promise.resolve();
	private loaded = false;
	private dirty = false;
	private loadPromise: Promise<void> | null = null;

	constructor(root?: string) {
		this.root = root;
		this.file = new DurableCacheFile('reading', 'figure-bookmarks', root);
		this.images = new FigureImageCache(root);
	}

	configure(root?: string): void {
		if (this.loaded || this.dirty || this.loadPromise || root === this.root) return;
		this.root = root;
		this.file = new DurableCacheFile('reading', 'figure-bookmarks', root);
		this.images = new FigureImageCache(root);
	}

	load(): Promise<void> {
		return this.enqueue(async () => {
			const loaded = await this.file.load(parseFigureBookmarks);
			if (loaded && !this.dirty) this.value = loaded;
			this.loaded = true;
			this.notify();
		});
	}

	ensureLoaded(): Promise<void> {
		if (this.loaded || this.dirty) return Promise.resolve();
		if (!this.loadPromise) {
			this.loadPromise = this.load().finally(() => { this.loadPromise = null; });
		}
		return this.loadPromise;
	}

	isLoaded(): boolean { return this.loaded; }

	save(replaceBackup = false): Promise<boolean> {
		return this.file.write(() => JSON.stringify(this.value, null, 2), 60000, replaceBackup);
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

	list(): readonly FigureBookmarkRecord[] {
		return [...this.value.items].sort((a, b) => b.createdAt - a.createdAt);
	}

	count(): number { return this.value.items.length; }

	findBySourceKey(sourceKey: string): FigureBookmarkRecord | undefined {
		if (!sourceKey) return undefined;
		return this.value.items.find((item) => item.sourceKey === sourceKey);
	}

	findById(id: string): FigureBookmarkRecord | undefined {
		return this.value.items.find((item) => item.id === id);
	}

	hasBySourceKey(sourceKey: string): boolean { return Boolean(this.findBySourceKey(sourceKey)); }
	isInFlight(sourceKey: string): boolean { return this.inFlight.has(sourceKey); }

	private enqueue<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.queue.then(fn);
		this.queue = run.catch(() => {});
		return run;
	}

	toggle(
		sourceKey: string,
		meta: ResolvedBookmarkMeta,
		input: FigureBookmarkInput,
	): Promise<FigureBookmarkToggleResult> {
		if (!sourceKey) return Promise.resolve({ ok: false, saved: false, error: 'Invalid figure key' });
		if (this.inFlight.has(sourceKey)) {
			const existing = this.findBySourceKey(sourceKey);
			return Promise.resolve({ ok: true, saved: Boolean(existing), id: existing?.id });
		}
		this.inFlight.add(sourceKey);
		return this.enqueue(async () => {
			try {
				const existing = this.findBySourceKey(sourceKey);
				if (existing) {
					const previous = this.value.items.slice();
					this.value.items = previous.filter((it) => it.id !== existing.id);
					const persisted = await this.save();
					if (!persisted) {
						this.value.items = previous;
						return { ok: false, saved: true, id: existing.id, error: this.file.lastError || 'Save failed' };
					}
					this.dirty = true;
					if (existing.imageFile && !this.value.items.some((it) => it.imageFile === existing.imageFile)) {
						void this.images.remove(existing.imageFile);
					}
					this.notify();
					return { ok: true, saved: false };
				}
				let imageFile = '';
				if (input.thumbnailDataUrl) {
					imageFile = (await this.images.saveDataUrl(sourceKey, input.thumbnailDataUrl)) || '';
				} else if (meta.annotationCachePath) {
					imageFile = (await this.images.copyFromFile(sourceKey, meta.annotationCachePath, 'image/png')) || '';
				}
				const now = Date.now();
				const record: FigureBookmarkRecord = {
					id: makeBookmarkId(),
					sourceKey,
					item: meta.item,
					title: meta.title,
					attachment: meta.attachment,
					page: meta.page,
					pageLabel: meta.pageLabel,
					annotation: meta.annotation,
					figure: meta.figure,
					kind: meta.kind,
					caption: meta.caption,
					category: '',
					note: '',
					imageFile,
					width: Number.isFinite(input.width) && (input.width as number) > 0 ? Math.round(input.width as number) : 0,
					height: Number.isFinite(input.height) && (input.height as number) > 0 ? Math.round(input.height as number) : 0,
					...(input.anchor ? { anchor: sanitizeAnchor(input.anchor) } : {}),
					createdAt: now,
					updatedAt: now,
				};
				const previous = this.value.items.slice();
				this.value.items = [record, ...previous];
				const persisted = await this.save();
				if (!persisted) {
					this.value.items = previous;
					if (imageFile) void this.images.remove(imageFile);
					return { ok: false, saved: false, error: this.file.lastError || 'Save failed' };
				}
				this.dirty = true;
				this.notify();
				return { ok: true, saved: true, id: record.id };
			} finally {
				this.inFlight.delete(sourceKey);
			}
		});
	}

	update(
		id: string,
		patch: Partial<Pick<FigureBookmarkRecord, 'figure' | 'category' | 'note' | 'caption'>>,
	): Promise<boolean> {
		return this.enqueue(async () => {
			const idx = this.value.items.findIndex((it) => it.id === id);
			if (idx < 0) return false;
			const previous = this.value.items[idx];
			const next: FigureBookmarkRecord = {
				...previous,
				figure: patch.figure !== undefined ? patch.figure.trim() || previous.figure : previous.figure,
				category: patch.category !== undefined ? patch.category.trim() : previous.category,
				note: patch.note !== undefined ? patch.note.trim() : previous.note,
				caption: patch.caption !== undefined ? patch.caption.trim() : previous.caption,
				updatedAt: Date.now(),
			};
			this.value.items = this.value.items.map((it, i) => (i === idx ? next : it));
			if (!(await this.save())) {
				this.value.items = this.value.items.map((it, i) => (i === idx ? previous : it));
				return false;
			}
			this.dirty = true;
			this.notify();
			return true;
		});
	}

	remove(id: string): Promise<boolean> {
		return this.enqueue(async () => {
			const existing = this.findById(id);
			if (!existing) return false;
			const previous = this.value.items.slice();
			this.value.items = previous.filter((it) => it.id !== id);
			if (!(await this.save())) {
				this.value.items = previous;
				return false;
			}
			this.dirty = true;
			if (existing.imageFile && !this.value.items.some((it) => it.imageFile === existing.imageFile)) {
				void this.images.remove(existing.imageFile);
			}
			this.notify();
			return true;
		});
	}

	attachImage(id: string, dataUrl: string, width?: number, height?: number): Promise<string | null> {
		return this.enqueue(async () => {
			const idx = this.value.items.findIndex((it) => it.id === id);
			if (idx < 0) return null;
			const target = this.value.items[idx];
			const imageFile = await this.images.saveDataUrl(target.sourceKey, dataUrl);
			if (!imageFile) return null;
			const next: FigureBookmarkRecord = {
				...target,
				imageFile,
				width: width && width > 0 ? Math.round(width) : target.width,
				height: height && height > 0 ? Math.round(height) : target.height,
			};
			this.value.items = this.value.items.map((it, i) => (i === idx ? next : it));
			if (!(await this.save())) {
				this.value.items = this.value.items.map((it, i) => (i === idx ? target : it));
				return null;
			}
			this.dirty = true;
			return imageFile;
		});
	}

	loadImageUrl(imageFile: string, win?: Window | null): Promise<LoadedFigureImage | null> {
		return this.images.loadImageUrl(imageFile, win);
	}
}

export function resolveQuerySourceKey(
	query: FigureBookmarkQuery,
	lookupRef: (id: number) => string,
): string {
	if (query.annotationID) {
		const annRef = lookupRef(query.annotationID);
		if (annRef) return buildFigureSourceKey({ annotationRef: annRef });
	}
	if (query.attachmentID && query.page && query.figure) {
		const attRef = lookupRef(query.attachmentID);
		if (attRef) return buildFigureSourceKey({ attachmentRef: attRef, page: query.page, figure: query.figure });
	}
	return '';
}
