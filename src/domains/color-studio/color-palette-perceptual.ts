import { tLocale } from '../../kernel/locale.ts';
import { oklabToRgb } from './color-palette-algorithms.ts';
import { createSwatchFromRgb, relativeLuminance, type PaletteColorSwatch } from './color-palette-extract.ts';
import { oklabDistance, rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

export interface PerceptualSwatchEntry {
	readonly i: number;
	readonly id: string;
	readonly swatch: PaletteColorSwatch;
	readonly sim: { readonly r: number; readonly g: number; readonly b: number; readonly hex: string };
	readonly lab: { readonly L: number; readonly a: number; readonly b: number };
	readonly rawLab: { readonly L: number; readonly a: number; readonly b: number };
	readonly C: number;
	readonly h: number;
	readonly cr: number;
}

export interface PerceptualMetrics {
	readonly entries: readonly PerceptualSwatchEntry[];
	readonly matrix: readonly (readonly number[])[];
	readonly closest?: { readonly a: number; readonly b: number; readonly distance: number };
	readonly weakest: number;
	readonly contrast: number;
	readonly visionMin: Readonly<Record<VisionSimulationMode, number>>;
	readonly avgC: number;
	readonly hueCoverage: number;
	readonly lSpan: number;
}

function oklabToLinearRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
	const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
	const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
	return {
		r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		b: -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
	};
}

function inSrgbGamut(lin: { r: number; g: number; b: number }): boolean {
	return lin.r >= -0.0005 && lin.r <= 1.0005
		&& lin.g >= -0.0005 && lin.g <= 1.0005
		&& lin.b >= -0.0005 && lin.b <= 1.0005;
}

export function maxChromaInSrgbGamut(L: number, hRad: number): number {
	let lo = 0, hi = 0.34;
	const cosH = Math.cos(hRad), sinH = Math.sin(hRad);
	for (let k = 0; k < 12; k++) {
		const mid = (lo + hi) * 0.5;
		if (inSrgbGamut(oklabToLinearRgb(L, mid * cosH, mid * sinH))) lo = mid;
		else hi = mid;
	}
	return lo;
}

export function oklchToSwatch(L: number, C: number, hDeg: number, ratio: number): PaletteColorSwatch {
	const clampedL = Math.max(0, Math.min(1, L));
	const hRad = ((hDeg % 360) + 360) % 360 * Math.PI / 180;
	const clampedC = Math.max(0, Math.min(C, maxChromaInSrgbGamut(clampedL, hRad)));
	const rgb = oklabToRgb(clampedL, clampedC * Math.cos(hRad), clampedC * Math.sin(hRad));
	return createSwatchFromRgb(rgb.r, rgb.g, rgb.b, ratio, 100);
}

export function analyzePerceptualMetrics(
	colors: readonly PaletteColorSwatch[],
	vision: VisionSimulationMode,
	darkPlot: boolean,
): PerceptualMetrics {
	const paper = darkPlot ? relativeLuminance(17, 22, 34) : 1;
	let weakest = 0, contrast = Infinity;
	const entries: PerceptualSwatchEntry[] = colors.map((swatch, i) => {
		const sim = simulateColorVision(swatch.r, swatch.g, swatch.b, vision);
		const lab = rgbToOklab(sim.r, sim.g, sim.b);
		const rawLab = rgbToOklab(swatch.r, swatch.g, swatch.b);
		const C = Math.hypot(lab.a, lab.b);
		const h = (Math.atan2(lab.b, lab.a) * 180 / Math.PI + 360) % 360;
		const y = relativeLuminance(sim.r, sim.g, sim.b);
		const cr = (Math.max(y, paper) + 0.05) / (Math.min(y, paper) + 0.05);
		if (cr < contrast) { weakest = i; contrast = cr; }
		return { i, id: String(i + 1).padStart(2, '0'), swatch, sim, lab, rawLab, C, h, cr };
	});
	const n = entries.length;
	const matrix: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
	let closest: { a: number; b: number; distance: number } | undefined;
	for (let i = 0; i < n; i++) {
		for (let j = i + 1; j < n; j++) {
			const d = oklabDistance(entries[i].sim, entries[j].sim);
			matrix[i][j] = matrix[j][i] = d;
			if (!closest || d < closest.distance) closest = { a: i, b: j, distance: d };
		}
	}
	const modes: readonly VisionSimulationMode[] = ['normal', 'deuteranopia', 'protanopia', 'grayscale'];
	const visionMin: Record<VisionSimulationMode, number> = { normal: 1, deuteranopia: 1, protanopia: 1, grayscale: 1 };
	for (const mode of modes) {
		if (n < 2) { visionMin[mode] = 1; continue; }
		const sims = colors.map((s) => simulateColorVision(s.r, s.g, s.b, mode));
		let minD = 1;
		for (let i = 0; i < n; i++) {
			for (let j = i + 1; j < n; j++) {
				const d = oklabDistance(sims[i], sims[j]);
				if (d < minD) minD = d;
			}
		}
		visionMin[mode] = minD;
	}
	const avgC = n ? entries.reduce((sum, e) => sum + e.C, 0) / n : 0;
	const Ls = entries.map((e) => e.lab.L);
	const lSpan = Ls.length > 1 ? Math.max(...Ls) - Math.min(...Ls) : 0;
	const hues = entries.map((e) => e.h).sort((a, b) => a - b);
	let maxGap = 360;
	if (hues.length > 1) {
		maxGap = 0;
		for (let i = 0; i < hues.length; i++) {
			const next = i + 1 < hues.length ? hues[i + 1] : hues[0] + 360;
			if (next - hues[i] > maxGap) maxGap = next - hues[i];
		}
	}
	return {
		entries, matrix, closest, weakest, contrast: Number.isFinite(contrast) ? contrast : 21,
		visionMin, avgC, hueCoverage: Math.max(0, Math.round(360 - maxGap)), lSpan,
	};
}

