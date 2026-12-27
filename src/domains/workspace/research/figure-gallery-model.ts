import type { FigureBookmarkAnchor } from '../../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { openAttachmentReaderTab } from '../../../services/host/host-queries.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { buildFigureSourceKey, sanitizeAlbumIds, type FigureBookmarkRecord, type FigureCropRect } from '../store/figure-bookmarks.ts';
import type { Evidence } from '../store/research-data.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { UNCATEGORIZED_FILTER } from './figure-library.ts';
import { resolvePaperGroupKey, sortVisualFiguresByPaper } from './figure-gallery-order.ts';
import { toPlainTitleText, truncateSafeInlineMarkup } from './figure-gallery-title.ts';
import type { Paper, Sources } from './sources.ts';

export type VisualFigureKindFilter = 'all' | 'figure' | 'table' | 'annotation';
export type VisualFigureSortMode = 'paper' | 'recent' | 'category';

export interface VisualFigureItem {
	readonly id: string;
	readonly origin: 'bookmark' | 'evidence';
	readonly sourceKey: string;
	readonly paperKey?: string;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly caption: string;
	readonly category: string;
	readonly note: string;
	readonly title: string;
	readonly item: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly imageFile: string;
	readonly width: number;
	readonly height: number;
	readonly collectedAt: number;
	readonly anchor?: FigureBookmarkAnchor;
	readonly parentBookmarkId?: string;
	readonly parentFigure?: string;
	readonly cropRect?: FigureCropRect;
	readonly albumIds: readonly string[];
	readonly isSubfigure: boolean;
	readonly bookmark?: FigureBookmarkRecord;
	evidence?: Evidence;
	readonly hasEvidenceFields: boolean;
}

export function hasResearchEvidenceFields(row: Evidence): boolean {
	return Boolean(
		row.interpretation !== undefined
		|| row.value.trim()
		|| row.unit.trim()
		|| row.source.trim()
		|| row.claim.trim()
		|| row.relation.trim()
		|| row.reviewer.trim()
		|| row.section.trim()
		|| row.document.trim(),
	);
}

export function inferFigureKind(label: string, hasAnnotation: boolean): 'figure' | 'table' | 'annotation' {
	if (/^(?:(?:supplementary|supplemental|supporting|extended\s+data|appendix)\s+)?(?:table|tab\.?|附表|表)\b/i.test(label.trim())) {
		return 'table';
	}
	if (hasAnnotation && !label.trim()) return 'annotation';
	return 'figure';
}

export function buildVisualFigureItems(store: WorkspaceStateStore, api?: Sources): VisualFigureItem[] {
	const items: VisualFigureItem[] = [];
	const seenKeys = new Set<string>();
	const seenAnn = new Set<string>();
	const validAlbumIds = new Set((store.figureBookmarks.listAlbums?.() ?? []).map((alb) => alb.id));
	for (const bm of store.figureBookmarks.list()) {
		const isSubfigure = Boolean(bm.cropRect);
		if (bm.sourceKey) seenKeys.add(bm.sourceKey);
		if (bm.annotation && !isSubfigure) seenAnn.add(bm.annotation);
		items.push({
			id: bm.id,
			origin: 'bookmark',
			sourceKey: bm.sourceKey,
			figure: bm.figure,
			kind: bm.kind,
			caption: bm.caption,
			category: bm.category,
			note: bm.note,
			title: bm.title,
			item: bm.item,
			attachment: bm.attachment,
			annotation: bm.annotation,
			page: bm.page,
			pageLabel: bm.pageLabel,
			imageFile: bm.imageFile,
			width: bm.width,
			height: bm.height,
			collectedAt: bm.createdAt,
			anchor: bm.anchor,
			parentBookmarkId: bm.parentBookmarkId,
			parentFigure: bm.parentFigure,
			cropRect: bm.cropRect,
			albumIds: sanitizeAlbumIds(bm.albumIds, validAlbumIds),
			isSubfigure,
			bookmark: bm,
			hasEvidenceFields: false,
		});
	}
	const rows = store.research.value.rows;
	for (let i = rows.length - 1; i >= 0; i--) {
		const row = rows[i];
		if (!row.figure.trim()) continue;
		const pageNum = Number.parseInt(row.page, 10) || 0;
		const key = buildFigureSourceKey({
			annotationRef: row.annotation,
			attachmentRef: row.attachment,
			page: pageNum,
			figure: row.figure,
		});
		if ((key && seenKeys.has(key)) || (row.annotation && seenAnn.has(row.annotation))) continue;
		if (key) seenKeys.add(key);
		if (row.annotation) seenAnn.add(row.annotation);
		items.push({
			id: `ev-${i}-${key || row.item || row.figure}`,
			origin: 'evidence',
			sourceKey: key,
			figure: row.figure.trim(),
			kind: inferFigureKind(row.figure, Boolean(row.annotation)),
			caption: row.interpretation !== undefined ? row.excerpt : '',
			category: row.field.trim(),
			note: row.interpretation ?? row.excerpt.trim(),
			title: row.title.trim(),
			item: row.item,
			attachment: row.attachment,
			annotation: row.annotation,
			page: pageNum,
			pageLabel: row.pageLabel || '',
			imageFile: '',
			width: 0,
			height: 0,
			collectedAt: row.capturedAt ? Date.parse(row.capturedAt) : 0,
			albumIds: [],
			isSubfigure: false,
			evidence: row,
			hasEvidenceFields: hasResearchEvidenceFields(row),
		});
	}
	return sortVisualFiguresByPaper(items, api).map((item) => ({
		...item,
		paperKey: resolvePaperGroupKey(item, api),
	}));
}

