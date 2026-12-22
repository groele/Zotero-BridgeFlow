import { createSwatchFromRgb, relativeLuminance, type PaletteColorSwatch } from '../../services/color-values.ts';
export { createSwatchFromRgb, rgbToHex, rgbToHsl, relativeLuminance, type PaletteColorSwatch } from '../../services/color-values.ts';
import {
	formatCssPalette,
	formatMatlabPalette,
	formatPythonPalette,
	formatRPalette,
	formatSvgPalette,
	oklabDistance,
} from './color-palette-science.ts';

export {
	formatCssPalette,
	formatMatlabPalette,
	formatPythonPalette,
	formatRPalette,
	formatSvgPalette,
};

export type ColorCodeFormat = 'hex' | 'rgb' | 'hsl';
export type PaletteSortMode = 'ratio' | 'darkness';
export type PaletteExtractAlgorithm = 'oklab' | 'chroma-weighted';

export interface ExtractPaletteOptions {
	readonly maxColors?: number;
	readonly algorithm?: PaletteExtractAlgorithm;
	readonly excludeLightBg?: boolean;
	readonly excludeNeutral?: boolean;
	readonly excludeEdgeMix?: boolean;
	readonly minWhiteContrast?: number;
	readonly mergeThreshold?: number;
	readonly minRatio?: number;
	readonly sortMode?: PaletteSortMode;
}

interface ColorCluster {
	rSum: number;
	gSum: number;
	bSum: number;
	count: number;
	r: number;
	g: number;
	b: number;
}

const MAX_SAMPLE_PIXELS = 48000;
const LIGHT_BG_THRESHOLD = 242;
const NEUTRAL_CHROMA_THRESHOLD = 18;
const MIN_CHROMATIC_FALLBACK_RATIO = 0.015;

export function isDarkSwatch(luminance: number): boolean {
	return luminance < 0.42;
}

export function formatColorCode(swatch: Pick<PaletteColorSwatch, 'hex' | 'rgb' | 'hsl'>, format: ColorCodeFormat): string {
	if (format === 'rgb') return swatch.rgb;
	if (format === 'hsl') return swatch.hsl;
	return swatch.hex;
}

export function formatPaletteList(swatches: readonly PaletteColorSwatch[], format: ColorCodeFormat): string {
	return swatches.map((s) => formatColorCode(s, format)).join(', ');
}

function makeSwatch(r: number, g: number, b: number, count: number, total: number): PaletteColorSwatch {
	return createSwatchFromRgb(r, g, b, total > 0 ? count / total : 0, count);
}

export function sortPaletteSwatches(
	swatches: readonly PaletteColorSwatch[],
	sortMode: PaletteSortMode = 'ratio',
): PaletteColorSwatch[] {
	return [...swatches].sort((a, b) => {
		if (sortMode === 'darkness') {
			if (Math.abs(a.luminance - b.luminance) > 0.002) return a.luminance - b.luminance;
			return b.ratio - a.ratio;
		}
		if (Math.abs(b.ratio - a.ratio) > 0.0005) return b.ratio - a.ratio;
		return a.luminance - b.luminance;
	});
}

function mergeClusters(buckets: ColorCluster[], threshold: number): ColorCluster[] {
	buckets.sort((a, b) => b.count - a.count);
	const merged: ColorCluster[] = [];
	for (const bucket of buckets.slice(0, 180)) {
		let matched: ColorCluster | null = null;
		let bestDist = threshold;
		for (const target of merged) {
			const dist = oklabDistance(bucket, target);
			if (dist <= bestDist) {
				bestDist = dist;
				matched = target;
			}
		}
		if (matched) {
			matched.rSum += bucket.rSum;
			matched.gSum += bucket.gSum;
			matched.bSum += bucket.bSum;
			matched.count += bucket.count;
			matched.r = matched.rSum / matched.count;
			matched.g = matched.gSum / matched.count;
			matched.b = matched.bSum / matched.count;
		} else {
			merged.push({ ...bucket });
		}
	}
	return merged;
}

