export type ColorCodeFormat = 'hex' | 'rgb' | 'hsl';
export type PaletteSortMode = 'ratio' | 'darkness';

export interface PaletteColorSwatch {
	readonly r: number;
	readonly g: number;
	readonly b: number;
	readonly hex: string;
	readonly rgb: string;
	readonly hsl: string;
	readonly ratio: number;
	readonly luminance: number;
	readonly pixelCount: number;
}

export interface ExtractPaletteOptions {
	readonly maxColors?: number;
	readonly excludeLightBg?: boolean;
	readonly excludeNeutral?: boolean;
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

const MAX_SAMPLE_PIXELS = 36000;
const LIGHT_BG_THRESHOLD = 242;
const NEUTRAL_CHROMA_THRESHOLD = 18;
const MIN_CHROMATIC_FALLBACK_RATIO = 0.015;

export function rgbToHex(r: number, g: number, b: number): string {
	const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
	return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
	const rn = Math.max(0, Math.min(255, r)) / 255;
	const gn = Math.max(0, Math.min(255, g)) / 255;
	const bn = Math.max(0, Math.min(255, b)) / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
	else if (max === gn) h = (bn - rn) / d + 2;
	else h = (rn - gn) / d + 4;
	return { h: Math.round((h / 6) * 360) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function relativeLuminance(r: number, g: number, b: number): number {
	const lin = (v: number) => {
		const c = Math.max(0, Math.min(255, v)) / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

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

export function formatPythonPalette(swatches: readonly PaletteColorSwatch[]): string {
	return `[${swatches.map((s) => `'${s.hex}'`).join(', ')}]`;
}

export function formatCssPalette(swatches: readonly PaletteColorSwatch[]): string {
	return swatches.map((s, idx) => `--palette-${idx + 1}: ${s.hex};`).join('\n');
}

function perceptualDistance(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
	const rMean = (a.r + b.r) / 2;
	const dr = a.r - b.r;
	const dg = a.g - b.g;
	const db = a.b - b.b;
	return Math.sqrt((((512 + rMean) * dr * dr) / 256) + 4 * dg * dg + (((767 - rMean) * db * db) / 256));
}

function makeSwatch(r: number, g: number, b: number, count: number, total: number): PaletteColorSwatch {
	const cr = Math.max(0, Math.min(255, Math.round(r)));
	const cg = Math.max(0, Math.min(255, Math.round(g)));
	const cb = Math.max(0, Math.min(255, Math.round(b)));
	const { h, s, l } = rgbToHsl(cr, cg, cb);
	return {
		r: cr,
		g: cg,
		b: cb,
		hex: rgbToHex(cr, cg, cb),
		rgb: `rgb(${cr}, ${cg}, ${cb})`,
		hsl: `hsl(${h}, ${s}%, ${l}%)`,
		ratio: total > 0 ? count / total : 0,
		luminance: relativeLuminance(cr, cg, cb),
		pixelCount: count,
	};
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
	for (const bucket of buckets.slice(0, 72)) {
		let matched: ColorCluster | null = null;
		let bestDist = threshold;
		for (const target of merged) {
			const dist = perceptualDistance(bucket, target);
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

function collectBuckets(
	pixels: Uint8ClampedArray | readonly number[],
	totalPixels: number,
	stride: number,
	excludeLightBg: boolean,
	excludeNeutral: boolean,
): { buckets: ColorCluster[]; sampledCount: number; opaqueCount: number } {
	const map = new Map<number, ColorCluster>();
	let sampledCount = 0;
	let opaqueCount = 0;

	for (let p = 0; p < totalPixels; p += stride) {
		const idx = p * 4;
		if (pixels[idx + 3] < 128) continue;
		opaqueCount++;
		const r = pixels[idx];
		const g = pixels[idx + 1];
		const b = pixels[idx + 2];
		if (excludeLightBg && r >= LIGHT_BG_THRESHOLD && g >= LIGHT_BG_THRESHOLD && b >= LIGHT_BG_THRESHOLD) {
			continue;
		}
		if (excludeNeutral) {
			const chroma = Math.max(r, g, b) - Math.min(r, g, b);
			if (chroma < NEUTRAL_CHROMA_THRESHOLD) continue;
		}
		sampledCount++;
		const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
		let bucket = map.get(key);
		if (!bucket) {
			bucket = { rSum: r, gSum: g, bSum: b, count: 1, r, g, b };
			map.set(key, bucket);
		} else {
			bucket.rSum += r;
			bucket.gSum += g;
			bucket.bSum += b;
			bucket.count++;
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
	const mergeThreshold = options.mergeThreshold ?? 34;
	const minRatio = options.minRatio ?? 0.008;
	const sortMode = options.sortMode ?? 'ratio';

	const totalPixels = Math.min(Math.floor(pixels.length / 4), Math.max(0, width * height));
	if (totalPixels <= 0) return [];

	const stride = Math.max(1, Math.floor(totalPixels / MAX_SAMPLE_PIXELS));
	let collected = collectBuckets(pixels, totalPixels, stride, excludeLightBg, excludeNeutral);
	// Smart fallback for monochrome/grayscale figures (e.g., TEM/SEM micrographs)
	if (excludeNeutral && collected.opaqueCount > 0 && collected.sampledCount / collected.opaqueCount < MIN_CHROMATIC_FALLBACK_RATIO) {
		collected = collectBuckets(pixels, totalPixels, stride, excludeLightBg, false);
	}
	if (collected.sampledCount === 0) return [];

	const merged = mergeClusters(collected.buckets, mergeThreshold);
	merged.sort((a, b) => b.count - a.count);
	const significant = merged.filter((c) => c.count / collected.sampledCount >= minRatio);
	const chosen = (significant.length ? significant : merged).slice(0, maxColors);
	const chosenTotal = chosen.reduce((sum, c) => sum + c.count, 0);
	const swatches = chosen.map((c) => makeSwatch(c.r, c.g, c.b, c.count, chosenTotal));
	return sortPaletteSwatches(swatches, sortMode);
}

export function mergePaperPalettes(
	palettes: readonly (readonly PaletteColorSwatch[])[],
	options: { readonly maxColors?: number; readonly mergeThreshold?: number; readonly sortMode?: PaletteSortMode } = {},
): PaletteColorSwatch[] {
	const maxColors = Math.max(1, Math.min(16, options.maxColors ?? 8));
	const mergeThreshold = options.mergeThreshold ?? 34;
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