export function filterVisualFigures(
	items: readonly VisualFigureItem[],
	filter: {
		readonly kind: VisualFigureKindFilter;
		readonly category: string;
		readonly query: string;
		readonly paperKey?: string;
		readonly albumId?: string;
		readonly albumNames?: ReadonlyMap<string, string>;
	},
	api?: Sources,
): VisualFigureItem[] {
	const targetPaperKey = String(filter.paperKey || '').trim();
	const targetAlbumId = String(filter.albumId || '').trim();
	const terms = toPlainTitleText(filter.query).normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
	return items.filter((it) => {
		if (targetPaperKey) {
			const itemPaperKey = it.paperKey || resolvePaperGroupKey(it, api);
			if (itemPaperKey !== targetPaperKey) return false;
		}
		if (targetAlbumId && !it.albumIds.includes(targetAlbumId)) {
			return false;
		}
		if (filter.kind !== 'all') {
			if (filter.kind === 'annotation') {
				if (!it.annotation && it.kind !== 'annotation') return false;
			} else if (it.kind !== filter.kind) {
				return false;
			}
		}
		if (filter.category === UNCATEGORIZED_FILTER) {
			if (it.category.trim()) return false;
		} else if (filter.category && it.category.trim() !== filter.category) {
			return false;
		}
		if (!terms.length) return true;
		const albumText = filter.albumNames && it.albumIds.length
			? it.albumIds.map((id) => filter.albumNames?.get(id) || '').filter(Boolean).join(' ')
			: '';
		const hay = `${toPlainTitleText(it.figure)} ${toPlainTitleText(it.title)} ${it.category} ${albumText} ${toPlainTitleText(it.caption)} ${toPlainTitleText(it.note)} ${it.pageLabel} p.${it.page}`.normalize('NFKC').toLowerCase();
		return terms.every((term) => hay.includes(term));
	});
}

export function sortVisualFigures(
	items: readonly VisualFigureItem[],
	mode: VisualFigureSortMode,
): VisualFigureItem[] {
	if (mode === 'paper') return [...items];
	const indexed = items.map((item, index) => ({ item, index }));
	if (mode === 'recent') {
		indexed.sort((a, b) => (b.item.collectedAt - a.item.collectedAt) || (a.index - b.index));
		return indexed.map((entry) => entry.item);
	}
	indexed.sort((a, b) => {
		const catA = a.item.category.trim();
		const catB = b.item.category.trim();
		if (!catA && !catB) return a.index - b.index;
		if (!catA) return 1;
		if (!catB) return -1;
		return catA.localeCompare(catB) || (a.index - b.index);
	});
	return indexed.map((entry) => entry.item);
}

export function shortCardTitleMarkup(item: VisualFigureItem): string {
	const lead = String(item.caption || item.note || '')
		.replace(/\s+/g, ' ')
		.replace(/^[:：.\-—]+\s*/, '')
		.trim();
	const cut = truncateSafeInlineMarkup(lead, 56);
	const plainFigure = toPlainTitleText(item.figure).trim();
	const plainCut = toPlainTitleText(cut);
	if (plainFigure && plainCut && !plainCut.toLowerCase().startsWith(plainFigure.toLowerCase())) {
		return `${item.figure} · ${cut}`;
	}
	return item.figure || cut || item.title || 'Figure';
}

