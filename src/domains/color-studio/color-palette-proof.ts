import { tLocale } from '../../kernel/locale.ts';
import { applyRefinementAlgorithm } from './color-palette-algorithms.ts';
import { mountResponsiveScientificChart, type ProofChart } from './color-palette-charts.ts';
import { relativeLuminance, type PaletteColorSwatch } from './color-palette-extract.ts';
import { autoFixCvdPalette, evaluatePaletteDiagnostics, harmonizePalette, matchJournalPalette } from './color-palette-recommend.ts';
import { oklabDistance, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import {
	analyzePerceptualMetrics,
	buildDeltaEMatrix,
	computeBoostedContrastSwatch,
	computeSeparatedPairSwatches,
} from './color-palette-perceptual.ts';
import { buildLightnessPlot, buildOklabVectorscopeSvg, updateVectorscopeChord } from './color-palette-vectorscope.ts';
import { createHtmlEl } from './color-palette-view.ts';

interface ProofOptions {
	readonly vision: VisionSimulationMode;
	readonly showOriginal: boolean;
	readonly darkPlot: boolean;
	readonly original: readonly PaletteColorSwatch[];
	readonly active: number;
	readonly locked?: readonly boolean[];
	readonly onSelect: (pos: number) => void;
	readonly onCancel?: () => void;
	readonly onUpdateColor?: (pos: number, next: PaletteColorSwatch, preview: boolean) => void;
	readonly onApplyFixes?: (updates: ReadonlyArray<{ pos: number; swatch: PaletteColorSwatch }>) => void;
	readonly onToggleDarkPlot: () => void;
	readonly onCompare: () => void;
}

export function diagnoseProof(colors: readonly PaletteColorSwatch[], vision: VisionSimulationMode, dark: boolean) {
	const simulated = colors.map((s) => simulateColorVision(s.r, s.g, s.b, vision));
	const paper = dark ? relativeLuminance(17, 22, 34) : 1;
	let weakest = 0, contrast = Infinity;
	let closest: { a: number; b: number; distance: number } | undefined;
	for (const [i, color] of simulated.entries()) {
		const y = relativeLuminance(color.r, color.g, color.b);
		const ratio = (Math.max(y, paper) + .05) / (Math.min(y, paper) + .05);
		if (ratio < contrast) { weakest = i; contrast = ratio; }
		for (let j = i + 1; j < simulated.length; j++) {
			const distance = oklabDistance(color, simulated[j]);
			if (!closest || distance < closest.distance) closest = { a: i, b: j, distance };
		}
	}
	return { simulated, closest, weakest, contrast };
}

const number = (i: number) => String(i + 1).padStart(2, '0');
function button(doc: Document, cls: string, text: string, run: () => void) {
	const b = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
	b.type = 'button'; b.className = 'zbf-a1-' + cls; b.textContent = text;
	b.addEventListener('click', run);
	return b;
}

function legend(doc: Document, colors: readonly PaletteColorSwatch[], opts: ProofOptions) {
	const row = createHtmlEl(doc, 'div', 'zbf-a1-legend');
	const simulated = colors.map((s) => simulateColorVision(s.r, s.g, s.b, opts.vision));
	const keys = createHtmlEl(doc, 'div', 'zbf-a1-keys');
	simulated.forEach((s, i) => {
		const key = button(doc, 'key', number(i), () => {
			opts.onSelect(i);
			doc.querySelector<HTMLElement>('#zbf-palette-lib-page .zbf-a1-key[aria-pressed="true"]')?.focus({ preventScroll: true });
		});
		key.setAttribute('aria-pressed', String(!opts.showOriginal && i === opts.active));
		key.title = colors[i].hex + (opts.vision === 'normal' ? '' : ' → ' + s.hex);
		key.style.setProperty('--sample', s.hex);
		keys.appendChild(key);
	});
	if (opts.showOriginal) {
		row.appendChild(createHtmlEl(doc, 'strong', '', tLocale('原稿校样', 'Original proof', doc)));
		keys.querySelectorAll('button').forEach((b) => { b.disabled = true; });
	}
	row.appendChild(keys);
	return row;
}

export function buildPerceptualSpace(
	doc: Document,
	colors: readonly PaletteColorSwatch[],
	opts: Pick<ProofOptions, 'active' | 'vision' | 'darkPlot' | 'showOriginal' | 'locked' | 'onSelect' | 'onCancel' | 'onUpdateColor' | 'onApplyFixes'>,
) {
	const area = createHtmlEl(doc, 'section', 'zbf-a1-scope-box');
	const metrics = analyzePerceptualMetrics(colors, opts.vision, opts.darkPlot);
	const active = opts.showOriginal ? -1 : opts.active;
	const current = metrics.entries[active];
	const editable = !opts.showOriginal && opts.vision === 'normal';
	const plotOptions = { ...opts, active, onUpdateColor: editable ? opts.onUpdateColor : undefined };
	const wheel = createHtmlEl(doc, 'div', 'zbf-a1-wheel');
	const head = createHtmlEl(doc, 'div', 'zbf-a1-sec-head');
	head.append(
		createHtmlEl(doc, 'span', '', tLocale('OKLab 色相与色度', 'OKLab hue & chroma', doc)),
		createHtmlEl(doc, 'span', 'zbf-a1-scope-sub', current ? '#' + current.id : ''),
	);
	const scopeSvg = buildOklabVectorscopeSvg(doc, metrics, plotOptions);
	const stats = current
		? `C ${current.C.toFixed(3)}   H ${current.C < .001 ? '—' : Math.round(current.h) % 360 + '°'}`
		: `C̄ ${metrics.avgC.toFixed(2)}   ΔH ${metrics.hueCoverage}°`;
	wheel.append(head, scopeSvg, createHtmlEl(doc, 'div', 'zbf-a1-wheel-readout', stats));
	wheel.title = tLocale('角度表示色相，半径表示色度。虚线轮廓是所选明度的 sRGB 色域。', 'Angle shows hue, radius shows chroma. The outline marks the sRGB gamut at the selected lightness.', doc);
	const light = createHtmlEl(doc, 'div', 'zbf-a1-light-box');
	const lightHead = createHtmlEl(doc, 'div', 'zbf-a1-sec-head');
	lightHead.append(
		createHtmlEl(doc, 'span', '', tLocale('感知明度 L% 与图底对比', 'Lightness L% & contrast', doc)),
		createHtmlEl(doc, 'span', 'zbf-a1-scope-sub', `ΔL ${Math.round(metrics.lSpan * 100)}%`),
	);
	light.append(lightHead, buildLightnessPlot(doc, metrics, plotOptions));
	for (const source of [wheel, light]) {
		const peer = source === light ? wheel : light;
		source.querySelectorAll('[data-pos]').forEach((el) => {
			const highlight = (on: boolean) => {
				peer.querySelector('[data-pos="' + el.getAttribute('data-pos') + '"]')?.setAttribute('data-paired', String(on));
			};
			el.addEventListener('pointerenter', () => highlight(true));
			el.addEventListener('pointerleave', () => highlight(false));
		});
	}
	const matrixBox = metrics.entries.length <= 2 ? null : buildDeltaEMatrix(doc, metrics, {
		active, disabled: opts.showOriginal, onSelect: opts.onSelect,
		onHoverPair: (pair) => {
			updateVectorscopeChord(scopeSvg, pair);
			for (const part of [wheel, light]) part.querySelectorAll('[data-pos]').forEach((el) => {
				el.setAttribute('data-paired', String(pair?.includes(Number(el.getAttribute('data-pos'))) ?? false));
			});
		},
	});

	const { entries, closest, weakest, contrast } = metrics;
	const checks = createHtmlEl(doc, 'div', 'zbf-a1-checks');
	checks.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-sec-head', opts.showOriginal
		? tLocale('原稿分析', 'Original analysis', doc) : tLocale('配色检查', 'Palette checks', doc)));
	const samples = (indices: number[]) => {
		const strip = createHtmlEl(doc, 'span', 'zbf-a1-samples');
		for (const i of indices) {
			const sample = createHtmlEl(doc, 'span', '');
			sample.style.setProperty('background-color', entries[i]?.sim.hex || '#888');
			strip.appendChild(sample);
		}
		return strip;
	};
	if (closest) {
		const { a, b, distance } = closest;
		const row = createHtmlEl(doc, 'div', 'zbf-a1-check-row');
		row.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-check-title', tLocale('最近色对', 'Closest pair', doc)));
		const pair = button(doc, 'check', '', () => opts.onSelect(opts.active === a ? b : a));
		pair.append(samples([a, b]), createHtmlEl(doc, 'span', '', number(a) + ' / ' + number(b)),
			createHtmlEl(doc, 'strong', '', 'ΔE ' + distance.toFixed(3)));
		pair.title = tLocale('当前视图的最小 OKLab 色差，点击交替检查这两色', 'Minimum OKLab distance in this view. Click to alternate between the two colors.', doc);
		pair.setAttribute('data-warn', String(distance < 0.08));
		pair.addEventListener('pointerenter', () => updateVectorscopeChord(scopeSvg, [a, b]));
		pair.addEventListener('pointerleave', () => updateVectorscopeChord(scopeSvg, null));
		row.appendChild(pair);
		if (editable && opts.onApplyFixes && distance < 0.08 && !(opts.locked?.[a] && opts.locked?.[b])) {
			const fix = button(doc, 'fix-btn', tLocale('拉开色差', 'Separate', doc), () => {
				const updates = computeSeparatedPairSwatches(colors, a, b, opts.locked);
				if (updates.length) opts.onApplyFixes!(updates);
			});
			fix.title = tLocale('在 OKLab 空间自动拉开该碰撞色对', 'Separate colliding pair in OKLab space', doc);
			row.appendChild(fix);
		}
		checks.appendChild(row);
	}
	const crRow = createHtmlEl(doc, 'div', 'zbf-a1-check-row');
	crRow.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-check-title', tLocale('最低图底对比', 'Lowest contrast', doc)));
	const cr = button(doc, 'check', '', () => opts.onSelect(weakest));
	cr.append(samples([weakest]), createHtmlEl(doc, 'span', '', number(weakest) + (opts.darkPlot ? tLocale(' 深色底', ' dark', doc) : tLocale(' 白底', ' white', doc))),
		createHtmlEl(doc, 'strong', '', contrast.toFixed(1) + ':1'));
	cr.title = tLocale('点击检查与当前图底对比最弱的颜色', 'Inspect the weakest contrast against the plot background', doc);
	cr.setAttribute('data-warn', String(contrast < 3));
	crRow.appendChild(cr);
	if (editable && opts.onApplyFixes && contrast < 3 && !opts.locked?.[weakest] && colors[weakest]) {
		const fix = button(doc, 'fix-btn', tLocale('提升至 3.2∶1', 'Boost to 3.2∶1', doc), () => {
			opts.onApplyFixes!([{ pos: weakest, swatch: computeBoostedContrastSwatch(colors[weakest], opts.darkPlot, 3.2) }]);
		});
		fix.title = tLocale('调整明度使该色对当前图底对比度达到 3.2:1', 'Adjust lightness to reach 3.2:1 contrast against canvas', doc);
		crRow.appendChild(fix);
	}
	checks.appendChild(crRow);
	if (opts.showOriginal) checks.querySelectorAll('button').forEach((b) => { b.disabled = true; });
	if (matrixBox) area.append(wheel, light, matrixBox, checks);
	else {
		area.setAttribute('data-compact', 'true');
		area.append(wheel, light, checks);
	}
	return area;
}

