import * as v from 'valibot';
import type {
	FigureBookmarkAnchor,
	FigureBookmarkQuery,
} from '../kernel/domain-ports.ts';

const text = v.string();
const num = v.number();
const rectSchema = v.tuple([num, num, num, num]);

export const cropRectSchema = v.strictObject({
	x: num,
	y: num,
	w: num,
	h: num,
	rotation: v.optional(v.picklist([0, 90, 180, 270])),
});

export const anchorSchema = v.strictObject({
	kind: v.picklist(['figure', 'table', 'annotation']),
	pageNumber: num,
	pageLabel: v.optional(text),
	rect: v.optional(rectSchema),
	x: v.optional(num),
	endX: v.optional(num),
	y: v.optional(num),
	bottomY: v.optional(num),
});

export const albumSchema = v.strictObject({
	id: text,
	name: text,
	color: v.optional(text),
	description: v.optional(text),
	createdAt: num,
	updatedAt: num,
});

export const bookmarkSchema = v.strictObject({
	id: text,
	sourceKey: text,
	item: text,
	title: text,
	attachment: text,
	page: num,
	pageLabel: text,
	annotation: text,
	figure: text,
	kind: v.picklist(['figure', 'table', 'annotation']),
	caption: text,
	category: text,
	note: text,
	imageFile: text,
	width: num,
	height: num,
	anchor: v.optional(anchorSchema),
	parentBookmarkId: v.optional(text),
	parentFigure: v.optional(text),
	cropRect: v.optional(cropRectSchema),
	albumIds: v.optional(v.array(text)),
	createdAt: num,
	updatedAt: num,
});

export const storeSchema = v.strictObject({
	version: v.literal(1),
	items: v.array(bookmarkSchema),
	albums: v.optional(v.array(albumSchema)),
});

export type FigureAlbumRecord = v.InferOutput<typeof albumSchema>;
export type FigureCropRect = v.InferOutput<typeof cropRectSchema>;
export type FigureBookmarkRecord = v.InferOutput<typeof bookmarkSchema>;
export type FigureBookmarksData = v.InferOutput<typeof storeSchema>;
export type StoredAnchor = v.InferOutput<typeof anchorSchema>;

export const ALBUM_COLORS = [
	'#2563eb',
	'#0d9488',
	'#7c3aed',
	'#d97706',
	'#dc2626',
	'#0284c7',
] as const;

export interface CreateAlbumInput {
	readonly name: string;
	readonly color?: string;
	readonly description?: string;
}

export interface UpdateAlbumInput {
	readonly name?: string;
	readonly color?: string;
	readonly description?: string;
}

export interface AlbumMutationResult {
	readonly ok: boolean;
	readonly album?: FigureAlbumRecord;
	readonly error?: string;
}

export interface BatchAlbumResult {
	readonly ok: boolean;
	readonly changed: number;
	readonly skipped: number;
	readonly error?: string;
}

export interface ResolvedBookmarkMeta {
	readonly item: string;
	readonly title: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly caption: string;
	readonly annotationCachePath?: string;
}

export interface CreateSubfigureParentMeta {
	readonly id?: string;
	readonly item: string;
	readonly title: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly caption: string;
	readonly category: string;
	readonly anchor?: FigureBookmarkAnchor;
}

export interface CreateSubfigureInput {
	readonly parent: CreateSubfigureParentMeta;
	readonly figure: string;
	readonly category?: string;
	readonly note?: string;
	readonly cropRect: FigureCropRect;
	readonly imageDataUrl: string;
	readonly width: number;
	readonly height: number;
}

export interface CreateSubfigureResult {
	readonly ok: boolean;
	readonly record?: FigureBookmarkRecord;
	readonly error?: string;
}

export function parseFigureBookmarks(raw: string): FigureBookmarksData {
	return v.parse(storeSchema, JSON.parse(raw));
}

