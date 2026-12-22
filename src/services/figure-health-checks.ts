import { extractRecordLibraryIDs } from './figure-backup-schema.ts';
import type { FigureBookmarkRecord } from './figure-bookmarks-schema.ts';
import type { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import { isValidFigureImageFilename } from './figure-image-cache.ts';
import {
	isHealthSubfigure,
	parseLibKeyRef,
	type FigureHealthChecks,
	type FigureHealthIssue,
	type FigureHealthRecordReport,
	type FigureHealthStatus,
} from './figure-health-types.ts';

export interface HealthHostItemLike {
	readonly id?: number;
	readonly key?: string;
	readonly libraryID?: number;
	readonly parentItemID?: number;
	readonly deleted?: boolean;
	readonly attachmentLinkMode?: number;
	isFileAttachment?(): boolean;
	fileExists?(): Promise<boolean>;
	getFilePathAsync?(): Promise<string | false | null | undefined>;
	getFilePath?(): string | false | null | undefined;
}

export interface HealthHostZoteroLike {
	readonly Items?: {
		getByLibraryAndKey?(libraryID: number, key: string): HealthHostItemLike | null | undefined;
	};
}

export interface HealthHostWindowLike {
	readonly Zotero?: HealthHostZoteroLike;
	readonly ZoteroPane?: {
		selectItem?(itemID: number, ...rest: unknown[]): unknown;
	};
}

export interface HealthIoCheckLike {
	exists?(path: string): Promise<boolean>;
	stat?(path: string): Promise<{ readonly size?: number } | null | undefined>;
}

const LINK_MODE_LINKED_URL = 3;

export function resolveHealthHostZotero(win?: Window | null): HealthHostZoteroLike | undefined {
	return (win as unknown as HealthHostWindowLike | null | undefined)?.Zotero
		?? (globalThis as unknown as { Zotero?: HealthHostZoteroLike }).Zotero;
}

export function getHealthIoChecker(): HealthIoCheckLike | undefined {
	return (globalThis as unknown as { IOUtils?: HealthIoCheckLike }).IOUtils;
}

export function lookupHealthHostItem(
	zotero: HealthHostZoteroLike | undefined,
	ref: string,
): { readonly state: 'ok'; readonly item: HealthHostItemLike } | { readonly state: 'missing' } | { readonly state: 'unverifiable' } {
	const parsed = parseLibKeyRef(ref);
	if (!parsed) return { state: 'missing' };
	if (typeof zotero?.Items?.getByLibraryAndKey !== 'function') {
		return { state: 'unverifiable' };
	}
	try {
		const found = zotero.Items.getByLibraryAndKey(parsed.libraryID, parsed.key);
		if (!found || found.deleted) return { state: 'missing' };
		return { state: 'ok', item: found };
	} catch {
		return { state: 'unverifiable' };
	}
}

async function checkAttachmentFileOnDisk(
	att: HealthHostItemLike,
	io: HealthIoCheckLike | undefined,
	signal?: AbortSignal,
): Promise<{ readonly status: FigureHealthStatus; readonly detail?: string }> {
	if (signal?.aborted) return { status: 'unverifiable' };
	if (att.attachmentLinkMode === LINK_MODE_LINKED_URL || att.isFileAttachment?.() === false) {
		return { status: 'unverifiable', detail: 'non-file-attachment' };
	}
	if (typeof att.fileExists === 'function') {
		try {
			return (await att.fileExists()) ? { status: 'ok' } : { status: 'missing' };
		} catch {
			return { status: 'unverifiable' };
		}
	}
	if (typeof att.getFilePathAsync === 'function') {
		try {
			const fp = await att.getFilePathAsync();
			if (signal?.aborted) return { status: 'unverifiable' };
			if (typeof fp !== 'string' || !fp.trim()) return { status: 'missing' };
			if (typeof io?.exists === 'function') {
				return (await io.exists(fp)) ? { status: 'ok' } : { status: 'missing', detail: fp };
			}
			return { status: 'ok' };
		} catch {
			return { status: 'unverifiable' };
		}
	}
	if (typeof att.getFilePath === 'function') {
		try {
			const fp = att.getFilePath();
			if (typeof fp !== 'string' || !fp.trim()) return { status: 'missing' };
			if (typeof io?.exists === 'function') {
				return (await io.exists(fp)) ? { status: 'ok' } : { status: 'missing', detail: fp };
			}
			return { status: 'unverifiable', detail: fp };
		} catch {
			return { status: 'unverifiable' };
		}
	}
	return { status: 'unverifiable' };
}

async function checkCacheImage(
	store: FigureBookmarksStore,
	record: FigureBookmarkRecord,
	isSubfigure: boolean,
	io: HealthIoCheckLike | undefined,
	issues: FigureHealthIssue[],
): Promise<FigureHealthChecks['cache']> {
	const filename = String(record.imageFile || '').trim();
	if (!filename) {
		if (isSubfigure) {
			issues.push({ code: 'missing_subfigure_image', dimension: 'cache', severity: 'missing' });
			return 'missing';
		}
		return 'optional_absent';
	}
	if (!isValidFigureImageFilename(filename)) {
		issues.push({ code: 'invalid_cache_filename', dimension: 'cache', severity: 'missing', detail: filename });
		return 'missing';
	}
	const fullPath = store.images.resolvePath(filename);
	if (!fullPath) {
		issues.push({ code: 'invalid_cache_filename', dimension: 'cache', severity: 'missing', detail: filename });
		return 'missing';
	}
	if (typeof io?.exists !== 'function') {
		issues.push({ code: 'cache_unverifiable', dimension: 'cache', severity: 'unverifiable', detail: filename });
		return 'unverifiable';
	}
	try {
		const exists = await io.exists(fullPath);
		if (!exists) {
			issues.push({
				code: isSubfigure ? 'missing_subfigure_image' : 'missing_cache_file',
				dimension: 'cache',
				severity: 'missing',
				detail: filename,
			});
			return 'missing';
		}
		if (typeof io.stat === 'function') {
			const info = await io.stat(fullPath);
			if (info && typeof info.size === 'number' && info.size <= 0) {
				issues.push({ code: 'empty_cache_file', dimension: 'cache', severity: 'missing', detail: filename });
				return 'missing';
			}
		}
		return 'ok';
	} catch {
		issues.push({ code: 'cache_unverifiable', dimension: 'cache', severity: 'unverifiable', detail: filename });
		return 'unverifiable';
	}
}

export async function inspectSingleFigureRecord(opts: {
	readonly record: FigureBookmarkRecord;
	readonly store: FigureBookmarksStore;
	readonly zotero: HealthHostZoteroLike | undefined;
	readonly io: HealthIoCheckLike | undefined;
	readonly validAlbumIds: ReadonlySet<string>;
	readonly bookmarkIds: ReadonlySet<string>;
	readonly signal?: AbortSignal;
}): Promise<FigureHealthRecordReport> {
	const { record, store, zotero, io, validAlbumIds, bookmarkIds, signal } = opts;
	const isSubfigure = isHealthSubfigure(record);
	const issues: FigureHealthIssue[] = [];

	const recLibIds = extractRecordLibraryIDs(record);
	if (recLibIds.length > 1) {
		issues.push({
			code: 'cross_library_ref',
			dimension: 'library',
			severity: 'missing',
			detail: recLibIds.join(', '),
		});
	}

	// 1. Source item
	let sourceItemStatus: FigureHealthStatus = 'ok';
	let resolvedPaper: HealthHostItemLike | undefined;
	if (!parseLibKeyRef(record.item)) {
		sourceItemStatus = 'missing';
		issues.push({ code: 'missing_source_item_ref', dimension: 'sourceItem', severity: 'missing', detail: record.item || undefined });
	} else {
		const lookup = lookupHealthHostItem(zotero, record.item);
		sourceItemStatus = lookup.state;
		if (lookup.state === 'ok') resolvedPaper = lookup.item;
		else if (lookup.state === 'missing') {
			issues.push({ code: 'missing_source_item', dimension: 'sourceItem', severity: 'missing', detail: record.item });
		} else {
			issues.push({ code: 'source_item_unverifiable', dimension: 'sourceItem', severity: 'unverifiable', detail: record.item });
		}
	}

	// 2. Source attachment & local file
	let attachmentStatus: FigureHealthStatus = 'ok';
	let attachmentFileStatus: FigureHealthStatus = 'ok';
	let resolvedAtt: HealthHostItemLike | undefined;
	if (!parseLibKeyRef(record.attachment)) {
		attachmentStatus = 'missing';
		attachmentFileStatus = 'missing';
		issues.push({ code: 'missing_attachment_ref', dimension: 'attachment', severity: 'missing', detail: record.attachment || undefined });
	} else {
		const lookup = lookupHealthHostItem(zotero, record.attachment);
		attachmentStatus = lookup.state;
		if (lookup.state === 'ok') {
			resolvedAtt = lookup.item;
			if (resolvedPaper?.id && resolvedAtt.parentItemID && resolvedAtt.parentItemID !== resolvedPaper.id) {
				attachmentStatus = 'missing';
				issues.push({ code: 'attachment_parent_mismatch', dimension: 'attachment', severity: 'missing', detail: record.attachment });
			}
			const fileCheck = await checkAttachmentFileOnDisk(resolvedAtt, io, signal);
			attachmentFileStatus = fileCheck.status;
			if (fileCheck.status === 'missing') {
				issues.push({ code: 'missing_attachment_file', dimension: 'attachmentFile', severity: 'missing', detail: fileCheck.detail || record.attachment });
			} else if (fileCheck.status === 'unverifiable') {
				issues.push({ code: 'attachment_file_unverifiable', dimension: 'attachmentFile', severity: 'unverifiable', detail: fileCheck.detail || record.attachment });
			}
		} else if (lookup.state === 'missing') {
			attachmentFileStatus = 'missing';
			issues.push({ code: 'missing_attachment', dimension: 'attachment', severity: 'missing', detail: record.attachment });
		} else {
			attachmentFileStatus = 'unverifiable';
			issues.push({ code: 'attachment_unverifiable', dimension: 'attachment', severity: 'unverifiable', detail: record.attachment });
		}
	}

	// 3. Optional annotation reference
	let annotationStatus: FigureHealthChecks['annotation'] = 'not_applicable';
	if (record.annotation && record.annotation.trim()) {
		const lookup = lookupHealthHostItem(zotero, record.annotation);
		annotationStatus = lookup.state;
		if (lookup.state === 'ok') {
			if (resolvedAtt?.id && lookup.item.parentItemID && lookup.item.parentItemID !== resolvedAtt.id) {
				annotationStatus = 'missing';
				issues.push({ code: 'annotation_parent_mismatch', dimension: 'annotation', severity: 'missing', detail: record.annotation });
			}
		} else if (lookup.state === 'missing') {
			issues.push({ code: 'missing_annotation', dimension: 'annotation', severity: 'missing', detail: record.annotation });
		} else {
			issues.push({ code: 'annotation_unverifiable', dimension: 'annotation', severity: 'unverifiable', detail: record.annotation });
		}
	}

	// 4. Cached image file (originals without imageFile are optional cache -> ok)
	const cacheStatus = await checkCacheImage(store, record, isSubfigure, io, issues);

	// 5. Parent bookmark reference (unbookmarked parent on a subfigure is normal, never false-positive)
	let parentFigureStatus: FigureHealthChecks['parentFigure'] = 'not_applicable';
	if (isSubfigure) {
		if (!record.parentBookmarkId) {
			parentFigureStatus = 'ok';
		} else if (record.parentBookmarkId === record.id) {
			parentFigureStatus = 'missing';
			issues.push({ code: 'invalid_parent_self_ref', dimension: 'parentFigure', severity: 'missing', detail: record.parentBookmarkId });
		} else if (bookmarkIds.has(record.parentBookmarkId)) {
			parentFigureStatus = 'ok';
		} else {
			parentFigureStatus = 'parent_unbookmarked';
		}
	}

	// 6. Album associations
	const albumIds = record.albumIds ? [...record.albumIds] : [];
	const missingAlbumIds = albumIds.filter((id) => !validAlbumIds.has(id));
	let albumsStatus: 'ok' | 'missing' = 'ok';
	if (missingAlbumIds.length > 0) {
		albumsStatus = 'missing';
		issues.push({ code: 'missing_album_link', dimension: 'albums', severity: 'missing', detail: missingAlbumIds.join(', ') });
	}

	const overallStatus: FigureHealthStatus = issues.some((i) => i.severity === 'missing')
		? 'missing'
		: issues.some((i) => i.severity === 'unverifiable')
			? 'unverifiable'
			: 'ok';

	return {
		bookmarkId: record.id,
		sourceKey: record.sourceKey,
		figure: record.figure,
		title: record.title,
		kind: record.kind,
		isSubfigure,
		item: record.item,
		attachment: record.attachment,
		annotation: record.annotation,
		page: record.page,
		pageLabel: record.pageLabel,
		imageFile: record.imageFile,
		...(record.anchor ? { anchor: record.anchor } : {}),
		...(record.parentBookmarkId ? { parentBookmarkId: record.parentBookmarkId } : {}),
		...(record.parentFigure ? { parentFigure: record.parentFigure } : {}),
		parentUnbookmarked: parentFigureStatus === 'parent_unbookmarked',
		optionalCacheAbsent: cacheStatus === 'optional_absent',
		albumIds,
		missingAlbumIds,
		status: overallStatus,
		checks: {
			sourceItem: sourceItemStatus,
			attachment: attachmentStatus,
			attachmentFile: attachmentFileStatus,
			annotation: annotationStatus,
			cache: cacheStatus,
			albums: albumsStatus,
			parentFigure: parentFigureStatus,
		},
		issues,
	};
}