function selectDiverseClusters(
	candidates: readonly ColorCluster[],
	maxColors: number,
	minDistinctDist: number,
): ColorCluster[] {
	if (candidates.length <= maxColors) return [...candidates];
	const chosen: ColorCluster[] = [candidates[0]];
	const deferred: ColorCluster[] = [];
	for (let i = 1; i < candidates.length && chosen.length < maxColors; i++) {
		const c = candidates[i];
		if (chosen.every((picked) => oklabDistance(c, picked) >= minDistinctDist)) {
			chosen.push(c);
		} else {
			deferred.push(c);
		}
	}
	for (const c of deferred) {
		if (chosen.length >= maxColors) break;
		chosen.push(c);
	}
	return chosen;
}

function collectBuckets(
	pixels: Uint8ClampedArray | readonly number[],
	width: number,
	height: number,
	totalPixels: number,
	stride: number,
	opts: {
		excludeLightBg: boolean;
		excludeNeutral: boolean;
		excludeEdgeMix: boolean;
		minWhiteContrast: number;
		chromaWeighted: boolean;
	},
): { buckets: ColorCluster[]; sampledCount: number; opaqueCount: number } {
	const map = new Map<number, ColorCluster>();
	let sampledCount = 0;
	let opaqueCount = 0;
	const canEdgeCheck = opts.excludeEdgeMix && width > 2 && height > 2;
	const use2D = width > 0 && height > 0 && width * height <= Math.floor(pixels.length / 4);
	const step2D = use2D ? Math.max(1, Math.floor(Math.sqrt(totalPixels / MAX_SAMPLE_PIXELS))) : stride;

	const sampleAt = (p: number, x: number, y: number) => {
		const idx = p * 4;
		if (pixels[idx + 3] < 128) return;
		opaqueCount++;
		const r = pixels[idx];
		const g = pixels[idx + 1];
		const b = pixels[idx + 2];
		if (opts.excludeLightBg && r >= LIGHT_BG_THRESHOLD && g >= LIGHT_BG_THRESHOLD && b >= LIGHT_BG_THRESHOLD) return;
		const chroma = Math.max(r, g, b) - Math.min(r, g, b);
		if (opts.excludeNeutral && chroma < NEUTRAL_CHROMA_THRESHOLD) return;
		if (canEdgeCheck && x + 1 < width && y + 1 < height) {
			const iR = idx + 4;
			const iD = idx + width * 4;
			const grad = Math.abs(r - pixels[iR]) + Math.abs(g - pixels[iR + 1]) + Math.abs(b - pixels[iR + 2])
				+ Math.abs(r - pixels[iD]) + Math.abs(g - pixels[iD + 1]) + Math.abs(b - pixels[iD + 2]);
			if (grad > 95) return;
		}
		if (opts.minWhiteContrast > 1) {
			const cr = 1.05 / (relativeLuminance(r, g, b) + 0.05);
			if (cr < opts.minWhiteContrast) return;
		}
		const weight = opts.chromaWeighted ? 1 + (chroma / 255) * 8 : 1;
		sampledCount += weight;
		const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
		let bucket = map.get(key);
		if (!bucket) {
			bucket = { rSum: r * weight, gSum: g * weight, bSum: b * weight, count: weight, r, g, b };
			map.set(key, bucket);
		} else {
			bucket.rSum += r * weight;
			bucket.gSum += g * weight;
			bucket.bSum += b * weight;
			bucket.count += weight;
		}
	};

	if (use2D) {
		for (let y = 0; y < height; y += step2D) {
			const rowOff = y * width;
			for (let x = 0; x < width; x += step2D) {
				sampleAt(rowOff + x, x, y);
			}
		}
	} else {
		for (let p = 0; p < totalPixels; p += stride) {
			const x = width > 0 ? p % width : 0;
			const y = width > 0 ? (p - x) / width : 0;
			sampleAt(p, x, y);
		}
	}

	const buckets: ColorCluster[] = [];
	for (const bucket of map.values()) {
		bucket.r = bucket.rSum / bucket.count;
		bucket.g = bucket.gSum / bucket.count;
		bucket.b = bucket.bSum / bucket.count;
		buckets.push(bucket);
	}
	return { buckets, sampledCount, opaqueCount };
}

