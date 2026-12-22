import { parseFigureBookmarks, type FigureBookmarksData } from './figure-bookmarks-schema.ts';
import type { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import { decodeUtf8Strict, sha256Hex } from './figure-backup-crypto.ts';
import {
	planFigureBackupMerge, type LocalImageStatus, type PlannedBackupMerge, type VerifiedBackupImage,
} from './figure-backup-merge.ts';
import {
	BACKUP_DATA_FILE, BACKUP_IMAGES_DIR, BACKUP_MANIFEST_FILE,
	MAX_BACKUP_DATA_BYTES, MAX_BACKUP_IMAGE_BYTES,
	extractDatasetLibraryIDs, isSafeFlatImageFilename, isSubfigureRecord, isValidSha256Hex,
	joinBundlePath, parseFigureBackupManifest, parseLibraryIdFromRef,
	resolveHostLibraryIdentity, validateBackupRelativePath,
	type FigureBackupCounts, type FigureBackupIssue, type FigureBackupLibraryIdentity,
	type FigureBackupManifest, type FigureBackupPreflightOptions, type FigureBackupPreflightResult,
} from './figure-backup-schema.ts';

interface IoReadLike {
	exists?(path: string): Promise<boolean>;
	read?(path: string): Promise<Uint8Array>;
	readUTF8?(path: string): Promise<string>;
}

interface HostZoteroItemsCheck {
	readonly Libraries?: { get?(id: number): unknown };
	readonly Items?: {
		getByLibraryAndKey?(libraryID: number, key: string): { readonly deleted?: boolean } | null | undefined;
	};
}

export interface InternalPreflightResult {
	readonly result: FigureBackupPreflightResult;
	readonly mergePlan?: PlannedBackupMerge;
}

export function countBackupDataset(data: FigureBookmarksData, imageFiles: number): FigureBackupCounts {
	let subfigures = 0;
	for (const item of data.items) {
		if (isSubfigureRecord(item)) subfigures += 1;
	}
	return {
		totalBookmarks: data.items.length,
		originals: data.items.length - subfigures,
		subfigures,
		albums: data.albums?.length ?? 0,
		imageFiles,
	};
}

function arraysEqualNum(a: readonly number[], b: readonly number[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

function validateCrossLibrary(opts: {
	readonly manifest: FigureBackupManifest;
	readonly incomingData: FigureBookmarksData;
	readonly localLibraryIDs: readonly number[];
	readonly targetLibrary: FigureBackupLibraryIdentity;
	readonly win?: Window | null;
	readonly issues: FigureBackupIssue[];
}): boolean {
	const { manifest, incomingData, localLibraryIDs, targetLibrary, win, issues } = opts;
	const incomingLib = extractDatasetLibraryIDs(incomingData);
	let rejected = false;
	const reject = (message: string) => {
		rejected = true;
		issues.push({ code: 'cross_library', message });
	};

	if (incomingLib.conflictedBookmarkIds.length > 0) {
		reject('Backup contains records spanning multiple libraries');
	}
	if (!arraysEqualNum(incomingLib.libraryIDs, [...manifest.library.libraryIDs].sort((a, b) => a - b))) {
		issues.push({ code: 'invalid_manifest', path: BACKUP_MANIFEST_FILE, message: 'Manifest libraryIDs do not match dataset' });
	}
	if (incomingLib.libraryIDs.length > 1) {
		reject('Cross-library backup containing multiple libraries is rejected');
	}
	if (targetLibrary.libraryID !== null) {
		if (manifest.library.primaryLibraryID !== null && manifest.library.primaryLibraryID !== targetLibrary.libraryID) {
			reject(`Backup library (${manifest.library.primaryLibraryID}) does not match target library (${targetLibrary.libraryID})`);
		}
		for (const libId of incomingLib.libraryIDs) {
			if (libId !== targetLibrary.libraryID) {
				reject(`Backup item library (${libId}) does not match target library (${targetLibrary.libraryID})`);
			}
		}
	}
	if (localLibraryIDs.length > 0 && incomingLib.libraryIDs.length > 0) {
		const localSet = new Set(localLibraryIDs);
		if (incomingLib.libraryIDs.some((id) => !localSet.has(id))) {
			reject('Backup library does not match existing local figure library');
		}
	}
	if (manifest.library.libraryKey && targetLibrary.libraryKey && manifest.library.libraryKey !== targetLibrary.libraryKey) {
		reject(`Backup library identity (${manifest.library.libraryKey}) differs from current library (${targetLibrary.libraryKey})`);
	}

	const hostZotero = ((win as { Zotero?: HostZoteroItemsCheck } | null | undefined)?.Zotero)
		?? (globalThis as { Zotero?: HostZoteroItemsCheck }).Zotero;
	if (hostZotero?.Libraries?.get) {
		for (const libId of incomingLib.libraryIDs) {
			if (!hostZotero.Libraries.get(libId)) {
				reject(`Library ${libId} does not exist in current Zotero host`);
			}
		}
	}
	if (hostZotero?.Items?.getByLibraryAndKey) {
		const hostRefs = new Set<string>();
		for (const rec of incomingData.items) {
			for (const ref of [rec.item, rec.attachment]) {
				if (parseLibraryIdFromRef(ref) !== null) hostRefs.add(ref);
			}
		}
		if (hostRefs.size > 0) {
			let matched = 0;
			for (const ref of hostRefs) {
				const sep = ref.indexOf(':');
				const libId = Number(ref.slice(0, sep));
				const key = ref.slice(sep + 1);
				const found = hostZotero.Items.getByLibraryAndKey(libId, key);
				if (found && !found.deleted) matched += 1;
			}
			if (matched === 0) {
				reject('None of the backed-up Zotero items exist in the current library');
			}
		}
	}
	return rejected;
}

export async function inspectBackupBundleInternal(
	store: FigureBookmarksStore,
	bundleDirRaw: string,
	options: FigureBackupPreflightOptions = {},
): Promise<InternalPreflightResult> {
	const bundleDir = String(bundleDirRaw || '').trim();
	const issues: FigureBackupIssue[] = [];
	const localLib = extractDatasetLibraryIDs(store.value);
	const targetLibrary = resolveHostLibraryIdentity({
		libraryID: options.targetLibraryID,
		libraryKey: options.targetLibraryKey,
		win: options.win,
		fallbackLibraryIDs: localLib.libraryIDs,
	});

	const fail = (
		manifest?: FigureBackupManifest,
		verifiedFiles = 0,
		totalFiles = 0,
		crossLibraryRejected = false,
	): InternalPreflightResult => ({
		result: {
			ok: false, canRestore: false, bundleDir, ...(manifest ? { manifest } : {}),
			targetLibrary, verifiedFiles, totalFiles, crossLibraryRejected, issues,
		},
	});

	if (!bundleDir) {
		issues.push({ code: 'invalid_bundle_dir', message: 'Backup directory path is empty' });
		return fail();
	}
	const io = (globalThis as { IOUtils?: IoReadLike }).IOUtils;
	if (!io?.read || !io?.readUTF8) {
		issues.push({ code: 'io_error', message: 'IOUtils storage API is unavailable' });
		return fail();
	}

	const manifestPath = joinBundlePath(bundleDir, BACKUP_MANIFEST_FILE);
	if (!manifestPath) {
		issues.push({ code: 'invalid_bundle_dir', message: 'Backup directory path contains invalid characters' });
		return fail();
	}
	if (io.exists && !(await io.exists(manifestPath))) {
		issues.push({ code: 'missing_manifest', path: BACKUP_MANIFEST_FILE, message: 'manifest.json not found' });
		return fail();
	}

	let manifest: FigureBackupManifest;
	try {
		manifest = parseFigureBackupManifest(await io.readUTF8(manifestPath));
	} catch (err) {
		issues.push({ code: 'invalid_manifest', path: BACKUP_MANIFEST_FILE, message: `Invalid manifest.json: ${err instanceof Error ? err.message : String(err)}` });
		return fail();
	}

	const seenPaths = new Set<string>();
	const seenLower = new Set<string>();
	const verifiedImages = new Map<string, VerifiedBackupImage>();
	let dataBytes: Uint8Array | null = null;
	let verifiedFiles = 0;

	for (const entry of manifest.files) {
		const pathCheck = validateBackupRelativePath(entry.path);
		if (!pathCheck.ok) {
			issues.push({ code: 'path_traversal', path: entry.path, message: pathCheck.reason });
			continue;
		}
		const lowerPath = entry.path.toLowerCase();
		if (seenPaths.has(entry.path) || seenLower.has(lowerPath)) {
			issues.push({ code: 'duplicate_entry', path: entry.path, message: 'Duplicate file entry in manifest' });
			continue;
		}
		seenPaths.add(entry.path);
		seenLower.add(lowerPath);
		if (!isValidSha256Hex(entry.sha256) || !Number.isInteger(entry.bytes) || entry.bytes < 0) {
			issues.push({ code: 'invalid_manifest', path: entry.path, message: 'Invalid SHA-256 or byte size in manifest' });
			continue;
		}
		const maxAllowed = pathCheck.kind === 'data' ? MAX_BACKUP_DATA_BYTES : MAX_BACKUP_IMAGE_BYTES;
		if (entry.bytes > maxAllowed) {
			issues.push({ code: 'file_too_large', path: entry.path, message: 'File exceeds allowed backup size limit' });
			continue;
		}
		const fullPath = joinBundlePath(bundleDir, entry.path);
		if (!fullPath) {
			issues.push({ code: 'path_traversal', path: entry.path, message: 'Path failed containment check' });
			continue;
		}
		if (io.exists && !(await io.exists(fullPath))) {
			issues.push({ code: 'missing_file', path: entry.path, message: 'Manifest file missing on disk' });
			continue;
		}
		let rawBytes: Uint8Array;
		try {
			const readVal = await io.read(fullPath);
			rawBytes = readVal instanceof Uint8Array ? readVal : new Uint8Array(readVal);
		} catch (err) {
			issues.push({ code: 'io_error', path: entry.path, message: String(err) });
			continue;
		}
		if (rawBytes.byteLength > maxAllowed) {
			issues.push({ code: 'file_too_large', path: entry.path, message: 'Actual file exceeds size limit' });
			continue;
		}
		if (rawBytes.byteLength !== entry.bytes) {
			issues.push({ code: 'size_mismatch', path: entry.path, message: `Expected ${entry.bytes} bytes, got ${rawBytes.byteLength}` });
			continue;
		}
		const actualSha = await sha256Hex(rawBytes);
		if (actualSha !== entry.sha256) {
			issues.push({ code: 'sha256_mismatch', path: entry.path, message: 'SHA-256 checksum mismatch' });
			continue;
		}
		verifiedFiles += 1;
		if (pathCheck.kind === 'data') {
			dataBytes = rawBytes;
		} else {
			verifiedImages.set(pathCheck.filename, { filename: pathCheck.filename, bytes: rawBytes, sha256: actualSha });
		}
	}

	if (!seenPaths.has(BACKUP_DATA_FILE)) {
		issues.push({ code: 'missing_data_entry', path: BACKUP_DATA_FILE, message: 'figure-bookmarks.json missing from manifest' });
	}
	if (!dataBytes) {
		return fail(manifest, verifiedFiles, manifest.files.length, false);
	}

	let incomingData: FigureBookmarksData;
	try {
		incomingData = parseFigureBookmarks(decodeUtf8Strict(dataBytes));
	} catch (err) {
		issues.push({ code: 'invalid_data', path: BACKUP_DATA_FILE, message: `Invalid figure-bookmarks.json: ${err instanceof Error ? err.message : String(err)}` });
		return fail(manifest, verifiedFiles, manifest.files.length, false);
	}

	for (const rec of incomingData.items) {
		if (!rec.imageFile) continue;
		if (!isSafeFlatImageFilename(rec.imageFile)) {
			issues.push({ code: 'path_traversal', path: rec.imageFile, message: `Unsafe bookmark imageFile: ${rec.imageFile}` });
		} else if (!verifiedImages.has(rec.imageFile)) {
			issues.push({ code: 'missing_image_entry', path: `${BACKUP_IMAGES_DIR}/${rec.imageFile}`, message: `Referenced image missing from verified manifest: ${rec.imageFile}` });
		}
	}

	const actualCounts = countBackupDataset(incomingData, verifiedImages.size);
	const mc = manifest.counts;
	if (actualCounts.totalBookmarks !== mc.totalBookmarks || actualCounts.originals !== mc.originals
		|| actualCounts.subfigures !== mc.subfigures || actualCounts.albums !== mc.albums
		|| actualCounts.imageFiles !== mc.imageFiles) {
		issues.push({ code: 'count_mismatch', path: BACKUP_MANIFEST_FILE, message: 'Manifest counts do not match dataset' });
	}

	const crossLibraryRejected = validateCrossLibrary({
		manifest,
		incomingData,
		localLibraryIDs: localLib.libraryIDs,
		targetLibrary,
		win: options.win,
		issues,
	});
	if (issues.length > 0) {
		return fail(manifest, verifiedFiles, manifest.files.length, crossLibraryRejected);
	}

	const candidateNames = new Set<string>();
	for (const rec of store.value.items) {
		if (rec.imageFile) candidateNames.add(rec.imageFile);
	}
	for (const img of verifiedImages.values()) {
		candidateNames.add(img.filename);
		const ext = img.filename.toLowerCase().endsWith('.png')
			? 'png'
			: img.filename.toLowerCase().endsWith('.webp') ? 'webp' : 'jpg';
		candidateNames.add(`fig-${img.sha256.slice(0, 16)}.${ext}`);
	}
	const localImages = new Map<string, LocalImageStatus>();
	for (const name of candidateNames) {
		const bytes = await store.images.readBytes(name);
		if (bytes) localImages.set(name, { exists: true, sha256: await sha256Hex(bytes) });
		else localImages.set(name, { exists: false });
	}

	const mergePlan = planFigureBackupMerge({
		localData: store.value,
		incomingData,
		incomingImages: verifiedImages,
		localImages,
	});

	return {
		result: {
			ok: true,
			canRestore: true,
			bundleDir,
			manifest,
			targetLibrary,
			verifiedFiles,
			totalFiles: manifest.files.length,
			crossLibraryRejected: false,
			preview: mergePlan.preview,
			issues: [],
		},
		mergePlan,
	};
}
