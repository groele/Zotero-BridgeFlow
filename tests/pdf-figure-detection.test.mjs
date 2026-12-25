import test from 'node:test';
import assert from 'node:assert/strict';
import {
	applyReaderLabels,
	clearFigureIndexCache,
	extractCaptionsFromPageItems,
	extractPdfFiguresIndex,
} from '../src/services/pdf-figures/figure-index-extract.ts';
import { summarizeCaptionLead } from '../src/domains/pdf-reader/figure-inspector-panel.ts';

test('Coordinated panel labels after numbered headings are captions, including two distinct figures on one page', async () => {
	// Layout from 10.1088/2053-1583/ae977b. Use synthetic words and positions only.
	const line = (str, y, x = 129, width = 320, fontName = 'regular') =>
		({ str, width, height: 8, fontName, transform: [8, 0, 0, 8, x, y] });
	const pages = [
		[line('Figure 1 shows a different result.', 400)],
		[line('Figure 1.', 660, 129, 33, 'bold'), line('(a) and (c) Height maps.', 660, 164),
		 line('Figure 2. (a) and (b) Surface potential.', 320)],
		[line('Figure 3. (a) and', 504), line('(b) Raman measurements.', 494)],
		[line('Figure 4. (a) and (b) Potential maps. (c) Details.', 560)],
		[line('Figure 5. (a) Thickness profile.', 545)],
	];
	const pdf = {numPages:pages.length, getPage:async p=>({getTextContent:async()=>({items:pages[p-1]})})};
	const entries = await extractPdfFiguresIndex(0, pdf);
	assert.deepEqual(entries.map(e => [e.label, e.pageNumber]), [
		['Fig. 1', 2], ['Fig. 2', 2], ['Fig. 3', 3], ['Fig. 4', 4], ['Fig. 5', 5],
	]);
	assert.deepEqual(entries.slice(0,2).map(e => e.y), [660,320]);
	assert.equal(entries[0].caption, '(a) and (c) Height maps.');
	assert.deepEqual(entries.map(e => summarizeCaptionLead(e.caption)),
		['Height maps','Surface potential','Raman measurements','Potential maps','Thickness profile']);
});

test('Panel coordination is consumed as a unit without relaxing inline reference rejection', () => {
	const read = str => extractCaptionsFromPageItems([{str, width:300, fontName:'Bold', transform:[9,0,0,9,30,300]}],1);
	for (const panels of ['(a) and (b)', '(a), (c), and (d)', '(A) & (B)', '(a)and(b)', '(a)–(c)', '(a)、(b)和(c)', '（a）与（b）', '(a)，(b)及(c)']) {
		const raw = panels + ' Surface morphology.';
		assert.equal(read('Fig. 2: '+raw)[0]?.caption,raw);
		assert.equal(summarizeCaptionLead(raw),'Surface morphology');
	}
	for (const text of ['Fig. 1(a) and (b) show optical contrast.', 'Figure 2. (a) and (c) are similar.',
		'Fig. 3. (a), (b) and (c) illustrate the trend.', 'Figure 4(a) and (b) in the inset.',
		'Figure 5. (a) and the other panel.', 'Figure 6. (a) and (b)', 'Figure 7. (a) and (b)表明电势改变。',
		'Figure 10. （a）与（b）表明电势改变。', 'Figure 11. (a)、(b) show contrast.', 'Figure 8(a) and (b) Surface maps.', 'Figure 9. (a) and (foo) Other text.']) {
		assert.deepEqual(read(text),[],text);
	}
});