export function buildPublicationProofingPanel(doc: Document, effectiveSwatches: readonly PaletteColorSwatch[], opts: ProofOptions): HTMLElement {
	const rightPanel = createHtmlEl(doc, 'section', 'zbf-a1-panel-card zbf-a1-proof');
	const labHead = createHtmlEl(doc, 'div', 'zbf-a1-panel-head');
	const title = createHtmlEl(doc, 'span', 'zbf-a1-panel-title', tLocale('图表校样', 'Figure proof', doc));
	title.appendChild(createHtmlEl(doc, 'small', '', tLocale('模拟数据', 'Sample data', doc)));
	const controls = createHtmlEl(doc, 'div', 'zbf-a1-top-controls');
	const original = opts.showOriginal;
	const bg = button(doc, 'btn zbf-a1-plot-bg-btn', opts.darkPlot ? tLocale('深色底', 'Dark', doc) : tLocale('白色底', 'White', doc), opts.onToggleDarkPlot);
	bg.setAttribute('aria-pressed', String(opts.darkPlot));
	const compare = button(doc, 'btn zbf-a1-compare', original ? tLocale('返回精修', 'Show edits', doc) : tLocale('查看原稿', 'Show original', doc), opts.onCompare);
	compare.setAttribute('aria-pressed', String(original));
	controls.append(compare, bg);
	labHead.append(title, controls);
	const labBody = createHtmlEl(doc, 'div', 'zbf-a1-panel-body zbf-a1-lab-body');
	const palette = original ? opts.original : effectiveSwatches;
	const keyRow = legend(doc, palette, opts);
	labHead.insertBefore(keyRow, controls);
	const specs: [ProofChart, string][] = [
		['line', tLocale('错位光谱', 'Offset spectra', doc)], ['scatter', tLocale('聚类散点', 'Cluster scatter', doc)],
	];
	const charts = createHtmlEl(doc, 'div', 'zbf-a1-charts');
	for (const [type, caption] of specs) {
		const frame = createHtmlEl(doc, 'div', 'zbf-a1-chart-slot');
		frame.setAttribute('data-dark-plot', String(opts.darkPlot));
		frame.setAttribute('data-original', String(original));
		const cap = createHtmlEl(doc, 'div', 'zbf-a1-chart-cap');
		cap.append(createHtmlEl(doc, 'span', '', caption), createHtmlEl(doc, 'span', 'zbf-a1-chart-meta',
			type === 'line' ? tLocale('拉曼位移 / cm⁻¹', 'Raman shift / cm⁻¹', doc) : 'PC1 × PC2'));
		const box = createHtmlEl(doc, 'div', 'zbf-a1-svg-box');
		mountResponsiveScientificChart(doc, box, palette, opts.vision, type, true);
		if (!original) {
			box.title = tLocale('点击光谱线或散点簇精修对应颜色', 'Select a trace or cluster to edit its color', doc);
			box.addEventListener('click', (ev) => {
				const series = (ev.target as Element).closest('[data-series]');
				if (series) opts.onSelect(Number(series.getAttribute('data-series')));
			});
		}
		frame.append(cap, box);
		charts.appendChild(frame);
	}
	// Hover or keyboard focus isolates the same series on both plots without editing the palette.
	keyRow.querySelectorAll('.zbf-a1-key').forEach((key, i) => {
		const isolate = (enabled: boolean) => {
			charts.querySelectorAll('[data-series]').forEach((g) => {
				g.setAttribute('opacity', enabled && g.getAttribute('data-series') !== String(i) ? '.2' : '1');
			});
		};
		key.addEventListener('pointerenter', () => isolate(true));
		key.addEventListener('pointerleave', () => isolate(false));
		key.addEventListener('focus', () => isolate(true));
		key.addEventListener('blur', () => isolate(false));
	});
	labBody.append(charts);
	rightPanel.append(buildPerceptualSpace(doc, palette, opts), labHead, labBody);
	return rightPanel;
}

