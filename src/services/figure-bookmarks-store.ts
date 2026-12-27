import type { FigureBookmarkInput, FigureBookmarkToggleResult } from '../kernel/domain-ports.ts';
import { DurableCacheFile } from './durable-cache-file.ts';
import {
	buildStoreData, findStoreAlbum, listStoreAlbums, planBatchAlbumMutation,
	planCreateAlbum, planDeleteAlbum, planRenameAlbum, planSetBookmarkAlbums,
} from './figure-bookmarks-albums.ts';
import {
	buildSubfigureRecord, buildSubfigureSourceKey, makeBookmarkId, parseFigureBookmarks,
	sanitizeAnchor, sanitizeCropRect, type AlbumMutationResult, type BatchAlbumResult,
	type CreateAlbumInput, type CreateSubfigureInput, type CreateSubfigureResult,
	type FigureAlbumRecord, type FigureBookmarkRecord, type FigureBookmarksData,
	type ResolvedBookmarkMeta, type UpdateAlbumInput,
} from './figure-bookmarks-schema.ts';
import { FigureImageCache, type LoadedFigureImage } from './figure-image-cache.ts';

export * from './figure-bookmarks-schema.ts';

export class FigureBookmarksStore {
	private file: DurableCacheFile;
	private root: string | undefined;
	images: FigureImageCache;
	value: FigureBookmarksData = { version: 1, items: [] };
	private readonly listeners = new Set<() => void>();
	private readonly inFlight = new Set<string>();
	private queue: Promise<unknown> = Promise.resolve();
	whenIdle() { return this.queue; }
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

	getStoragePaths(): { readonly dataPath: string; readonly backupPath: string; readonly imagesDir: string } {
		return { dataPath: this.file.path, backupPath: this.file.backup, imagesDir: this.images.directory };
	}

	getLastError(): string { return this.file.lastError; }

	save(replaceBackup = false): Promise<boolean> {
		return this.file.write(() => JSON.stringify(this.value, null, 2), 60000, replaceBackup);
	}

	runExclusive<T>(fn: () => Promise<T>): Promise<T> {
		return this.enqueue(fn);
	}

	async commitSnapshot(next: FigureBookmarksData, replaceBackup = false): Promise<boolean> {
		const previous = this.value;
		this.value = buildStoreData([...next.items], next.albums ? [...next.albums] : undefined);
		if (!(await this.save(replaceBackup))) {
			this.value = previous;
			return false;
		}
		this.dirty = true;
		this.notify();
		return true;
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

	listSubfigures(parentBookmarkId: string): readonly FigureBookmarkRecord[] {
		if (!parentBookmarkId) return [];
		return this.value.items.filter((item) => item.parentBookmarkId === parentBookmarkId);
	}

	hasBySourceKey(sourceKey: string): boolean { return Boolean(this.findBySourceKey(sourceKey)); }
	isInFlight(sourceKey: string): boolean { return this.inFlight.has(sourceKey); }

	private enqueue<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.queue.then(fn);
		this.queue = run.catch(() => {});
		return run;
	}

	private async commit(nextItems: FigureBookmarkRecord[], nextAlbums = this.value.albums): Promise<boolean> {
		const previous = this.value;
		this.value = buildStoreData(nextItems, nextAlbums);
		if (!(await this.save())) {
			this.value = previous;
			return false;
		}
		this.dirty = true;
		this.notify();
		return true;
	}

	listAlbums(): readonly FigureAlbumRecord[] { return listStoreAlbums(this.value); }
	findAlbumById(id: string): FigureAlbumRecord | undefined { return findStoreAlbum(this.value, id); }

	createAlbum(input: CreateAlbumInput): Promise<AlbumMutationResult> {
		return this.enqueue(async () => {
			const planned = planCreateAlbum(this.value, input);
			if (!planned.ok) return planned;
			if (!(await this.commit(this.value.items, planned.nextAlbums))) {
				return { ok: false, error: this.file.lastError || 'Save failed' };
			}
			return { ok: true, album: planned.album };
		});
	}

	renameAlbum(id: string, patch: UpdateAlbumInput): Promise<AlbumMutationResult> {
		return this.enqueue(async () => {
			const planned = planRenameAlbum(this.value, id, patch);
			if (!planned.ok) return planned;
			if (!(await this.commit(this.value.items, planned.nextAlbums))) {
				return { ok: false, error: this.file.lastError || 'Save failed' };
			}
			return { ok: true, album: planned.album };
		});
	}

