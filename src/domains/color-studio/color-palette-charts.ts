import {
	applyRefinementAlgorithm,
	rotateAndTuneSwatch,
	type ColorRefineAlgorithm,
} from './color-palette-algorithms.ts';
import type { PaletteColorSwatch, PaletteSortMode } from './color-palette-extract.ts';
import { simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type ChartLabMode = 'all-four' | 'line-bar' | 'scatter-heat';
export type CodeSnippetLang = 'py' | 'sns' | 'r' | 'mat' | 'tex';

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

interface PlotBox {
	readonly x0: number;
	readonly y0: number;
	readonly w: number;
	readonly h: number;
	readonly x1: number;
	readonly y1: number;
}

function appendScientificAxes(
	doc: Document,
	svg: SVGElement,
	box: PlotBox,
	yLabels: readonly string[],
	xLabels: readonly string[],
	legendColors?: readonly string[],
): void {
	const { x0, y0, w, h, x1, y1 } = box;
	for (let i = 0; i < yLabels.length; i++) {
		const t = i / Math.max(1, yLabels.length - 1);
		const y = (y0 + t * h).toFixed(1);
		if (i > 0 && i < yLabels.length - 1) {
			svg.appendChild(svgEl(doc, 'line', {
				x1: String(x0), y1: y, x2: String(x1), y2: y,
				stroke: 'currentColor', 'stroke-opacity': '0.08', 'stroke-width': '1', 'stroke-dasharray': '3 3',
			}));
		}
		svg.appendChild(svgEl(doc, 'line', { x1: String(x0), y1: y, x2: String(x0 + 4), y2: y, stroke: 'currentColor', 'stroke-opacity': '0.35', 'stroke-width': '1' }));
		svg.appendChild(svgEl(doc, 'text', {
			x: String(x0 - 5), y: String(Number(y) + 3.5), 'text-anchor': 'end',
			fill: 'currentColor', 'fill-opacity': '0.52', 'font-size': '9.5', 'font-family': 'ui-monospace,Consolas,monospace',
		}, yLabels[i]));
	}
	for (let i = 0; i < xLabels.length; i++) {
		const t = i / Math.max(1, xLabels.length - 1);
		const x = (x0 + t * w).toFixed(1);
		if (i > 0 && i < xLabels.length - 1) {
			svg.appendChild(svgEl(doc, 'line', {
				x1: x, y1: String(y0), x2: x, y2: String(y1),
				stroke: 'currentColor', 'stroke-opacity': '0.06', 'stroke-width': '1',
			}));
		}
		svg.appendChild(svgEl(doc, 'line', { x1: x, y1: String(y1 - 4), x2: x, y2: String(y1), stroke: 'currentColor', 'stroke-opacity': '0.35', 'stroke-width': '1' }));
		svg.appendChild(svgEl(doc, 'text', {
			x, y: String(y1 + 12), 'text-anchor': 'middle',
			fill: 'currentColor', 'fill-opacity': '0.52', 'font-size': '9.5', 'font-family': 'ui-monospace,Consolas,monospace',
		}, xLabels[i]));
	}
	svg.appendChild(svgEl(doc, 'rect', {
		x: String(x0), y: String(y0), width: String(w), height: String(h),
		fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.32', 'stroke-width': '1.1',
	}));
	if (legendColors && legendColors.length) {
		const shown = legendColors.slice(0, 5);
		shown.forEach((hex, i) => {
			const lx = x1 - (shown.length - i) * 34 - 4;
			const ly = y0 + 8;
			svg.appendChild(svgEl(doc, 'line', { x1: String(lx), y1: String(ly), x2: String(lx + 11), y2: String(ly), stroke: hex, 'stroke-width': '2.2', 'stroke-linecap': 'round' }));
			svg.appendChild(svgEl(doc, 'text', {
				x: String(lx + 14), y: String(ly + 3.2), fill: 'currentColor', 'fill-opacity': '0.62',
				'font-size': '8.8', 'font-family': 'ui-monospace,Consolas,monospace',
			}, `S${i + 1}`));
		});
	}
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
	return hexes.map((h, i) => `\\definecolor{c${i + 1}}{HTML}{${h.slice(1)}}`).join(' ');
}

export function buildScientificChartSvg(
	doc: Document,
	swatches: readonly PaletteColorSwatch[],
	vision: VisionSimulationMode,
	chartType: 'line' | 'bar' | 'scatter' | 'heatmap',
	tallOrSize: boolean | { readonly width: number; readonly height: number } = false,
): SVGElement {
	const vbW = typeof tallOrSize === 'object' ? Math.max(240, Math.round(tallOrSize.width)) : 540;
	const vbH = typeof tallOrSize === 'object' ? Math.max(120, Math.round(tallOrSize.height)) : (tallOrSize ? 330 : 204);
	const svg = svgEl(doc, 'svg', {
		class: 'zbf-a1-chart-svg',
		viewBox: `0 0 ${vbW} ${vbH}`,
		preserveAspectRatio: 'xMidYMid meet',
	});
	const colors = swatches.slice(0, 8).map((s) => simulateColorVision(s.r, s.g, s.b, vision).hex);
	if (!colors.length) return svg;

	const x0 = 30;
	const y0 = 7;
	const w = chartType === 'heatmap' ? vbW - 58 : vbW - 38;
	const h = vbH - 23;
	const box: PlotBox = { x0, y0, w, h, x1: x0 + w, y1: y0 + h };

	if (chartType === 'line') {
		appendScientificAxes(doc, svg, box, ['1.0', '0.5', '0.0'], ['0', '5', '10', '15', '20'], colors);
		colors.forEach((hex, idx) => {
			const pts: Array<[number, number]> = [];
			const steps = 28;
			for (let k = 0; k <= steps; k++) {
				const t = k / steps;
				const x = x0 + 2 + t * (w - 4);
				const amp = (0.86 - Math.min(idx, 6) * 0.095) * Math.exp(-t * (1.28 + idx * 0.25));
				const wave = Math.sin(t * 7.2 + idx * 0.8) * 0.038 * (1 - t * 0.5);
				const normY = Math.max(0.04, Math.min(0.95, amp + wave + 0.06));
				pts.push([x, y0 + h * (1 - normY)]);
			}
			const band = h * 0.045;
			const lineD = pts.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
			const areaD = `${pts.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${Math.max(y0 + 1, p[1] - band).toFixed(1)}`).join(' ')} ${[...pts].reverse().map((p) => `L${p[0].toFixed(1)} ${Math.min(box.y1 - 1, p[1] + band).toFixed(1)}`).join(' ')} Z`;
			svg.appendChild(svgEl(doc, 'path', { d: areaD, fill: hex, opacity: '0.13' }));
			svg.appendChild(svgEl(doc, 'path', { d: lineD, stroke: hex, 'stroke-width': '2.1', 'stroke-linecap': 'round', fill: 'none' }));
			for (let k = 3; k < steps; k += 6) {
				svg.appendChild(svgEl(doc, 'circle', { cx: pts[k][0].toFixed(1), cy: pts[k][1].toFixed(1), r: '2.3', fill: '#fff', stroke: hex, 'stroke-width': '1.5' }));
			}
		});
		return svg;
	}

	if (chartType === 'bar') {
		const groups = ['Ctrl', '150 K', '300 K', '450 K'];
		appendScientificAxes(doc, svg, box, ['100', '50', '0'], groups, colors);
		const series = colors.slice(0, Math.min(6, colors.length));
		const groupSlotW = w / groups.length;
		const clusterW = groupSlotW * 0.78;
		const gap = 2.2;
		const bw = Math.max(6, (clusterW - gap * (series.length - 1)) / series.length);
		groups.forEach((_, gIdx) => {
			const gx = x0 + gIdx * groupSlotW + (groupSlotW - clusterW) / 2;
			series.forEach((hex, sIdx) => {
				const norm = 0.26 + (((gIdx * 19 + sIdx * 31 + 17) % 64) / 100);
				const bh = Math.round(h * norm);
				const bx = gx + sIdx * (bw + gap);
				const by = box.y1 - bh;
				svg.appendChild(svgEl(doc, 'rect', {
					x: bx.toFixed(1), y: by.toFixed(1), width: bw.toFixed(1), height: String(bh),
					rx: '1.8', fill: hex, stroke: 'rgba(0,0,0,0.14)', 'stroke-width': '0.7',
				}));
				const cx = (bx + bw / 2).toFixed(1);
				const err = Math.max(4, Math.round(h * 0.038));
				svg.appendChild(svgEl(doc, 'path', {
					d: `M${cx} ${by - err} V${by + err} M${(Number(cx) - 2.6).toFixed(1)} ${by - err} H${(Number(cx) + 2.6).toFixed(1)}`,
					stroke: 'currentColor', 'stroke-opacity': '0.62', 'stroke-width': '1.05',
				}));
			});
		});
		return svg;
	}

	if (chartType === 'scatter') {
		appendScientificAxes(doc, svg, box, ['+2', '0', '-2'], ['-3', '-1', '+1', '+3'], colors);
		const kCount = Math.min(6, colors.length);
		const anchors: ReadonlyArray<[number, number, number]> = [
			[0.18, 0.66, -20], [0.35, 0.34, 18], [0.52, 0.68, 12],
			[0.68, 0.36, -24], [0.84, 0.62, 16], [0.50, 0.42, -8],
		];
		const rx = w * 0.088;
		const ry = h * 0.165;
		colors.slice(0, kCount).forEach((hex, idx) => {
			const [nx, ny, ang] = anchors[idx % anchors.length];
			const cx = x0 + nx * w;
			const cy = y0 + ny * h;
			svg.appendChild(svgEl(doc, 'ellipse', {
				cx: cx.toFixed(1), cy: cy.toFixed(1), rx: rx.toFixed(1), ry: ry.toFixed(1),
				transform: `rotate(${ang} ${cx.toFixed(1)} ${cy.toFixed(1)})`,
				fill: hex, 'fill-opacity': '0.13', stroke: hex, 'stroke-width': '1.35', 'stroke-dasharray': '3.5 2',
			}));
			for (let p = 0; p < 12; p++) {
				const rScale = 0.25 + ((p * 37 + idx * 13) % 68) / 100;
				const theta = p * 2.39996 + idx;
				const px = cx + Math.cos(theta) * rx * 0.78 * rScale;
				const py = cy + Math.sin(theta) * ry * 0.78 * rScale;
				svg.appendChild(svgEl(doc, 'circle', {
					cx: px.toFixed(1), cy: py.toFixed(1), r: '2.8',
					fill: hex, 'fill-opacity': '0.88', stroke: '#fff', 'stroke-width': '0.6',
				}));
			}
		});
		return svg;
	}

	// 2D continuous scalar field heatmap + vertical colorbar
	const cols = 26, rows = 11;
	const cellW = w / cols, cellH = h / rows;
	for (let r = 0; r < rows; r++) {
		for (let col = 0; col < cols; col++) {
			const u = col / (cols - 1), v = r / (rows - 1);
			const field = (Math.sin(u * Math.PI * 2.2) * Math.cos(v * Math.PI * 1.6) + Math.cos((u + v) * 3.1) * 0.45 + 1.45) / 2.9;
			const idx = Math.max(0, Math.min(colors.length - 1, Math.floor(field * colors.length)));
			svg.appendChild(svgEl(doc, 'rect', {
				x: (x0 + col * cellW).toFixed(1),
				y: (y0 + r * cellH).toFixed(1),
				width: (cellW + 0.35).toFixed(1),
				height: (cellH + 0.35).toFixed(1),
				fill: colors[idx],
			}));
		}
	}
	appendScientificAxes(doc, svg, box, ['1.0', '0.5', '0.0'], ['0', '2', '4', '6', '8']);
	// Right vertical colorbar scale
	const cbX = box.x1 + 7, cbW = 10;
	const segH = h / colors.length;
	colors.forEach((hex, i) => {
		const cy = y0 + (colors.length - 1 - i) * segH;
		svg.appendChild(svgEl(doc, 'rect', { x: String(cbX), y: cy.toFixed(1), width: String(cbW), height: (segH + 0.3).toFixed(1), fill: hex }));
	});
	svg.appendChild(svgEl(doc, 'rect', { x: String(cbX), y: String(y0), width: String(cbW), height: String(h), fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.32', 'stroke-width': '1' }));
	return svg;
}

export function mountResponsiveScientificChart(
	doc: Document,
	svgBox: HTMLElement,
	swatches: readonly PaletteColorSwatch[],
	vision: VisionSimulationMode,
	chartType: 'line' | 'bar' | 'scatter' | 'heatmap',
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
	try { ro.observe(svgBox); } catch { /* ignore mock DOM */ }
}