test('Two-column 12pt gutter separates right-column captions while preserving 20pt quad-spaced caption titles', () => {
	const items = [
		// Nature Communications 12.0pt column gutter at exact same baseline y=223
		{ str: '(Supplementary Fig. 4) and no shift of the PL peak was observed.', width: 248, height: 9.5, fontName: 'g_d1_f1', transform: [9.5, 0, 0, 9.5, 43.6, 223] },
		{ str: 'Fig. 3', width: 23, height: 8, fontName: 'g_d1_f5', transform: [8, 0, 0, 8, 303.6, 223] },
		{ str: 'Strain engineering of 2D materials.', width: 165, height: 8, fontName: 'g_d1_f2', transform: [8, 0, 0, 8, 329.6, 223] },
		// Chinese journal 18pt 2-em quad gap after "表 1"
		{ str: '表 1', width: 17, height: 8.5, fontName: 'SimHei', transform: [8.5, 0, 0, 8.5, 190, 752] },
		{ str: '国家战略科技人才胜任能力指标及影响因素集合', width: 190, height: 8.5, fontName: 'SimHei', transform: [8.5, 0, 0, 8.5, 224, 752] },
	];
	const out = extractCaptionsFromPageItems(items, 4);
	assert.deepEqual(out.map((e) => e.label), ['表 1', 'Fig. 3']);
	assert.equal(out[0].caption, '国家战略科技人才胜任能力指标及影响因素集合');
	assert.equal(out[1].caption, 'Strain engineering of 2D materials.');
});

test('Recognizes 90-degree rotated landscape table captions without polluting horizontal lines', () => {
	const items = [
		// Rotated y-axis chart label on horizontal figure must not merge into horizontal caption at y=300
		{ str: 'Intensity (a.u.)', width: 62, height: 8, fontName: 'g_d0_f2', transform: [0, 8, -8, 0, 32, 300] },
		{ str: 'Fig. 1 | Photoluminescence spectra.', width: 160, height: 8, fontName: 'g_d0_f5', transform: [8, 0, 0, 8, 48, 300] },
		// Full-page 90-deg CCW rotated landscape table ("表 9 国家战略科技人才力量体系的影响因素综合影响矩阵 T")
		{ str: '表', width: 8.5, height: 8.5, fontName: 'g_d2_f3', transform: [0, 8.5, -8.5, 0, 69.5, 287.3] },
		{ str: '9', width: 4.7, height: 8.5, fontName: 'g_d2_f3', transform: [0, 8.5, -8.5, 0, 69.5, 298.7] },
		{ str: '国家战略科技人才力量体系的影响因素综合影响矩阵', width: 207.6, height: 8.5, fontName: 'g_d2_f3', transform: [0, 8.5, -8.5, 0, 69.5, 312.9] },
		{ str: 'T', width: 5.2, height: 8.5, fontName: 'g_d2_f3', transform: [0, 8.5, -8.5, 0, 69.5, 522.6] },
		// Rotated table row cells below caption (at larger x = 84) must not bleed into table caption
		{ str: 'T1   0.42   0.18', width: 95, height: 9, fontName: 'g_d2_f1', transform: [0, 9, -9, 0, 86, 287.3] },
	];
	const out = extractCaptionsFromPageItems(items, 11);
	assert.deepEqual(out.map((e) => e.label), ['Fig. 1', '表 9']);
	assert.equal(out[0].caption, 'Photoluminescence spectra.');
	assert.equal(out[0].y, 300);
	assert.equal(out[1].caption, '国家战略科技人才力量体系的影响因素综合影响矩阵 T');
	assert.equal(out[1].x, undefined, 'Rotated landscape table omits unrotated crop anchor');
	assert.equal(out[1].y, undefined);
});

