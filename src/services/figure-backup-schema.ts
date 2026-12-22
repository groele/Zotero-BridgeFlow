import * as v from 'valibot';
import type { FigureBookmarkRecord, FigureBookmarksData } from './figure-bookmarks-schema.ts';

export const BACKUP_FORMAT = 'zotero-bridgeflow-figure-assets' as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;
export const BACKUP_MANIFEST_FILE = 'manifest.json';
export const BACKUP_DATA_FILE = 'figure-bookmarks.json';
export const BACKUP_IMAGES_DIR = 'figure-images';
export const MAX_BACKUP_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_BACKUP_DATA_BYTES = 32 * 1024 * 1024;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SAFE_FLAT_IMAGE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(?:png|jpg|jpeg|webp)$/i;
const CONTROL_OR_NUL_RE = /[\x00-\x1f\x7f]/;
const DRIVE_OR_SCHEME_RE = /^(?:[A-Za-z]:|\/\/|[a-z][a-z0-9+.-]*:)/i;
const LIB_PREFIX_REF_RE = /^(\d+):[A-Za-z0-9]+$/;
const SOURCE_KEY_LIB_RE = /^(?:ann|att):(\d+):/;

export const backupFileEntrySchema = v.strictObject({
	path: v.string(),
	sha256: v.string(),
	bytes: v.number(),
});

export const backupLibrarySchema = v.strictObject({
	libraryIDs: v.array(v.number()),
	primaryLibraryID: v.nullable(v.number()),
	libraryKey: v.optional(v.string()),
});

export const backupCountsSchema = v.strictObject({
	totalBookmarks: v.number(),
	originals: v.number(),
	subfigures: v.number(),
	albums: v.number(),
	imageFiles: v.number(),
});

export const backupManifestSchema = v.strictObject({
	format: v.literal(BACKUP_FORMAT),
	schemaVersion: v.literal(BACKUP_SCHEMA_VERSION),
	createdAt: v.string(),
	pluginVersion: v.string(),
	dataFile: v.literal(BACKUP_DATA_FILE),
	imagesDir: v.literal(BACKUP_IMAGES_DIR),
	library: backupLibrarySchema,
	counts: backupCountsSchema,
	files: v.array(backupFileEntrySchema),
});

export type FigureBackupFileEntry = v.InferOutput<typeof backupFileEntrySchema>;
export type FigureBackupLibraryMeta = v.InferOutput<typeof backupLibrarySchema>;
export type FigureBackupCounts = v.InferOutput<typeof backupCountsSchema>;
export type FigureBackupManifest = v.InferOutput<typeof backupManifestSchema>;

export type FigureBackupIssueCode =
	| 'invalid_bundle_dir'
	| 'missing_manifest'
	| 'invalid_manifest'
	| 'path_traversal'
	| 'duplicate_entry'
	| 'missing_data_entry'
	| 'missing_file'
	| 'file_too_large'
	| 'size_mismatch'
	| 'sha256_mismatch'
	| 'invalid_data'
	| 'missing_image_entry'
	| 'count_mismatch'
	| 'cross_library'
	| 'io_error';

export interface FigureBackupIssue {
	readonly code: FigureBackupIssueCode;
	readonly path?: string;
	readonly message: string;
}

export interface FigureBackupMergePreview {
	readonly originalsAdded: number;
	readonly subfiguresAdded: number;
	readonly bookmarksSkipped: number;
	readonly albumsAdded: number;
	readonly albumsSkipped: number;
	readonly albumLinksRestored: number;
	readonly imagesToWrite: number;
	readonly imagesReused: number;
	readonly imagesHealed: number;
}

export interface FigureBackupLibraryIdentity {
	readonly libraryID: number | null;
	readonly libraryKey: string;
}

export interface FigureBackupExportOptions {
	readonly pluginVersion?: string;
	readonly libraryID?: number;
	readonly libraryKey?: string;
	readonly win?: Window | null;
	readonly now?: Date;
}

export interface FigureBackupExportResult {
	readonly ok: boolean;
	readonly bundleDir: string;
	readonly manifest?: FigureBackupManifest;
	readonly error?: string;
}

