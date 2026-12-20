import {
	applyRefinementAlgorithm,
	rotateAndTuneSwatch,
	type ColorRefineAlgorithm,
} from './color-palette-algorithms.ts';
import type { PaletteColorSwatch, PaletteSortMode } from './color-palette-extract.ts';
import { simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type ProofChart = 'line' | 'scatter';
export type CodeSnippetLang = 'py' | 'sns' | 'r' | 'mat' | 'tex' | 'css' | 'origin';

export interface EditablePaletteSwatch {
	swatch: PaletteColorSwatch;
	locked: boolean;
}

export function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
	const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
	if (!m) return null;
	const n = parseInt(m[1], 16);
	return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function applyGlobalTune(swatch: PaletteColorSwatch, lShift: number, sShift: number, hShift = 0): PaletteColorSwatch {
	return rotateAndTuneSwatch(swatch, lShift, sShift, hShift);
}

export function getEffectiveOrdered(
	working: readonly EditablePaletteSwatch[],
	lShift: number,
	sShift: number,
	sortMode: PaletteSortMode,
	hShift = 0,
	algorithm: ColorRefineAlgorithm = 'raw',
): Array<{ index: number; locked: boolean; effective: PaletteColorSwatch }> {
	const refined = applyRefinementAlgorithm(working, algorithm);
	const list = working.map((item, index) => {
		const base = refined[index] ?? item.swatch;
		return {
			index,
			locked: item.locked,
			effective: item.locked ? item.swatch : applyGlobalTune(base, lShift, sShift, hShift),
		};
	});
	if (sortMode === 'darkness') list.sort((a, b) => a.effective.luminance - b.effective.luminance);
	return list;
}

function svgEl(doc: Document, tag: string, attrs: Record<string, string>, text?: string): SVGElement {
	const el = doc.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	if (text !== undefined) el.textContent = text;
	return el;
}

export function buildScientificCodeSnippet(swatches: readonly PaletteColorSwatch[], lang: CodeSnippetLang): string {
	const hexes = swatches.map((s) => s.hex);
	if (lang === 'py') return `plt.rcParams['axes.prop_cycle'] = plt.cycler(color=[${hexes.map((h) => `'${h}'`).join(', ')}])`;
	if (lang === 'sns') return `sns.set_palette([${hexes.map((h) => `'${h}'`).join(', ')}])`;
	if (lang === 'r') return `scale_color_manual(values = c(${hexes.map((h) => `"${h}"`).join(', ')}))`;
	if (lang === 'mat') {
		const rows = swatches.map((s) => `${(s.r / 255).toFixed(3)} ${(s.g / 255).toFixed(3)} ${(s.b / 255).toFixed(3)}`);
		return `colororder([${rows.join('; ')}]);`;
	}
	if (lang === 'css') {
		return `:root {\n${hexes.map((h, i) => `  --sci-color-${i + 1}: ${h};`).join('\n')}\n}`;
	}
	if (lang === 'origin') {
		return [`GIMP Palette`, `Name: BridgeFlow Scientific`, `#`, ...swatches.map((s, i) => `${String(s.r).padStart(3)} ${String(s.g).padStart(3)} ${String(s.b).padStart(3)}\tC${i + 1}_${s.hex.slice(1)}`)].join('\n');
	}
	return hexes.map((h, i) => `\\definecolor{c${i + 1}}{HTML}{${h.slice(1)}}`).join(' ');
}

export function buildScientificChartSvg(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	vision: VisionSimulationMode,
	chartType: ProofChart,
	tallOrSize: boolean | { readonly width: number; readonly height: number } = false,
): SVGElement {
	const vbW = typeof tallOrSize === 'object' ? Math.max(240, Math.round(tallOrSize.width)) : 540;
	const vbH = typeof tallOrSize === 'object' ? Math.max(120, Math.round(tallOrSize.height)) : (tallOrSize ? 330 : 204);
	const svg = svgEl(doc, 'svg', {
		class: 'zbf-a1-chart-svg',
		viewBox: `0 0 ${vbW} ${vbH}`,
		preserveAspectRatio: 'xMidYMid meet',
	});
	const colors = swatches.slice(0, chartType === 'line' ? 6 : 8).map((s, i) =>
		`var(--zbf-series-${i}, ${simulateColorVision(s.r, s.g, s.b, vision).hex})`);
	if (!colors.length) return svg;

	const width = vbW - 50, height = vbH - 47;
	const left = 34, top = 12, bottom = top + height;
	const font = vbW >= 340 ? 12 : 11;
	const n = colors.length;
	const fmt = (x: number) => x.toFixed(2);
	const text = (x: number, y: number, value: string, align = 'middle') => {
		svg.appendChild(svgEl(doc, 'text', {
			x: fmt(x), y: fmt(y), 'text-anchor': align, fill: 'currentColor', 'fill-opacity': '.78',
			'font-size': String(font), 'font-family': 'system-ui, sans-serif',
		}, value));
	};
	const line = (x: number, y: number, end: number, opacity: string) => {
		svg.appendChild(svgEl(doc, 'path', {
			d: `M${fmt(x)} ${fmt(y)}H${fmt(end)}`, stroke: 'currentColor', 'stroke-opacity': opacity, fill: 'none',
		}));
	};
	const series = (index: number) => {
		const g = svgEl(doc, 'g', { 'data-series': String(index) });
		svg.appendChild(g);
		return g;
	};
	line(left, bottom, left + width, '.32');
	if (chartType === 'line') {
		// Vertically offset synthetic spectra. The left labels correspond to swatch IDs.
		for (let j = 0; j <= 4; j++) {
			const x = left + j * width / 4;
			text(x, bottom + 20, String(100 + 100 * j));
			svg.appendChild(svgEl(doc, 'path', { d: `M${x} ${bottom}v4`, stroke: 'currentColor', opacity: '.32' }));
		}
		const dy = height / n;
		colors.forEach((color, i) => {
			const y = top + (i + .87) * dy;
			const group = series(i);
			text(left - 9, y + 3, String(i + 1).padStart(2, '0'), 'end');
			const f = i / Math.max(1, n - 1);
			const peaks = [
				[.14 + .025 * f, .023, .19 + .22 * f],
				[.28 + .08 * f, .026, .92 - .46 * f],
				[.385 + .06 * f, .013, .22 + .08 * f],
				[.59 - .025 * f, .032, .27 + .56 * f],
				[.72 + .06 * f, .019, .52 - .27 * f],
				[.88 - .022 * f, .016, .13 + .18 * f],
			];
			const trace: string[] = [];
			for (let k = 0; k <= 240; k++) {
				const t = k / 240;
				const v = peaks.reduce((sum, [center, sigma, amplitude]) =>
					sum + amplitude * Math.exp(-.5 * ((t - center) / sigma) ** 2), 0);
				trace.push(`${k ? 'L' : 'M'}${fmt(left + t * width)} ${fmt(y - .85 * dy * v)}`);
			}
			const d = trace.join(' ');
			group.appendChild(svgEl(doc, 'path', { d: d + ` V${y} H${left} Z`, fill: color, opacity: '.16' }));
			group.appendChild(svgEl(doc, 'path', {
				d, fill: 'none', stroke: color, 'stroke-width': dy < 22 ? '1.6' : '2.2', 'stroke-linejoin': 'round',
			}));
		});
	} else {
		// Fixed synthetic layout keeps A/B edits and vision simulations directly comparable.
		for (let tick = -4; tick <= 4; tick += 2) {
			const x = left + (tick + 4) * width / 8;
			const y = bottom - (tick + 4) * height / 8;
			text(x, bottom + 20, String(tick));
			text(left - 9, y + 4, String(tick), 'end');
			if (tick !== -4) line(left, y, left + width, tick ? '.055' : '.125');
			svg.appendChild(svgEl(doc, 'path', { d: `M${x} ${top}V${bottom}`, stroke: 'currentColor',
				'stroke-opacity': tick === -4 ? '.32' : tick ? '.055' : '.125' }));
		}
		const centers = clusterCenters(n);
		const size = Math.min(width, height);
		const scale = Math.min(1.55, Math.sqrt(8 / n));
		colors.forEach((color, i) => {
			const group = series(i);
			const [u, v, angle] = centers[i];
			const x = left + width * u, y = top + height * v;
			const rx = size * .136 * scale, ry = size * .082 * scale;
			group.setAttribute('transform', `translate(${fmt(x)} ${fmt(y)}) rotate(${angle})`);
			group.appendChild(svgEl(doc, 'ellipse', {
				cx: '0', cy: '0', rx: fmt(rx), ry: fmt(ry), fill: color, 'fill-opacity': '.085',
				stroke: color, 'stroke-opacity': '.46', 'stroke-width': '1',
			}));
			// Seeded sampling avoids re-randomizing the point clouds during a redraw.
			let seed = (i + 1) * 1543;
			const random = () => {
				seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
				return (seed + .5) / 4294967296;
			};
			const radius = Math.min(3.5, Math.max(1.9, size * .009 * scale));
			for (let j = 0; j < 38; j++) {
				const theta = random() * Math.PI * 2;
				const r = Math.sqrt(-2 * Math.log(.025 + .975 * random())) * .46;
				group.appendChild(svgEl(doc, 'circle', {
					cx: fmt(rx * r * Math.cos(theta)), cy: fmt(ry * r * Math.sin(theta)), r: fmt(radius),
					fill: color, 'fill-opacity': '.88', stroke: 'var(--zbf-plot-paper, #fff)', 'stroke-width': '.55',
				}));
			}
		});
	}
	return svg;
}

type Cluster = readonly [number, number, number];

function clusterCenters(count: number): readonly Cluster[] {
	if (count === 1) return [[.5, .5, -24]];
	if (count === 2) return [[.31, .63, -30], [.69, .37, 24]];
	if (count === 3) return [[.25, .62, -35], [.52, .29, 22], [.76, .68, -19]];
	if (count === 4) return [[.28, .29, -32], [.7, .27, 24], [.3, .72, 17], [.71, .68, -30]];
	if (count === 5) return [[.22, .34, -35], [.57, .2, 16], [.8, .52, -42], [.54, .53, 24], [.32, .78, -22]];
	return [[.2, .32, -38], [.51, .17, 16], [.8, .31, 41], [.2, .68, 27],
		[.54, .48, -32], [.77, .76, -29], [.43, .82, 14], [.81, .54, -12]];
}

const observers = new WeakMap<HTMLElement, ResizeObserver>();
export function releaseCharts(parent: HTMLElement): void {
	parent.querySelectorAll<HTMLElement>('.zbf-a1-svg-box').forEach((box) => {
		observers.get(box)?.disconnect();
		observers.delete(box);
	});
}

export function mountResponsiveScientificChart(
	doc: Document,
	svgBox: HTMLElement,
	swatches: readonly PaletteColorSwatch[],
	vision: VisionSimulationMode,
	chartType: ProofChart,
	tallFallback = false,
): void {
	svgBox.textContent = '';
	svgBox.appendChild(buildScientificChartSvg(doc, swatches, vision, chartType, tallFallback) as unknown as Node);
	const RO = (doc.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver;
	if (!RO) return;
	let lastW = 0;
	let lastH = 0;
	const ro = new RO((entries) => {
		if (!svgBox.isConnected) { ro.disconnect(); return; }
		const cr = entries[0]?.contentRect;
		const w = Math.round(cr?.width || svgBox.clientWidth || 0);
		const h = Math.round(cr?.height || svgBox.clientHeight || 0);
		if (w < 120 || h < 80 || (Math.abs(w - lastW) < 4 && Math.abs(h - lastH) < 4)) return;
		lastW = w;
		lastH = h;
		svgBox.textContent = '';
		svgBox.appendChild(buildScientificChartSvg(doc, swatches, vision, chartType, { width: w, height: h }) as unknown as Node);
	});
	try { ro.observe(svgBox); observers.set(svgBox, ro); } catch { /* ignore mock DOM */ }
}