	deleteAlbum(id: string): Promise<boolean> {
		return this.enqueue(async () => {
			const planned = planDeleteAlbum(this.value, id);
			if (!planned.found) return false;
			return this.commit(planned.nextItems, planned.nextAlbums);
		});
	}

	setBookmarkAlbums(id: string, albumIds: readonly string[]): Promise<boolean> {
		return this.enqueue(async () => {
			const planned = planSetBookmarkAlbums(this.value, id, albumIds);
			if (!planned.found) return false;
			if (!planned.changed) return true;
			return this.commit(planned.nextItems);
		});
	}

	private batchAlbum(
		bookmarkIds: readonly string[],
		albumId: string,
		mode: 'add' | 'remove',
	): Promise<BatchAlbumResult> {
		return this.enqueue(async () => {
			const planned = planBatchAlbumMutation(this.value, bookmarkIds, albumId, mode);
			if (!planned.ok) return { ok: false, changed: 0, skipped: 0, error: planned.error };
			if (planned.changed > 0 && !(await this.commit(planned.nextItems))) {
				return { ok: false, changed: 0, skipped: planned.skipped, error: this.file.lastError || 'Save failed' };
			}
			return { ok: true, changed: planned.changed, skipped: planned.skipped };
		});
	}

	addBookmarksToAlbum(bookmarkIds: readonly string[], albumId: string): Promise<BatchAlbumResult> {
		return this.batchAlbum(bookmarkIds, albumId, 'add');
	}

	removeBookmarksFromAlbum(bookmarkIds: readonly string[], albumId: string): Promise<BatchAlbumResult> {
		return this.batchAlbum(bookmarkIds, albumId, 'remove');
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
					if (!(await this.commit(this.value.items.filter((it) => it.id !== existing.id)))) {
						return { ok: false, saved: true, id: existing.id, error: this.file.lastError || 'Save failed' };
					}
					if (existing.imageFile && !this.value.items.some((it) => it.imageFile === existing.imageFile)) {
						void this.images.remove(existing.imageFile);
					}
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
				if (!(await this.commit([record, ...this.value.items]))) {
					if (imageFile) void this.images.remove(imageFile);
					return { ok: false, saved: false, error: this.file.lastError || 'Save failed' };
				}
				return { ok: true, saved: true, id: record.id };
			} finally {
				this.inFlight.delete(sourceKey);
			}
		});
	}

	createSubfigure(input: CreateSubfigureInput): Promise<CreateSubfigureResult> {
		return this.enqueue(async () => {
			const cleanCrop = sanitizeCropRect(input.cropRect);
			if (!cleanCrop) return { ok: false, error: 'Invalid crop rectangle' };
			const width = Number.isFinite(input.width) && input.width > 0 ? Math.round(input.width) : 0;
			const height = Number.isFinite(input.height) && input.height > 0 ? Math.round(input.height) : 0;
			if (width < 1 || height < 1) return { ok: false, error: 'Invalid cropped image size' };

			const id = makeBookmarkId();
			const sourceKey = buildSubfigureSourceKey(id);
			const imageFile = await this.images.saveDataUrl(sourceKey, input.imageDataUrl);
			if (!imageFile) return { ok: false, error: 'Failed to store cropped image' };

			const record = buildSubfigureRecord({
				id,
				sourceKey,
				imageFile,
				width,
				height,
				cropRect: cleanCrop,
				input,
				existingFigures: this.value.items.map((it) => it.figure),
				hasParent: Boolean(input.parent.id && this.findById(input.parent.id)),
			});

			if (!(await this.commit([record, ...this.value.items]))) {
				void this.images.remove(imageFile);
				return { ok: false, error: this.file.lastError || 'Save failed' };
			}
			return { ok: true, record };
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
			return this.commit(this.value.items.map((it, i) => (i === idx ? next : it)));
		});
	}

	remove(id: string): Promise<boolean> {
		return this.enqueue(async () => {
			const existing = this.findById(id);
			if (!existing) return false;
			if (!(await this.commit(this.value.items.filter((it) => it.id !== id)))) return false;
			if (existing.imageFile && !this.value.items.some((it) => it.imageFile === existing.imageFile)) {
				void this.images.remove(existing.imageFile);
			}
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
