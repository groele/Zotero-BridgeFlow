import { buildStoreData } from './figure-bookmarks-albums.ts';
import {
	buildSubfigureSourceKey,
	makeBookmarkId,
	normalizeAlbumNameKey,
	normalizeFigureKeyPart,
	sanitizeAlbumIds,
	type FigureAlbumRecord,
	type FigureBookmarkRecord,
	type FigureBookmarksData,
} from './figure-bookmarks-schema.ts';
import { isValidFigureImageFilename } from './figure-image-cache.ts';
import {
	isSubfigureRecord,
	type FigureBackupMergePreview,
} from './figure-backup-schema.ts';

export interface VerifiedBackupImage {
	readonly filename: string;
	readonly bytes: Uint8Array;
	readonly sha256: string;
}

export interface LocalImageStatus {
	readonly exists: boolean;
	readonly sha256?: string;
}

export interface PlannedImageWrite {
	readonly filename: string;
	readonly bytes: Uint8Array;
	readonly sha256: string;
}

export interface PlannedBackupMerge {
	readonly mergedData: FigureBookmarksData;
	readonly imagesToWrite: readonly PlannedImageWrite[];
	readonly preview: FigureBackupMergePreview;
}

function normalizeImageExt(filename: string): 'png' | 'jpg' | 'webp' {
	const low = filename.toLowerCase();
	if (low.endsWith('.png')) return 'png';
	if (low.endsWith('.webp')) return 'webp';
	return 'jpg';
}

function subfigureFingerprint(record: FigureBookmarkRecord): string {
	const c = record.cropRect;
	if (!c) return '';
	return [
		record.item,
		record.attachment,
		String(record.page),
		normalizeFigureKeyPart(record.figure),
		`${c.x},${c.y},${c.w},${c.h},${c.rotation ?? 0}`,
	].join('|');
}

function cloneBookmark(rec: FigureBookmarkRecord): FigureBookmarkRecord {
	return {
		...rec,
		...(rec.anchor ? { anchor: { ...rec.anchor, ...(rec.anchor.rect ? { rect: [...rec.anchor.rect] as [number, number, number, number] } : {}) } } : {}),
		...(rec.cropRect ? { cropRect: { ...rec.cropRect } } : {}),
		...(rec.albumIds ? { albumIds: [...rec.albumIds] } : {}),
	};
}

function withOptionalAlbumIds(
	rec: FigureBookmarkRecord,
	albumIds: string[],
): FigureBookmarkRecord {
	const { albumIds: _prev, ...rest } = rec;
	return albumIds.length ? { ...rest, albumIds } : rest;
}

function withOptionalParentId(
	rec: FigureBookmarkRecord,
	parentBookmarkId?: string,
): FigureBookmarkRecord {
	const { parentBookmarkId: _prev, ...rest } = rec;
	return parentBookmarkId ? { ...rest, parentBookmarkId } : rest;
}

