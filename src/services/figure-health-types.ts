import type { FigureBookmarkAnchor } from '../kernel/domain-ports.ts';
import type { FigureBookmarkRecord } from './figure-bookmarks-schema.ts';

export type FigureHealthStatus = 'ok' | 'missing' | 'unverifiable';
export type FigureHealthSeverity = 'missing' | 'unverifiable';
export type FigureHealthCheckDimension =
	| 'sourceItem'
	| 'attachment'
	| 'attachmentFile'
	| 'annotation'
	| 'cache'
	| 'albums'
	| 'parentFigure'
	| 'library';

export type FigureHealthIssueCode =
	| 'missing_source_item_ref'
	| 'missing_source_item'
	| 'source_item_unverifiable'
	| 'missing_attachment_ref'
	| 'missing_attachment'
	| 'attachment_unverifiable'
	| 'attachment_parent_mismatch'
	| 'missing_attachment_file'
	| 'attachment_file_unverifiable'
	| 'missing_annotation'
	| 'annotation_unverifiable'
	| 'annotation_parent_mismatch'
	| 'missing_subfigure_image'
	| 'missing_cache_file'
	| 'empty_cache_file'
	| 'invalid_cache_filename'
	| 'cache_unverifiable'
	| 'missing_album_link'
	| 'invalid_parent_self_ref'
	| 'cross_library_ref';

export interface FigureHealthIssue {
	readonly code: FigureHealthIssueCode;
	readonly dimension: FigureHealthCheckDimension;
	readonly severity: FigureHealthSeverity;
	readonly detail?: string;
}

export interface FigureHealthChecks {
	readonly sourceItem: FigureHealthStatus;
	readonly attachment: FigureHealthStatus;
	readonly attachmentFile: FigureHealthStatus;
	readonly annotation: FigureHealthStatus | 'not_applicable';
	readonly cache: FigureHealthStatus | 'optional_absent';
	readonly albums: 'ok' | 'missing';
	readonly parentFigure: 'ok' | 'parent_unbookmarked' | 'not_applicable' | 'missing';
}

export interface FigureHealthRecordReport {
	readonly bookmarkId: string;
	readonly sourceKey: string;
	readonly figure: string;
	readonly title: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly isSubfigure: boolean;
	readonly item: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly imageFile: string;
	readonly anchor?: FigureBookmarkAnchor;
	readonly parentBookmarkId?: string;
	readonly parentFigure?: string;
	readonly parentUnbookmarked: boolean;
	readonly optionalCacheAbsent: boolean;
	readonly albumIds: readonly string[];
	readonly missingAlbumIds: readonly string[];
	readonly status: FigureHealthStatus;
	readonly checks: FigureHealthChecks;
	readonly issues: readonly FigureHealthIssue[];
}

export interface FigureHealthSummary {
	readonly totalInStore: number;
	readonly totalInScope: number;
	readonly scanned: number;
	readonly originals: number;
	readonly subfigures: number;
	readonly skippedOtherLibrary: number;
	readonly ok: number;
	readonly missing: number;
	readonly unverifiable: number;
	readonly optionalCacheCount: number;
	readonly unbookmarkedParentCount: number;
	readonly issueCount: number;
	readonly missingIssueCount: number;
	readonly unverifiableIssueCount: number;
	readonly albumsTotal: number;
	readonly danglingAlbumLinks: number;
	readonly cancelled: boolean;
	readonly durationMs: number;
}

export interface FigureHealthProgress {
	readonly scanned: number;
	readonly total: number;
	readonly ok: number;
	readonly missing: number;
	readonly unverifiable: number;
	readonly batchIndex: number;
}

export interface FigureHealthReport {
	readonly format: 'zotero-bridgeflow-figure-health';
	readonly schemaVersion: 1;
	readonly scannedAt: string;
	readonly libraryID: number | null;
	readonly libraryKey: string;
	readonly summary: FigureHealthSummary;
	readonly records: readonly FigureHealthRecordReport[];
	readonly issues: readonly FigureHealthRecordReport[];
}

export interface FigureHealthScanOptions {
	readonly win?: Window | null;
	readonly libraryID?: number;
	readonly libraryKey?: string;
	readonly batchSize?: number;
	readonly signal?: AbortSignal;
	readonly onProgress?: (progress: FigureHealthProgress) => void;
	readonly yieldBatch?: () => Promise<void>;
	readonly now?: () => number;
}

export interface FigureHealthLocateResult {
	readonly ok: boolean;
	readonly target: 'annotation' | 'figure' | 'attachment' | 'item' | 'none';
	readonly reason?: string;
}

export interface ParsedLibKeyRef {
	readonly libraryID: number;
	readonly key: string;
}

const LIB_KEY_REF_RE = /^(\d+):([A-Za-z0-9]+)$/;

export function parseLibKeyRef(ref: string | undefined): ParsedLibKeyRef | null {
	const match = LIB_KEY_REF_RE.exec(String(ref || '').trim());
	if (!match) return null;
	const libraryID = Number(match[1]);
	if (!Number.isSafeInteger(libraryID) || libraryID <= 0) return null;
	return { libraryID, key: match[2] };
}

export function isHealthSubfigure(record: Pick<FigureBookmarkRecord, 'cropRect' | 'sourceKey'>): boolean {
	return Boolean(record.cropRect || record.sourceKey.startsWith('sub:'));
}
