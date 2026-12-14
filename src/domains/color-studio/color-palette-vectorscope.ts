import { tLocale } from '../../kernel/locale.ts';
import { oklabToRgb } from './color-palette-algorithms.ts';
import { rgbToHex, createSwatchFromRgb, relativeLuminance, type PaletteColorSwatch } from './color-palette-extract.ts';
import { maxChromaInSrgbGamut, oklchToSwatch, type PerceptualMetrics, type PerceptualSwatchEntry } from './color-palette-perceptual.ts';
import { rgbToOklab } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(doc: Document, tag: string, attrs: Record<string, string>, text?: string): SVGElement {
	const el = doc.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	if (text !== undefined) el.textContent = text;
	return el;
}

export interface VectorscopeOptions {
	readonly active: number;
	readonly locked?: readonly boolean[];
	readonly onSelect: (pos: number) => void;
	readonly onCancel?: () => void;
	readonly onUpdateColor?: (pos: number, next: PaletteColorSwatch, preview: boolean) => void;
}

export function purgeLowContrastBgSwatches(
	items: ReadonlyArray<{ swatch: PaletteColorSwatch; locked: boolean }>,
): Array<{ swatch: PaletteColorSwatch; locked: boolean }> {
	if (items.length <= 2) return items.map((x) => ({ ...x }));
	const kept = items.filter((item) => {
		if (item.locked) return true;
		const crWhite = 1.05 / (relativeLuminance(item.swatch.r, item.swatch.g, item.swatch.b) + 0.05);
		const lab = rgbToOklab(item.swatch.r, item.swatch.g, item.swatch.b);
		return !(crWhite < 1.9 && Math.hypot(lab.a, lab.b) < 0.065);
	});
	if (kept.length >= 2) return kept.map((x) => ({ ...x }));
	const extra = [...items].filter((x) => !kept.includes(x))
		.sort((a, b) => a.swatch.luminance - b.swatch.luminance).slice(0, 2 - kept.length);
	return items.filter((x) => kept.includes(x) || extra.includes(x)).map((x) => ({ ...x }));
}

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
		const rgb = oklabToRgb(labA.L + (labB.L - labA.L) * t, labA.a + (labB.a - labA.a) * t, labA.b + (labB.b - labA.b) * t);
		out.push(createSwatchFromRgb(rgb.r, rgb.g, rgb.b, ratio, 100));
	}
	return out;
}

export function updateVectorscopeChord(svg: Element, pair: readonly [number, number] | null): void {
	const chord = svg.querySelector('.zbf-a1-scope-chord');
	if (!chord) return;
	const target = pair ?? (chord.getAttribute('data-default-pair') || '').split(',').map(Number);
	if (target.length !== 2 || !Number.isFinite(target[0]) || !Number.isFinite(target[1])) {
		chord.setAttribute('opacity', '0');
		return;
	}
	const ptA = svg.querySelector(`g[data-plane="ab"][data-pos="${target[0]}"]`);
	const ptB = svg.querySelector(`g[data-plane="ab"][data-pos="${target[1]}"]`);
	if (!ptA || !ptB) { chord.setAttribute('opacity', '0'); return; }
	chord.setAttribute('x1', ptA.getAttribute('data-x') || '0');
	chord.setAttribute('y1', ptA.getAttribute('data-y') || '0');
	chord.setAttribute('x2', ptB.getAttribute('data-x') || '0');
	chord.setAttribute('y2', ptB.getAttribute('data-y') || '0');
	chord.setAttribute('opacity', pair ? '0.95' : '0.62');
	chord.setAttribute('stroke-width', pair ? '1.8' : '1.2');
}

const center = 94, radius = 82, maxC = 0.34;
type Point = { x: number; y: number };