test('Handles chapter-hyphenated numbering, CJK leading nouns, PDF.js subset caption fonts, and rejects subpanel wraps and table cell bleed', () => {
	const proseLines = Array.from({ length: 6 }, (_, i) => ({
		str: 'Body paragraph line establishing dominant subset font g_d1_f2 on this page.',
		width: 240,
		height: 9.5,
		fontName: 'g_d1_f2',
		transform: [9.5, 0, 0, 9.5, 48, 740 - i * 12],
	}));
	const items = [
		...proseLines,
		// Abstract figure/table count with measure words -> rejected
		{ str: '图27 幅，表19 个，参考文献55 篇。', width: 210, height: 10.5, fontName: 'SimSun', transform: [10.5, 0, 0, 10.5, 90, 650] },
		// Chapter-hyphenated Chinese thesis figures & tables -> distinct labels, not collapsed into 图 1 / 表 3
		{ str: '图1-1 论文研究主要框架图', width: 125, height: 10, fontName: 'KaiTi', transform: [10, 0, 0, 10, 234, 580] },
		{ str: '图1-2 技术路线流程图', width: 110, height: 10, fontName: 'KaiTi', transform: [10, 0, 0, 10, 234, 500] },
		{ str: '表3-1 相关数据显示，近三年新增关键岗位人员主要来自内部晋升', width: 250, height: 10.5, fontName: 'SimSun', transform: [10.5, 0, 0, 10.5, 48, 450] },
		{ str: '表3-1 ZX公司近三年关键管理岗位人员基本情况', width: 210, height: 10, fontName: 'KaiTi', transform: [10, 0, 0, 10, 192, 420] },
		// Centered CJK caption starting with "中" ("中介效应") + table header row 16pt below -> kept without swallowing table cells
		{ str: '表6 中介效应的多项式回归结果', width: 130, height: 8.2, fontName: 'g_d1_f4', transform: [8.2, 0, 0, 8.2, 232, 360] },
		{ str: '表达式   角色压力   工作倦怠', width: 180, height: 8.2, fontName: 'g_d1_f5', transform: [8.2, 0, 0, 8.2, 107, 344] },
		// Space-delimited English table in distinct PDF.js subset font g_d1_f5 (no "Bold" in name, no font switch)
		{ str: 'Table 1 Excitonic binding energies for the MoSe2-WSe2', width: 216, height: 9.0, fontName: 'g_d1_f5', transform: [9, 0, 0, 9, 48, 280] },
		// Wrapped lowercase subpanel references -> rejected
		{ str: 'constructed with the same structure as the illustration in Extended Data', width: 242, height: 8.2, fontName: 'g_d1_f2', transform: [8.2, 0, 0, 8.2, 48, 220] },
		{ str: 'Fig. 2a. Scale bar is 10 μm.', width: 140, height: 8.2, fontName: 'g_d1_f2', transform: [8.2, 0, 0, 8.2, 48, 210] },
		{ str: 'Figure 1d. The channel gradually switched from off to on.', width: 220, height: 9.5, fontName: 'g_d1_f2', transform: [9.5, 0, 0, 9.5, 48, 170] },
	];
	const out = extractCaptionsFromPageItems(items, 12);
	assert.deepEqual(out.map((e) => e.label), ['图 1-1', '图 1-2', '表 3-1', '表 6', 'Table 1']);
	assert.equal(out[0].caption, '论文研究主要框架图');
	assert.equal(out[2].caption, 'ZX公司近三年关键管理岗位人员基本情况');
	assert.equal(out[3].caption, '中介效应的多项式回归结果');
	assert.equal(out[4].caption, 'Excitonic binding energies for the MoSe2-WSe2');
});

test('Supplement renumbering, cross-page preceding illustration rescue, progressive preview, and WeakRef cache isolation', async () => {
	clearFigureIndexCache();
	const view = [0, 0, 612, 792];
	const pages = {
		1: {
			view,
			items: [
				{ str: 'FIG. 1. Main text polarization profile.', width: 180, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 420] },
			],
		},
		// Page 2 has a large raster illustration near bottom [110, 420, 500, 660]? No: box[1] <= view[1] + height*0.25 -> bottom <= 198!
		2: {
			view,
			items: [
				{ str: 'Body prose above the figure discussing charge density.', width: 240, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 72, 520] },
			],
			ops: {
				fnArray: [10, 12, 85, 11],
				argsArray: [null, [380, 0, 0, 210, 115, 140], ['img_p2'], null],
			},
		},
		// Page 3 has "Figure 2." at very top (y = 720, within top 13% of 792) whose image is on Page 2!
		3: {
			view,
			items: [
				{ str: 'Figure 2. (a) Charge density distribution across layers.', width: 230, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 72, 720] },
			],
		},
		// Page 16 begins Supplementary Information and renumbers FIG. 1.
		16: {
			view,
			items: [
				{ str: 'SUPPLEMENTARY INFORMATION', width: 190, height: 11, fontName: 'Times-Bold', transform: [11, 0, 0, 11, 180, 720] },
				{ str: 'FIG. 1. First-principles supplementary fitting curve.', width: 215, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 320] },
			],
		},
	};

	const makeDoc = (extraCaption = '') => ({
		numPages: 16,
		getPage: async (n) => {
			const spec = pages[n] || { view, items: [{ str: 'Plain text page', width: 90, height: 9, transform: [9, 0, 0, 9, 48, 600] }] };
			const items = n === 1 && extraCaption
				? [{ str: `FIG. 1. ${extraCaption}`, width: 180, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 420] }]
				: spec.items;
			return {
				view: spec.view,
				getTextContent: async () => ({ items }),
				getOperatorList: spec.ops ? async () => spec.ops : undefined,
			};
		},
	});

	const docA = makeDoc();
	const previews = [];
	const entries = await extractPdfFiguresIndex(501, docA, undefined, undefined, (partial) => {
		previews.push(partial.map((e) => e.label));
	});
	assert.ok(previews.length >= 1, 'Should emit progressive preview before page 16 finishes');
	assert.deepEqual(previews[0], ['Fig. 1']);
	assert.deepEqual(entries.map((e) => [e.label, e.pageNumber]), [
		['Fig. 1', 1],
		['Fig. 2', 2],
		['Supplementary Fig. 1', 16],
	]);
	assert.deepEqual(entries[1].rect, [115, 140, 495, 350]);

	// applyReaderLabels enriches entries non-destructively
	const labeled = applyReaderLabels(entries, ['S1', 'S2']);
	assert.equal(labeled[0].pageLabel, 'S1');
	assert.equal(labeled[1].pageLabel, 'S2');

	// Different pdfDoc instance with same attachmentID must NOT serve stale WeakRef cache
	const docB = makeDoc('Replaced document figure.');
	const refreshed = await extractPdfFiguresIndex(501, docB);
	assert.match(refreshed[0].caption, /Replaced document figure/);
});