export function buildRecommendations(doc: Document, effectiveSwatches: readonly PaletteColorSwatch[],
	opts: { vision: VisionSimulationMode; onLoadRecommendation: (colors: readonly PaletteColorSwatch[], label: string) => void }): HTMLElement {
	const matched = matchJournalPalette(effectiveSwatches);
	const proposed = applyRefinementAlgorithm(effectiveSwatches.map((swatch) => ({ swatch, locked: false })), 'cvd-safe');
	const alternative = autoFixCvdPalette(effectiveSwatches);
	const fixed = evaluatePaletteDiagnostics(proposed).cvdScore >= evaluatePaletteDiagnostics(alternative).cvdScore ? proposed : alternative;
	const recs = [
		{ name: matched.preset.name, tag: matched.similarity + '%', swatches: matched.preset.swatches },
		{ name: tLocale('色觉优化', 'CVD variant', doc), tag: 'CVD ' + evaluatePaletteDiagnostics(fixed).cvdScore, swatches: fixed },
		{ name: tLocale('黄金角序列', 'Golden angle', doc), tag: tLocale('6 色', '6C', doc), swatches: harmonizePalette(effectiveSwatches, 6) },
	];
	const recGrid = createHtmlEl(doc, 'div', 'zbf-a1-rec-grid');
	for (const rec of recs) {
		const card = button(doc, 'rec-card', '', () => opts.onLoadRecommendation(rec.swatches, rec.name));
		card.title = tLocale('载入新色板，可撤销', 'Load replacement palette, undo available', doc);
		const top = createHtmlEl(doc, 'div', 'zbf-a1-rec-top');
		top.append(createHtmlEl(doc, 'span', '', rec.name), createHtmlEl(doc, 'span', 'zbf-a1-rec-tag', rec.tag));
		const bar = createHtmlEl(doc, 'div', 'zbf-a1-rec-bar');
		for (const sw of rec.swatches) {
			const sample = createHtmlEl(doc, 'span', 'zbf-a1-rec-seg');
			sample.style.setProperty('background-color', simulateColorVision(sw.r, sw.g, sw.b, opts.vision).hex, 'important');
			bar.appendChild(sample);
		}
		card.append(top, bar);
		recGrid.appendChild(card);
	}
	const section = createHtmlEl(doc, 'div', 'zbf-a1-rec-sec');
	section.append(createHtmlEl(doc, 'div', 'zbf-a1-sec-head', tLocale('推荐配色', 'Suggestions', doc)), recGrid);
	return section;
}
