import { tLocale } from '../../kernel/locale.ts';
import { COLOR_REFINE_ALGORITHMS, oklabToRgb, type ColorRefineAlgorithm } from './color-palette-algorithms.ts';
import { parseHexColor } from './color-palette-charts.ts';
import {
	createSwatchFromRgb,
	formatColorCode,
	relativeLuminance,
	type ColorCodeFormat,
	type PaletteColorSwatch,
} from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { oklabDistance, rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export type InspectorModeTab = 'single' | 'global';

export interface StudioInspectorInput {
	readonly tab: InspectorModeTab;
	readonly onSwitchTab: (tab: InspectorModeTab) => void;
	readonly index: number;
	readonly total: number;
	readonly swatch: PaletteColorSwatch;
	readonly allSwatches: readonly PaletteColorSwatch[];
	readonly onSelectSibling: (orderedPos: number) => void;
	readonly locked: boolean;
	readonly format: ColorCodeFormat;
	readonly vision: VisionSimulationMode;
	readonly algorithm: ColorRefineAlgorithm;
	readonly lShift: number;
	readonly sShift: number;
	readonly hShift: number;
	readonly onUpdateSingle: (next: PaletteColorSwatch) => void;
	readonly onToggleLock: () => void;
	readonly onCopy: (text: string, feedback: string) => void;
	readonly onSelectAlgorithm: (algo: ColorRefineAlgorithm) => void;
	readonly onBakeAlgorithm: () => void;
	readonly onGlobalTune: (axis: 'l' | 's' | 'h', value: number) => void;
	readonly onUndo: () => void;
	readonly onRedo: () => void;
	readonly onResetGlobal: () => void;
}

function contrastRatio(lumA: number, lumB: number): number {
	return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

function buildFromLch(L: number, C: number, hueDeg: number, base: PaletteColorSwatch): PaletteColorSwatch {
	const rad = (hueDeg * Math.PI) / 180;
	const rgb = oklabToRgb(Math.max(0.18, Math.min(0.92, L)), Math.cos(rad) * C, Math.sin(rad) * C);
	return createSwatchFromRgb(rgb.r, rgb.g, rgb.b, base.ratio, base.pixelCount);
}

function ensureWhiteContrast(swatch: PaletteColorSwatch, minRatio = 3.5): PaletteColorSwatch {
	if (contrastRatio(1, swatch.luminance) >= minRatio) return swatch;
	const lab = rgbToOklab(swatch.r, swatch.g, swatch.b);
	const C = Math.hypot(lab.a, lab.b);
	const H = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
	let L = lab.L;
	for (let i = 0; i < 14; i++) {
		L = Math.max(0.22, L - 0.04);
		const cand = buildFromLch(L, C, H, swatch);
		if (contrastRatio(1, cand.luminance) >= minRatio) return cand;
	}
	return buildFromLch(L, C, H, swatch);
}

function makeGradSlider(
	doc: Document,
	label: string,
	min: number,
	max: number,
	val: number,
	unit: string,
	gradient: string | null,
	onInput: (v: number) => void,
): HTMLElement {
	const line = createHtmlEl(doc, 'div', 'zbf-a1-grad-line');
	const top = createHtmlEl(doc, 'div', 'zbf-a1-slider-top');
	const valEl = createHtmlEl(doc, 'span', 'zbf-a1-insp-val', `${Math.round(val)}${unit}`);
	top.append(createHtmlEl(doc, 'span', '', label), valEl);
	const trackWrap = createHtmlEl(doc, 'div', gradient ? 'zbf-a1-grad-track' : 'zbf-a1-grad-track zbf-a1-neutral-track');
	if (gradient) trackWrap.style.setProperty('background', gradient, 'important');
	const slider = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
	slider.type = 'range'; slider.className = 'zbf-a1-grad-range';
	slider.min = String(min); slider.max = String(max); slider.value = String(Math.round(val));
	slider.addEventListener('input', () => {
		const num = Number(slider.value);
		valEl.textContent = `${Math.round(num)}${unit}`;
		onInput(num);
	});
	trackWrap.appendChild(slider);
	line.append(top, trackWrap);
	return line;
}

export function buildSelectedColorInspector(doc: Document, input: StudioInspectorInput): HTMLElement {
	const card = createHtmlEl(doc, 'section', 'zbf-a1-panel-card zbf-a1-insp');
	const head = createHtmlEl(doc, 'div', 'zbf-a1-panel-head');
	const tabSeg = createHtmlEl(doc, 'div', 'zbf-a1-seg');
	const mkTab = (id: InspectorModeTab, label: string) => {
		const b = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		b.type = 'button'; b.className = 'zbf-a1-seg-btn'; b.textContent = label;
		b.setAttribute('data-insp-tab', id);
		b.setAttribute('aria-pressed', String(input.tab === id));
		b.addEventListener('click', () => { if (input.tab !== id) input.onSwitchTab(id); });
		return b;
	};
	tabSeg.append(
		mkTab('single', tLocale(`单色精修 #${input.index + 1}`, `Swatch #${input.index + 1}`, doc)),
		mkTab('global', tLocale('全局算法与调色', 'Global & Algorithm', doc)),
	);
	head.appendChild(tabSeg);

	const body = createHtmlEl(doc, 'div', 'zbf-a1-panel-body');

	if (input.tab === 'single') {
		const { swatch, locked, format, vision } = input;
		const lab = rgbToOklab(swatch.r, swatch.g, swatch.b);
		const chroma = Math.hypot(lab.a, lab.b);
		const hueDeg = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
		const simHex = simulateColorVision(swatch.r, swatch.g, swatch.b, vision).hex;
		const crWhite = contrastRatio(1, relativeLuminance(swatch.r, swatch.g, swatch.b));
		const crBlack = contrastRatio(relativeLuminance(swatch.r, swatch.g, swatch.b), 0);

		const headTools = createHtmlEl(doc, 'div', 'zbf-a1-tuner-acts');
		const lockBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		lockBtn.type = 'button'; lockBtn.className = 'zbf-a1-icon-btn';
		lockBtn.title = locked ? tLocale('解锁该色', 'Unlock', doc) : tLocale('锁定该色', 'Lock', doc);
		lockBtn.appendChild(createStudioIcon(doc, locked ? 'lock' : 'unlock', 13));
		lockBtn.addEventListener('click', input.onToggleLock);
		const copyBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		copyBtn.type = 'button'; copyBtn.className = 'zbf-a1-icon-btn';
		copyBtn.title = tLocale('复制色号', 'Copy color code', doc);
		copyBtn.appendChild(createStudioIcon(doc, 'copy', 13));
		copyBtn.addEventListener('click', () => {
			const code = formatColorCode(swatch, format);
			input.onCopy(code, tLocale(`已复制 ${code}`, `Copied ${code}`, doc));
		});
		headTools.append(lockBtn, copyBtn);
		head.appendChild(headTools);

		// Swatch + HEX + Readout
		const topRow = createHtmlEl(doc, 'div', 'zbf-a1-insp-top');
		const chip = createHtmlEl(doc, 'div', 'zbf-a1-insp-swatch');
		chip.style.setProperty('background-color', simHex, 'important');
		const fields = createHtmlEl(doc, 'div', 'zbf-a1-insp-fields');
		const hexRow = createHtmlEl(doc, 'div', 'zbf-a1-insp-hex-row');
		const hexInput = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		hexInput.type = 'text'; hexInput.className = 'zbf-a1-insp-hex'; hexInput.value = swatch.hex;
		hexInput.addEventListener('change', () => {
			const parsed = parseHexColor(hexInput.value);
			if (parsed) input.onUpdateSingle(createSwatchFromRgb(parsed.r, parsed.g, parsed.b, swatch.ratio, swatch.pixelCount));
			else hexInput.value = swatch.hex;
		});
		hexRow.append(hexInput, createHtmlEl(doc, 'span', 'zbf-a1-insp-meta', `OKLab(${Math.round(lab.L * 100)}, ${lab.a.toFixed(2)}, ${lab.b.toFixed(2)})`));
		fields.append(hexRow, createHtmlEl(doc, 'div', 'zbf-a1-insp-meta', `${swatch.rgb} · ${swatch.hsl}`));
		topRow.append(chip, fields);

		const crRow = createHtmlEl(doc, 'div', 'zbf-a1-insp-cr-row');
		const crBadges = createHtmlEl(doc, 'div', 'zbf-a1-cr-badges');
		crBadges.append(
			createHtmlEl(doc, 'span', `zbf-a1-cr-pill ${crWhite >= 3 ? 'is-good' : 'is-warn'}`, `${tLocale('白底', 'W')} ${crWhite.toFixed(1)}:1`),
			createHtmlEl(doc, 'span', 'zbf-a1-cr-pill', `${tLocale('黑底', 'B')} ${crBlack.toFixed(1)}:1`),
		);
		const fixCrBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		fixCrBtn.type = 'button'; fixCrBtn.className = 'zbf-a1-link-act';
		fixCrBtn.textContent = tLocale('白底合规 ≥3.5', 'Enforce ≥3.5:1', doc);
		fixCrBtn.addEventListener('click', () => input.onUpdateSingle(ensureWhiteContrast(swatch, 3.5)));
		crRow.append(crBadges, fixCrBtn);

		// 3 Gradient Sliders
		let curL = lab.L, curC = chroma, curH = hueDeg;
		const darkEnd = buildFromLch(0.20, curC, curH, swatch).hex;
		const midL = buildFromLch(0.58, curC, curH, swatch).hex;
		const lightEnd = buildFromLch(0.90, curC * 0.65, curH, swatch).hex;
		const grayEnd = buildFromLch(curL, 0.0, curH, swatch).hex;
		const vividEnd = buildFromLch(curL, 0.24, curH, swatch).hex;
		const sliders = createHtmlEl(doc, 'div', 'zbf-a1-sliders');
		sliders.append(
			makeGradSlider(doc, tLocale('感知明度 L', 'Lightness L', doc), 18, 92, curL * 100, '%', `linear-gradient(90deg, ${darkEnd}, ${midL}, ${lightEnd})`, (v) => {
				curL = v / 100; input.onUpdateSingle(buildFromLch(curL, curC, curH, swatch));
			}),
			makeGradSlider(doc, tLocale('感知色度 C', 'Chroma C', doc), 0, 100, Math.min(100, (curC / 0.28) * 100), '%', `linear-gradient(90deg, ${grayEnd}, ${vividEnd})`, (v) => {
				curC = (v / 100) * 0.28; input.onUpdateSingle(buildFromLch(curL, curC, curH, swatch));
			}),
			makeGradSlider(doc, tLocale('感知色相 H', 'Hue H', doc), 0, 360, curH, '°', 'linear-gradient(90deg, #dc4c4c, #d99b26, #3ca65c, #289eb8, #4f64d8, #c44ca8, #dc4c4c)', (v) => {
				curH = v; input.onUpdateSingle(buildFromLch(curL, curC, curH, swatch));
			}),
		);

		// 5 Equal Horizon Variants
		const varSec = createHtmlEl(doc, 'div', 'zbf-a1-sliders');
		varSec.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-sec-head', tLocale('单色科学派生（点击替换）', 'Scientific Variants', doc)));
		const variants: ReadonlyArray<{ label: string; next: PaletteColorSwatch }> = [
			{ label: tLocale('深阶', 'Dark', doc), next: buildFromLch(curL - 0.12, curC, curH, swatch) },
			{ label: tLocale('浅阶', 'Light', doc), next: buildFromLch(curL + 0.12, curC, curH, swatch) },
			{ label: tLocale('合规', 'AA+', doc), next: ensureWhiteContrast(swatch, 3.8) },
			{ label: tLocale('柔化', 'Mute', doc), next: buildFromLch(curL, curC * 0.72, curH, swatch) },
			{ label: tLocale('互补', 'Comp', doc), next: buildFromLch(curL, curC, (curH + 180) % 360, swatch) },
		];
		const varGrid = createHtmlEl(doc, 'div', 'zbf-a1-var-grid');
		for (const v of variants) {
			const vb = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			vb.type = 'button'; vb.className = 'zbf-a1-var-btn'; vb.title = `${v.label} · ${v.next.hex}`;
			const dot = createHtmlEl(doc, 'span', 'zbf-a1-var-dot');
			dot.style.setProperty('background-color', simulateColorVision(v.next.r, v.next.g, v.next.b, vision).hex, 'important');
			vb.append(dot, createHtmlEl(doc, 'span', 'zbf-a1-var-name', v.label));
			vb.addEventListener('click', () => input.onUpdateSingle(v.next));
			varGrid.appendChild(vb);
		}
		varSec.appendChild(varGrid);

		// Perceptual Pairwise OKLab ΔE Matrix against sibling swatches
		const deSec = createHtmlEl(doc, 'div', 'zbf-a1-sliders');
		deSec.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-sec-head', tLocale('与其他色柱感知色差 (OKLab ΔE ≥ 0.08 为佳)', 'Pairwise Perceptual ΔE (≥ 0.08 ideal)', doc)));
		const deGrid = createHtmlEl(doc, 'div', 'zbf-a1-de-grid');
		input.allSwatches.forEach((other, pos) => {
			if (pos === input.index) return;
			const dist = oklabDistance(swatch, other);
			const pill = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			pill.type = 'button';
			pill.className = `zbf-a1-de-pill ${dist < 0.08 ? 'is-warn' : ''}`;
			pill.title = tLocale(`点击切换至 #${String(pos + 1).padStart(2, '0')} (${other.hex})`, `Inspect #${String(pos + 1).padStart(2, '0')} (${other.hex})`, doc);
			const dot = createHtmlEl(doc, 'span', 'zbf-a1-de-dot');
			dot.style.setProperty('background-color', simulateColorVision(other.r, other.g, other.b, vision).hex, 'important');
			pill.append(
				dot,
				createHtmlEl(doc, 'span', 'zbf-a1-de-idx', `#${String(pos + 1).padStart(2, '0')}`),
				createHtmlEl(doc, 'span', 'zbf-a1-de-val', dist.toFixed(2)),
			);
			pill.addEventListener('click', () => input.onSelectSibling(pos));
			deGrid.appendChild(pill);
		});
		deSec.appendChild(deGrid);
		body.append(topRow, crRow, sliders, varSec, deSec);
	} else {
		// Global Algorithm & Tuning Tab
		const headTools = createHtmlEl(doc, 'div', 'zbf-a1-tuner-acts');
		const mkIconAct = (icon: 'undo' | 'redo', title: string, fn: () => void) => {
			const b = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			b.type = 'button'; b.className = 'zbf-a1-icon-btn'; b.title = title;
			b.appendChild(createStudioIcon(doc, icon, 13));
			b.addEventListener('click', fn);
			return b;
		};
		const resetBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		resetBtn.type = 'button'; resetBtn.className = 'zbf-a1-link-act';
		resetBtn.textContent = tLocale('重置', 'Reset', doc);
		resetBtn.addEventListener('click', input.onResetGlobal);
		headTools.append(mkIconAct('undo', tLocale('撤销', 'Undo', doc), input.onUndo), mkIconAct('redo', tLocale('重做', 'Redo', doc), input.onRedo), resetBtn);
		head.appendChild(headTools);

		const algoHead = createHtmlEl(doc, 'div', 'zbf-a1-sec-head');
		algoHead.appendChild(createHtmlEl(doc, 'span', '', tLocale('科研色彩优化算法（锁定色不受影响）', 'Color Optimization Algorithm', doc)));
		if (input.algorithm !== 'raw') {
			const bakeBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			bakeBtn.type = 'button'; bakeBtn.className = 'zbf-a1-link-act';
			bakeBtn.textContent = tLocale('固化到色卡', 'Apply', doc);
			bakeBtn.addEventListener('click', input.onBakeAlgorithm);
			algoHead.appendChild(bakeBtn);
		}
		const algoGrid = createHtmlEl(doc, 'div', 'zbf-a1-algo-grid');
		for (const spec of COLOR_REFINE_ALGORITHMS) {
			const pill = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			pill.type = 'button'; pill.className = 'zbf-a1-algo-pill';
			pill.setAttribute('aria-pressed', String(input.algorithm === spec.id));
			pill.textContent = tLocale(spec.nameZh, spec.nameEn, doc);
			pill.addEventListener('click', () => input.onSelectAlgorithm(spec.id));
			algoGrid.appendChild(pill);
		}
		const curSpec = COLOR_REFINE_ALGORITHMS.find((s) => s.id === input.algorithm) ?? COLOR_REFINE_ALGORITHMS[0];
		const algoDesc = createHtmlEl(doc, 'div', 'zbf-a1-algo-desc', tLocale(curSpec.descZh, curSpec.descEn, doc));

		const sliders = createHtmlEl(doc, 'div', 'zbf-a1-sliders');
		sliders.append(
			makeGradSlider(doc, tLocale('整体明度偏移', 'Global Lightness', doc), -25, 25, input.lShift, '%', null, (v) => input.onGlobalTune('l', v)),
			makeGradSlider(doc, tLocale('整体色度增强', 'Global Chroma', doc), -35, 45, input.sShift, '%', null, (v) => input.onGlobalTune('s', v)),
			makeGradSlider(doc, tLocale('整体色相旋转', 'Global Hue', doc), -180, 180, input.hShift, '°', 'linear-gradient(90deg, #4f64d8, #c44ca8, #dc4c4c, #d99b26, #3ca65c, #289eb8, #4f64d8)', (v) => input.onGlobalTune('h', v)),
		);
		body.append(algoHead, algoGrid, algoDesc, sliders);
	}

	card.append(head, body);
	return card;
}