export function extractPaletteFromPixels(
	pixels: Uint8ClampedArray | readonly number[],
	width: number,
	height: number,
	options: ExtractPaletteOptions = {},
): PaletteColorSwatch[] {
	const maxColors = Math.max(1, Math.min(16, options.maxColors ?? 8));
	const excludeLightBg = options.excludeLightBg ?? true;
	const excludeNeutral = options.excludeNeutral ?? false;
	const excludeEdgeMix = options.excludeEdgeMix ?? false;
	const minWhiteContrast = options.minWhiteContrast ?? 0;
	const chromaWeighted = options.algorithm === 'chroma-weighted';
	const mergeThreshold = options.mergeThreshold ?? 0.075;
	const minRatio = options.minRatio ?? 0.008;
	const sortMode = options.sortMode ?? 'ratio';

	const totalPixels = Math.min(Math.floor(pixels.length / 4), Math.max(0, width * height));
	if (totalPixels <= 0) return [];

	const stride = Math.max(1, Math.floor(totalPixels / MAX_SAMPLE_PIXELS));
	const baseOpts = { excludeLightBg, excludeNeutral, excludeEdgeMix, minWhiteContrast, chromaWeighted };
	let collected = collectBuckets(pixels, width, height, totalPixels, stride, baseOpts);
	if (excludeNeutral && collected.opaqueCount > 0 && collected.sampledCount / collected.opaqueCount < MIN_CHROMATIC_FALLBACK_RATIO) {
		collected = collectBuckets(pixels, width, height, totalPixels, stride, { ...baseOpts, excludeNeutral: false, excludeEdgeMix: false });
	}
	if (collected.opaqueCount > 0 && collected.sampledCount === 0) {
		collected = collectBuckets(pixels, width, height, totalPixels, stride, {
			...baseOpts, excludeLightBg: false, excludeNeutral: false, excludeEdgeMix: false, minWhiteContrast: 0,
		});
	}
	if (collected.sampledCount === 0) return [];

	const merged = mergeClusters(collected.buckets, mergeThreshold);
	merged.sort((a, b) => b.count - a.count);
	const significant = merged.filter((c) => c.count / collected.sampledCount >= minRatio);
	const pool = significant.length ? significant : merged;
	const chosen = selectDiverseClusters(pool, maxColors, Math.max(mergeThreshold * 1.2, 0.095));
	const chosenTotal = chosen.reduce((sum, c) => sum + c.count, 0);
	const swatches = chosen.map((c) => makeSwatch(c.r, c.g, c.b, c.count, chosenTotal));
	return sortPaletteSwatches(swatches, sortMode);
}

export function mergePaperPalettes(
	palettes: readonly (readonly PaletteColorSwatch[])[],
	options: { readonly maxColors?: number; readonly mergeThreshold?: number; readonly sortMode?: PaletteSortMode } = {},
): PaletteColorSwatch[] {
	const maxColors = Math.max(1, Math.min(16, options.maxColors ?? 8));
	const mergeThreshold = options.mergeThreshold ?? 0.075;
	const sortMode = options.sortMode ?? 'ratio';
	const clusters: ColorCluster[] = [];
	for (const list of palettes) {
		for (const swatch of list) {
			const weight = Math.max(1, Math.round(swatch.pixelCount || swatch.ratio * 1000));
			clusters.push({
				rSum: swatch.r * weight,
				gSum: swatch.g * weight,
				bSum: swatch.b * weight,
				count: weight,
				r: swatch.r,
				g: swatch.g,
				b: swatch.b,
			});
		}
	}
	if (!clusters.length) return [];
	const merged = mergeClusters(clusters, mergeThreshold);
	merged.sort((a, b) => b.count - a.count);
	const chosen = merged.slice(0, maxColors);
	const total = chosen.reduce((sum, c) => sum + c.count, 0);
	return sortPaletteSwatches(chosen.map((c) => makeSwatch(c.r, c.g, c.b, c.count, total)), sortMode);
}
