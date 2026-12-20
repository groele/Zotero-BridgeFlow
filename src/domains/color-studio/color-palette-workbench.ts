import { tLocale } from '../../kernel/locale.ts';
import { applyRefinementAlgorithm, type ColorRefineAlgorithm } from './color-palette-algorithms.ts';
import {
	getEffectiveOrdered, releaseCharts,
	parseHexColor,
	type EditablePaletteSwatch,
} from './color-palette-charts.ts';
export { applyGlobalTune, getEffectiveOrdered, parseHexColor, type EditablePaletteSwatch } from './color-palette-charts.ts';
import {
	createSwatchFromRgb,
	formatColorCode,
	relativeLuminance,
	type ColorCodeFormat,
	type PaletteColorSwatch,
	type PaletteSortMode,
} from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { buildSwatchValues } from './color-palette-swatch-values.ts';
import { buildSelectedColorInspector, type InspectorModeTab } from './color-palette-inspector.ts';
import { evaluatePaletteDiagnostics, harmonizePalette } from './color-palette-recommend.ts';
import { rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { buildOklabInterpolatedRamp, purgeLowContrastBgSwatches } from './color-palette-vectorscope.ts';
import { buildPerceptualSpace, buildPublicationProofingPanel } from './color-palette-proof.ts';
import { createHtmlEl } from './color-palette-view.ts';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
export interface A1StageInput {
	readonly original: readonly PaletteColorSwatch[];
	readonly canUndo: boolean;
	readonly canRedo: boolean;
	readonly working: EditablePaletteSwatch[];
	readonly lShift: number;
	readonly sShift: number;
	readonly hShift: number;
	readonly algorithm: ColorRefineAlgorithm;
	readonly inspectorTab: InspectorModeTab;
	readonly format: ColorCodeFormat;
	readonly sortMode: PaletteSortMode;
	readonly vision: VisionSimulationMode;
	readonly showOriginal: boolean;
	readonly equalWidth: boolean;
	readonly darkPlot: boolean;
	readonly selectedSwatchIdx: number;
	readonly onSelectSwatch: (idx: number) => void;
	readonly onSwitchInspectorTab: (tab: InspectorModeTab) => void;
	readonly onToggleEqualWidth: () => void;
	readonly onToggleDarkPlot: () => void;
	readonly onCopy: (text: string, feedback: string) => void;
	readonly onMutateWorking: (bake?: boolean, select?: number) => void;
	readonly onCompare: () => void;
	readonly onLoadRecommendation: (swatches: readonly PaletteColorSwatch[], label: string) => void;
	readonly onSelectAlgorithm: (algo: ColorRefineAlgorithm) => void;
	readonly onBakeAlgorithm: () => void;
	readonly onGlobalTune: (axis: 'l' | 's' | 'h', value: number) => void;
	readonly onUndo: () => void;
	readonly onRedo: () => void;
	readonly onResetGlobal: () => void;
}
function makeMetricItem(doc: Document, dotColor: string, label: string, value: string): HTMLElement {
	const item = createHtmlEl(doc, 'div', 'zbf-a1-metric');
	const dot = createHtmlEl(doc, 'span', 'zbf-a1-dot');
	dot.style.setProperty('background-color', dotColor, 'important');
	item.append(dot, createHtmlEl(doc, 'span', 'zbf-a1-m-k', label), createHtmlEl(doc, 'span', 'zbf-a1-m-v', value));
	return item;
}
export function renderA1Stage(doc: Document, stage: HTMLElement, input: A1StageInput | null): void {
	const focused = Array.from(stage.querySelectorAll('.zbf-a1-grad-range')).findIndex((n) => n === doc.activeElement);
	const scroll = stage.querySelector('.zbf-a1-pillars')?.scrollLeft ?? 0;
	releaseCharts(stage);
	stage.textContent = '';
	if (!input || !input.working.length) {
		const empty = createHtmlEl(doc, 'div', 'zbf-a1-empty');
		empty.append(
			createHtmlEl(doc, 'div', 'zbf-a1-empty-title', tLocale('暂无选中的配色方案', 'No Palette Selected', doc)),
			createHtmlEl(doc, 'div', '', tLocale('在 PDF 阅读器侧栏收藏插图配色，或从左侧「顶刊标准库」选择任意色板开始精修与图表校样。', 'Save palettes from the PDF reader sidebar or select a preset under Journals on the left.', doc)),
		);
		stage.appendChild(empty);
		return;
	}
	const ordered = getEffectiveOrdered(input.working, input.lShift, input.sShift, input.sortMode, input.hShift, input.algorithm);
	const effectiveSwatches = ordered.map((x) => x.effective);
	// 1. Individual swatches and palette diagnostics
	const spectrumCard = createHtmlEl(doc, 'section', 'zbf-a1-spectrum-card');
	const bake = () => ordered.forEach((x) => { input.working[x.index].swatch = x.effective; });
	const pillarsWrap = createHtmlEl(doc, 'div', 'zbf-a1-pillars');
	pillarsWrap.setAttribute('data-format', input.format);
	ordered.forEach((entry, pos) => {
		const eff = entry.effective;
		const sim = simulateColorVision(eff.r, eff.g, eff.b, input.vision);
		const dark = relativeLuminance(sim.r, sim.g, sim.b) < .18;
		const pillar = createHtmlEl(doc, 'div', 'zbf-a1-pillar');
		pillar.setAttribute('data-active', String(entry.index === input.selectedSwatchIdx));
		pillar.setAttribute('data-locked', String(entry.locked));
		pillar.setAttribute('data-dark', String(dark));
		pillar.style.flex = input.equalWidth ? '1 1 0' : String(Math.max(1, Math.round(eff.ratio * 100)));
		pillar.style.setProperty('background-color', sim.hex, 'important');
		pillar.style.setProperty('color', dark ? '#ffffff' : '#1d1d1f', 'important');
		pillar.tabIndex = entry.index === input.selectedSwatchIdx ? 0 : -1;
		pillar.setAttribute('aria-label', tLocale('左右方向键切换颜色', 'Use arrow keys to switch colors', doc) + ' · ' + eff.hex);
		pillar.addEventListener('click', () => {
			input.onSelectSwatch(entry.index);
			stage.querySelector<HTMLElement>('.zbf-a1-pillar[data-active="true"]')?.focus({ preventScroll: true });
		});
		// Top row: tabular index + progressive disclosure monochrome SVG tools
		const topRow = createHtmlEl(doc, 'div', 'zbf-a1-pillar-head');
		const idxLabel = createHtmlEl(doc, 'span', 'zbf-a1-pillar-idx', String(pos + 1).padStart(2, '0'));
		const tools = createHtmlEl(doc, 'div', 'zbf-a1-pillar-tools');
		const lockBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		lockBtn.type = 'button'; lockBtn.className = 'zbf-a1-chip-btn zbf-a1-lock-btn';
		lockBtn.title = entry.locked ? tLocale('解锁该色', 'Unlock', doc) : tLocale('锁定该色', 'Lock', doc);
		lockBtn.appendChild(createStudioIcon(doc, entry.locked ? 'lock' : 'unlock', 12));
		lockBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			input.working[entry.index].locked = !input.working[entry.index].locked;
			input.onMutateWorking();
		});
		const rightTools = createHtmlEl(doc, 'div', 'zbf-a1-pillar-right');
		if (pos > 0 && input.sortMode !== 'darkness') {
			const leftBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			leftBtn.type = 'button'; leftBtn.className = 'zbf-a1-chip-btn';
			leftBtn.title = tLocale('左移', 'Move left', doc);
			leftBtn.appendChild(createStudioIcon(doc, 'left', 12));
			leftBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				const i = entry.index;
				if (i > 0) {
					const tmp = input.working[i - 1];
					input.working[i - 1] = input.working[i];
					input.working[i] = tmp;
					input.onMutateWorking(false, i - 1);
				}
			});
			rightTools.appendChild(leftBtn);
		}
		const picker = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		picker.type = 'color'; picker.className = 'zbf-a1-color-input'; picker.value = eff.hex;
		picker.tabIndex = -1; picker.addEventListener('click', (ev) => ev.stopPropagation());
		picker.addEventListener('change', () => {
			const rgb = parseHexColor(picker.value);
			if (!rgb) return;
			bake(); input.working[entry.index].swatch = createSwatchFromRgb(rgb.r, rgb.g, rgb.b, eff.ratio, eff.pixelCount);
			input.onMutateWorking(true);
		});
		const editBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		editBtn.type = 'button'; editBtn.className = 'zbf-a1-chip-btn';
		editBtn.title = tLocale('自由拾色', 'Pick color', doc);
		editBtn.appendChild(createStudioIcon(doc, 'picker', 12));
		editBtn.addEventListener('click', (ev) => { ev.stopPropagation(); picker.click(); });
		rightTools.appendChild(editBtn);
		if (input.working.length > 2) {
			const delBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			delBtn.type = 'button'; delBtn.className = 'zbf-a1-chip-btn';
			delBtn.title = tLocale('移除此色', 'Remove', doc);
			delBtn.appendChild(createStudioIcon(doc, 'close', 11));
			delBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				input.working.splice(entry.index, 1);
				input.onMutateWorking(false, input.selectedSwatchIdx - Number(entry.index < input.selectedSwatchIdx));
			});
			rightTools.appendChild(delBtn);
		}
		tools.append(rightTools, lockBtn);
		// Bottom code + monochrome copy icon button
		const codeLabel = formatColorCode(eff, input.format);
		const codeRow = createHtmlEl(doc, 'div', 'zbf-a1-pillar-code-row');
		const copyBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		copyBtn.type = 'button'; copyBtn.className = 'zbf-a1-chip-btn zbf-a1-copy-one-btn';
		copyBtn.title = tLocale(`复制 ${codeLabel}`, `Copy ${codeLabel}`, doc);
		copyBtn.appendChild(createStudioIcon(doc, 'copy', 11));
		const doCopyOne = (ev: Event) => {
			ev.stopPropagation();
			input.onCopy(codeLabel, tLocale(`已复制 ${codeLabel}`, `Copied ${codeLabel}`, doc));
			copyBtn.textContent = '';
			copyBtn.appendChild(createStudioIcon(doc, 'check', 12));
			setTimeout(() => {
				if (copyBtn.isConnected) { copyBtn.textContent = ''; copyBtn.appendChild(createStudioIcon(doc, 'copy', 11)); }
			}, 1100);
		};
		copyBtn.addEventListener('click', doCopyOne);
		codeRow.append(createHtmlEl(doc, 'span', 'zbf-a1-pillar-code', codeLabel), copyBtn);
		const sub = createHtmlEl(doc, 'div', 'zbf-a1-pillar-sub');
		const ratio = Math.round(eff.ratio * 100) + '%';
		const lightness = 'L' + Math.round(rgbToOklab(eff.r, eff.g, eff.b).L * 100);
		sub.append(createHtmlEl(doc, 'span', '', ratio), createHtmlEl(doc, 'span', '', lightness));
		pillar.title = [codeLabel, ratio, lightness].join(' · ');
		topRow.append(idxLabel, sub, tools);
		pillar.append(topRow, picker, codeRow);
		pillarsWrap.appendChild(pillar);
	});
	if (input.working.length < 8) {
		const addBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		addBtn.type = 'button'; addBtn.className = 'zbf-a1-add-pillar';
		addBtn.title = tLocale('新增和谐色', 'Add color', doc);
		addBtn.appendChild(createStudioIcon(doc, 'plus', 14));
		addBtn.addEventListener('click', () => {
			const extended = harmonizePalette(effectiveSwatches, Math.min(8, input.working.length + 1));
			const next = extended[extended.length - 1] ?? createSwatchFromRgb(0, 158, 115, 0.12);
			bake(); input.working.push({ swatch: next, locked: false });
			input.onMutateWorking(true, input.working.length - 1);
		});
		pillarsWrap.appendChild(addBtn);
	}
	// Integrated Telemetry Footer
	const diag = evaluatePaletteDiagnostics(effectiveSwatches);
	const health = createHtmlEl(doc, 'div', 'zbf-a1-health');
	const metrics = createHtmlEl(doc, 'div', 'zbf-a1-metrics');
	metrics.append(
		makeMetricItem(doc, diag.cvdScore >= 75 ? '#0d7a52' : diag.cvdScore >= 50 ? '#d97706' : '#c81e1e', tLocale('色觉区分', 'CVD', doc), `${diag.cvdScore}/100`),
		makeMetricItem(doc, diag.grayScore >= 65 ? '#0066cc' : '#d97706', tLocale('灰度区分', 'Gray', doc), `${diag.grayScore}/100`),
		makeMetricItem(doc, diag.minWhiteContrast >= 3 ? '#0d7a52' : '#d97706', tLocale('白底对比', 'White', doc), `${diag.minWhiteContrast.toFixed(1)}:1`),
	);
	const healthActs = createHtmlEl(doc, 'div', 'zbf-a1-top-controls');
	for (const icon of ['undo', 'redo'] as const) {
		const b = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		b.className = 'zbf-a1-icon-btn zbf-a1-' + icon;
		b.title = icon === 'undo' ? tLocale('撤销', 'Undo', doc) : tLocale('重做', 'Redo', doc);
		b.disabled = !(icon === 'undo' ? input.canUndo : input.canRedo);
		b.appendChild(createStudioIcon(doc, icon, 16));
		b.addEventListener('click', icon === 'undo' ? input.onUndo : input.onRedo);
		healthActs.appendChild(b);
	}
	const widthBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	widthBtn.type = 'button'; widthBtn.className = 'zbf-a1-btn';
	widthBtn.textContent = input.equalWidth ? tLocale('等宽', 'Equal W', doc) : tLocale('按占比', 'Ratio W', doc);
	widthBtn.title = tLocale('切换色柱等宽或面积按占比度', 'Toggle equal vs ratio width', doc);
	widthBtn.addEventListener('click', input.onToggleEqualWidth);
	const revBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	revBtn.type = 'button'; revBtn.className = 'zbf-a1-btn';
	revBtn.textContent = tLocale('反转', '⇄ Reverse', doc);
	revBtn.addEventListener('click', () => { input.working.reverse(); input.onMutateWorking(false, input.working.length - 1 - input.selectedSwatchIdx); });
	healthActs.append(widthBtn);
	if (input.sortMode !== 'darkness') healthActs.appendChild(revBtn);
	const cleaned = purgeLowContrastBgSwatches(input.working.map((x, i) => ({
		swatch: ordered.find((entry) => entry.index === i)!.effective, locked: x.locked,
	})));
	if (cleaned.length < input.working.length) {
		const purgeBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		purgeBtn.type = 'button'; purgeBtn.className = 'zbf-a1-btn zbf-a1-purge-btn';
		purgeBtn.textContent = tLocale('剔除浅底杂色', 'Purge Light Bg', doc);
		purgeBtn.addEventListener('click', () => {
			input.working.splice(0, input.working.length, ...cleaned);
			input.onMutateWorking(true, cleaned.findIndex((x) => x.swatch === activeEntry.effective));
		});
		healthActs.appendChild(purgeBtn);
	}
	const fixBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	fixBtn.type = 'button'; fixBtn.className = 'zbf-a1-btn';
	fixBtn.append(createStudioIcon(doc, 'spark', 12), createHtmlEl(doc, 'span', '', tLocale('优化配色', 'Auto-Optimize', doc)));
	fixBtn.addEventListener('click', () => {
		bake(); const smartFixed = applyRefinementAlgorithm(
			ordered.map((x) => ({ swatch: x.effective, locked: x.locked })),
			'cvd-safe',
		);
		ordered.forEach((entry, i) => {
			if (!entry.locked && smartFixed[i]) input.working[entry.index].swatch = smartFixed[i];
		});
		input.onMutateWorking(true);
	});
	healthActs.appendChild(fixBtn);
	health.append(metrics, healthActs);
	spectrumCard.append(pillarsWrap, health);
	stage.appendChild(spectrumCard);
	// 2. Two-Column Precision Workbench Grid (Left Inspector + Right Publication Proofing Lab)
	const grid = createHtmlEl(doc, 'div', 'zbf-a1-workbench-grid');
	const activeEntry = ordered.find((x) => x.index === input.selectedSwatchIdx) ?? ordered[0];
	const leftPanel = buildSelectedColorInspector(doc, {
		tab: input.inspectorTab,
		onSwitchTab: input.onSwitchInspectorTab,
		index: ordered.indexOf(activeEntry),
		total: ordered.length,
		swatch: activeEntry.effective,
		allSwatches: effectiveSwatches,
		onSelectSibling: (pos) => { const target = ordered[pos]; if (target) input.onSelectSwatch(target.index); },
		locked: activeEntry.locked,
		format: input.format,
		vision: input.vision,
		algorithm: input.algorithm,
		lShift: input.lShift,
		sShift: input.sShift,
		hShift: input.hShift,
		onUpdateSingle: (nextSwatch, preview) => {
			if (preview) {
				const colors = [...effectiveSwatches];
				colors[ordered.indexOf(activeEntry)] = nextSwatch;
				paintPreview(colors);
				return;
			}
			bake();
			input.working[activeEntry.index].swatch = nextSwatch;
			input.onMutateWorking(true);
		},
		onToggleLock: () => {
			input.working[activeEntry.index].locked = !input.working[activeEntry.index].locked;
			input.onMutateWorking();
		},
		onCopy: input.onCopy,
		onSelectAlgorithm: input.onSelectAlgorithm,
		onBakeAlgorithm: input.onBakeAlgorithm,
		onLoadRecommendation: input.onLoadRecommendation,
		onBuildRamp: (steps) => {
			const ramp = buildOklabInterpolatedRamp(effectiveSwatches, steps);
			if (ramp.length) input.onLoadRecommendation(ramp, tLocale(`${steps} 阶连续色阶`, `${steps}-Step Ramp`, doc));
		},
		onGlobalTune: (axis, value, preview) => {
			if (!preview) return input.onGlobalTune(axis, value);
			const next = getEffectiveOrdered(input.working, axis === 'l' ? value : input.lShift,
				axis === 's' ? value : input.sShift, input.sortMode, axis === 'h' ? value : input.hShift, input.algorithm);
			paintPreview(next.map((x) => x.effective));
		},
		onUndo: input.onUndo,
		onRedo: input.onRedo,
		onResetGlobal: input.onResetGlobal,
	});
	const updatePosColor = (pos: number, nextSwatch: PaletteColorSwatch, preview: boolean) => {
		const target = ordered[pos];
		if (!target || target.locked) return;
		if (preview) { const colors = [...effectiveSwatches]; colors[pos] = nextSwatch; paintPreview(colors, pos); return; }
		bake(); input.working[target.index].swatch = nextSwatch; input.onMutateWorking(true, target.index);
	};
	const applyFixes = (updates: ReadonlyArray<{ pos: number; swatch: PaletteColorSwatch }>) => {
		bake();
		for (const u of updates) { const t = ordered[u.pos]; if (t && !t.locked) input.working[t.index].swatch = u.swatch; }
		input.onMutateWorking(true, updates.length ? ordered[updates[updates.length - 1].pos]?.index : undefined);
	};
	const lockedFlags = ordered.map((x) => x.locked);
	const scopeCallbacks = {
		locked: lockedFlags, onSelect: (pos: number) => input.onSelectSwatch(ordered[pos].index),
		onUpdateColor: updatePosColor, onApplyFixes: applyFixes, onCancel: () => paintPreview(effectiveSwatches),
	};
	const rightPanel = buildPublicationProofingPanel(doc, effectiveSwatches, {
		original: input.original, active: ordered.indexOf(activeEntry), vision: input.vision,
		showOriginal: input.showOriginal, darkPlot: input.darkPlot,
		onToggleDarkPlot: input.onToggleDarkPlot, onCompare: input.onCompare, ...scopeCallbacks,
	});
	grid.append(leftPanel, rightPanel);
	stage.appendChild(grid);
	pillarsWrap.scrollLeft = scroll;
	if (focused >= 0) stage.querySelectorAll<HTMLInputElement>('.zbf-a1-grad-range')[focused]?.focus({ preventScroll: true });
	function paintPreview(colors: PaletteColorSwatch[], active = ordered.indexOf(activeEntry)) {
		if (!input!.showOriginal) rightPanel.querySelector('.zbf-a1-scope-box')?.replaceWith(
			buildPerceptualSpace(doc, colors, { ...input!, active, ...scopeCallbacks }));
		leftPanel.querySelector('.zbf-a1-swatch-values')?.replaceWith(
			buildSwatchValues(doc, colors, ordered.indexOf(activeEntry), input!.vision, scopeCallbacks.onSelect, input!.onCopy));
		const keys = rightPanel.querySelectorAll<HTMLElement>('.zbf-a1-key');
		const slots = rightPanel.querySelectorAll<HTMLElement>('[data-original="false"]');
		const pillars = pillarsWrap.querySelectorAll<HTMLElement>('.zbf-a1-pillar');
		colors.forEach((sw, i) => {
			const sim = simulateColorVision(sw.r, sw.g, sw.b, input!.vision);
			if (!input!.showOriginal) keys[i]?.style.setProperty('--sample', sim.hex);
			if (i === ordered.indexOf(activeEntry)) leftPanel.querySelector<HTMLElement>('.zbf-a1-insp-swatch')?.style.setProperty('background-color', sim.hex, 'important');
			slots.forEach((slot) => slot.style.setProperty('--zbf-series-' + i, sim.hex));
			pillars[i].style.setProperty('background-color', sim.hex, 'important');
			pillars[i].style.setProperty('color', relativeLuminance(sim.r, sim.g, sim.b) < .18 ? '#fff' : '#16191c', 'important');
			pillars[i].querySelector('.zbf-a1-pillar-code')!.textContent = formatColorCode(sw, input!.format);
		});
	}
}