export interface FigureBackupPreflightOptions {
	readonly targetLibraryID?: number;
	readonly targetLibraryKey?: string;
	readonly win?: Window | null;
}

export interface FigureBackupPreflightResult {
	readonly ok: boolean;
	readonly canRestore: boolean;
	readonly bundleDir: string;
	readonly manifest?: FigureBackupManifest;
	readonly targetLibrary: FigureBackupLibraryIdentity;
	readonly verifiedFiles: number;
	readonly totalFiles: number;
	readonly crossLibraryRejected: boolean;
	readonly preview?: FigureBackupMergePreview;
	readonly issues: readonly FigureBackupIssue[];
}

export interface FigureBackupRestoreResult {
	readonly ok: boolean;
	readonly rolledBack: boolean;
	readonly bundleDir: string;
	readonly preflight: FigureBackupPreflightResult;
	readonly summary?: FigureBackupMergePreview;
	readonly backupSnapshotPath?: string;
	readonly error?: string;
}

export function parseFigureBackupManifest(raw: string): FigureBackupManifest {
	return v.parse(backupManifestSchema, JSON.parse(raw));
}

export function isValidSha256Hex(value: string): boolean {
	return SHA256_HEX_RE.test(value);
}

export function isSubfigureRecord(record: FigureBookmarkRecord): boolean {
	return Boolean(record.cropRect || record.sourceKey.startsWith('sub:'));
}

export function isSafeFlatImageFilename(filename: string): boolean {
	const raw = String(filename || '');
	if (!raw || CONTROL_OR_NUL_RE.test(raw)) return false;
	if (raw.includes('/') || raw.includes('\\') || raw.includes('..') || raw.includes('%')) return false;
	if (raw === '.' || raw === '..' || DRIVE_OR_SCHEME_RE.test(raw)) return false;
	return SAFE_FLAT_IMAGE_RE.test(raw);
}

export type BackupPathValidation =
	| { readonly ok: true; readonly kind: 'data'; readonly filename: string }
	| { readonly ok: true; readonly kind: 'image'; readonly filename: string }
	| { readonly ok: false; readonly reason: string };

export function validateBackupRelativePath(relPath: string): BackupPathValidation {
	const raw = String(relPath || '');
	if (!raw || CONTROL_OR_NUL_RE.test(raw)) {
		return { ok: false, reason: 'Empty or control-character path' };
	}
	if (raw.includes('\\') || raw.startsWith('/') || raw.endsWith('/') || DRIVE_OR_SCHEME_RE.test(raw)) {
		return { ok: false, reason: 'Absolute, backslash, or scheme path is forbidden' };
	}
	const segments = raw.split('/');
	if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
		return { ok: false, reason: 'Path traversal segment is forbidden' };
	}
	if (raw === BACKUP_DATA_FILE) {
		return { ok: true, kind: 'data', filename: BACKUP_DATA_FILE };
	}
	if (segments.length === 2 && segments[0] === BACKUP_IMAGES_DIR && isSafeFlatImageFilename(segments[1])) {
		return { ok: true, kind: 'image', filename: segments[1] };
	}
	return { ok: false, reason: 'Path escapes allowed backup layout' };
}

export function joinHostPath(...parts: string[]): string {
	const pathUtils = (globalThis as { PathUtils?: { join?(...args: string[]): string } }).PathUtils;
	if (typeof pathUtils?.join === 'function') {
		return pathUtils.join(...parts);
	}
	return parts.map((part, idx) => {
		const cleaned = idx === 0 ? part.replace(/[\\/]+$/, '') : part.replace(/^[\\/]+|[\\/]+$/g, '');
		return cleaned;
	}).filter(Boolean).join('/');
}

export function joinBundlePath(bundleDir: string, relPath: string): string | null {
	const base = String(bundleDir || '').trim();
	if (!base || CONTROL_OR_NUL_RE.test(base)) return null;
	if (relPath === BACKUP_MANIFEST_FILE) {
		return joinHostPath(base, BACKUP_MANIFEST_FILE);
	}
	const checked = validateBackupRelativePath(relPath);
	if (!checked.ok) return null;
	if (checked.kind === 'data') return joinHostPath(base, BACKUP_DATA_FILE);
	return joinHostPath(base, BACKUP_IMAGES_DIR, checked.filename);
}