test('Garbled /ToUnicode fallback extracts multi-figure pages while pure full-page raster scans abort after 3 pages', async () => {
	clearFigureIndexCache();
	const view = [0, 0, 612, 800];
	// 1. Garbled control-char text (> 180 items) with 2 stacked figures on page 2
	const garbledItems = Array.from({ length: 190 }, () => ({
		str: ')JHIMZ \x01BOJTPUSPQJD \x01UIFSNBM',
		width: 140,
		height: 9,
		transform: [9, 0, 0, 9, 48, 600],
	}));
	const garbledDoc = {
		numPages: 2,
		getPage: async (n) => ({
			view,
			getTextContent: async () => ({ items: garbledItems }),
			getOperatorList: async () => (n === 2 ? {
				fnArray: [10, 12, 85, 11, 10, 12, 85, 11],
				argsArray: [
					null, [340, 0, 0, 220, 120, 460], ['figTop'], null,
					null, [360, 0, 0, 190, 110, 140], ['figBot'], null,
				],
			} : { fnArray: [], argsArray: [] }),
		}),
	};
	const recovered = await extractPdfFiguresIndex(601, garbledDoc);
	assert.equal(recovered.length, 2);
	assert.match(recovered[0].label, /2.*1/);
	assert.match(recovered[1].label, /2.*2/);
	assert.deepEqual(recovered[0].rect, [120, 460, 460, 680]);
	assert.deepEqual(recovered[1].rect, [110, 140, 470, 330]);

	// 2. 20-page pure full-page raster scan book (0 text items, 1 full-page 612x800 image per page) -> aborts after <= 4 operator-list batch probes
	let opCalls = 0;
	const scannedBook = {
		numPages: 20,
		getPage: async () => ({
			view,
			getTextContent: async () => ({ items: [] }),
			getOperatorList: async () => {
				opCalls++;
				return {
					fnArray: [10, 12, 85, 11],
					argsArray: [null, [612, 0, 0, 800, 0, 0], ['pageScan'], null],
				};
			},
		}),
	};
	const empty = await extractPdfFiguresIndex(602, scannedBook);
	assert.deepEqual(empty, []);
	assert.ok(opCalls <= 4, `Expected early abort on full-page raster scans, got ${opCalls} getOperatorList calls`);

	// 3. summarizeCaptionLead cleans "(a): ..." and "a–c) ..." without leaving leading punctuation
	assert.equal(summarizeCaptionLead('(a): Sketch of the phase boundary as a function of E.'), 'Sketch of the phase boundary as a function of E');
	assert.equal(summarizeCaptionLead('a–c) The monolayer structure of SnS.'), 'The monolayer structure of SnS');
	assert.equal(summarizeCaptionLead('a,b) Top view of the optimized crystal.'), 'Top view of the optimized crystal');
});
