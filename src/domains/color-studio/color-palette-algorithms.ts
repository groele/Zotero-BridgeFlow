import { createSwatchFromRgb, relativeLuminance, type PaletteColorSwatch } from './color-palette-extract.ts';
import { oklabDistance, rgbToOklab, simulateColorVision } from './color-palette-science.ts';

export type ColorRefineAlgorithm =
	| 'raw'
	| 'oklab-uniform'
	| 'cvd-safe'
	| 'print-gray'
	| 'journal-vivid'
	| 'low-fatigue'
	| 'sequential-ramp';

export interface RefineAlgorithmSpec {
	readonly id: ColorRefineAlgorithm;
	readonly nameZh: string;
	readonly nameEn: string;
	readonly descZh: string;
	readonly descEn: string;
}

export const COLOR_REFINE_ALGORITHMS: readonly RefineAlgorithmSpec[] = [
	{ id: 'raw', nameZh: '原始提取', nameEn: 'Original', descZh: '保持原始提取或手动编辑色值', descEn: 'Keep original or manually edited colors' },
	{ id: 'oklab-uniform', nameZh: 'OKLab 感知均衡', nameEn: 'OKLab Uniform', descZh: '统一多曲线明度与色度权重，消除视觉偏重', descEn: 'Balance perceptual lightness & chroma across curves' },
	{ id: 'cvd-safe', nameZh: '色盲安全最大化', nameEn: 'Max CVD Safe', descZh: '在色盲仿真空间迭代拉开最小色差', descEn: 'Maximize pairwise separation under CVD simulation' },
	{ id: 'print-gray', nameZh: '黑白印刷梯级', nameEn: 'Grayscale Print', descZh: '按感知明度等距分布，黑白打印仍清晰可辨', descEn: 'Space perceptual lightness evenly for B&W print' },
	{ id: 'journal-vivid', nameZh: '顶刊高对比印刷', nameEn: 'Journal High-Contrast', descZh: '提升色度并强制白底对比度 ≥ 3.2:1', descEn: 'Boost chroma & enforce >= 3.2:1 white contrast' },
	{ id: 'low-fatigue', nameZh: '柔和低疲劳', nameEn: 'Editorial Muted', descZh: '收敛刺眼荧光色，贴合 Nature / Tol 柔和出版风', descEn: 'Soften harsh saturation for multi-panel readability' },
	{ id: 'sequential-ramp', nameZh: '连续色阶平滑', nameEn: 'Sequential Ramp', descZh: '按 OKLab 明暗连续插值，适配热力图与等高线', descEn: 'Smooth perceptual ramp for heatmaps & contours' },
];

function linearToSrgb(v: number): number {
	const c = Math.max(0, Math.min(1, v));
	const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
	return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function linearRgb(L: number, a: number, b: number) {
	const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
	const l = l_ * l_ * l_;
	const m = m_ * m_ * m_;
	const s = s_ * s_ * s_;
	const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
	const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
	const lb = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
	return [lr, lg, lb] as const;
}

export function oklabToRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
	const [r, g, blue] = linearRgb(L, a, b);
	return { r: linearToSrgb(r), g: linearToSrgb(g), b: linearToSrgb(blue) };
}

function fitOklabToSrgb(lightness: number, a: number, b: number): { r: number; g: number; b: number } {
	if (!Number.isFinite(lightness) || !Number.isFinite(a) || !Number.isFinite(b)) return { r: 0, g: 0, b: 0 };
	const L = Math.min(1, Math.max(0, lightness));
	const fits = (k: number) => linearRgb(L, a * k, b * k).every((v) => v >= -1e-7 && v <= 1.0000001);
	if (fits(1)) return oklabToRgb(L, a, b);
	let low = 0, high = 1;
	for (let i = 0; i < 16; i++) {
		const mid = (low + high) / 2;
		if (fits(mid)) low = mid;
		else high = mid;
	}
	return oklabToRgb(L, a * low, b * low);
}

// For direct OKLCH edits, reduce chroma along the requested hue before sRGB quantization.
export function fitOklchToSrgb(lightness: number, chroma: number, hue: number) {
	const rad = hue * Math.PI / 180;
	return fitOklabToSrgb(lightness, Math.cos(rad) * chroma, Math.sin(rad) * chroma);
}