export function computeSeparatedPairSwatches(
	colors: readonly PaletteColorSwatch[],
	a: number,
	b: number,
	locked?: readonly boolean[],
): Array<{ pos: number; swatch: PaletteColorSwatch }> {
	const swA = colors[a], swB = colors[b];
	if (!swA || !swB) return [];
	const labA = rgbToOklab(swA.r, swA.g, swA.b);
	const labB = rgbToOklab(swB.r, swB.g, swB.b);
	const cA = Math.hypot(labA.a, labA.b), hA = (Math.atan2(labA.b, labA.a) * 180 / Math.PI + 360) % 360;
	const cB = Math.hypot(labB.a, labB.b), hB = (Math.atan2(labB.b, labB.a) * 180 / Math.PI + 360) % 360;
	const out: Array<{ pos: number; swatch: PaletteColorSwatch }> = [];
	if (!locked?.[a]) {
		const nextL = Math.max(0.24, Math.min(0.84, labA.L + (labA.L <= labB.L ? -0.07 : 0.07)));
		out.push({ pos: a, swatch: oklchToSwatch(nextL, Math.min(0.22, Math.max(0.08, cA + 0.02)), hA - 24, swA.ratio) });
	}
	if (!locked?.[b]) {
		const nextL = Math.max(0.24, Math.min(0.84, labB.L + (labB.L < labA.L ? -0.07 : 0.07)));
		out.push({ pos: b, swatch: oklchToSwatch(nextL, Math.min(0.22, Math.max(0.08, cB + 0.02)), hB + 26, swB.ratio) });
	}
	return out;
}

export function computeBoostedContrastSwatch(
	swatch: PaletteColorSwatch,
	darkPlot: boolean,
	targetCr = 3.2,
): PaletteColorSwatch {
	const paper = darkPlot ? relativeLuminance(17, 22, 34) : 1;
	const lab = rgbToOklab(swatch.r, swatch.g, swatch.b);
	const C = Math.hypot(lab.a, lab.b);
	const h = (Math.atan2(lab.b, lab.a) * 180 / Math.PI + 360) % 360;
	let L = lab.L;
	let next = swatch;
	for (let step = 0; step < 32; step++) {
		const y = relativeLuminance(next.r, next.g, next.b);
		const cr = (Math.max(y, paper) + 0.05) / (Math.min(y, paper) + 0.05);
		if (cr >= targetCr) break;
		L = darkPlot ? Math.min(0.92, L + 0.02) : Math.max(0.18, L - 0.02);
		next = oklchToSwatch(L, C, h, swatch.ratio);
	}
	return next;
}