export function shortCardTitle(item: VisualFigureItem): string {
	return toPlainTitleText(shortCardTitleMarkup(item));
}

export function formatPageBadge(item: VisualFigureItem): string {
	if (item.pageLabel && item.page > 0 && item.pageLabel !== String(item.page)) {
		return `${item.pageLabel} · P.${item.page}`;
	}
	return item.page > 0 ? `P.${item.page}` : '';
}

export async function jumpToVisualFigure(
	item: VisualFigureItem,
	win: Window,
	kernel: PluginKernel,
	api: Sources,
): Promise<boolean> {
	if (item.evidence?.interpretation !== undefined) {
		try { await api.jump(item.evidence); return true; }
		catch { return false; }
	}
	const pdf = item.attachment ? api.find(item.attachment) : undefined;
	const parent = pdf?.parentItemID ? api.byId(pdf.parentItemID) : undefined;
	const validPdf = Boolean(pdf && !pdf.deleted && (!parent || !parent.deleted));
	if (validPdf && pdf) {
		const ann = item.annotation ? api.find(item.annotation) : undefined;
		if (ann && !ann.deleted && ann.parentItemID === pdf.id) {
			return openAttachmentReaderTab(pdf.id, {
				pageIndex: Math.max(0, item.page - 1),
				annotationID: ann.key,
			});
		}
		const nav = kernel.ports?.get?.('pdf-reader')?.navigateReaderToFigure;
		if (nav && item.anchor) {
			const ok = await nav(pdf.id, item.anchor);
			if (ok) return true;
		}
		return openAttachmentReaderTab(pdf.id, item.page > 0 ? { pageIndex: item.page - 1 } : undefined);
	}
	const paper = item.item ? api.find(item.item) : undefined;
	if (paper && !paper.deleted) {
		const res = await kernel.ports?.get?.('workspace')?.focusOrOpenItem({ itemID: paper.id }, win);
		return res !== undefined && res !== 'not-found';
	}
	return false;
}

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

export async function loadVisualFigureImage(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	win: Window,
	kernel: PluginKernel,
	api: Sources,
	signal: AbortSignal,
): Promise<LoadedFigureImage | null> {
	if (signal.aborted) return null;
	if (item.imageFile) {
		const cached = await store.figureBookmarks.loadImageUrl(item.imageFile, win);
		if (signal.aborted) { cached?.revoke?.(); return null; }
		if (cached) return cached;
	}
	if (item.isSubfigure) return null;
	const host = (win as unknown as AnnotationCacheHost).Zotero ?? (globalThis as unknown as AnnotationCacheHost).Zotero;
	if (item.annotation && host?.Annotations?.hasCacheImage && host?.Annotations?.getCacheImagePath && host?.File?.generateDataURI) {
		const ann = api.find(item.annotation);
		if (ann && !ann.deleted) {
			try {
				if (await host.Annotations.hasCacheImage(ann) && !signal.aborted) {
					const cachePath = host.Annotations.getCacheImagePath(ann);
					const uri = await host.File.generateDataURI(cachePath, 'image/png');
					if (uri && !signal.aborted) {
						if (item.origin === 'bookmark' && item.bookmark && !item.imageFile) {
							void store.figureBookmarks.attachImage(item.bookmark.id, uri);
						}
						return { url: uri };
					}
				}
			} catch { /* Fall through to PDF snapshot fallback. */ }
		}
	}
	const pdf = item.attachment ? api.find(item.attachment) : undefined;
	const renderSnap = kernel.ports?.get?.('pdf-reader')?.renderFigureSnapshot;
	if (pdf && !pdf.deleted && item.page > 0 && renderSnap && !signal.aborted) {
		try {
			const target: FigureBookmarkAnchor = item.anchor ?? { kind: item.kind, pageNumber: item.page };
			const snap = await renderSnap(pdf.id, target, signal);
			if (snap?.url && !signal.aborted) {
				if (item.origin === 'bookmark' && item.bookmark) {
					void store.figureBookmarks.attachImage(item.bookmark.id, snap.url, snap.width, snap.height);
				}
				return { url: snap.url };
			}
		} catch { /* Fall through to unavailable state. */ }
	}
	return null;
}
