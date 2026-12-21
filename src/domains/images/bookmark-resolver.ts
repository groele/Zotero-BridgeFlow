import type { FigureBookmarkInput } from '../../kernel/domain-ports.ts';
import {
	buildFigureSourceKey,
	type FigureBookmarksStore,
	type ResolvedBookmarkMeta,
} from '../../services/figure-bookmarks-store.ts';
import { itemRef, type ResearchStore } from '../../services/research-data-store.ts';

interface HostItemLike {
	id?: number;
	key?: string;
	libraryID?: number;
	parentItemID?: number;
	deleted?: boolean;
	attachmentFilename?: string;
	annotationText?: string;
	annotationComment?: string;
	annotationPosition?: string;
	getField?(key: string): string;
}

interface HostZoteroLookup {
	Zotero?: {
		Items?: { get?(id: number): HostItemLike | undefined };
		Annotations?: {
			hasCacheImage?(ann: HostItemLike): Promise<boolean>;
			getCacheImagePath?(ann: HostItemLike): string;
		};
	};
}

const FIGURE_LABEL_RE = /\b(?:(?:Extended\s+Data|Supplementary|SI)\s+)?(?:Fig(?:ure|\.)?|Table|Scheme|Chart|Plate)\s*S?\d+[a-z]?\b|[图表]\s*S?\d+[a-z]?/i;

export function getHostFigureItem(id: number | undefined): HostItemLike | undefined {
	if (!id || id <= 0) return undefined;
	return (globalThis as unknown as HostZoteroLookup).Zotero?.Items?.get?.(id);
}

function resolveItemTitle(item: HostItemLike): string {
	return item.getField?.('title') || item.attachmentFilename || item.key || '';
}

function suggestAnnotationFigureLabel(ann?: HostItemLike): string {
	for (const raw of [ann?.annotationComment, ann?.annotationText]) {
		const hit = String(raw || '').match(FIGURE_LABEL_RE);
		if (hit) return hit[0].replace(/\s+/g, ' ').trim();
	}
	return '';
}

export async function resolveFigureBookmarkTarget(
	input: FigureBookmarkInput,
): Promise<{ sourceKey: string; meta: ResolvedBookmarkMeta } | null> {
	const host = (globalThis as unknown as HostZoteroLookup).Zotero;
	if (input.annotationID) {
		const ann = getHostFigureItem(input.annotationID);
		const pdf = ann && !ann.deleted && ann.parentItemID ? getHostFigureItem(ann.parentItemID) : undefined;
		const paper = pdf && !pdf.deleted && pdf.parentItemID ? getHostFigureItem(pdf.parentItemID) : undefined;
		if (!ann || !pdf || !paper || paper.deleted) return null;
		let page = Number.isInteger(input.page) && (input.page as number) > 0 ? Number(input.page) : 0;
		if (!page) {
			try {
				const idx = JSON.parse(ann.annotationPosition || '{}').pageIndex;
				if (Number.isInteger(idx) && idx >= 0) page = idx + 1;
			} catch { /* ignore */ }
		}
		const annRef = itemRef(ann);
		const sourceKey = buildFigureSourceKey({ annotationRef: annRef });
		if (!sourceKey) return null;
		const suggested = input.figure?.trim() || suggestAnnotationFigureLabel(ann) || (page > 0 ? `P.${page}` : 'Figure');
		let annotationCachePath: string | undefined;
		try {
			if (host?.Annotations?.hasCacheImage && host.Annotations.getCacheImagePath && await host.Annotations.hasCacheImage(ann)) {
				annotationCachePath = host.Annotations.getCacheImagePath(ann);
			}
		} catch { /* ignore */ }
		return {
			sourceKey,
			meta: {
				item: itemRef(paper),
				title: resolveItemTitle(paper),
				attachment: itemRef(pdf),
				annotation: annRef,
				page,
				pageLabel: input.pageLabel?.trim() || '',
				figure: suggested,
				kind: input.kind || 'annotation',
				caption: input.caption?.trim() || [ann.annotationText, ann.annotationComment].filter(Boolean).join(' · '),
				annotationCachePath,
			},
		};
	}
	if (input.attachmentID) {
		const pdf = getHostFigureItem(input.attachmentID);
		const paper = pdf && !pdf.deleted && pdf.parentItemID ? getHostFigureItem(pdf.parentItemID) : undefined;
		if (!pdf || !paper || paper.deleted) return null;
		const page = Number.isInteger(input.page) && (input.page as number) > 0 ? Number(input.page) : 0;
		const figure = String(input.figure || '').trim();
		const attRef = itemRef(pdf);
		const sourceKey = buildFigureSourceKey({ attachmentRef: attRef, page, figure });
		if (!sourceKey) return null;
		return {
			sourceKey,
			meta: {
				item: itemRef(paper),
				title: resolveItemTitle(paper),
				attachment: attRef,
				annotation: '',
				page,
				pageLabel: input.pageLabel?.trim() || '',
				figure,
				kind: input.kind === 'table' ? 'table' : 'figure',
				caption: String(input.caption || '').trim(),
			},
		};
	}
	return null;
}

export function countFallbackVisualFigures(
	figureBookmarks: FigureBookmarksStore,
	research: ResearchStore,
): number {
	const seenKeys = new Set<string>();
	const seenAnn = new Set<string>();
	let count = 0;
	for (const bm of figureBookmarks.list()) {
		if (bm.sourceKey) seenKeys.add(bm.sourceKey);
		if (bm.annotation) seenAnn.add(bm.annotation);
		count++;
	}
	for (const row of research.value.rows) {
		if (!row.figure.trim()) continue;
		const page = Number.parseInt(row.page, 10) || 0;
		const key = buildFigureSourceKey({
			annotationRef: row.annotation,
			attachmentRef: row.attachment,
			page,
			figure: row.figure,
		});
		if ((key && seenKeys.has(key)) || (row.annotation && seenAnn.has(row.annotation))) continue;
		if (key) seenKeys.add(key);
		if (row.annotation) seenAnn.add(row.annotation);
		count++;
	}
	return count;
}
