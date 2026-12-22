import type { FigureBookmarksData } from './figure-bookmarks-schema.ts';
import type { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import { encodeUtf8, sha256Hex } from './figure-backup-crypto.ts';
import {
	BACKUP_DATA_FILE,
	BACKUP_FORMAT,
	BACKUP_IMAGES_DIR,
	BACKUP_MANIFEST_FILE,
	BACKUP_SCHEMA_VERSION,
	extractDatasetLibraryIDs,
	isSafeFlatImageFilename,
	joinBundlePath,
	joinHostPath,
	resolveHostLibraryIdentity,
	type FigureBackupExportOptions,
	type FigureBackupExportResult,
	type FigureBackupFileEntry,
	type FigureBackupManifest,
	type FigureBackupPreflightOptions,
	type FigureBackupPreflightResult,
	type FigureBackupRestoreResult,
} from './figure-backup-schema.ts';
import { countBackupDataset, inspectBackupBundleInternal } from './figure-backup-verify.ts';

export * from './figure-backup-schema.ts';
export { sha256Hex } from './figure-backup-crypto.ts';

interface IoWriteLike {
	makeDirectory?(path: string, opts?: { ignoreExisting?: boolean; createAncestors?: boolean }): Promise<unknown>;
	write?(path: string, data: Uint8Array, opts?: { tmpPath?: string }): Promise<unknown>;
	writeUTF8?(path: string, text: string, opts?: { tmpPath?: string }): Promise<unknown>;
}

function getIOWriter(): IoWriteLike | undefined {
	return (globalThis as unknown as { IOUtils?: IoWriteLike }).IOUtils;
}

export function buildBackupFolderName(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
	const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
	return `BridgeFlow-Figures-Backup-${date}-${time}`;
}

export async function exportFigureAssetBackup(
	store: FigureBookmarksStore,
	targetDir: string,
	options: FigureBackupExportOptions = {},
): Promise<FigureBackupExportResult> {
	const bundleDir = String(targetDir || '').trim();
	if (!bundleDir) return { ok: false, bundleDir, error: 'Target directory is required' };
	const io = getIOWriter();
	if (!io?.write || !io?.writeUTF8) {
		return { ok: false, bundleDir, error: 'IOUtils storage API is unavailable' };
	}

	await store.ensureLoaded();
	const snapshot: FigureBookmarksData = store.value.albums?.length
		? { version: 1, items: [...store.value.items], albums: [...store.value.albums] }
		: { version: 1, items: [...store.value.items] };

	const { libraryIDs, conflictedBookmarkIds } = extractDatasetLibraryIDs(snapshot);
	if (conflictedBookmarkIds.length > 0) {
		return { ok: false, bundleDir, error: 'Store contains records with conflicting library references' };
	}

	const identity = resolveHostLibraryIdentity({
		libraryID: options.libraryID,
		libraryKey: options.libraryKey,
		win: options.win,
		fallbackLibraryIDs: libraryIDs,
	});

	const uniqueImageNames = [...new Set(snapshot.items.map((it) => it.imageFile).filter(Boolean))].sort();
	const imagePayloads = new Map<string, { readonly bytes: Uint8Array; readonly sha256: string }>();

	for (const name of uniqueImageNames) {
		if (!isSafeFlatImageFilename(name)) {
			return { ok: false, bundleDir, error: `Unsafe image filename in store: ${name}` };
		}
		const bytes = await store.images.readBytes(name);
		if (!bytes) {
			return { ok: false, bundleDir, error: `Missing or unreadable cached image: ${name}` };
		}
		imagePayloads.set(name, { bytes, sha256: await sha256Hex(bytes) });
	}

	const dataText = JSON.stringify(snapshot, null, 2);
	const dataBytes = encodeUtf8(dataText);
	const dataSha256 = await sha256Hex(dataBytes);

	const files: FigureBackupFileEntry[] = [
		{ path: BACKUP_DATA_FILE, sha256: dataSha256, bytes: dataBytes.byteLength },
		...uniqueImageNames.map((name) => {
			const payload = imagePayloads.get(name)!;
			return {
				path: `${BACKUP_IMAGES_DIR}/${name}`,
				sha256: payload.sha256,
				bytes: payload.bytes.byteLength,
			};
		}),
	].sort((a, b) => a.path.localeCompare(b.path));

	const manifest: FigureBackupManifest = {
		format: BACKUP_FORMAT,
		schemaVersion: BACKUP_SCHEMA_VERSION,
		createdAt: (options.now ?? new Date()).toISOString(),
		pluginVersion: String(options.pluginVersion || ''),
		dataFile: BACKUP_DATA_FILE,
		imagesDir: BACKUP_IMAGES_DIR,
		library: {
			libraryIDs,
			primaryLibraryID: identity.libraryID,
			...(identity.libraryKey ? { libraryKey: identity.libraryKey } : {}),
		},
		counts: countBackupDataset(snapshot, uniqueImageNames.length),
		files,
	};

	const imagesDirPath = joinHostPath(bundleDir, BACKUP_IMAGES_DIR);
	const dataPath = joinBundlePath(bundleDir, BACKUP_DATA_FILE);
	const manifestPath = joinBundlePath(bundleDir, BACKUP_MANIFEST_FILE);
	if (!dataPath || !manifestPath) {
		return { ok: false, bundleDir, error: 'Invalid target backup directory path' };
	}

	try {
		await io.makeDirectory?.(bundleDir, { ignoreExisting: true, createAncestors: true });
		await io.makeDirectory?.(imagesDirPath, { ignoreExisting: true, createAncestors: true });
		for (const name of uniqueImageNames) {
			const dest = joinBundlePath(bundleDir, `${BACKUP_IMAGES_DIR}/${name}`);
			if (!dest) return { ok: false, bundleDir, error: `Invalid image destination path: ${name}` };
			await io.write(dest, imagePayloads.get(name)!.bytes, { tmpPath: `${dest}.tmp` });
		}
		await io.write(dataPath, dataBytes, { tmpPath: `${dataPath}.tmp` });
		await io.writeUTF8(manifestPath, JSON.stringify(manifest, null, 2), { tmpPath: `${manifestPath}.tmp` });
		return { ok: true, bundleDir, manifest };
	} catch (err) {
		return { ok: false, bundleDir, error: err instanceof Error ? err.message : String(err) };
	}
}

export async function inspectFigureAssetBackup(
	store: FigureBookmarksStore,
	bundleDir: string,
	options: FigureBackupPreflightOptions = {},
): Promise<FigureBackupPreflightResult> {
	await store.ensureLoaded();
	const inspected = await inspectBackupBundleInternal(store, bundleDir, options);
	return inspected.result;
}

export async function restoreFigureAssetBackup(
	store: FigureBookmarksStore,
	bundleDir: string,
	options: FigureBackupPreflightOptions = {},
): Promise<FigureBackupRestoreResult> {
	await store.ensureLoaded();
	return store.runExclusive(async () => {
		const inspected = await inspectBackupBundleInternal(store, bundleDir, options);
		if (!inspected.result.canRestore || !inspected.mergePlan) {
			return {
				ok: false,
				rolledBack: false,
				bundleDir: inspected.result.bundleDir,
				preflight: inspected.result,
				error: inspected.result.issues[0]?.message || 'Preflight verification failed',
			};
		}

		const io = getIOWriter();
		const paths = store.getStoragePaths();
		const previousSnapshot = JSON.stringify(store.value, null, 2);
		const writtenImages: string[] = [];

		// Write pre-restore .bak snapshot before mutating any image or bookmark JSON.
		if (io?.writeUTF8) {
			try {
				const backupDir = paths.backupPath.replace(/[\\/][^\\/]+$/, '');
				if (backupDir && backupDir !== paths.backupPath) {
					await io.makeDirectory?.(backupDir, { ignoreExisting: true, createAncestors: true });
				}
				await io.writeUTF8(paths.backupPath, previousSnapshot, { tmpPath: `${paths.backupPath}.tmp` });
			} catch (err) {
				return {
					ok: false,
					rolledBack: false,
					bundleDir: inspected.result.bundleDir,
					preflight: inspected.result,
					error: `Pre-restore backup snapshot failed: ${err instanceof Error ? err.message : String(err)}`,
				};
			}
		}

		const rollbackWrittenImages = async () => {
			for (const filename of [...writtenImages].reverse()) {
				await store.images.remove(filename);
			}
		};

		try {
			for (const img of inspected.mergePlan.imagesToWrite) {
				const ok = await store.images.writeBytes(img.filename, img.bytes);
				if (!ok) {
					await rollbackWrittenImages();
					return {
						ok: false,
						rolledBack: true,
						bundleDir: inspected.result.bundleDir,
						preflight: inspected.result,
						backupSnapshotPath: paths.backupPath,
						error: `Failed to write image file: ${img.filename}`,
					};
				}
				writtenImages.push(img.filename);
			}

			const committed = await store.commitSnapshot(inspected.mergePlan.mergedData, false);
			if (!committed) {
				await rollbackWrittenImages();
				return {
					ok: false,
					rolledBack: true,
					bundleDir: inspected.result.bundleDir,
					preflight: inspected.result,
					backupSnapshotPath: paths.backupPath,
					error: store.getLastError() || 'Failed to save merged figure bookmarks',
				};
			}

			return {
				ok: true,
				rolledBack: false,
				bundleDir: inspected.result.bundleDir,
				preflight: inspected.result,
				summary: inspected.mergePlan.preview,
				backupSnapshotPath: paths.backupPath,
			};
		} catch (err) {
			await rollbackWrittenImages();
			return {
				ok: false,
				rolledBack: true,
				bundleDir: inspected.result.bundleDir,
				preflight: inspected.result,
				backupSnapshotPath: paths.backupPath,
				error: err instanceof Error ? err.message : String(err),
			};
		}
	});
}
