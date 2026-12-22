import type {
	FigurePaletteExtractInput,
	FigurePaletteExtractResult,
	FigurePaletteOpenInput,
	FigurePaletteSource,
} from '../../kernel/domain-ports.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore, SavedColorPalette } from '../../services/color-palette-store.ts';
import {
	createSwatchFromRgb,
	extractPaletteFromPixels,
	type PaletteColorSwatch,
	type PaletteExtractAlgorithm,
} from './color-palette-extract.ts';
import { condensePaperTitle, formatCondensedCardTitle, type PaletteListEntry } from './color-palette-rail.ts';
import { JOURNAL_PALETTE_PRESETS } from './color-palette-recommend.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MAX_SAMPLE_SIDE = 360;

export const PALETTE_LIBRARY_TAB_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="c" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#FB7185"/><stop offset="100%" stop-color="#E11D48"/></linearGradient><linearGradient id="k" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#38BDF8"/><stop offset="100%" stop-color="#2563EB"/></linearGradient><linearGradient id="m" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#34D399"/><stop offset="100%" stop-color="#0D9488"/></linearGradient></defs><rect x="3.2" y="4.2" width="7.4" height="16" rx="2.6" fill="url(#c)" transform="rotate(-14 7 18)"/><rect x="8.3" y="3.2" width="7.4" height="16.5" rx="2.6" fill="url(#k)" transform="rotate(7 11 18)"/><rect x="12.6" y="5.4" width="7.4" height="15.2" rx="2.6" fill="url(#m)" transform="rotate(28 14 18)"/><circle cx="8.6" cy="17.4" r="2.35" fill="#fff"/><circle cx="8.6" cy="17.4" r="1.05" fill="#3B82F6"/></svg>';

export interface PaletteLibrarySeed {
	readonly id: string;
	readonly sourceKey: string;
	readonly title: string;
	readonly paperTitle: string;
	readonly figureLabel: string;
	readonly pageNumber: number;
	readonly itemID: number;
	readonly attachmentID: number;
	readonly swatches: readonly PaletteColorSwatch[];
}

