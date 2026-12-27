import type { FigureBookmarkAnchor, FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { computeDetailUpgradeMinSide, readFigureExtractConfig } from '../../../services/pdf-figures/figure-extract-config.ts';
import type { AlbumMutationResult, BatchAlbumResult } from '../store/figure-bookmarks.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { copyFigureImageToClipboard } from './figure-gallery-clipboard.ts';
import type { CreateSubfigurePayload } from './figure-gallery-crop-overlay.ts';
import type { FigureDetailPatch } from './figure-gallery-detail.ts';
import { downloadFigureImagePng, sanitizeFigureFilename } from './figure-gallery-export.ts';
import { buildVisualFigureItems, hasResearchEvidenceFields, loadVisualFigureImage, type VisualFigureItem } from './figure-gallery-model.ts';
import type { Paper, Sources } from './sources.ts';

interface AnnotationCacheHost {
	Zotero?: {
		Annotations?: {
			hasCacheImage?(ann: Paper): Promise<boolean>;
			getCacheImagePath?(ann: Paper): string;
		};
		File?: {
			generateDataURI?(path: string, contentType: string): Promise<string>;
		};
	};
}

export function findFigureCardById(scroll: HTMLElement, id: string): HTMLElement | null {
	if (!id) return null;
	for (const node of scroll.querySelectorAll('.zbf-fl-card')) {
		if (node.getAttribute('data-figure-id') === id) return node as HTMLElement;
	}
	return null;
}

export function focusElementWithoutScroll(target: HTMLElement | null | undefined): void {
	if (!target || !target.isConnected) return;
	try { target.focus?.({ preventScroll: true }); } catch {
		try { target.focus?.(); } catch { /* ignore */ }
	}
}

export function buildFigureDeskSeed(target: VisualFigureItem, api: Sources): FigureLibrarySeed {
	const pdf = target.attachment ? api.find(target.attachment) : undefined;
	const ann = target.annotation ? api.find(target.annotation) : undefined;
	const paper = target.item ? api.find(target.item) : undefined;
	return {
		annotationID: ann?.id,
		attachmentID: pdf?.id,
		itemID: paper?.id,
		page: target.page || undefined,
		figure: target.figure,
		excerpt: target.evidence?.interpretation !== undefined ? target.evidence.excerpt : target.note || target.caption,
	};
}

export function findSeedFigureMatch(
	items: readonly VisualFigureItem[],
	seed: FigureLibrarySeed | undefined,
	api: Sources,
): VisualFigureItem | undefined {
	if (!seed) return undefined;
	const toRef = (id?: number) => {
		if (!id) return '';
		const found = api.byId(id);
		return found ? `${found.libraryID}:${found.key}` : '';
	};
	const annRef = toRef(seed.annotationID);
	const attRef = toRef(seed.attachmentID);
	const figLower = seed.figure ? seed.figure.trim().toLowerCase() : '';
	const matches = (it: VisualFigureItem) =>
		(annRef && it.annotation === annRef)
		|| (attRef && figLower && it.attachment === attRef && (!seed.page || it.page === seed.page) && it.figure.toLowerCase() === figLower);
	return items.find((it) => !it.isSubfigure && matches(it)) ?? items.find(matches);
}

export async function loadHighResFigureImage(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	win: Window,
	kernel: PluginKernel,
	api: Sources,
	signal: AbortSignal,
): Promise<LoadedFigureImage | null> {
	if (signal.aborted) return null;
	if (item.isSubfigure) {
		if (!item.imageFile) return null;
		const subCached = await store.figureBookmarks.loadImageUrl(item.imageFile, win);
		if (signal.aborted) { subCached?.revoke?.(); return null; }
		return subCached;
	}
	const host = (win as unknown as AnnotationCacheHost).Zotero ?? (globalThis as unknown as AnnotationCacheHost).Zotero;
	if (item.annotation && host?.Annotations?.hasCacheImage && host?.Annotations?.getCacheImagePath && host?.File?.generateDataURI) {
		const ann = api.find(item.annotation);
		if (ann && !ann.deleted) {
			try {
				if (await host.Annotations.hasCacheImage(ann) && !signal.aborted) {
					const uri = await host.File.generateDataURI(host.Annotations.getCacheImagePath(ann), 'image/png');
					if (uri && !signal.aborted) return { url: uri };
				}
			} catch { /* Fall through to cached or PDF snapshot source. */ }
		}
	}
	let cached: LoadedFigureImage | null = null;
	if (item.imageFile) {
		cached = await store.figureBookmarks.loadImageUrl(item.imageFile, win);
		if (signal.aborted) { cached?.revoke?.(); return null; }
	}
	const knownMax = Math.max(item.width || 0, item.height || 0);
	const upgradeMinSide = computeDetailUpgradeMinSide(readFigureExtractConfig(kernel.prefs));
	const needsUpgrade = !cached || (knownMax > 0 && knownMax < upgradeMinSide);
	const pdf = item.attachment ? api.find(item.attachment) : undefined;
	const renderSnap = kernel.ports?.get?.('pdf-reader')?.renderFigureSnapshot;
	if (needsUpgrade && pdf && !pdf.deleted && item.page > 0 && renderSnap && !signal.aborted) {
		try {
			const target: FigureBookmarkAnchor = item.anchor ?? { kind: item.kind, pageNumber: item.page };
			const snap = await renderSnap(pdf.id, target, signal);
			if (snap?.url && !signal.aborted) {
				const snapMax = Math.max(snap.width || 0, snap.height || 0);
				if (!cached || snapMax === 0 || snapMax > knownMax) {
					cached?.revoke?.();
					if (item.origin === 'bookmark' && item.bookmark) {
						void store.figureBookmarks.attachImage(item.bookmark.id, snap.url, snap.width, snap.height);
					}
					return { url: snap.url };
				}
			}
		} catch { /* Keep cached image or fall through. */ }
	}
	if (cached) return cached;
	return loadVisualFigureImage(item, store, win, kernel, api, signal);
}

export function preloadAdjacentFigureImages(
	items: readonly VisualFigureItem[],
	currentIndex: number,
	store: WorkspaceStateStore,
	win: Window,
	kernel: PluginKernel,
	api: Sources,
): () => void {
	if (currentIndex < 0 || currentIndex >= items.length) return () => {};
	const neighbors: VisualFigureItem[] = [];
	if (currentIndex + 1 < items.length) neighbors.push(items[currentIndex + 1]);
	if (currentIndex - 1 >= 0) neighbors.push(items[currentIndex - 1]);
	if (!neighbors.length) return () => {};

	const AbortCtor = (win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
	const ctrl = new AbortCtor();
	let cancelled = false;
	const useWinTimer = typeof win?.setTimeout === 'function' && typeof win?.clearTimeout === 'function';
	let timer: number | ReturnType<typeof setTimeout> | null = useWinTimer
		? win.setTimeout(() => runPreload(), 120)
		: globalThis.setTimeout(() => runPreload(), 120);

	const runPreload = () => {
		timer = null;
		if (cancelled || ctrl.signal.aborted) return;
		void (async () => {
			for (const target of neighbors) {
				if (cancelled || ctrl.signal.aborted) break;
				try {
					const loaded = await loadHighResFigureImage(target, store, win, kernel, api, ctrl.signal);
					loaded?.revoke?.();
				} catch { /* Best-effort preload only. */ }
			}
		})();
	};

	return () => {
		cancelled = true;
		if (timer !== null) {
			if (useWinTimer) win.clearTimeout(timer as number);
			else globalThis.clearTimeout(timer as ReturnType<typeof setTimeout>);
			timer = null;
		}
		if (!ctrl.signal.aborted) {
			try { ctrl.abort(); } catch { /* ignore */ }
		}
	};
}

async function resolveActionImageUrl(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	win: Window,
	kernel: PluginKernel,
	api: Sources,
	fallbackUrl?: string | null,
	preferredUrl?: string | null,
): Promise<{ url: string; revoke?: () => void }> {
	if (preferredUrl) return { url: preferredUrl };
	const AbortCtor = (win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
	const loaded = await loadHighResFigureImage(item, store, win, kernel, api, new AbortCtor().signal).catch(() => null);
	if (loaded?.url) return { url: loaded.url, revoke: loaded.revoke };
	return { url: fallbackUrl || '' };
}

export async function copyVisualFigureImage(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	win: Window,
	doc: Document,
	kernel: PluginKernel,
	api: Sources,
	fallbackUrl?: string | null,
	preferredUrl?: string | null,
	imgEl?: HTMLImageElement | null,
): Promise<boolean> {
	const { url, revoke } = await resolveActionImageUrl(item, store, win, kernel, api, fallbackUrl, preferredUrl);
	try {
		return url ? await copyFigureImageToClipboard(win, doc, url, imgEl) : false;
	} finally {
		revoke?.();
	}
}

export async function downloadVisualFigureImage(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	win: Window,
	doc: Document,
	kernel: PluginKernel,
	api: Sources,
	fallbackUrl?: string | null,
	preferredUrl?: string | null,
	imgEl?: HTMLImageElement | null,
): Promise<boolean> {
	const { url, revoke } = await resolveActionImageUrl(item, store, win, kernel, api, fallbackUrl, preferredUrl);
	try {
		return url ? await downloadFigureImagePng(win, doc, url, sanitizeFigureFilename(item.figure, item.title), imgEl) : false;
	} finally {
		revoke?.();
	}
}

export async function saveVisualFigureEdit(
	item: VisualFigureItem,
	patch: FigureDetailPatch,
	store: WorkspaceStateStore,
	onResearchSaved: () => void,
): Promise<boolean> {
	if (item.origin === 'bookmark' && item.bookmark) {
		return store.figureBookmarks.update(item.bookmark.id, {
			figure: patch.figure,
			category: patch.category,
			note: patch.note,
		});
	}
	const original = item.evidence;
	if (original) {
		const next = { ...original, figure: patch.figure, field: patch.category };
		if (original.interpretation !== undefined) next.interpretation = patch.note;
		else next.excerpt = patch.note;
		let matched = false;
		const ok = await store.research.changeRows(rows => {
			matched = rows.includes(original);
			return matched ? rows.map(row => row === original ? next : row) : undefined;
		});
		if (!ok || !matched) return false;
		item.evidence = next;
		onResearchSaved();
		return true;
	}
	return false;
}

export async function createVisualSubfigure(
	payload: CreateSubfigurePayload,
	store: WorkspaceStateStore,
	api: Sources,
): Promise<VisualFigureItem | null> {
	const { parent } = payload;
	const res = await store.figureBookmarks.createSubfigure({
		parent: {
			id: parent.origin === 'bookmark' ? parent.id : undefined,
			item: parent.item,
			title: parent.title,
			attachment: parent.attachment,
			annotation: parent.annotation,
			page: parent.page,
			pageLabel: parent.pageLabel,
			figure: parent.figure,
			kind: parent.kind,
			caption: parent.caption,
			category: parent.category,
			anchor: parent.anchor,
		},
		figure: payload.figure,
		category: parent.category,
		note: '',
		cropRect: payload.cropRect,
		imageDataUrl: payload.imageDataUrl,
		width: payload.width,
		height: payload.height,
	});
	if (!res.ok || !res.record) return null;
	return buildVisualFigureItems(store, api).find((it) => it.id === res.record!.id) ?? null;
}

export async function setVisualFigureAlbums(
	item: VisualFigureItem,
	albumIds: readonly string[],
	store: WorkspaceStateStore,
): Promise<boolean> {
	if (item.origin !== 'bookmark' || !item.bookmark) return false;
	return store.figureBookmarks.setBookmarkAlbums(item.bookmark.id, albumIds);
}

export async function createAlbumAndAssignFigure(
	item: VisualFigureItem,
	name: string,
	store: WorkspaceStateStore,
): Promise<AlbumMutationResult> {
	const created = await store.figureBookmarks.createAlbum({ name });
	if (!created.ok || !created.album) return created;
	if (item.origin === 'bookmark' && item.bookmark) {
		await store.figureBookmarks.addBookmarksToAlbum([item.bookmark.id], created.album.id);
	}
	return created;
}

export function batchMutateFiguresAlbum(
	items: readonly VisualFigureItem[],
	albumId: string,
	mode: 'add' | 'remove',
	store: WorkspaceStateStore,
): Promise<BatchAlbumResult> {
	const bookmarkIds = items
		.filter((it) => it.origin === 'bookmark' && it.bookmark)
		.map((it) => it.bookmark!.id);
	return mode === 'add'
		? store.figureBookmarks.addBookmarksToAlbum(bookmarkIds, albumId)
		: store.figureBookmarks.removeBookmarksFromAlbum(bookmarkIds, albumId);
}

export async function removeVisualFigureItem(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	onResearchSaved: () => void,
): Promise<boolean> {
	if (item.origin === 'bookmark' && item.bookmark) return store.figureBookmarks.remove(item.bookmark.id);
	const original = item.evidence;
	if (original && !item.hasEvidenceFields) {
		let matched = false;
		const ok = await store.research.changeRows(rows => {
			matched = rows.includes(original) && !hasResearchEvidenceFields(original);
			return matched ? rows.filter(row => row !== original) : undefined;
		});
		if (!ok || !matched) return false;
		onResearchSaved();
		return true;
	}
	return false;
}
