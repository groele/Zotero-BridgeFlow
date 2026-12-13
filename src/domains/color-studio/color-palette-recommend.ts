import { tLocale } from '../../kernel/locale.ts';
import { createSwatchFromRgb, type PaletteColorSwatch } from './color-palette-extract.ts';
import { oklabDistance, rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface JournalPalettePreset {
	readonly id: string;
	readonly name: string;
	readonly descZh: string;
	readonly descEn: string;
	readonly swatches: readonly PaletteColorSwatch[];
}

export interface PaletteDiagnostics {
	readonly cvdScore: number;
	readonly grayScore: number;
	readonly minWhiteContrast: number;
	readonly chartKind: 'categorical' | 'sequential';
}

function linToSrgb(v: number): number {
	const c = Math.max(0, Math.min(1, v));
	const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
	return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function oklabToRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
	const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
	const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
	return {
		r: linToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		g: linToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		b: linToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
	};
}

function hexToSwatches(hexes: readonly string[]): PaletteColorSwatch[] {
	const ratio = hexes.length ? 1 / hexes.length : 0;
	return hexes.map((hex) => createSwatchFromRgb(
		parseInt(hex.slice(1, 3), 16),
		parseInt(hex.slice(3, 5), 16),
		parseInt(hex.slice(5, 7), 16),
		ratio,
		100,
	));
}

export const JOURNAL_PALETTE_PRESETS: readonly JournalPalettePreset[] = [
	{ id: 'preset-npg', name: 'Nature (NPG)', descZh: 'Nature 出版集团经典高辨识科研配色', descEn: 'Nature Publishing Group classic high-contrast palette', swatches: hexToSwatches(['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4']) },
	{ id: 'preset-aaas', name: 'Science (AAAS)', descZh: 'Science / AAAS 冷静专业学术配色', descEn: 'Science / AAAS clean editorial palette', swatches: hexToSwatches(['#3B4992', '#EE0000', '#008B45', '#631879', '#008280', '#BB0021']) },
	{ id: 'preset-okabe', name: 'Okabe-Ito', descZh: 'Nature Methods 推荐的色盲安全金标准', descEn: 'Gold-standard colorblind-safe categorical palette', swatches: hexToSwatches(['#0072B2', '#E69F00', '#009E73', '#D55E00', '#CC79A7', '#56B4E9']) },
	{ id: 'preset-tol', name: 'Paul Tol Muted', descZh: '低刺眼高区分度，适合多曲线科研图', descEn: 'Muted high-separation palette for multi-curve plots', swatches: hexToSwatches(['#332288', '#88CCEE', '#44AA99', '#117733', '#DDCC77', '#CC6677']) },
	{ id: 'preset-lancet', name: 'Cell / Lancet', descZh: '生物医学与材料顶刊沉稳配色体系', descEn: 'Biomedical & materials science journal palette', swatches: hexToSwatches(['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91']) },
	{ id: 'preset-viridis', name: 'Viridis', descZh: '感知均匀连续色阶，适合热力图与等高线', descEn: 'Perceptually uniform sequential colormap', swatches: hexToSwatches(['#440154', '#3B528B', '#21918C', '#5EC962', '#FDE725']) },
];

export function evaluatePaletteDiagnostics(swatches: readonly PaletteColorSwatch[]): PaletteDiagnostics {
	const top = swatches.slice(0, 8);
	if (top.length < 2) return { cvdScore: 100, grayScore: 100, minWhiteContrast: 5, chartKind: 'categorical' };
	let minCvd = 1;
	let minGray = 1;
	let minWhiteContrast = 21;
	const deutan = top.map((s) => simulateColorVision(s.r, s.g, s.b, 'deuteranopia'));
	const protan = top.map((s) => simulateColorVision(s.r, s.g, s.b, 'protanopia'));
	const gray = top.map((s) => simulateColorVision(s.r, s.g, s.b, 'grayscale'));
	for (let i = 0; i < top.length; i++) {
		minWhiteContrast = Math.min(minWhiteContrast, 1.05 / (top[i].luminance + 0.05));
		for (let j = i + 1; j < top.length; j++) {
			minCvd = Math.min(minCvd, oklabDistance(deutan[i], deutan[j]), oklabDistance(protan[i], protan[j]));
			minGray = Math.min(minGray, oklabDistance(gray[i], gray[j]));
		}
	}
	const labs = top.map((s) => rgbToOklab(s.r, s.g, s.b).L);
	const spreadL = Math.max(...labs) - Math.min(...labs);
	return {
		cvdScore: Math.min(100, Math.round((minCvd / 0.14) * 100)),
		grayScore: Math.min(100, Math.round((minGray / 0.11) * 100)),
		minWhiteContrast,
		chartKind: top.length >= 5 && spreadL > 0.35 ? 'sequential' : 'categorical',
	};
}

export function autoFixCvdPalette(swatches: readonly PaletteColorSwatch[]): PaletteColorSwatch[] {
	const out = swatches.slice(0, 8).map((s) => ({ ...s }));
	for (let i = 1; i < out.length; i++) {
		for (let attempt = 0; attempt < 18; attempt++) {
			const si = simulateColorVision(out[i].r, out[i].g, out[i].b, 'deuteranopia');
			let close = false;
			for (let j = 0; j < i; j++) {
				const sj = simulateColorVision(out[j].r, out[j].g, out[j].b, 'deuteranopia');
				if (oklabDistance(si, sj) < 0.11) { close = true; break; }
			}
			if (!close) break;
			const lab = rgbToOklab(out[i].r, out[i].g, out[i].b);
			const C = Math.max(0.08, Math.min(0.18, Math.sqrt(lab.a * lab.a + lab.b * lab.b)));
			const h = ((Math.atan2(lab.b, lab.a) * 180 / Math.PI + 360 + 24) % 360) * Math.PI / 180;
			const L = Math.max(0.32, Math.min(0.82, lab.L + (attempt % 2 === 0 ? 0.06 : -0.06)));
			const rgb = oklabToRgb(L, Math.cos(h) * C, Math.sin(h) * C);
			out[i] = createSwatchFromRgb(rgb.r, rgb.g, rgb.b, out[i].ratio, out[i].pixelCount);
		}
	}
	return out;
}

export function matchJournalPalette(swatches: readonly PaletteColorSwatch[]): { preset: JournalPalettePreset; similarity: number } {
	let best = JOURNAL_PALETTE_PRESETS[0];
	let bestDist = 999;
	for (const preset of JOURNAL_PALETTE_PRESETS) {
		let sum = 0;
		const sample = swatches.slice(0, 5);
		for (const s of sample) {
			let md = 99;
			for (const p of preset.swatches) md = Math.min(md, oklabDistance(s, p));
			sum += md;
		}
		const avg = sum / Math.max(1, sample.length);
		if (avg < bestDist) { bestDist = avg; best = preset; }
	}
	return { preset: best, similarity: Math.max(40, Math.round((1 - bestDist / 0.45) * 100)) };
}

export function harmonizePalette(swatches: readonly PaletteColorSwatch[], targetCount = 6): PaletteColorSwatch[] {
	const base = swatches.slice(0, Math.min(3, targetCount));
	if (!base.length) return [];
	const labs = base.map((s) => rgbToOklab(s.r, s.g, s.b));
	const avgL = labs.reduce((sum, l) => sum + l.L, 0) / labs.length;
	const avgC = Math.max(0.1, labs.reduce((sum, l) => sum + Math.sqrt(l.a * l.a + l.b * l.b), 0) / labs.length);
	const out: PaletteColorSwatch[] = [...base];
	let hue = (Math.atan2(labs[0].b, labs[0].a) * 180 / Math.PI + 360) % 360;
	while (out.length < targetCount) {
		hue = (hue + 137.508) % 360;
		const rad = hue * Math.PI / 180;
		const L = Math.max(0.42, Math.min(0.76, avgL + (out.length % 2 ? 0.06 : -0.05)));
		const rgb = oklabToRgb(L, Math.cos(rad) * avgC, Math.sin(rad) * avgC);
		out.push(createSwatchFromRgb(rgb.r, rgb.g, rgb.b, 1 / targetCount, 100));
	}
	return out.map((s) => createSwatchFromRgb(s.r, s.g, s.b, 1 / out.length, s.pixelCount || 100));
}

export function buildPreviewChartsSvg(doc: Document, swatches: readonly PaletteColorSwatch[], vision: VisionSimulationMode): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('viewBox', '0 0 340 128');
	svg.setAttribute('width', '100%');
	svg.setAttribute('height', '128');
	svg.setAttribute('aria-label', tLocale('仿真科研图表预览', 'Scientific chart preview', doc));
	const colors = (swatches.length ? swatches : [createSwatchFromRgb(43, 108, 176, 1, 1)])
		.slice(0, 6)
		.map((s) => simulateColorVision(s.r, s.g, s.b, vision).hex);
	const add = (tag: string, attrs: Record<string, string>) => {
		const el = doc.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
		svg.appendChild(el);
	};
	// Left mini line chart
	add('rect', { x: '2', y: '2', width: '164', height: '124', rx: '6', fill: '#fff', stroke: 'rgba(15,23,42,0.1)' });
	add('path', { d: 'M20 14 V108 H156', fill: 'none', stroke: '#334155', 'stroke-width': '1.2' });
	colors.forEach((hex, idx) => {
		const pts: string[] = [];
		for (let i = 0; i <= 16; i++) {
			const t = i / 16;
			const x = 22 + t * 130;
			const y = 98 - Math.exp(-t * (1.4 + idx * 0.35)) * (68 - idx * 8) - Math.sin(t * 6.5 + idx) * 6;
			pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
		}
		add('path', { d: pts.join(' '), fill: 'none', stroke: hex, 'stroke-width': '2', 'stroke-linecap': 'round' });
	});
	// Right mini grouped bar chart
	add('rect', { x: '174', y: '2', width: '164', height: '124', rx: '6', fill: '#fff', stroke: 'rgba(15,23,42,0.1)' });
	add('path', { d: 'M190 14 V108 H328', fill: 'none', stroke: '#334155', 'stroke-width': '1.2' });
	const step = Math.floor(126 / Math.max(1, colors.length));
	const bw = Math.max(10, Math.min(20, step - 5));
	colors.forEach((hex, idx) => {
		const bh = 32 + ((idx * 23 + 28) % 54);
		const x = 198 + idx * step;
		const y = 108 - bh;
		add('rect', { x: String(x), y: String(y), width: String(bw), height: String(bh), rx: '2', fill: hex });
		const cx = x + bw / 2;
		add('path', { d: `M${cx} ${y - 6} V${y + 5}`, stroke: '#1e293b', 'stroke-width': '1.1' });
	});
	return svg;
}