function cleanText(raw: unknown, max: number): string {
	return String(raw || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function positiveInt(raw: unknown): number {
	const n = Number(raw);
	return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function sanitizeSourceKey(source: FigurePaletteSource): string {
	const explicit = cleanText(source.sourceKey, 240);
	if (explicit) return explicit;
	const bm = cleanText(source.bookmarkId, 160);
	if (bm) return `gallery:${bm}`;
	const att = positiveInt(source.attachmentID);
	const page = positiveInt(source.pageNumber);
	const fig = cleanText(source.figureLabel, 80);
	if (att > 0 && fig) return `${att}:p${page}:${fig}`;
	return `gallery:${Date.now().toString(36)}`;
}

function sanitizeSwatches(raw: readonly PaletteColorSwatch[] | undefined): PaletteColorSwatch[] {
	if (!Array.isArray(raw) || !raw.length) return [];
	const out: PaletteColorSwatch[] = [];
	for (const sw of raw.slice(0, 8)) {
		if (!sw) continue;
		const r = Number(sw.r);
		const g = Number(sw.g);
		const b = Number(sw.b);
		if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) continue;
		const ratio = Number.isFinite(sw.ratio) && sw.ratio >= 0 ? sw.ratio : 0;
		const count = Number.isFinite(sw.pixelCount) && sw.pixelCount >= 0 ? sw.pixelCount : 0;
		out.push(createSwatchFromRgb(r, g, b, ratio, count));
	}
	return out;
}

export function buildPaletteLibrarySeed(
	input: FigurePaletteOpenInput,
	doc?: Document | null,
): PaletteLibrarySeed | null {
	const swatches = sanitizeSwatches(input.swatches);
	if (!swatches.length) return null;
	const src = input.source;
	const sourceKey = sanitizeSourceKey(src);
	const figureLabel = cleanText(src.figureLabel, 80);
	const paperTitle = cleanText(src.paperTitle, 220);
	const pageNumber = positiveInt(src.pageNumber);
	const itemID = positiveInt(src.itemID);
	const attachmentID = positiveInt(src.attachmentID);
	const explicitName = cleanText(src.name, 140);
	const figWithPage = figureLabel ? (pageNumber > 0 ? `${figureLabel} · P.${pageNumber}` : figureLabel) : '';
	const title = explicitName || figWithPage || condensePaperTitle(paperTitle, 28) || tLocale('图库提取配色', 'Figure Palette', doc);
	return {
		id: `seed:${sourceKey}`,
		sourceKey,
		title,
		paperTitle,
		figureLabel,
		pageNumber,
		itemID,
		attachmentID,
		swatches,
	};
}

export async function sampleImageSourcePixels(
	win: Window | null | undefined,
	input: FigurePaletteExtractInput,
	signal?: AbortSignal,
): Promise<{ pixels: Uint8ClampedArray | readonly number[]; width: number; height: number } | null> {
	if (signal?.aborted) return null;
	const directW = positiveInt(input.width);
	const directH = positiveInt(input.height);
	if (input.pixels && directW > 0 && directH > 0 && input.pixels.length >= directW * directH * 4) {
		return { pixels: input.pixels, width: directW, height: directH };
	}
	const url = String(input.imageDataUrl || input.imageUrl || '').trim();
	const doc = win?.document;
	if (!url || !doc) return null;
	const ImgCtor = (win as (Window & { Image?: new () => HTMLImageElement }) | null)?.Image
		?? (globalThis as { Image?: new () => HTMLImageElement }).Image;
	if (typeof ImgCtor !== 'function') return null;

	const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
		let settled = false;
		const finish = (img: HTMLImageElement | null) => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener?.('abort', onAbort);
			resolve(img);
		};
		const onAbort = () => finish(null);
		if (signal?.aborted) { finish(null); return; }
		signal?.addEventListener?.('abort', onAbort, { once: true });
		try {
			const img = new ImgCtor();
			img.onload = () => finish(img);
			img.onerror = () => finish(null);
			img.src = url;
			if (img.complete && (img.naturalWidth > 0 || img.width > 0)) finish(img);
		} catch {
			finish(null);
		}
	});
	if (!loaded || signal?.aborted) return null;
	const natW = positiveInt(loaded.naturalWidth || loaded.width);
	const natH = positiveInt(loaded.naturalHeight || loaded.height);
	if (!natW || !natH) return null;

	const ratio = Math.min(1, MAX_SAMPLE_SIDE / Math.max(natW, natH));
	const w = Math.max(1, Math.round(natW * ratio));
	const h = Math.max(1, Math.round(natH * ratio));
	try {
		const canvas = doc.createElementNS(HTML_NS, 'canvas') as HTMLCanvasElement;
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext?.('2d');
		if (!ctx || typeof ctx.drawImage !== 'function' || typeof ctx.getImageData !== 'function') return null;
		ctx.drawImage(loaded, 0, 0, w, h);
		const data = ctx.getImageData(0, 0, w, h);
		if (!data?.data || data.data.length < w * h * 4) return null;
		return { pixels: data.data, width: w, height: h };
	} catch {
		return null;
	}
}

