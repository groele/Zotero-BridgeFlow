import type { PaletteColorSwatch } from './color-palette-extract.ts';

export type VisionSimulationMode = 'normal' | 'deuteranopia' | 'protanopia' | 'grayscale';

export interface OklabColor {
	readonly L: number;
	readonly a: number;
	readonly b: number;
}

export interface PaletteAccessibilityReport {
	readonly level: 'good' | 'caution';
	readonly minDeutanDist: number;
	readonly minGrayDist: number;
}

function srgbToLinear(c: number): number {
	const v = Math.max(0, Math.min(255, c)) / 255;
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
	const c = Math.max(0, Math.min(1, v));
	const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
	return Math.max(0, Math.min(255, Math.round(s * 255)));
}

export function rgbToOklab(r: number, g: number, b: number): OklabColor {
	const lr = srgbToLinear(r);
	const lg = srgbToLinear(g);
	const lb = srgbToLinear(b);
	const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
	const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
	const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
	return {
		L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
		a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
		b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
	};
}

export function oklabDistance(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
	const la = rgbToOklab(a.r, a.g, a.b);
	const lb = rgbToOklab(b.r, b.g, b.b);
	const dL = la.L - lb.L;
	const da = la.a - lb.a;
	const db = la.b - lb.b;
	return Math.sqrt(dL * dL + da * da + db * db);
}

export function simulateColorVision(
	r: number,
	g: number,
	b: number,
	mode: VisionSimulationMode,
): { r: number; g: number; b: number; hex: string } {
	const toHex = (cr: number, cg: number, cb: number) =>
		`#${cr.toString(16).padStart(2, '0')}${cg.toString(16).padStart(2, '0')}${cb.toString(16).padStart(2, '0')}`.toUpperCase();
	const cr = Math.max(0, Math.min(255, Math.round(r)));
	const cg = Math.max(0, Math.min(255, Math.round(g)));
	const cb = Math.max(0, Math.min(255, Math.round(b)));
	if (mode === 'normal') return { r: cr, g: cg, b: cb, hex: toHex(cr, cg, cb) };

	const lr = srgbToLinear(cr);
	const lg = srgbToLinear(cg);
	const lb = srgbToLinear(cb);
	if (mode === 'grayscale') {
		const y = linearToSrgb(0.2126 * lr + 0.7152 * lg + 0.0722 * lb);
		return { r: y, g: y, b: y, hex: toHex(y, y, y) };
	}
	// Viénot 1999 linear RGB simulation matrices for dichromacy
	let nr = lr;
	let ng = lg;
	let nb = lb;
	if (mode === 'deuteranopia') {
		nr = 0.367322 * lr + 0.860646 * lg - 0.227968 * lb;
		ng = 0.280085 * lr + 0.672501 * lg + 0.047413 * lb;
		nb = -0.011820 * lr + 0.042940 * lg + 0.968881 * lb;
	} else if (mode === 'protanopia') {
		nr = 0.152286 * lr + 1.052583 * lg - 0.204868 * lb;
		ng = 0.114503 * lr + 0.786281 * lg + 0.099216 * lb;
		nb = -0.003882 * lr - 0.048116 * lg + 1.051998 * lb;
	}
	const sr = linearToSrgb(nr);
	const sg = linearToSrgb(ng);
	const sb = linearToSrgb(nb);
	return { r: sr, g: sg, b: sb, hex: toHex(sr, sg, sb) };
}

export function assessPaletteAccessibility(swatches: readonly PaletteColorSwatch[]): PaletteAccessibilityReport {
	const top = swatches.slice(0, 6);
	if (top.length < 2) return { level: 'good', minDeutanDist: 1, minGrayDist: 1 };
	let minDeutanDist = 1;
	let minGrayDist = 1;
	const deutan = top.map((s) => simulateColorVision(s.r, s.g, s.b, 'deuteranopia'));
	const gray = top.map((s) => simulateColorVision(s.r, s.g, s.b, 'grayscale'));
	for (let i = 0; i < top.length; i++) {
		for (let j = i + 1; j < top.length; j++) {
			const dd = oklabDistance(deutan[i], deutan[j]);
			if (dd < minDeutanDist) minDeutanDist = dd;
			const gd = oklabDistance(gray[i], gray[j]);
			if (gd < minGrayDist) minGrayDist = gd;
		}
	}
	return {
		level: minDeutanDist >= 0.075 ? 'good' : 'caution',
		minDeutanDist,
		minGrayDist,
	};
}

export function formatPythonPalette(swatches: readonly PaletteColorSwatch[]): string {
	return `[${swatches.map((s) => `'${s.hex}'`).join(', ')}]`;
}

export function formatRPalette(swatches: readonly PaletteColorSwatch[]): string {
	return `c(${swatches.map((s) => `"${s.hex}"`).join(', ')})`;
}

export function formatMatlabPalette(swatches: readonly PaletteColorSwatch[]): string {
	const rows = swatches.map((s) => `${(s.r / 255).toFixed(3)} ${(s.g / 255).toFixed(3)} ${(s.b / 255).toFixed(3)}`);
	return `[${rows.join('; ')}]`;
}

export function formatCssPalette(swatches: readonly PaletteColorSwatch[]): string {
	return swatches.map((s, idx) => `--palette-${idx + 1}: ${s.hex};`).join('\n');
}

export function formatSvgPalette(swatches: readonly PaletteColorSwatch[]): string {
	const w = 64;
	const h = 48;
	const totalW = Math.max(w, swatches.length * w);
	const rects = swatches.map((s, i) => {
		const x = i * w;
		const textFill = s.luminance < 0.42 ? '#FFFFFF' : '#0F172A';
		return `<g><rect x="${x}" y="0" width="${w}" height="${h}" fill="${s.hex}"/><text x="${x + w / 2}" y="${h - 10}" fill="${textFill}" font-family="monospace" font-size="9" text-anchor="middle">${s.hex}</text></g>`;
	}).join('');
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${h}" viewBox="0 0 ${totalW} ${h}">${rects}</svg>`;
}

export function samplePixelAtNormalized(
	pixels: Uint8ClampedArray | readonly number[],
	width: number,
	height: number,
	normX: number,
	normY: number,
): { r: number; g: number; b: number } | null {
	if (!(width > 0 && height > 0) || pixels.length < width * height * 4) return null;
	const cx = Math.max(0, Math.min(width - 1, Math.round(normX * (width - 1))));
	const cy = Math.max(0, Math.min(height - 1, Math.round(normY * (height - 1))));
	let rSum = 0;
	let gSum = 0;
	let bSum = 0;
	let count = 0;
	for (let dy = -1; dy <= 1; dy++) {
		const y = cy + dy;
		if (y < 0 || y >= height) continue;
		for (let dx = -1; dx <= 1; dx++) {
			const x = cx + dx;
			if (x < 0 || x >= width) continue;
			const idx = (y * width + x) * 4;
			if (pixels[idx + 3] < 128) continue;
			const weight = dx === 0 && dy === 0 ? 4 : 1;
			rSum += pixels[idx] * weight;
			gSum += pixels[idx + 1] * weight;
			bSum += pixels[idx + 2] * weight;
			count += weight;
		}
	}
	if (!count) return null;
	return {
		r: Math.round(rSum / count),
		g: Math.round(gSum / count),
		b: Math.round(bSum / count),
	};
}