export function planFigureBackupMerge(opts: {
	readonly localData: FigureBookmarksData;
	readonly incomingData: FigureBookmarksData;
	readonly incomingImages: ReadonlyMap<string, VerifiedBackupImage>;
	readonly localImages: ReadonlyMap<string, LocalImageStatus>;
}): PlannedBackupMerge {
	const { localData, incomingData, incomingImages, localImages } = opts;

	// 1. Merge albums losslessly (keep all local albums; deduplicate by id or normalized name).
	const mergedAlbums: FigureAlbumRecord[] = (localData.albums ?? []).map((a) => ({ ...a }));
	const albumById = new Map<string, FigureAlbumRecord>();
	const albumByNameKey = new Map<string, FigureAlbumRecord>();
	for (const alb of mergedAlbums) {
		albumById.set(alb.id, alb);
		albumByNameKey.set(normalizeAlbumNameKey(alb.name), alb);
	}

	const albumIdRemap = new Map<string, string>();
	let albumsAdded = 0;
	let albumsSkipped = 0;

	for (const inc of incomingData.albums ?? []) {
		const byId = albumById.get(inc.id);
		if (byId) {
			albumIdRemap.set(inc.id, byId.id);
			albumsSkipped += 1;
			continue;
		}
		const nameKey = normalizeAlbumNameKey(inc.name);
		const byName = albumByNameKey.get(nameKey);
		if (byName) {
			albumIdRemap.set(inc.id, byName.id);
			albumsSkipped += 1;
			continue;
		}
		const copy: FigureAlbumRecord = { ...inc };
		mergedAlbums.push(copy);
		albumById.set(copy.id, copy);
		albumByNameKey.set(nameKey, copy);
		albumIdRemap.set(inc.id, copy.id);
		albumsAdded += 1;
	}
	const validAlbumIds = new Set(mergedAlbums.map((a) => a.id));

	// 2. Deterministic image filename resolver (deduplicates identical SHA-256 and avoids collisions).
	const plannedWrites = new Map<string, PlannedImageWrite>();
	const resolvedTargetByIncoming = new Map<string, string>();
	let imagesReused = 0;

	const resolveImageTarget = (incomingFilename: string): string => {
		if (!incomingFilename) return '';
		const cached = resolvedTargetByIncoming.get(incomingFilename);
		if (cached !== undefined) return cached;
		const asset = incomingImages.get(incomingFilename);
		if (!asset) return '';

		const ext = normalizeImageExt(incomingFilename);
		const canKeepName = isValidFigureImageFilename(incomingFilename);
		if (canKeepName) {
			const planned = plannedWrites.get(incomingFilename);
			if (planned && planned.sha256 === asset.sha256) {
				resolvedTargetByIncoming.set(incomingFilename, incomingFilename);
				return incomingFilename;
			}
			const local = localImages.get(incomingFilename);
			if (local?.exists && local.sha256 === asset.sha256) {
				imagesReused += 1;
				resolvedTargetByIncoming.set(incomingFilename, incomingFilename);
				return incomingFilename;
			}
			if (!local?.exists && !planned) {
				plannedWrites.set(incomingFilename, {
					filename: incomingFilename,
					bytes: asset.bytes,
					sha256: asset.sha256,
				});
				resolvedTargetByIncoming.set(incomingFilename, incomingFilename);
				return incomingFilename;
			}
		}

		// Allocate collision-free valid fig-<hash>.<ext> filename.
		const hashPrefix = asset.sha256.slice(0, 16);
		for (let attempt = 0; attempt < 100; attempt += 1) {
			const suffix = attempt === 0 ? '' : `-${attempt}`;
			const candidate = `fig-${hashPrefix}${suffix}.${ext}`;
			const planned = plannedWrites.get(candidate);
			if (planned) {
				if (planned.sha256 === asset.sha256) {
					resolvedTargetByIncoming.set(incomingFilename, candidate);
					return candidate;
				}
				continue;
			}
			const local = localImages.get(candidate);
			if (local?.exists) {
				if (local.sha256 === asset.sha256) {
					imagesReused += 1;
					resolvedTargetByIncoming.set(incomingFilename, candidate);
					return candidate;
				}
				continue;
			}
			plannedWrites.set(candidate, {
				filename: candidate,
				bytes: asset.bytes,
				sha256: asset.sha256,
			});
			resolvedTargetByIncoming.set(incomingFilename, candidate);
			return candidate;
		}
		return '';
	};

	// 3. Merge bookmarks (originals first so subfigures can remap parentBookmarkId cleanly).
	const mergedItems: FigureBookmarkRecord[] = localData.items.map(cloneBookmark);
	const indexById = new Map<string, number>();
	const indexBySourceKey = new Map<string, number>();
	const indexBySubFp = new Map<string, number>();
	for (let i = 0; i < mergedItems.length; i += 1) {
		const item = mergedItems[i];
		indexById.set(item.id, i);
		if (item.sourceKey) indexBySourceKey.set(item.sourceKey, i);
		if (isSubfigureRecord(item)) {
			const fp = subfigureFingerprint(item);
			if (fp) indexBySubFp.set(fp, i);
		}
	}

	const orderedIncoming = [
		...incomingData.items.filter((it) => !isSubfigureRecord(it)),
		...incomingData.items.filter((it) => isSubfigureRecord(it)),
	];

	const bookmarkIdRemap = new Map<string, string>();
	const addedIndices: Array<{ readonly index: number; readonly rawParentId?: string }> = [];
	let originalsAdded = 0;
	let subfiguresAdded = 0;
	let bookmarksSkipped = 0;
	let albumLinksRestored = 0;
	let imagesHealed = 0;

	const remapAlbumIds = (rawIds?: readonly string[]): string[] => {
		if (!rawIds || !rawIds.length) return [];
		const mapped = rawIds.map((id) => albumIdRemap.get(id) ?? id);
		return sanitizeAlbumIds(mapped, validAlbumIds);
	};

	for (const inc of orderedIncoming) {
		const sub = isSubfigureRecord(inc);
		const bySource = inc.sourceKey ? indexBySourceKey.get(inc.sourceKey) : undefined;
		const byIdRaw = indexById.get(inc.id);
		const byId = byIdRaw !== undefined && (sub || mergedItems[byIdRaw].sourceKey === inc.sourceKey)
			? byIdRaw
			: undefined;
		const byFp = sub ? indexBySubFp.get(subfigureFingerprint(inc)) : undefined;
		const existingIdx = bySource ?? byId ?? byFp;

		if (existingIdx !== undefined) {
			let current = mergedItems[existingIdx];
			bookmarkIdRemap.set(inc.id, current.id);
			bookmarksSkipped += 1;

			const incomingAlbums = remapAlbumIds(inc.albumIds);
			if (incomingAlbums.length) {
				const existingAlbums = sanitizeAlbumIds(current.albumIds, validAlbumIds);
				const union = sanitizeAlbumIds([...existingAlbums, ...incomingAlbums], validAlbumIds);
				if (union.length > existingAlbums.length) {
					albumLinksRestored += union.length - existingAlbums.length;
					current = withOptionalAlbumIds(current, union);
				}
			}

			const localImgMissing = !current.imageFile || localImages.get(current.imageFile)?.exists === false;
			if (localImgMissing && inc.imageFile) {
				const healedFile = resolveImageTarget(inc.imageFile);
				if (healedFile) {
					current = { ...current, imageFile: healedFile };
					imagesHealed += 1;
				}
			}

			mergedItems[existingIdx] = current;
			continue;
		}

		let targetId = inc.id;
		while (!targetId || indexById.has(targetId)) {
			targetId = makeBookmarkId();
		}
		bookmarkIdRemap.set(inc.id, targetId);

		const targetSourceKey = sub && targetId !== inc.id
			? buildSubfigureSourceKey(targetId)
			: inc.sourceKey;
		const targetImageFile = inc.imageFile ? resolveImageTarget(inc.imageFile) : '';
		const mappedAlbums = remapAlbumIds(inc.albumIds);

		let nextRec: FigureBookmarkRecord = {
			...cloneBookmark(inc),
			id: targetId,
			sourceKey: targetSourceKey,
			imageFile: targetImageFile,
		};
		nextRec = withOptionalAlbumIds(nextRec, mappedAlbums);
		nextRec = withOptionalParentId(nextRec, undefined);

		const nextIdx = mergedItems.length;
		mergedItems.push(nextRec);
		indexById.set(targetId, nextIdx);
		if (targetSourceKey) indexBySourceKey.set(targetSourceKey, nextIdx);
		if (sub) {
			const fp = subfigureFingerprint(nextRec);
			if (fp) indexBySubFp.set(fp, nextIdx);
			subfiguresAdded += 1;
		} else {
			originalsAdded += 1;
		}
		addedIndices.push({ index: nextIdx, rawParentId: inc.parentBookmarkId });
	}

	// Second pass: resolve parentBookmarkId for added subfigures cleanly.
	for (const entry of addedIndices) {
		if (!entry.rawParentId) continue;
		const resolvedParent = bookmarkIdRemap.get(entry.rawParentId)
			?? (indexById.has(entry.rawParentId) ? entry.rawParentId : undefined);
		if (resolvedParent && resolvedParent !== mergedItems[entry.index].id) {
			mergedItems[entry.index] = withOptionalParentId(mergedItems[entry.index], resolvedParent);
		}
	}

	return {
		mergedData: buildStoreData(mergedItems, mergedAlbums.length ? mergedAlbums : undefined),
		imagesToWrite: [...plannedWrites.values()],
		preview: {
			originalsAdded,
			subfiguresAdded,
			bookmarksSkipped,
			albumsAdded,
			albumsSkipped,
			albumLinksRestored,
			imagesToWrite: plannedWrites.size,
			imagesReused,
			imagesHealed,
		},
	};
}