export async function extractColorStudioPaletteFromImage(
	win: Window | null | undefined,
	input: FigurePaletteExtractInput,
	config: {
		readonly algorithm: PaletteExtractAlgorithm;
		readonly excludeEdgeMix: boolean;
		readonly store: ColorPaletteStore;
	},
	signal?: AbortSignal,
): Promise<FigurePaletteExtractResult> {
	const doc = win?.document ?? null;
	if (signal?.aborted) {
		return { ok: false, swatches: [], errorCode: 'unavailable', error: tLocale('已取消配色提取', 'Palette extraction cancelled', doc) };
	}
	const hasRawSource = Boolean(
		(input.pixels && input.width && input.height)
		|| String(input.imageDataUrl || input.imageUrl || '').trim(),
	);
	if (!hasRawSource) {
		return { ok: false, swatches: [], errorCode: 'no-image', error: tLocale('当前图表暂无可用图像，无法提取配色', 'No image available for palette extraction', doc) };
	}
	const sampled = await sampleImageSourcePixels(win, input, signal);
	if (signal?.aborted) {
		return { ok: false, swatches: [], errorCode: 'unavailable', error: tLocale('已取消配色提取', 'Palette extraction cancelled', doc) };
	}
	if (!sampled) {
		return { ok: false, swatches: [], errorCode: 'extract-failed', error: tLocale('无法读取当前图像像素数据', 'Could not sample colors from this image', doc) };
	}
	const swatches = extractPaletteFromPixels(sampled.pixels, sampled.width, sampled.height, {
		maxColors: Math.max(2, Math.min(8, input.maxColors ?? 6)),
		algorithm: config.algorithm,
		excludeLightBg: true,
		excludeNeutral: true,
		excludeEdgeMix: config.excludeEdgeMix,
		sortMode: 'ratio',
	});
	if (!swatches.length) {
		return { ok: false, swatches: [], errorCode: 'extract-failed', error: tLocale('未能从当前图像中提取有效配色', 'No valid palette colors found in this image', doc) };
	}
	try { await config.store.ensureLoaded(); } catch { /* ignore read-only store */ }
	const sourceKey = sanitizeSourceKey(input.source);
	const savedId = config.store.findBySourceKey(sourceKey)?.id;
	return { ok: true, swatches, savedId };
}

export async function saveFigurePaletteSeed(
	store: ColorPaletteStore,
	seed: PaletteLibrarySeed,
): Promise<SavedColorPalette | null> {
	try {
		await store.ensureLoaded();
		return await store.savePalette({
			sourceKey: seed.sourceKey,
			name: seed.title,
			paperTitle: seed.paperTitle,
			figureLabel: seed.figureLabel,
			pageNumber: seed.pageNumber,
			itemID: seed.itemID,
			attachmentID: seed.attachmentID,
			swatches: seed.swatches,
		});
	} catch {
		return null;
	}
}

export function buildPaletteRailEntries(
	doc: Document,
	viewTab: 'saved' | 'journals',
	query: string,
	allSaved: readonly SavedColorPalette[],
	incomingSeed: PaletteLibrarySeed | null,
): PaletteListEntry[] {
	const q = query.normalize('NFKC').toLowerCase().trim();
	if (viewTab === 'journals') {
		return JOURNAL_PALETTE_PRESETS
			.filter((p) => !q || `${p.name} ${p.descZh} ${p.descEn} ${p.swatches.map((s) => s.hex).join(' ')}`.toLowerCase().includes(q))
			.map((p) => ({ id: p.id, title: p.name, paperTitle: tLocale(p.descZh, p.descEn, doc), swatches: p.swatches }));
	}
	const seedEntry: PaletteListEntry | null = incomingSeed ? {
		id: incomingSeed.id,
		title: incomingSeed.title,
		paperTitle: incomingSeed.paperTitle,
		swatches: incomingSeed.swatches,
		source: {
			sourceKey: incomingSeed.sourceKey,
			figureLabel: incomingSeed.figureLabel,
			pageNumber: incomingSeed.pageNumber,
			itemID: incomingSeed.itemID,
			attachmentID: incomingSeed.attachmentID,
		},
	} : null;
	const matchSeed = seedEntry && (!q || `${seedEntry.title} ${seedEntry.paperTitle} ${seedEntry.swatches.map((s) => `${s.hex} ${s.rgb}`).join(' ')}`.toLowerCase().includes(q));
	return [
		...(matchSeed ? [seedEntry] : []),
		...allSaved
			.filter((p) => !q || `${p.name} ${p.paperTitle} ${p.figureLabel} ${p.swatches.map((s) => `${s.hex} ${s.rgb}`).join(' ')}`.toLowerCase().includes(q))
			.map((p) => ({ id: p.id, title: formatCondensedCardTitle(p), paperTitle: p.paperTitle, swatches: p.swatches, saved: p })),
	];
}
