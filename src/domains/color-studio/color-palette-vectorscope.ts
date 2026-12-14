import { tLocale } from '../../kernel/locale.ts';
import { oklabToRgb } from './color-palette-algorithms.ts';
import { rgbToHex, createSwatchFromRgb, relativeLuminance, type PaletteColorSwatch } from './color-palette-extract.ts';
import { rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(doc: Document, tag: string, attrs: Record<string, string>, text?: string): SVGElement {
	const el = doc.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	if (text !== undefined) el.textContent = text;
	return el;
}

/**
 * Remove near-white / low-contrast background residual swatches (CR < 1.9 against white & low chroma),
 * keeping at least 2 swatches so the palette never becomes empty.
 */
export function purgeLowContrastBgSwatches(
	items: ReadonlyArray<{ swatch: PaletteColorSwatch; locked: boolean }>,
): Array<{ swatch: PaletteColorSwatch; locked: boolean }> {
	if (items.length <= 2) return items.map((x) => ({ ...x }));
	const kept = items.filter((item) => {
		if (item.locked) return true;
		const crWhite = 1.05 / (relativeLuminance(item.swatch.r, item.swatch.g, item.swatch.b) + 0.05);
		const lab = rgbToOklab(item.swatch.r, item.swatch.g, item.swatch.b);
		const chroma = Math.hypot(lab.a, lab.b);
		const isBgNoise = crWhite < 1.9 && chroma < 0.065;
		return !isBgNoise;
	});
	if (kept.length >= 2) return kept.map((x) => ({ ...x }));
	// Keep locked colors even when every sample looks like background.
	const extra = [...items].filter((x) => !kept.includes(x))
		.sort((a, b) => a.swatch.luminance - b.swatch.luminance).slice(0, 2 - kept.length);
	return items.filter((x) => kept.includes(x) || extra.includes(x)).map((x) => ({ ...x }));
}

/**
 * Generate an N-step perceptually uniform OKLab ramp between the first and last swatch.
 */
export function buildOklabInterpolatedRamp(
	swatches: readonly PaletteColorSwatch[],
	steps = 6,
): PaletteColorSwatch[] {
	const n = Math.max(3, Math.min(8, Math.round(steps)));
	if (!swatches.length) return [];
	const first = swatches[0];
	const last = swatches[swatches.length - 1] ?? first;
	const labA = rgbToOklab(first.r, first.g, first.b);
	const labB = swatches.length > 1 && first.hex !== last.hex
		? rgbToOklab(last.r, last.g, last.b)
		: { L: Math.min(0.86, labA.L + 0.42), a: labA.a * 0.35, b: labA.b * 0.35 };
	const ratio = Number((1 / n).toFixed(3));
	const out: PaletteColorSwatch[] = [];
	for (let i = 0; i < n; i++) {
		const t = i / (n - 1);
		const L = labA.L + (labB.L - labA.L) * t;
		const a = labA.a + (labB.a - labA.a) * t;
		const b = labA.b + (labB.b - labA.b) * t;
		const rgb = oklabToRgb(L, a, b);
		out.push(createSwatchFromRgb(rgb.r, rgb.g, rgb.b, ratio, 100));
	}
	return out;
}

/**
 * Render an interactive 2D OKLab Hue-Chroma Perceptual Vectorscope (polar a-b plane)
 * plus a vertical Lightness L distribution bar on the right.
 */
export function buildOklabVectorscopeSvg(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	activePos: number,
	vision: VisionSimulationMode,
	onSelectPos: (pos: number) => void,
): SVGElement {
	// Both planes use the same simulated RGB coordinates as the two proofs.
	const svg = svgNode(doc, 'svg', {
		class: 'zbf-a1-scope-svg', viewBox: '0 0 420 124', width: '100%', height: '124',
		role: 'group', 'aria-label': tLocale('OKLab 色度平面与明度分布', 'OKLab chroma plane and lightness', doc),
	});
	const add = (tag: string, attrs: Record<string, string>, text?: string) => svg.appendChild(svgNode(doc, tag, attrs, text));
	const label = (x: number, y: number, text: string, active = false) => add('text', {
		x: String(x), y: String(y), 'text-anchor': 'middle', 'font-size': '10.5', 'font-weight': active ? '700' : '400',
		fill: 'currentColor', 'fill-opacity': active ? '1' : '0.72', 'font-family': 'Consolas, monospace',
	}, text);
	const line = (x: number, y: number, u: number, v: number, opacity: number) => add('line', {
		x1: String(x), y1: String(y), x2: String(u), y2: String(v), stroke: 'currentColor', 'stroke-opacity': String(opacity),
	});
	const cx = 60, cy = 62, radius = 49;
	// A reference hue ring at fixed L/C, not the boundary of the sRGB gamut.
	for (let i = 0; i < 60; i++) {
		const angle = i * Math.PI / 30;
		const a = Math.cos(angle), b = Math.sin(angle);
		const rgb = oklabToRgb(.71, .14 * a, .14 * b);
		const end = angle + Math.PI / 30 + .005;
		add('path', { d: `M${cx + 53 * a} ${cy - 53 * b} A53 53 0 0 0 ${cx + 53 * Math.cos(end)} ${cy - 53 * Math.sin(end)}`,
			fill: 'none', stroke: rgbToHex(rgb.r, rgb.g, rgb.b), 'stroke-width': '5' });
	}
	for (const c of [.1, .2, .3]) {
		add('circle', { cx: String(cx), cy: String(cy), r: String(radius * c / .33), fill: 'none',
			stroke: 'currentColor', 'stroke-opacity': '.18', 'stroke-dasharray': '2 2' });
	}
	line(cx - radius, cy, cx + radius, cy, .18);
	line(cx, cy - radius, cx, cy + radius, .18);
	label(12, 15, '+b'); label(121, 55, '+a');
	for (const l of [0, 25, 50, 75, 100]) {
		const y = 15 + (100 - l) * .84;
		line(165, y, 412, y, l % 50 ? .05 : .11);
		if (!(l % 50)) label(146, y + 3, String(l));
	}
	const entries = swatches.map((s, i) => {
		const sample = simulateColorVision(s.r, s.g, s.b, vision);
		const { L, a, b } = rgbToOklab(sample.r, sample.g, sample.b);
		return { i, sample, L, a, b, x: cx + radius * a / .33, y: cy - radius * b / .33,
			lx: 165 + (i + .5) * 247 / swatches.length, ly: 15 + (1 - L) * 84 };
	});
	const active = entries[activePos];
	if (active) line(cx, cy, active.x, active.y, .55);
	for (let i = 1; i < entries.length; i++) {
		const prev = entries[i - 1], cur = entries[i];
		line(prev.lx, prev.ly, cur.lx, cur.ly, .25);
	}
	// Paint the selected point last. Coincident colors remain selectable in the L plot.
	for (const e of entries.sort((a, b) => Number(a === active) - Number(b === active))) {
		const selected = e === active;
		const id = String(e.i + 1).padStart(2, '0');
		const text = `${id}  ${e.sample.hex}   L ${e.L.toFixed(3)}   a ${e.a.toFixed(3)}   b ${e.b.toFixed(3)}   C ${Math.hypot(e.a, e.b).toFixed(3)}`;
		const marker = (x: number, y: number, ladder: boolean) => {
			const group = add('g', { transform: `translate(${x} ${y})`, 'data-pos': String(e.i),
				role: active ? 'button' : 'img', 'aria-label': text, 'aria-pressed': String(selected), tabindex: active && ladder ? '0' : '-1' });
			group.appendChild(svgNode(doc, 'title', {}, text));
			group.appendChild(svgNode(doc, 'circle', { r: '8', fill: 'transparent', stroke: 'currentColor', 'stroke-opacity': selected ? '.68' : '0', 'stroke-width': '1.2' }));
			group.appendChild(svgNode(doc, 'circle', { r: selected ? '5.8' : '5', fill: e.sample.hex, stroke: 'currentColor', 'stroke-opacity': '.25' }));
			if (!active) return;
			group.addEventListener('click', () => onSelectPos(e.i));
			group.addEventListener('keydown', (ev) => {
				if ('key' in ev && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onSelectPos(e.i); }
			});
		};
		marker(e.x, e.y, false);
		marker(e.lx, e.ly, true);
		label(e.lx, 118, id, selected);
	}
	return svg;
}