export function parseLibraryIdFromRef(ref: string): number | null {
	const match = LIB_PREFIX_REF_RE.exec(String(ref || '').trim());
	if (!match) return null;
	const id = Number(match[1]);
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function extractRecordLibraryIDs(record: FigureBookmarkRecord): number[] {
	const ids = new Set<number>();
	for (const ref of [record.item, record.attachment, record.annotation]) {
		const id = parseLibraryIdFromRef(ref);
		if (id !== null) ids.add(id);
	}
	const keyMatch = SOURCE_KEY_LIB_RE.exec(String(record.sourceKey || '').trim());
	if (keyMatch) {
		const id = Number(keyMatch[1]);
		if (Number.isSafeInteger(id) && id > 0) ids.add(id);
	}
	return [...ids].sort((a, b) => a - b);
}

export function extractDatasetLibraryIDs(data: FigureBookmarksData): {
	readonly libraryIDs: number[];
	readonly conflictedBookmarkIds: string[];
} {
	const all = new Set<number>();
	const conflicted: string[] = [];
	for (const rec of data.items) {
		const recIds = extractRecordLibraryIDs(rec);
		if (recIds.length > 1) conflicted.push(rec.id);
		for (const id of recIds) all.add(id);
	}
	return {
		libraryIDs: [...all].sort((a, b) => a - b),
		conflictedBookmarkIds: conflicted,
	};
}

interface HostZoteroLike {
	readonly Libraries?: {
		readonly userLibraryID?: number;
		get?(id: number): { readonly libraryID?: number; readonly libraryType?: string; readonly groupID?: number } | null | undefined;
	};
	readonly Groups?: {
		getGroupIDFromLibraryID?(libraryID: number): number | null | undefined;
	};
	readonly Users?: {
		getCurrentUserID?(): number | null | undefined;
	};
}

interface HostWindowLike {
	readonly ZoteroPane?: {
		getSelectedLibraryIDs?(): readonly number[];
	};
	readonly Zotero?: HostZoteroLike;
}

export function resolveHostLibraryIdentity(opts?: {
	readonly libraryID?: number;
	readonly libraryKey?: string;
	readonly win?: Window | null;
	readonly fallbackLibraryIDs?: readonly number[];
}): FigureBackupLibraryIdentity {
	const hostWin = opts?.win as unknown as HostWindowLike | null | undefined;
	const zotero = hostWin?.Zotero ?? (globalThis as { Zotero?: HostZoteroLike }).Zotero;
	let libraryID: number | null = null;
	if (typeof opts?.libraryID === 'number' && Number.isSafeInteger(opts.libraryID) && opts.libraryID > 0) {
		libraryID = opts.libraryID;
	} else {
		const selected = hostWin?.ZoteroPane?.getSelectedLibraryIDs?.();
		if (Array.isArray(selected) && selected.length === 1 && Number.isSafeInteger(selected[0]) && selected[0] > 0) {
			libraryID = selected[0];
		} else {
			const userLib = Number(zotero?.Libraries?.userLibraryID || 0);
			if (Number.isSafeInteger(userLib) && userLib > 0) {
				libraryID = userLib;
			} else if (opts?.fallbackLibraryIDs && opts.fallbackLibraryIDs.length === 1) {
				libraryID = opts.fallbackLibraryIDs[0];
			}
		}
	}

	let libraryKey = String(opts?.libraryKey || '').trim();
	if (!libraryKey && libraryID !== null && zotero) {
		const lib = zotero.Libraries?.get?.(libraryID);
		const groupID = Number(lib?.groupID || zotero.Groups?.getGroupIDFromLibraryID?.(libraryID) || 0);
		if (groupID > 0) {
			libraryKey = `group:${groupID}`;
		} else if (lib?.libraryType === 'user' || libraryID === Number(zotero.Libraries?.userLibraryID || 0)) {
			const userID = Number(zotero.Users?.getCurrentUserID?.() || 0);
			libraryKey = userID > 0 ? `user:${userID}:lib:${libraryID}` : `user-local:lib:${libraryID}`;
		}
	}
	return { libraryID, libraryKey };
}