// Only labels move. Keep even perfectly coincident samples selectable by number.
function placeLabels(points: readonly Point[]): Point[] {
	const labels: Point[] = [];
	const distance = (p: Point) => Math.hypot(p.x - center, p.y - center);
	const byChroma = [...points.entries()].sort((a, b) => distance(b[1]) - distance(a[1]));
	for (const [i, p] of byChroma) {
		const dx = p.x - center, dy = p.y - center;
		const start = Math.hypot(dx, dy) < 1 ? (i / points.length - .25) * 2 * Math.PI : Math.atan2(dy, dx);
		let best = p, score = Infinity;
		// Prefer radial placement in the outer annulus. In dense groups, minimize
		// leader length and steer the line away from neighboring dots.
		for (const r of [67, 71, 61, 53, 45, 36, 27]) {
			for (let j = 0; j < 48; j++) {
				const angle = start + j * Math.PI / 24;
				const x = center + r * Math.cos(angle), y = center + r * Math.sin(angle);
				if (labels.some(q => Math.abs(q.x - x) < 24 && Math.abs(q.y - y) < 20)) continue;
				if (points.some(q => Math.abs(q.x - x) < 22 && Math.abs(q.y - y) < 18)) continue;
				const vx = x - p.x, vy = y - p.y;
				const length = Math.hypot(vx, vy);
				let cost = length + Math.abs(r - 67) * 1.45 + 14 * (1 - Math.cos(angle - start));
				if (cost >= score) continue;
				for (const q of points) {
					const a = q.x - p.x, b = q.y - p.y;
					const along = a * vx + b * vy;
					if (along > 0 && along < length * length && Math.abs(a * vy - b * vx) < 7 * length) cost += 28;
				}
				if (cost < score) { best = { x, y }; score = cost; }
			}
		}
		labels[i] = best;
	}
	return labels;
}

function bindPoint(
	doc: Document, node: Element, entry: PerceptualSwatchEntry, opts: VectorscopeOptions,
	plane: 'ab' | 'l', plot: SVGElement | HTMLElement,
) {
	const { i, sim, id, lab, cr, C, h, swatch } = entry;
	const editable = opts.active >= 0 && !opts.locked?.[i] && opts.onUpdateColor;
	const hint = !editable ? '' : plane === 'ab'
		? tLocale('拖动调整色相和色度', 'Drag to adjust hue and chroma', doc)
		: tLocale('上下拖动调整明度', 'Drag vertically to adjust lightness', doc);
	const text = `${id}  ${sim.hex}   L ${Math.round(lab.L * 100)}%   C ${C.toFixed(3)}   CR ${cr.toFixed(1)}:1  ${hint}`;
	node.setAttribute('data-pos', String(i));
	node.setAttribute('data-plane', plane);
	node.setAttribute('aria-label', text);
	if (plane === 'ab') node.appendChild(svgNode(doc, 'title', {}, text));
	else node.setAttribute('title', text);
	if (opts.active < 0) return;
	node.setAttribute('role', 'button');
	node.setAttribute('aria-pressed', String(i === opts.active));
	node.addEventListener('click', (ev) => {
		opts.onSelect(i);
		if (plane === 'l' && 'detail' in ev && ev.detail === 0) {
			doc.querySelector<HTMLElement>('#zbf-palette-lib-page .zbf-a1-light-key[aria-pressed="true"]')?.focus({ preventScroll: true });
		}
	});
	const win = doc.defaultView;
	if (!editable || !win?.addEventListener) return;
	node.setAttribute('data-drag', plane);
	node.addEventListener('pointerdown', (event) => {
		const down = event as PointerEvent;
		if (plane === 'l' && !(down.target as Element).closest('.zbf-a1-light-dot')) return;
		if (plane === 'ab' && (down.target as Element).localName !== 'circle') return;
		if (down.button !== 0 || down.isPrimary === false) return;
		// The preview replaces the plot on every paint. Freeze its original scale,
		// using relative motion so neither SVG margins nor pointer offsets cause jumps.
		const rect = plot.getBoundingClientRect();
		const scale = Math.min(rect.width, rect.height) / (2 * center);
		if (!scale) return;
		const panel = plot.closest('.zbf-a1-proof');
		const controller = new win.AbortController();
		const { signal } = controller;
		let latest: PaletteColorSwatch | undefined;
		const cancel = () => {
			controller.abort();
			if (latest) opts.onCancel?.();
		};
		win.addEventListener('pointermove', (ev) => {
			if (down.pointerId !== ev.pointerId) return;
			if (panel && !panel.isConnected) return controller.abort();
			const dx = ev.clientX - down.clientX, dy = ev.clientY - down.clientY;
			if (!latest && (plane === 'l' ? Math.abs(dy) : Math.hypot(dx, dy)) < 3) return;
			const a = lab.a + dx * maxC / (radius * scale), b = lab.b - dy * maxC / (radius * scale);
			const next = plane === 'ab'
				? oklchToSwatch(lab.L, Math.hypot(a, b), Math.atan2(b, a) * 180 / Math.PI, swatch.ratio)
				: oklchToSwatch(lab.L - dy / rect.height, C, h, swatch.ratio);
			if (next.hex === latest?.hex) return;
			latest = next;
			editable(i, next, true);
		}, { signal });
		win.addEventListener('pointerup', (ev) => {
			if (down.pointerId !== ev.pointerId) return;
			controller.abort();
			if (panel && !panel.isConnected) return;
			if (latest && latest.hex !== swatch.hex) editable(i, latest, false);
			else if (latest) opts.onCancel?.();
		}, { signal });
		win.addEventListener('pointercancel', (ev) => { if (ev.pointerId === down.pointerId) cancel(); }, { signal });
		win.addEventListener('blur', cancel, { signal });
		win.addEventListener('keydown', (ev) => {
			if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); }
		}, { signal, capture: true });
	});
}

