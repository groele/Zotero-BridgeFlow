import { tLocale } from '../../kernel/locale.ts';
import { applyRefinementAlgorithm, type ColorRefineAlgorithm } from './color-palette-algorithms.ts';
import {
	getEffectiveOrdered,
	mountResponsiveScientificChart,
	parseHexColor,
	type ChartLabMode,
	type EditablePaletteSwatch,
} from './color-palette-charts.ts';
export { applyGlobalTune, getEffectiveOrdered, parseHexColor, type EditablePaletteSwatch } from './color-palette-charts.ts';
import {
	createSwatchFromRgb,
	formatColorCode,
	isDarkSwatch,
	type ColorCodeFormat,
	type PaletteColorSwatch,
	type PaletteSortMode,
} from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { buildSelectedColorInspector, type InspectorModeTab } from './color-palette-inspector.ts';
import {
	autoFixCvdPalette,
	evaluatePaletteDiagnostics,
	harmonizePalette,
	matchJournalPalette,
} from './color-palette-recommend.ts';
import { simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface A1StageInput {
	readonly working: EditablePaletteSwatch[];
	readonly lShift: number;
	readonly sShift: number;
	readonly hShift: number;
	readonly algorithm: ColorRefineAlgorithm;
	readonly inspectorTab: InspectorModeTab;
	readonly format: ColorCodeFormat;
	readonly sortMode: PaletteSortMode;
	readonly vision: VisionSimulationMode;
	readonly chartMode: ChartLabMode;
	readonly selectedSwatchIdx: number;
	readonly onSelectSwatch: (idx: number) => void;
	readonly onSwitchInspectorTab: (tab: InspectorModeTab) => void;
	readonly onCopy: (text: string, feedback: string) => void;
	readonly onMutateWorking: (recordUndo?: boolean) => void;
	readonly onChangeChartMode: (mode: ChartLabMode) => void;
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

	// 1. Unified Seamless Spectrum Card (Flush Swatches + Integrated Telemetry Footer)
	const spectrumCard = createHtmlEl(doc, 'section', 'zbf-a1-spectrum-card');
	const pillarsWrap = createHtmlEl(doc, 'div', 'zbf-a1-pillars');

	ordered.forEach((entry, pos) => {
		const eff = entry.effective;
		const sim = simulateColorVision(eff.r, eff.g, eff.b, input.vision);
		const dark = isDarkSwatch(eff.luminance);
		const pillar = createHtmlEl(doc, 'div', 'zbf-a1-pillar');
		pillar.setAttribute('data-active', String(entry.index === input.selectedSwatchIdx));
		pillar.setAttribute('data-locked', String(entry.locked));
		pillar.setAttribute('data-dark', String(dark));
		pillar.style.flex = String(Math.max(14, Math.round(eff.ratio * 100) || 20));
		pillar.style.setProperty('background-color', sim.hex, 'important');
		pillar.style.setProperty('color', dark ? '#ffffff' : '#1d1d1f', 'important');
		pillar.addEventListener('click', () => input.onSelectSwatch(entry.index));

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
			input.onMutateWorking(true);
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
					input.onMutateWorking(true);
				}
			});
			rightTools.appendChild(leftBtn);
		}
		const picker = doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		picker.type = 'color'; picker.className = 'zbf-a1-color-input'; picker.value = eff.hex;
		picker.addEventListener('input', () => {
			const rgb = parseHexColor(picker.value);
			if (!rgb) return;
			input.working[entry.index].swatch = createSwatchFromRgb(rgb.r, rgb.g, rgb.b, eff.ratio, eff.pixelCount);
			input.onMutateWorking(false);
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
				input.onMutateWorking(true);
			});
			rightTools.appendChild(delBtn);
		}
		tools.append(lockBtn, rightTools);
		topRow.append(idxLabel, tools);

		// Bottom code + monochrome copy icon button
		const codeLabel = formatColorCode(eff, input.format);
		const bottom = createHtmlEl(doc, 'div', 'zbf-a1-pillar-bottom');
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
		sub.append(createHtmlEl(doc, 'span', '', `${Math.round(eff.ratio * 100)}%`), createHtmlEl(doc, 'span', '', `L${Math.round(eff.luminance * 100)}`));
		bottom.append(codeRow, sub);
		pillar.append(topRow, picker, bottom);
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
			input.working.push({ swatch: next, locked: false });
			input.onMutateWorking(true);
		});
		pillarsWrap.appendChild(addBtn);
	}

	// Integrated Telemetry Footer
	const diag = evaluatePaletteDiagnostics(effectiveSwatches);
	const health = createHtmlEl(doc, 'div', 'zbf-a1-health');
	const metrics = createHtmlEl(doc, 'div', 'zbf-a1-metrics');
	metrics.append(
		makeMetricItem(doc, diag.cvdScore >= 75 ? '#0d7a52' : diag.cvdScore >= 50 ? '#d97706' : '#c81e1e', tLocale('色盲区分', 'CVD'), `${diag.cvdScore}/100`),
		makeMetricItem(doc, diag.grayScore >= 65 ? '#0066cc' : '#d97706', tLocale('灰度阶差', 'Gray'), `${diag.grayScore}/100`),
		makeMetricItem(doc, diag.minWhiteContrast >= 3 ? '#0d7a52' : '#d97706', tLocale('白底对比', 'Contrast'), `${diag.minWhiteContrast.toFixed(1)}:1`),
	);
	const fixBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	fixBtn.type = 'button'; fixBtn.className = 'zbf-a1-btn';
	fixBtn.append(createStudioIcon(doc, 'spark', 12), createHtmlEl(doc, 'span', '', tLocale('一键色盲与对比优化', 'Auto-Optimize CVD & Contrast', doc)));
	fixBtn.addEventListener('click', () => {
		const smartFixed = applyRefinementAlgorithm(
			ordered.map((x) => ({ swatch: x.effective, locked: x.locked })),
			'cvd-safe',
		);
		ordered.forEach((entry, i) => {
			if (!entry.locked && smartFixed[i]) input.working[entry.index].swatch = smartFixed[i];
		});
		input.onMutateWorking(true);
	});
	health.append(metrics, fixBtn);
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
		onUpdateSingle: (nextSwatch) => {
			input.working[activeEntry.index].swatch = nextSwatch;
			input.onMutateWorking(false);
		},
		onToggleLock: () => {
			input.working[activeEntry.index].locked = !input.working[activeEntry.index].locked;
			input.onMutateWorking(true);
		},
		onCopy: input.onCopy,
		onSelectAlgorithm: input.onSelectAlgorithm,
		onBakeAlgorithm: input.onBakeAlgorithm,
		onGlobalTune: input.onGlobalTune,
		onUndo: input.onUndo,
		onRedo: input.onRedo,
		onResetGlobal: input.onResetGlobal,
	});

	// Right Card: Publication Figure Proofing + Smart Transfers
	const rightPanel = createHtmlEl(doc, 'section', 'zbf-a1-panel-card');
	const labHead = createHtmlEl(doc, 'div', 'zbf-a1-panel-head');
	labHead.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-panel-title', tLocale('科研出版图表实时校样', 'Publication Figure Proofing', doc)));
	const modeSeg = createHtmlEl(doc, 'div', 'zbf-a1-seg');
	const modeSpecs: ReadonlyArray<{ id: ChartLabMode; label: string }> = [
		{ id: 'all-four', label: tLocale('四图全览 (2×2)', 'All 4 Panels', doc) },
		{ id: 'line-bar', label: tLocale('动力学 + 柱图', 'Curves + Bars', doc) },
		{ id: 'scatter-heat', label: tLocale('聚类 + 热力场', 'Clusters + Heatmap', doc) },
	];
	for (const ms of modeSpecs) {
		const mb = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		mb.type = 'button'; mb.className = 'zbf-a1-seg-btn';
		mb.setAttribute('data-chart-mode', ms.id);
		mb.setAttribute('aria-pressed', String(input.chartMode === ms.id));
		mb.textContent = ms.label;
		mb.addEventListener('click', () => input.onChangeChartMode(ms.id));
		modeSeg.appendChild(mb);
	}
	labHead.appendChild(modeSeg);

	const labBody = createHtmlEl(doc, 'div', 'zbf-a1-panel-body zbf-a1-lab-body');
	const charts = createHtmlEl(doc, 'div', input.chartMode === 'all-four' ? 'zbf-a1-charts zbf-a1-charts-4' : 'zbf-a1-charts');
	const isTallTwoPanel = input.chartMode !== 'all-four';
	const mkChartSlot = (capText: string, metaText: string, type: 'line' | 'bar' | 'scatter' | 'heatmap') => {
		const slot = createHtmlEl(doc, 'div', 'zbf-a1-chart-slot');
		const cap = createHtmlEl(doc, 'div', 'zbf-a1-chart-cap');
		cap.append(createHtmlEl(doc, 'span', '', capText), createHtmlEl(doc, 'span', 'zbf-a1-chart-meta', metaText));
		const svgBox = createHtmlEl(doc, 'div', 'zbf-a1-svg-box');
		mountResponsiveScientificChart(doc, svgBox, effectiveSwatches, input.vision, type, isTallTwoPanel);
		slot.append(cap, svgBox);
		return slot;
	};
	if (input.chartMode === 'all-four' || input.chartMode === 'line-bar') {
		charts.append(
			mkChartSlot(tLocale('(a) 多曲线衰减动力学（含置信带与采样点）', '(a) Multi-Curve Decay Kinetics', doc), 't = 0–20 ps', 'line'),
			mkChartSlot(tLocale('(b) 多温区簇状误差棒对比图', '(b) Clustered Bars (±SD)', doc), '4 Groups', 'bar'),
		);
	}
	if (input.chartMode === 'all-four' || input.chartMode === 'scatter-heat') {
		charts.append(
			mkChartSlot(tLocale('(c) PCA 聚类散点与 95% 置信椭圆', '(c) PCA Clusters (95% CI)', doc), 'PC1 × PC2', 'scatter'),
			mkChartSlot(tLocale('(d) 二维连续标量场热力图与色标尺', '(d) 2D Field & Colorbar', doc), '26×11 + Scale', 'heatmap'),
		);
	}

	// Integrated Curated Transfers Strip
	const matched = matchJournalPalette(effectiveSwatches);
	const cvdOptimized = applyRefinementAlgorithm(effectiveSwatches.map((swatch) => ({ swatch, locked: false })), 'cvd-safe');
	const fixedCvd = evaluatePaletteDiagnostics(cvdOptimized).cvdScore >= evaluatePaletteDiagnostics(autoFixCvdPalette(effectiveSwatches)).cvdScore
		? cvdOptimized
		: autoFixCvdPalette(effectiveSwatches);
	const fixedScore = evaluatePaletteDiagnostics(fixedCvd).cvdScore;
	const harmonized = harmonizePalette(effectiveSwatches, 6);
	const recs = [
		{ name: tLocale(`匹配 ${matched.preset.name}`, `Match ${matched.preset.name}`, doc), tag: `${matched.similarity}%`, swatches: matched.preset.swatches },
		{ name: tLocale('色盲与对比合规重构', 'CVD & Contrast Safe', doc), tag: `CVD ${fixedScore}`, swatches: fixedCvd },
		{ name: tLocale('黄金角 6 色序列扩展', 'Golden-Angle 6-Color', doc), tag: tLocale('6 色', '6C', doc), swatches: harmonized },
	];
	const recSec = createHtmlEl(doc, 'div', 'zbf-a1-rec-sec');
	recSec.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-sec-head', tLocale('智能参考方案（点击载入画布）', 'Smart Scientific Presets', doc)));
	const recGrid = createHtmlEl(doc, 'div', 'zbf-a1-rec-grid');
	for (const rec of recs) {
		const card = createHtmlEl(doc, 'div', 'zbf-a1-rec-card');
		card.addEventListener('click', () => input.onLoadRecommendation(rec.swatches, rec.name));
		const top = createHtmlEl(doc, 'div', 'zbf-a1-rec-top');
		top.append(createHtmlEl(doc, 'span', '', rec.name), createHtmlEl(doc, 'span', 'zbf-a1-rec-tag', rec.tag));
		const bar = createHtmlEl(doc, 'div', 'zbf-a1-rec-bar');
		for (const sw of rec.swatches) {
			const seg = createHtmlEl(doc, 'span', 'zbf-a1-rec-seg');
			seg.style.setProperty('background-color', simulateColorVision(sw.r, sw.g, sw.b, input.vision).hex, 'important');
			bar.appendChild(seg);
		}
		card.append(top, bar);
		recGrid.appendChild(card);
	}
	recSec.appendChild(recGrid);
	labBody.append(charts, recSec);
	rightPanel.append(labHead, labBody);

	grid.append(leftPanel, rightPanel);
	stage.appendChild(grid);
}