export function buildDeltaEMatrix(
	doc: Document,
	metrics: PerceptualMetrics,
	opts: {
		active: number;
		disabled: boolean;
		onSelect: (pos: number) => void;
		onHoverPair?: (pair: readonly [number, number] | null) => void;
	},
): HTMLElement {
	const box = createHtmlEl(doc, 'div', 'zbf-a1-de-matrix-box');
	const head = createHtmlEl(doc, 'div', 'zbf-a1-sec-head');
	const summary = metrics.closest ? `min ${metrics.closest.distance.toFixed(3)}` : '';
	const detail = createHtmlEl(doc, 'span', 'zbf-a1-scope-sub', summary);
	head.append(createHtmlEl(doc, 'span', '', tLocale('色差矩阵 ΔE', 'Color distance ΔE', doc)), detail);
	const grid = createHtmlEl(doc, 'div', 'zbf-a1-de-matrix');
	const n = metrics.entries.length;
	const cells = new Map<string, HTMLButtonElement>();
	const first = metrics.closest ? [metrics.closest.a, metrics.closest.b].join('-') : '';
	const cols = Math.max(1, n - 1);
	grid.style.setProperty('grid-template-columns', `28px repeat(${cols}, minmax(0, 1fr))`);
	const makeHd = (e: PerceptualSwatchEntry) => {
		const hd = createHtmlEl(doc, 'span', 'zbf-a1-dm-hd');
		const dot = createHtmlEl(doc, 'i', 'zbf-a1-dm-dot');
		dot.style.setProperty('background-color', e.sim.hex);
		hd.append(dot, createHtmlEl(doc, 'span', '', e.id));
		hd.title = e.swatch.hex;
		hd.setAttribute('data-active', String(e.i === opts.active));
		return hd;
	};
	grid.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-dm-hd', ''));
	type Highlight = () => void;
	let focused: Highlight | undefined, hovered: Highlight | undefined;
	let clearAxes: Highlight | undefined;
	const syncPair = (current = hovered ?? focused) => {
		clearAxes?.();
		clearAxes = undefined;
		if (current) current();
		else {
			detail.textContent = summary;
			opts.onHoverPair?.(null);
		}
	};
	const columnHeads = metrics.entries.slice(1).map(makeHd);
	for (const column of columnHeads) grid.appendChild(column);
	for (let i = 0; i < n - 1; i++) {
		const row = makeHd(metrics.entries[i]);
		grid.appendChild(row);
		for (let j = 1; j < n; j++) {
			if (j <= i) {
				grid.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-dm-empty', ''));
				continue;
			}
			const d = metrics.matrix[i][j];
			const lvl = d < 0.08 ? 'bad' : d < 0.14 ? 'warn' : 'ok';
			const cell = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
			cell.type = 'button';
			cell.className = `zbf-a1-dm-cell is-${lvl}`;
			cell.textContent = d.toFixed(2);
			cell.title = `${metrics.entries[i].id} ↔ ${metrics.entries[j].id} · OKLab ΔE ${d.toFixed(3)}`;
			if (opts.disabled) cell.disabled = true;
			const pair = i + '-' + j;
			cells.set(pair, cell);
			cell.tabIndex = pair === first ? 0 : -1;
			cell.setAttribute('data-pair', pair);
			cell.addEventListener('keydown', (ev) => {
				if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
				const moves: Record<string, number[]> = {
					ArrowLeft: [i, j - 1], ArrowRight: [i, j + 1],
					ArrowUp: [i - 1, j], ArrowDown: [i + 1, j],
				};
				const move = moves[ev.key];
				if (!move) return;
				ev.preventDefault();
				cells.get(move.join('-'))?.focus({ preventScroll: true });
			});
			cell.addEventListener('focus', () => {
				for (const other of cells.values()) other.tabIndex = other === cell ? 0 : -1;
			});
			cell.setAttribute('aria-label', cell.title);
			const markAxes = (on: boolean) => {
				row.setAttribute('data-axis', String(on));
				columnHeads[j - 1].setAttribute('data-axis', String(on));
			};
			const highlight = () => {
				markAxes(true);
				clearAxes = () => markAxes(false);
				detail.textContent = `${metrics.entries[i].id} / ${metrics.entries[j].id}   ${d.toFixed(3)}`;
				opts.onHoverPair?.([i, j]);
			};
			cell.addEventListener('pointerenter', () => { hovered = highlight; syncPair(); });
			cell.addEventListener('pointerleave', () => { hovered = undefined; syncPair(); });
			cell.addEventListener('focus', () => { focused = highlight; syncPair(focused); });
			cell.addEventListener('blur', () => { focused = undefined; syncPair(); });
			cell.addEventListener('click', (ev) => {
				if (opts.disabled) return;
				opts.onSelect(opts.active === i ? j : i);
				if (ev.detail === 0) doc.querySelector<HTMLElement>(`#zbf-palette-lib-page [data-pair="${pair}"]`)?.focus({ preventScroll: true });
			});
			grid.appendChild(cell);
		}
	}
	const foot = createHtmlEl(doc, 'div', 'zbf-a1-dm-foot');
	const legend: Array<readonly [string, string]> = [
		['bad', tLocale('<0.08 相近', '<0.08 Risk', doc)],
		['warn', '0.08–0.14'],
		['ok', tLocale('≥0.14 易分', '≥0.14 Distinct', doc)],
	];
	for (const [cls, txt] of legend) {
		const item = createHtmlEl(doc, 'span', 'zbf-a1-dm-leg');
		item.append(createHtmlEl(doc, 'i', `zbf-a1-dm-sw is-${cls}`), createHtmlEl(doc, 'span', '', txt));
		foot.appendChild(item);
	}
	box.append(head, grid, foot);
	return box;
}