export function buildOklabVectorscopeSvg(doc: Document, metrics: PerceptualMetrics, opts: VectorscopeOptions) {
	const svg = svgNode(doc, 'svg', {
		class: 'zbf-a1-scope-svg', viewBox: '0 0 188 188', role: 'group',
		'aria-label': tLocale('OKLab 色相与色度', 'OKLab hue and chroma', doc),
	});
	const add = (tag: string, attrs: Record<string, string>) => {
		const node = svgNode(doc, tag, attrs);
		svg.appendChild(node);
		return node;
	};
	const { entries, closest } = metrics;
	const active = entries[opts.active];
	const points = entries.map(({ lab }) => ({ x: center + lab.a * radius / maxC, y: center - lab.b * radius / maxC }));
	const labels = placeLabels(points);
	const polar = (angle: number, r: number) => `${(center + r * Math.cos(angle)).toFixed(2)},${(center - r * Math.sin(angle)).toFixed(2)}`;
	const boundary: string[] = [];
	for (let i = 0; i < 72; i++) {
		const angle = i * Math.PI / 36;
		const rgb = oklabToRgb(.71, .14 * Math.cos(angle), .14 * Math.sin(angle));
		add('path', {
			d: `M${polar(angle, 89)} A89 89 0 0 0 ${polar(angle + .094, 89)}`,
			fill: 'none', stroke: rgbToHex(rgb.r, rgb.g, rgb.b), 'stroke-width': '4',
		});
		if (active) boundary.push(polar(angle, radius * maxChromaInSrgbGamut(active.lab.L, angle) / maxC));
	}
	if (active) add('polygon', { points: boundary.join(' '), fill: 'var(--zbf-accent)', 'fill-opacity': '.045',
		stroke: 'var(--zbf-accent)', 'stroke-opacity': '.45', 'stroke-dasharray': '3 3' });
	for (const c of [.1, .2, .3]) add('circle', { cx: '94', cy: '94', r: String(radius * c / maxC),
		fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.14', 'stroke-dasharray': '2 3' });
	add('path', { d: 'M12 94H176M94 12V176', stroke: 'currentColor', 'stroke-opacity': '.12' });
	add('line', { class: 'zbf-a1-scope-chord', stroke: 'var(--zbf-warn)', 'stroke-dasharray': '3 2',
		'data-default-pair': closest ? [closest.a, closest.b].join(',') : '', opacity: '0' });
	points.forEach(({ x, y }, i) => add('line', { x1: String(x), y1: String(y), x2: String(labels[i].x),
		y2: String(labels[i].y), stroke: 'currentColor', 'stroke-opacity': '.32' }));
	for (const e of [...entries].sort((a, b) => Number(a === active) - Number(b === active))) {
		const { x, y } = points[e.i], at = labels[e.i];
		const g = add('g', { 'data-x': String(x), 'data-y': String(y) });
		if (points.some((q, i) => i !== e.i && Math.hypot(x - q.x, y - q.y) < 12)) {
			g.setAttribute('class', 'clustered');
			g.style.setProperty('--sample', e.sim.hex);
			g.style.setProperty('--ink', relativeLuminance(e.sim.r, e.sim.g, e.sim.b) < .18 ? '#fff' : '#16191c');
		}
		g.appendChild(svgNode(doc, 'circle', { cx: String(x), cy: String(y), r: '9', class: 'halo' }));
		g.appendChild(svgNode(doc, 'circle', { cx: String(x), cy: String(y), r: '6.2', fill: e.sim.hex,
			stroke: 'currentColor', 'stroke-opacity': '.32' }));
		g.appendChild(svgNode(doc, 'rect', { x: String(at.x - 11), y: String(at.y - 9), width: '22', height: '18', rx: '5', class: 'label-bg' }));
		g.appendChild(svgNode(doc, 'text', { x: String(at.x), y: String(at.y + 4), 'text-anchor': 'middle' }, e.id));
		bindPoint(doc, g, e, opts, 'ab', svg);
	}
	updateVectorscopeChord(svg, null);
	return svg;
}

export function buildLightnessPlot(doc: Document, metrics: PerceptualMetrics, opts: VectorscopeOptions) {
	const chart = createHtmlEl(doc, 'div', 'zbf-a1-light');
	const plot = createHtmlEl(doc, 'div', 'zbf-a1-light-plot');
	const axis = (value: string, y: string) => {
		const tick = createHtmlEl(doc, 'span', 'zbf-a1-tick', value);
		tick.style.setProperty('top', y);
		plot.appendChild(tick);
	};
	for (const n of [100, 50, 0]) axis(String(n), (100 - n) + '%');
	axis(tLocale('色号', 'ID', doc), 'calc(100% + 24px)');
	axis(tLocale('对比', 'CR', doc), 'calc(100% + 44px)');
	const path = svgNode(doc, 'svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
	const points = metrics.entries.map((e, i) => `${100 * (i + .5) / metrics.entries.length},${100 * (1 - e.lab.L)}`);
	path.appendChild(svgNode(doc, 'polyline', { points: points.join(' '), fill: 'none', stroke: 'currentColor',
		'stroke-opacity': '.32', 'stroke-width': '1.4', 'vector-effect': 'non-scaling-stroke' }));
	plot.appendChild(path);
	for (const e of metrics.entries) {
		// Zotero caps native button heights. Anchor the entire column to the same
		// plot as the polyline so its dots and footer never use button geometry.
		const column = createHtmlEl(doc, 'div', 'zbf-a1-light-key');
		column.style.setProperty('left', (100 * e.i / metrics.entries.length) + '%');
		column.style.setProperty('width', (100 / metrics.entries.length) + '%');
		if (opts.active >= 0) {
			column.tabIndex = 0;
			column.addEventListener('keydown', (ev) => {
				if (ev.key !== 'Enter' && ev.key !== ' ') return;
				ev.preventDefault();
				if (!ev.repeat) column.click();
			});
		}
		const dot = createHtmlEl(doc, 'span', 'zbf-a1-light-dot');
		dot.style.setProperty('--sample', e.sim.hex);
		dot.style.setProperty('top', (1 - e.lab.L) * 100 + '%');
		const label = createHtmlEl(doc, 'span', 'zbf-a1-light-value', String(Math.round(e.lab.L * 100)));
		if (e.lab.L > .78) label.className += ' below';
		dot.appendChild(label);
		const cr = createHtmlEl(doc, 'span', 'zbf-a1-light-cr', e.cr.toFixed(1));
		cr.setAttribute('data-low', String(e.cr < 3));
		column.append(dot, createHtmlEl(doc, 'span', 'zbf-a1-light-id', e.id), cr);
		bindPoint(doc, column, e, opts, 'l', plot);
		plot.appendChild(column);
	}
	chart.appendChild(plot);
	return chart;
}