export function normalizeFigureKeyPart(label: string): string {
	return String(label || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildFigureSourceKey(parts: {
	readonly annotationRef?: string;
	readonly attachmentRef?: string;
	readonly page?: number;
	readonly figure?: string;
}): string {
	const ann = String(parts.annotationRef || '').trim();
	if (ann) return `ann:${ann}`;
	const att = String(parts.attachmentRef || '').trim();
	const page = Number.isInteger(parts.page) && (parts.page as number) > 0 ? Number(parts.page) : 0;
	const fig = normalizeFigureKeyPart(parts.figure || '');
	if (!att || !page || !fig) return '';
	return `att:${att}|p:${page}|fig:${fig}`;
}

export function buildSubfigureSourceKey(id: string): string {
	const clean = String(id || '').trim();
	return clean ? `sub:${clean}` : '';
}

export function makeBookmarkId(): string {
	return `fbm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function makeAlbumId(): string {
	return `alb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeAlbumName(name: string): string {
	return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function normalizeAlbumNameKey(name: string): string {
	return normalizeAlbumName(name).normalize('NFKC').toLowerCase();
}

export function sanitizeAlbumColor(color?: string): string | undefined {
	const clean = String(color || '').trim();
	return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(clean) ? clean.toLowerCase() : undefined;
}

export function sanitizeAlbumIds(
	ids: readonly string[] | undefined,
	validIds?: ReadonlySet<string>,
): string[] {
	if (!ids || !ids.length) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of ids) {
		const clean = String(raw || '').trim();
		if (!clean || seen.has(clean)) continue;
		if (validIds && !validIds.has(clean)) continue;
		seen.add(clean);
		out.push(clean);
	}
	return out;
}

export function sanitizeAnchor(anchor?: FigureBookmarkAnchor): StoredAnchor | undefined {
	if (!anchor || !Number.isInteger(anchor.pageNumber) || anchor.pageNumber < 1) return undefined;
	const out: StoredAnchor = { kind: anchor.kind, pageNumber: anchor.pageNumber };
	if (anchor.pageLabel) out.pageLabel = anchor.pageLabel;
	if (anchor.rect && anchor.rect.length === 4 && anchor.rect.every((n) => Number.isFinite(n))) {
		out.rect = [anchor.rect[0], anchor.rect[1], anchor.rect[2], anchor.rect[3]];
	}
	if (Number.isFinite(anchor.x)) out.x = anchor.x;
	if (Number.isFinite(anchor.endX)) out.endX = anchor.endX;
	if (Number.isFinite(anchor.y)) out.y = anchor.y;
	if (Number.isFinite(anchor.bottomY)) out.bottomY = anchor.bottomY;
	return out;
}

function round6(n: number): number {
	return Math.round(n * 1_000_000) / 1_000_000;
}

export function sanitizeCropRect(rect?: Partial<FigureCropRect> | null): FigureCropRect | undefined {
	if (!rect) return undefined;
	const rawX = Number(rect.x);
	const rawY = Number(rect.y);
	const rawW = Number(rect.w);
	const rawH = Number(rect.h);
	if (![rawX, rawY, rawW, rawH].every((n) => Number.isFinite(n))) return undefined;
	const x = Math.max(0, Math.min(1, rawX));
	const y = Math.max(0, Math.min(1, rawY));
	const w = Math.max(0, Math.min(1 - x, rawW));
	const h = Math.max(0, Math.min(1 - y, rawH));
	if (w <= 0 || h <= 0) return undefined;
	const out: FigureCropRect = { x: round6(x), y: round6(y), w: round6(w), h: round6(h) };
	const rot = Number(rect.rotation ?? 0);
	if (rot === 90 || rot === 180 || rot === 270) out.rotation = rot;
	return out;
}

export function suggestSubfigureLabel(parentFigure: string, existingFigures: readonly string[]): string {
	const base = String(parentFigure || '').replace(/\s+/g, ' ').trim();
	const used = new Set(existingFigures.map((label) => normalizeFigureKeyPart(label)).filter(Boolean));
	if (!base) {
		for (let i = 1; i <= 99; i++) {
			const candidate = `Subfigure ${i}`;
			if (!used.has(normalizeFigureKeyPart(candidate))) return candidate;
		}
		return 'Subfigure';
	}
	if (/\d$/.test(base)) {
		for (let code = 97; code <= 122; code++) {
			const candidate = `${base}${String.fromCharCode(code)}`;
			if (!used.has(normalizeFigureKeyPart(candidate))) return candidate;
		}
	}
	for (let i = 1; i <= 99; i++) {
		const candidate = `${base}-${i}`;
		if (!used.has(normalizeFigureKeyPart(candidate))) return candidate;
	}
	return `${base}-sub`;
}

export function buildSubfigureRecord(opts: {
	readonly id: string;
	readonly sourceKey: string;
	readonly imageFile: string;
	readonly width: number;
	readonly height: number;
	readonly cropRect: FigureCropRect;
	readonly input: CreateSubfigureInput;
	readonly existingFigures: readonly string[];
	readonly hasParent: boolean;
	readonly now?: number;
}): FigureBookmarkRecord {
	const { id, sourceKey, imageFile, width, height, cropRect, input, existingFigures, hasParent } = opts;
	const parent = input.parent;
	const figure = String(input.figure || '').trim() || suggestSubfigureLabel(parent.figure, existingFigures);
	const parentBookmarkId = parent.id && hasParent ? parent.id : undefined;
	const parentFigure = String(parent.figure || '').trim() || undefined;
	const anchor = sanitizeAnchor(parent.anchor);
	const now = opts.now ?? Date.now();
	return {
		id,
		sourceKey,
		item: parent.item,
		title: parent.title,
		attachment: parent.attachment,
		page: parent.page,
		pageLabel: parent.pageLabel,
		annotation: parent.annotation,
		figure,
		kind: parent.kind,
		caption: parent.caption,
		category: (input.category !== undefined ? input.category : parent.category).trim(),
		note: String(input.note || '').trim(),
		imageFile,
		width,
		height,
		...(anchor ? { anchor } : {}),
		...(parentBookmarkId ? { parentBookmarkId } : {}),
		...(parentFigure ? { parentFigure } : {}),
		cropRect,
		createdAt: now,
		updatedAt: now,
	};
}

export function resolveQuerySourceKey(
	query: FigureBookmarkQuery,
	lookupRef: (id: number) => string,
): string {
	if (query.annotationID) {
		const annRef = lookupRef(query.annotationID);
		if (annRef) return buildFigureSourceKey({ annotationRef: annRef });
	}
	if (query.attachmentID && query.page && query.figure) {
		const attRef = lookupRef(query.attachmentID);
		if (attRef) return buildFigureSourceKey({ attachmentRef: attRef, page: query.page, figure: query.figure });
	}
	return '';
}