function oklabToSwatch(L: number, a: number, b: number, base: PaletteColorSwatch): PaletteColorSwatch {
	const rgb = fitOklabToSrgb(Math.max(0.18, Math.min(0.92, L)), a, b);
	return createSwatchFromRgb(rgb.r, rgb.g, rgb.b, base.ratio, base.pixelCount);
}

export function rotateAndTuneSwatch(
	swatch: PaletteColorSwatch,
	lShift: number,
	sShift: number,
	hShiftDeg: number,
): PaletteColorSwatch {
	if (lShift === 0 && sShift === 0 && hShiftDeg === 0) return swatch;
	const lab = rgbToOklab(swatch.r, swatch.g, swatch.b);
	const rad = (hShiftDeg * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const scaleC = Math.max(0.15, 1 + sShift / 100);
	const a = (lab.a * cos - lab.b * sin) * scaleC;
	const b = (lab.a * sin + lab.b * cos) * scaleC;
	const L = Math.max(0.18, Math.min(0.92, lab.L + lShift * 0.0075));
	return oklabToSwatch(L, a, b, swatch);
}

function enforceWhiteContrast(swatch: PaletteColorSwatch, minRatio = 3.2): PaletteColorSwatch {
	const cr = (s: PaletteColorSwatch) => 1.05 / (relativeLuminance(s.r, s.g, s.b) + 0.05);
	if (cr(swatch) >= minRatio) return swatch;
	const lab = rgbToOklab(swatch.r, swatch.g, swatch.b);
	let L = lab.L;
	for (let step = 0; step < 12; step++) {
		L = Math.max(0.22, L - 0.045);
		const cand = oklabToSwatch(L, lab.a, lab.b, swatch);
		if (cr(cand) >= minRatio) return cand;
	}
	return oklabToSwatch(L, lab.a, lab.b, swatch);
}

function optimizeCvdSafe(items: ReadonlyArray<{ swatch: PaletteColorSwatch; locked: boolean }>): PaletteColorSwatch[] {
	const out = items.map((x) => x.swatch);
	const candAngles = [0, 28, -28, 56, -56, 92, -92, 130, -130, 170];
	const candL = [-0.14, -0.06, 0, 0.08, 0.15];
	for (let i = 0; i < out.length; i++) {
		if (items[i].locked) continue;
		const baseLab = rgbToOklab(out[i].r, out[i].g, out[i].b);
		const baseC = Math.max(0.08, Math.hypot(baseLab.a, baseLab.b));
		const baseH = Math.atan2(baseLab.b, baseLab.a);
		let best = out[i];
		let bestScore = -1;
		for (const dDeg of candAngles) {
			const h = baseH + (dDeg * Math.PI) / 180;
			for (const dL of candL) {
				const L = Math.max(0.32, Math.min(0.76, baseLab.L + dL));
				const cand = enforceWhiteContrast(oklabToSwatch(L, Math.cos(h) * baseC, Math.sin(h) * baseC, out[i]), 2.6);
				const simD = simulateColorVision(cand.r, cand.g, cand.b, 'deuteranopia');
				const simP = simulateColorVision(cand.r, cand.g, cand.b, 'protanopia');
				let minDist = 1;
				for (let j = 0; j < out.length; j++) {
					if (j === i) continue;
					const od = simulateColorVision(out[j].r, out[j].g, out[j].b, 'deuteranopia');
					const op = simulateColorVision(out[j].r, out[j].g, out[j].b, 'protanopia');
					minDist = Math.min(minDist, oklabDistance(simD, od), oklabDistance(simP, op));
				}
				const driftPenalty = Math.abs(dDeg) * 0.00025 + Math.abs(dL) * 0.05;
				const score = minDist - driftPenalty;
				if (score > bestScore) {
					bestScore = score;
					best = cand;
				}
			}
		}
		out[i] = best;
	}
	return out;
}

export function applyRefinementAlgorithm(
	items: ReadonlyArray<{ swatch: PaletteColorSwatch; locked: boolean }>,
	algorithm: ColorRefineAlgorithm,
): PaletteColorSwatch[] {
	if (!items.length || algorithm === 'raw') return items.map((x) => x.swatch);

	if (algorithm === 'cvd-safe') return optimizeCvdSafe(items);

	if (algorithm === 'oklab-uniform') {
		return items.map((item) => {
			if (item.locked) return item.swatch;
			const lab = rgbToOklab(item.swatch.r, item.swatch.g, item.swatch.b);
			const C = Math.hypot(lab.a, lab.b);
			const targetC = Math.max(0.09, Math.min(0.16, C < 0.02 ? 0.09 : C * 1.08));
			const scale = C > 0.001 ? targetC / C : 0;
			const targetL = 0.56 + (lab.L - 0.56) * 0.42;
			return oklabToSwatch(targetL, lab.a * scale, lab.b * scale, item.swatch);
		});
	}

	if (algorithm === 'print-gray') {
		const lockedLs = items.filter((x) => x.locked).map((x) => rgbToOklab(x.swatch.r, x.swatch.g, x.swatch.b).L);
		const unlockedIdx = items.map((x, idx) => ({ idx, locked: x.locked, lum: x.swatch.luminance })).filter((x) => !x.locked);
		unlockedIdx.sort((a, b) => a.lum - b.lum);
		const out = items.map((x) => x.swatch);
		const n = unlockedIdx.length;
		// Generate candidate slots across [0.24 .. 0.86] and pick the n slots farthest from locked lightness values
		const totalSlots = n + lockedLs.length;
		const allSlots = Array.from({ length: Math.max(1, totalSlots) }, (_, k) =>
			totalSlots <= 1 ? 0.54 : 0.24 + (k / (totalSlots - 1)) * 0.62,
		);
		const usedSlots = new Set<number>();
		for (const lL of lockedLs) {
			let nearest = -1;
			let bestD = Infinity;
			allSlots.forEach((s, idx) => {
				if (usedSlots.has(idx)) return;
				const d = Math.abs(s - lL);
				if (d < bestD) { bestD = d; nearest = idx; }
			});
			if (nearest >= 0) usedSlots.add(nearest);
		}
		const freeSlots = allSlots.filter((_, idx) => !usedSlots.has(idx));
		unlockedIdx.forEach((entry, rank) => {
			const base = items[entry.idx].swatch;
			const lab = rgbToOklab(base.r, base.g, base.b);
			const targetL = freeSlots[rank] ?? (0.28 + (rank / Math.max(1, n - 1)) * 0.54);
			out[entry.idx] = oklabToSwatch(targetL, lab.a * 0.9, lab.b * 0.9, base);
		});
		return out;
	}

	if (algorithm === 'journal-vivid') {
		return items.map((item) => {
			if (item.locked) return item.swatch;
			const lab = rgbToOklab(item.swatch.r, item.swatch.g, item.swatch.b);
			const C = Math.hypot(lab.a, lab.b);
			const boost = C > 0.001 ? Math.min(0.20, Math.max(0.11, C * 1.24)) / C : 1;
			const boosted = oklabToSwatch(Math.min(0.68, Math.max(0.36, lab.L)), lab.a * boost, lab.b * boost, item.swatch);
			return enforceWhiteContrast(boosted, 3.2);
		});
	}

	if (algorithm === 'low-fatigue') {
		return items.map((item) => {
			if (item.locked) return item.swatch;
			const lab = rgbToOklab(item.swatch.r, item.swatch.g, item.swatch.b);
			const C = Math.hypot(lab.a, lab.b);
			const targetC = Math.min(0.115, C * 0.78);
			const scale = C > 0.001 ? targetC / C : 0;
			const targetL = Math.max(0.40, Math.min(0.74, lab.L * 0.85 + 0.09));
			return oklabToSwatch(targetL, lab.a * scale, lab.b * scale, item.swatch);
		});
	}

	// sequential-ramp: interpolate unlocked colors from deepest anchor to brightest anchor in OKLab
	const out = items.map((x) => x.swatch);
	const unlocked = items.map((x, idx) => ({ idx, lab: rgbToOklab(x.swatch.r, x.swatch.g, x.swatch.b) })).filter((_, i) => !items[i].locked);
	if (unlocked.length < 2) return out;
	unlocked.sort((a, b) => a.lab.L - b.lab.L);
	const start = unlocked[0].lab;
	const end = unlocked[unlocked.length - 1].lab;
	const L0 = Math.min(0.34, start.L);
	const L1 = Math.max(0.80, end.L);
	unlocked.forEach((entry, rank) => {
		const t = rank / (unlocked.length - 1);
		const L = L0 + (L1 - L0) * t;
		const a = start.a + (end.a - start.a) * t;
		const b = start.b + (end.b - start.b) * t;
		out[entry.idx] = oklabToSwatch(L, a, b, items[entry.idx].swatch);
	});
	return out;
}
