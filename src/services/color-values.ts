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

export function createSwatchFromRgb(r: number, g: number, b: number, ratio = 0, pixelCount = 1): PaletteColorSwatch {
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
		ratio,
		luminance: relativeLuminance(cr, cg, cb),
		pixelCount,
	};
}

export function sanitizeSwatch(raw: unknown): PaletteColorSwatch | null {
	if (!raw || typeof raw !== 'object') return null;
	const { hex, ratio, pixelCount } = raw as Record<string, unknown>;
	if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
	const value = parseInt(hex.slice(1), 16);
	return createSwatchFromRgb(value >> 16, value >> 8 & 255, value & 255,
		typeof ratio === 'number' && Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0,
		typeof pixelCount === 'number' && Number.isSafeInteger(pixelCount) ? Math.max(0, pixelCount) : 0);
}

export function readSwatches(value: unknown): PaletteColorSwatch[] | null {
	if (!Array.isArray(value) || !value.length || value.length > 64) return null;
	const result = value.map(sanitizeSwatch);
	return result.every((color): color is PaletteColorSwatch => color !== null) ? result : null;
}
