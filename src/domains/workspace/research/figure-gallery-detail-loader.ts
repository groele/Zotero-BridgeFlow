import type { FigureBookmarkAnchor, FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { computeDetailUpgradeMinSide, readFigureExtractConfig } from '../../../services/pdf-figures/figure-extract-config.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { loadVisualFigureImage, type VisualFigureItem } from './figure-gallery-model.ts';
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
		excerpt: target.note || target.caption,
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
	return items.find((it) =>
		(annRef && it.annotation === annRef)
		|| (attRef && figLower && it.attachment === attRef && (!seed.page || it.page === seed.page) && it.figure.toLowerCase() === figLower),
	);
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
