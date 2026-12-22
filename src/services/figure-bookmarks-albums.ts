import {
	ALBUM_COLORS,
	makeAlbumId,
	normalizeAlbumName,
	normalizeAlbumNameKey,
	sanitizeAlbumColor,
	sanitizeAlbumIds,
	type CreateAlbumInput,
	type FigureAlbumRecord,
	type FigureBookmarkRecord,
	type FigureBookmarksData,
	type UpdateAlbumInput,
} from './figure-bookmarks-schema.ts';

export function buildStoreData(
	items: FigureBookmarkRecord[],
	albums?: FigureAlbumRecord[],
): FigureBookmarksData {
	return albums && albums.length
		? { version: 1, items, albums }
		: { version: 1, items };
}

export function listStoreAlbums(data: FigureBookmarksData): readonly FigureAlbumRecord[] {
	return [...(data.albums ?? [])];
}

export function findStoreAlbum(data: FigureBookmarksData, id: string): FigureAlbumRecord | undefined {
	if (!id) return undefined;
	return (data.albums ?? []).find((alb) => alb.id === id);
}

function setRecordAlbumIds(
	item: FigureBookmarkRecord,
	nextIds: string[],
	now: number,
): FigureBookmarkRecord {
	const { albumIds: _prev, ...rest } = item;
	return nextIds.length
		? { ...rest, albumIds: nextIds, updatedAt: now }
		: { ...rest, updatedAt: now };
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) return false;
	}
	return true;
}

export function planCreateAlbum(
	data: FigureBookmarksData,
	input: CreateAlbumInput,
	now = Date.now(),
): { ok: true; album: FigureAlbumRecord; nextAlbums: FigureAlbumRecord[] } | { ok: false; error: string } {
	const name = normalizeAlbumName(input.name);
	if (!name) return { ok: false, error: 'Album name cannot be empty' };
	const albums = [...(data.albums ?? [])];
	const nameKey = normalizeAlbumNameKey(name);
	if (albums.some((alb) => normalizeAlbumNameKey(alb.name) === nameKey)) {
		return { ok: false, error: 'Album name already exists' };
	}
	const color = sanitizeAlbumColor(input.color) ?? ALBUM_COLORS[albums.length % ALBUM_COLORS.length];
	const description = String(input.description || '').trim().slice(0, 200);
	const album: FigureAlbumRecord = {
		id: makeAlbumId(),
		name,
		color,
		...(description ? { description } : {}),
		createdAt: now,
		updatedAt: now,
	};
	return { ok: true, album, nextAlbums: [...albums, album] };
}

export function planRenameAlbum(
	data: FigureBookmarksData,
	id: string,
	patch: UpdateAlbumInput,
	now = Date.now(),
): { ok: true; album: FigureAlbumRecord; nextAlbums: FigureAlbumRecord[] } | { ok: false; error: string } {
	const albums = [...(data.albums ?? [])];
	const idx = albums.findIndex((alb) => alb.id === id);
	if (idx < 0) return { ok: false, error: 'Album not found' };
	const prev = albums[idx];
	const nextName = patch.name !== undefined ? normalizeAlbumName(patch.name) : prev.name;
	if (!nextName) return { ok: false, error: 'Album name cannot be empty' };
	const nameKey = normalizeAlbumNameKey(nextName);
	if (albums.some((alb, i) => i !== idx && normalizeAlbumNameKey(alb.name) === nameKey)) {
		return { ok: false, error: 'Album name already exists' };
	}
	const nextColor = patch.color !== undefined ? (sanitizeAlbumColor(patch.color) ?? prev.color) : prev.color;
	const rawDesc = patch.description !== undefined ? String(patch.description || '').trim().slice(0, 200) : (prev.description ?? '');
	const { description: _prevDesc, color: _prevColor, ...base } = prev;
	const album: FigureAlbumRecord = {
		...base,
		name: nextName,
		...(nextColor ? { color: nextColor } : {}),
		...(rawDesc ? { description: rawDesc } : {}),
		updatedAt: now,
	};
	const nextAlbums = albums.map((alb, i) => (i === idx ? album : alb));
	return { ok: true, album, nextAlbums };
}

export function planDeleteAlbum(
	data: FigureBookmarksData,
	id: string,
	now = Date.now(),
): { found: boolean; nextAlbums: FigureAlbumRecord[]; nextItems: FigureBookmarkRecord[] } {
	const albums = data.albums ?? [];
	if (!albums.some((alb) => alb.id === id)) {
		return { found: false, nextAlbums: [...albums], nextItems: data.items };
	}
	const nextAlbums = albums.filter((alb) => alb.id !== id);
	const nextItems = data.items.map((item) => {
		if (!item.albumIds?.includes(id)) return item;
		const filtered = item.albumIds.filter((albId) => albId !== id);
		return setRecordAlbumIds(item, filtered, now);
	});
	return { found: true, nextAlbums, nextItems };
}

export function planSetBookmarkAlbums(
	data: FigureBookmarksData,
	bookmarkId: string,
	albumIds: readonly string[],
	now = Date.now(),
): { found: boolean; changed: boolean; nextItems: FigureBookmarkRecord[] } {
	const idx = data.items.findIndex((it) => it.id === bookmarkId);
	if (idx < 0) return { found: false, changed: false, nextItems: data.items };
	const validIds = new Set((data.albums ?? []).map((alb) => alb.id));
	const nextIds = sanitizeAlbumIds(albumIds, validIds);
	const prev = data.items[idx];
	const prevIds = sanitizeAlbumIds(prev.albumIds, validIds);
	if (arraysEqual(prevIds, nextIds) && arraysEqual(prev.albumIds ?? [], nextIds)) {
		return { found: true, changed: false, nextItems: data.items };
	}
	const updated = setRecordAlbumIds(prev, nextIds, now);
	return {
		found: true,
		changed: true,
		nextItems: data.items.map((it, i) => (i === idx ? updated : it)),
	};
}

export function planBatchAlbumMutation(
	data: FigureBookmarksData,
	bookmarkIds: readonly string[],
	albumId: string,
	mode: 'add' | 'remove',
	now = Date.now(),
): { ok: true; changed: number; skipped: number; nextItems: FigureBookmarkRecord[] } | { ok: false; error: string } {
	const albums = data.albums ?? [];
	const validIds = new Set(albums.map((alb) => alb.id));
	if (!albumId || !validIds.has(albumId)) {
		return { ok: false, error: 'Album not found' };
	}
	const targets = new Set(bookmarkIds.map((id) => String(id || '').trim()).filter(Boolean));
	if (!targets.size) return { ok: true, changed: 0, skipped: 0, nextItems: data.items };
	let matched = 0;
	let changed = 0;
	const nextItems = data.items.map((item) => {
		if (!targets.has(item.id)) return item;
		matched += 1;
		const current = sanitizeAlbumIds(item.albumIds, validIds);
		const has = current.includes(albumId);
		if (mode === 'add') {
			if (has) return item;
			changed += 1;
			return setRecordAlbumIds(item, [...current, albumId], now);
		}
		if (!has) return item;
		changed += 1;
		return setRecordAlbumIds(item, current.filter((id) => id !== albumId), now);
	});
	const skipped = Math.max(0, targets.size - matched);
	return { ok: true, changed, skipped, nextItems };
}
