import test from 'node:test';
import assert from 'node:assert/strict';
import {
	clearFigureIndexCache,
	extractCaptionsFromPageItems,
	extractPdfFiguresIndex,
} from '../src/services/pdf-figures/figure-index-extract.ts';
import { ReaderFigureInspectorController } from '../src/domains/pdf-reader/figure-inspector-controller.ts';
import { FigureInspectorPanel, summarizeCaptionLead } from '../src/domains/pdf-reader/figure-inspector-panel.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { awaitCrossCompartment, ensureXrayDocument } from '../src/services/host/host-queries.ts';
import { buildPageTextZones, collectPdfGraphics, findPdfFigureCrop, trimCanvasWhitespace } from '../src/services/host/reader-figure-thumbnail.ts';

function makeMockDoc(withSidebar = true) {
	const byId = new Map();
	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const classes = new Set();
		const el = {
			tagName: tag.toUpperCase(),
			id: '',
			className: '',
			textContent: '',
			value: '',
			hidden: false,
			isConnected: true,
			children,
			style: {},
			classList: {
				add: (c) => classes.add(c),
				remove: (c) => classes.delete(c),
				contains: (c) => classes.has(c),
				toggle(c, enabled) { if (enabled) classes.add(c); else classes.delete(c); },
			},
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
			getAttribute(k) { return attrs.get(k) ?? null; },
			append(...nodes) {
				for (const n of nodes) {
					children.push(n);
					if (n?.id) byId.set(n.id, n);
				}
			},
			appendChild(n) {
				children.push(n);
				if (n?.id) byId.set(n.id, n);
				return n;
			},
			remove() { el.isConnected = false; if (el.id) byId.delete(el.id); },
			querySelector(sel) {
				if (sel.startsWith('.')) {
					const cls = sel.slice(1);
					let found = null;
					const walk = (n) => {
						if (found || !n) return;
						if (String(n.className || '').split(/\s+/).includes(cls)) { found = n; return; }
						for (const c of n.children || []) walk(c);
					};
					walk(el);
					return found;
				}
				return null;
			},
			querySelectorAll(sel) {
				const out = [];
				if (sel.startsWith('.')) {
					const cls = sel.slice(1);
					const walk = (n) => {
						if (!n) return;
						if (String(n.className || '').split(/\s+/).includes(cls)) out.push(n);
						for (const c of n.children || []) walk(c);
					};
					walk(el);
				}
				return out;
			},
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				listeners.set(type, (listeners.get(type) || []).filter((listener) => listener !== fn));
			},
			dispatchEvent(event) {
				for (const fn of listeners.get(event.type) || []) fn(event);
			},
			click() {
				for (const fn of listeners.get('click') || []) fn({ stopPropagation() {}, preventDefault() {} });
			},
		};
		return new Proxy(el, {
			set(target, prop, value) {
				target[prop] = value;
				if (prop === 'textContent') children.length = 0;
				if (prop === 'id' && value) byId.set(String(value), target);
				return true;
			},
		});
	};
	const head = makeEl('head');
	const body = makeEl('body');
	if (withSidebar) {
		const sidebar = makeEl('div');
		sidebar.id = 'sidebarContent';
		body.appendChild(sidebar);
	}
	const doc = {
		head,
		body,
		documentElement: body,
		getElementById: (id) => byId.get(id) || null,
		querySelector: (sel) => body.querySelector(sel),
		querySelectorAll: (sel) => body.querySelectorAll(sel),
		addEventListener() {},
		removeEventListener() {},
		createElementNS(_ns, tag) {
			const el = makeEl(tag);
			el.ownerDocument = doc;
			el.clientHeight = 0;
			return el;
		},
	};
	return doc;
}

test('Figure thumbnails locate adjacent PDF graphics and leave unrecognized regions to page previews', () => {
	const page = [0, 0, 612, 792];
	const graphics = collectPdfGraphics({
		fnArray: [10, 12, 85, 11, 74, 91, 75, 91],
		argsArray: [
			null, [80, 0, 0, 75, 40, 240], ['raster'], null,
			[[1, 0, 0, 1, 124, 0]], [22, null, [0, 245, 70, 315]], null,
			[22, null, [240, 230, 295, 315]],
		],
	}, page);
	assert.deepEqual(graphics, [[40, 240, 120, 315], [124, 245, 194, 315], [240, 230, 295, 315]]);
	assert.deepEqual(findPdfFigureCrop(graphics, page, { kind: 'figure', pageNumber: 1, x: 40, y: 225 }),
		[34, 234, 200, 321]);
	assert.deepEqual(findPdfFigureCrop([...graphics, [205, 245, 220, 315]], page, { kind: 'figure', pageNumber: 1, x: 40, y: 225 }),
		[34, 234, 226, 321]);
	assert.equal(findPdfFigureCrop(graphics, page, { kind: 'figure', pageNumber: 1, x: 40, y: 91 }), null);
	assert.equal(findPdfFigureCrop(graphics, page, { kind: 'table', pageNumber: 1, x: 40, y: 225 }), null);
});

test('extractPdfFiguresIndex extracts figures/tables lazily and caches per attachment', async () => {
	clearFigureIndexCache();
	const page1Items = [
		{ str: 'Fig. 1: System architecture overview across', transform: [1, 0, 0, 1, 50, 400] },
		{ str: 'five microkernel layers.', transform: [1, 0, 0, 1, 50, 388] },
		{ str: 'Table 1. Benchmark results on Zotero 10.', transform: [1, 0, 0, 1, 50, 220] },
		{ str: 'Fig. 2', transform: [1, 0, 0, 1, 50, 140] }, // inline mention without caption/colon -> skipped
	];
	// Out-of-order interleaved items on the same page
	const interleaved = [
		{ str: 'continued caption text.', width: 120, transform: [1, 0, 0, 1, 110, 488] },
		{ str: 'Benchmark', width: 60, transform: [1, 0, 0, 1, 110, 500] },
		{ str: 'Fig. 3:', width: 55, transform: [1, 0, 0, 1, 50, 500] },
	];
	const interleavedRes = extractCaptionsFromPageItems(interleaved, 4);
	assert.equal(interleavedRes.length, 1);
	assert.equal(interleavedRes[0].label, 'Fig. 3');
	assert.equal(interleavedRes[0].caption, 'Benchmark continued caption text.');
	const page2Items = [
		{ str: '图 2：跨文献引文反查延迟分布', transform: [1, 0, 0, 1, 50, 500] },
	];

	const direct = extractCaptionsFromPageItems(page1Items, 1);
	assert.equal(direct.length, 2);
	assert.equal(direct[0].kind, 'figure');
	assert.equal(direct[0].label, 'Fig. 1');
	assert.match(direct[0].caption, /five microkernel layers/);
	assert.equal(direct[1].kind, 'table');
	assert.equal(direct[1].label, 'Table 1');

	let getPageCalls = 0;
	const mockPdfDoc = {
		numPages: 2,
		getPageLabels: async () => ['1', '9680'],
		getPage: async (p) => {
			getPageCalls++;
			return { getTextContent: async () => ({ items: p === 1 ? page1Items : page2Items }) };
		},
	};

	const first = await extractPdfFiguresIndex(777, mockPdfDoc);
	assert.equal(first.length, 3);
	assert.equal(getPageCalls, 2);
	assert.equal(first[0].pageLabel, undefined);
	assert.equal(first[2].pageLabel, '9680');

	// Second call hits cache without touching pdfDoc.getPage
	const second = await extractPdfFiguresIndex(777, mockPdfDoc);
	assert.equal(second.length, 3);
	assert.equal(getPageCalls, 2);
	const withLateLabels = await extractPdfFiguresIndex(777, mockPdfDoc, undefined, ['9679', '9681']);
	assert.equal(withLateLabels[0].pageLabel, '9679');
	assert.equal(withLateLabels[2].pageLabel, '9681');
	assert.equal(getPageCalls, 2);

	clearFigureIndexCache(777);
	const readerLabeled = await extractPdfFiguresIndex(777, mockPdfDoc, undefined, ['9679', '9681']);
	assert.equal(getPageCalls, 4);
	assert.equal(readerLabeled[0].pageLabel, '9679');
	assert.equal(readerLabeled[2].pageLabel, '9681');
});

test('FigureInspectorPanel filters entries and tracks return-to-reading state', () => {
	const doc = makeMockDoc();
	const jumped = [];
	let backed = 0;
	const panel = new FigureInspectorPanel(doc, {
		onJump: (entry) => {
			jumped.push(entry.id);
			panel.setCanReturn(true);
		},
		onBack: () => {
			backed++;
			panel.setCanReturn(false);
		},
	});

	panel.setEntries([
		{ id: 'f1', kind: 'figure', label: 'Fig. 1', caption: 'Strain calibration method. (a) Schematic diagram of homemade loading.', pageNumber: 2 },
		{ id: 't1', kind: 'table', label: 'Table 1', caption: 'Latency', pageNumber: 5, pageLabel: '9680' },
	]);
	assert.equal(panel.isOpen(), true);
	assert.equal(summarizeCaptionLead('Strain calibration method. (a) Schematic diagram of homemade loading.'), 'Strain calibration method');
	assert.equal(summarizeCaptionLead('(a) Raman spectra under tensile strain. (b) Peak shift.'), 'Raman spectra under tensile strain');

	const panelEl = doc.getElementById('zbf-fig-inspector-panel');
	assert.ok(doc.getElementById('sidebarContent').children.includes(panelEl));
	const items = panelEl.querySelectorAll('.zbf-fi-item');
	assert.equal(items.length, 2);
	assert.equal(items[0].querySelector('.zbf-fi-cap').textContent, 'Strain calibration method');
	assert.match(items[0].title, /Schematic diagram of homemade loading/);

	const backBtn = panelEl.querySelector('.zbf-fi-back');
	assert.equal(backBtn.hidden, true);

	items[1].click();
	assert.deepEqual(jumped, ['t1']);
	assert.equal(items[1].getAttribute('aria-current'), 'true');
	assert.equal(backBtn.hidden, false);

	backBtn.click();
	assert.equal(backed, 1);
	assert.equal(backBtn.hidden, true);
	assert.equal(items[1].getAttribute('aria-current'), 'false');

	const search = panelEl.querySelector('.zbf-fi-search');
	search.value = 'Figure１';
	search.dispatchEvent({ type: 'input' });
	assert.equal(panelEl.querySelectorAll('.zbf-fi-item').length, 1);
	assert.equal(panelEl.querySelector('.zbf-fi-item').getAttribute('data-entry-id'), 'f1');
	assert.match(panelEl.querySelector('.zbf-fi-count').textContent, /1\/2/);
	search.value = '9680';
	search.dispatchEvent({ type: 'input' });
	assert.equal(panelEl.querySelector('.zbf-fi-item').getAttribute('data-entry-id'), 't1');
	assert.match(panelEl.querySelector('.zbf-fi-page').textContent, /9680.*5/);
	panel.hide();
	panel.showLoading();
	const reopened = doc.getElementById('zbf-fig-inspector-panel');
	assert.equal(reopened.querySelector('.zbf-fi-search').value, '9680');
	reopened.querySelectorAll('.zbf-fi-tab')[1].click();
	assert.equal(reopened.querySelectorAll('.zbf-fi-item').length, 0);
});

test('FigureInspectorPanel only mounts in the reader sidebar', () => {
	const doc = makeMockDoc(false);
	const panel = new FigureInspectorPanel(doc, { onBack() {}, onJump() {} });
	panel.showLoading();
	panel.setEntries([{ id: 'f1', kind: 'figure', label: 'Fig. 1', caption: 'Architecture', pageNumber: 2 }]);
	assert.equal(panel.isOpen(), false);
	assert.equal(doc.getElementById('zbf-fig-inspector-panel'), null);
});

test('ReaderFigureInspectorController mounts button before primaryDoc is ready', () => {
	const store = new Map();
	const kernel = new PluginKernel({
		prefAdapter: {
			get: (k) => store.get(k),
			set: (k, v) => store.set(k, v),
			clear: (k) => store.delete(k),
		},
	});

	const chromeDoc = makeMockDoc();
	const tablist = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	tablist.setAttribute('role', 'tablist');
	tablist.className = 'start';
	const outlineBtn = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
	outlineBtn.id = 'viewOutline';
	outlineBtn.parentElement = tablist;
	tablist.appendChild(outlineBtn);
	chromeDoc.body.appendChild(tablist);

	const customSections = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	customSections.className = 'custom-sections';
	chromeDoc.body.appendChild(customSections);

	const origGetById = chromeDoc.getElementById;
	chromeDoc.getElementById = (id) => (id === 'viewOutline' ? outlineBtn : origGetById(id));
	chromeDoc.querySelector = (sel) => {
		if (sel === '.toolbar .custom-sections') return customSections;
		if (sel === '.start[role="tablist"]') return tablist;
		if (sel === '.toolbar') return customSections;
		return null;
	};

	// Mock reader WITHOUT _internalReader._primaryView._iframeWindow (primaryDoc not ready yet)
	const reader = {
		type: 'pdf',
		_iframeWindow: { document: chromeDoc },
	};

	const figCtrl = new ReaderFigureInspectorController(kernel);
	figCtrl.start();

	figCtrl.attachReader(reader);

	assert.equal(tablist.children.length, 2, 'Expected Figure Inspector icon button appended beside #viewOutline');
	assert.match(tablist.children[1].className, /zbf-fig-inspector-btn/);
	assert.equal(tablist.children[1].getAttribute('role'), 'tab');

	figCtrl.stop();
	kernel.shutdown();
});

test('ReaderFigureInspectorController survives throwing cross-compartment chromeDoc.defaultView.MutationObserver and relocates to sidebarTablist', () => {
	const store = new Map();
	const kernel = new PluginKernel({
		prefAdapter: {
			get: (k) => store.get(k),
			set: (k, v) => store.set(k, v),
			clear: (k) => store.delete(k),
		},
	});

	const chromeDoc = makeMockDoc();
	chromeDoc.defaultView = {
		MutationObserver: class {
			constructor() {
				throw new Error('Permission denied to access property "apply"');
			}
		},
	};
	const customSections = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	customSections.className = 'custom-sections';
	chromeDoc.body.appendChild(customSections);

	let tablist = null;
	let outlineBtn = null;
	const origGetById = chromeDoc.getElementById;
	chromeDoc.getElementById = (id) => (id === 'viewOutline' ? outlineBtn : origGetById(id));
	chromeDoc.querySelector = (sel) => {
		if (sel === '.toolbar .custom-sections') return customSections;
		if (sel === '.start[role="tablist"]') return tablist;
		if (sel === '.toolbar') return customSections;
		return null;
	};

	const reader = {
		type: 'pdf',
		_iframeWindow: { document: chromeDoc },
	};

	const figCtrl = new ReaderFigureInspectorController(kernel);
	figCtrl.start();
	// Initial mount before sidebarTablist exists -> mounts in .custom-sections without throwing
	figCtrl.attachReader(reader, undefined, chromeDoc);
	assert.equal(customSections.children.length, 1);

	// Now sidebarTablist appears and renderToolbar / attachReader re-runs -> relocates into tablist
	tablist = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	tablist.className = 'start';
	outlineBtn = chromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
	outlineBtn.id = 'viewOutline';
	outlineBtn.parentElement = tablist;
	tablist.appendChild(outlineBtn);
	chromeDoc.body.appendChild(tablist);

	figCtrl.attachReader(reader, undefined, chromeDoc);
	assert.equal(tablist.children.length, 2);
	assert.equal(tablist.children[1].getAttribute('role'), 'tab');

	figCtrl.stop();
	kernel.shutdown();
});

test('Figure inspector handles 2-column captions, Scheme/nature delimiters, wrappedJSObject PDFViewerApplication, and Cu.unwaiveXrays', async () => {
	clearFigureIndexCache();
	// 1. 2-column ACS/IEEE page items with narrow 18pt gutter (left endX=294, right x=312) at exact same y=420
	const twoColItems = [
		{ str: 'Left column body text continues here', width: 246, transform: [1, 0, 0, 1, 48, 420] },
		{ str: 'Figure 1. Optical anisotropy of MoS2.', width: 150, transform: [1, 0, 0, 1, 312, 420] },
		{ str: 'Scheme 1. Synthesis pathway.', width: 120, transform: [1, 0, 0, 1, 48, 300] },
		{ str: 'Fig. 2 | Strain-dependent photoluminescence.', width: 170, transform: [1, 0, 0, 1, 312, 240] },
	];
	const twoColEntries = extractCaptionsFromPageItems(twoColItems, 1);
	assert.equal(twoColEntries.length, 3);
	assert.equal(twoColEntries[0].label, 'Fig. 1');
	assert.match(twoColEntries[0].caption, /Optical anisotropy/);
	assert.equal(twoColEntries[1].kind, 'figure');
	assert.equal(twoColEntries[1].label, 'Scheme 1');
	assert.equal(twoColEntries[2].label, 'Fig. 2');

	// 2. Cu.unwaiveXrays + awaitCrossCompartment + primaryWin.wrappedJSObject.PDFViewerApplication
	const prevCu = globalThis.Cu;
	const nativeAbortController = globalThis.AbortController;
	const xrayChromeDoc = makeMockDoc();
	xrayChromeDoc.defaultView = { AbortController: nativeAbortController };
	globalThis.AbortController = undefined;
	const waivedChromeDoc = { wrappedJSObject: true };
	const waivedPromise = {
		then: () => { throw new Error('Should unwaive before calling then'); },
	};
	const unwaivedPromise = Promise.resolve('unwaived-ok');
	globalThis.Cu = {
		unwaiveXrays: (d) => (d === waivedChromeDoc ? xrayChromeDoc : d === waivedPromise ? unwaivedPromise : d),
	};
	try {
		assert.equal(ensureXrayDocument(waivedChromeDoc), xrayChromeDoc);
		assert.equal(await awaitCrossCompartment(waivedPromise), 'unwaived-ok');

		const tablist = xrayChromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
		tablist.className = 'start';
		const outlineBtn = xrayChromeDoc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
		outlineBtn.id = 'viewOutline';
		outlineBtn.parentElement = tablist;
		tablist.appendChild(outlineBtn);
		xrayChromeDoc.body.appendChild(tablist);
		const origGetById = xrayChromeDoc.getElementById;
		xrayChromeDoc.getElementById = (id) => (id === 'viewOutline' ? outlineBtn : origGetById(id));

		const primaryDoc = makeMockDoc();
		const mockPdfDoc = {
			numPages: 1,
			getPage: async () => ({
				wrappedJSObject: {
					getTextContent: async () => ({ wrappedJSObject: { items: twoColItems } }),
				},
			}),
		};
		// primaryWin.PDFViewerApplication is undefined on Xray; only exists on primaryWin.wrappedJSObject!
		const primaryWin = {
			document: primaryDoc,
			wrappedJSObject: {
				PDFViewerApplication: {
					page: 1,
					pdfDocument: { wrappedJSObject: mockPdfDoc },
				},
			},
		};
		const reader = {
			type: 'pdf',
			itemID: 999,
			_iframeWindow: { document: waivedChromeDoc },
			_internalReader: { _primaryView: { _iframeWindow: primaryWin } },
		};

		const store = new Map();
		const kernel = new PluginKernel({
			prefAdapter: { get: (k) => store.get(k), set: (k, v) => store.set(k, v), clear: (k) => store.delete(k) },
		});
		const figCtrl = new ReaderFigureInspectorController(kernel);
		figCtrl.start();
		figCtrl.attachReader(reader, undefined, waivedChromeDoc);

		assert.equal(tablist.children.length, 2);
		tablist.children[1].click();
		await new Promise((r) => setTimeout(r, 40));

		const panelEl = xrayChromeDoc.getElementById('zbf-fig-inspector-panel');
		assert.ok(panelEl, 'Expected FigureInspectorPanel mounted in Xray-wrapped chromeDoc');
		const rows = panelEl.querySelectorAll('.zbf-fi-item');
		assert.equal(rows.length, 3);

		figCtrl.stop();
		kernel.shutdown();
	} finally {
		globalThis.Cu = prevCu;
		globalThis.AbortController = nativeAbortController;
	}

	// 3. Fallback to globalThis.Components.utils when globalThis.Cu is undefined
	const prevComponents = globalThis.Components;
	globalThis.Cu = undefined;
	globalThis.Components = {
		utils: {
			unwaiveXrays: (d) => (d === waivedChromeDoc ? xrayChromeDoc : d),
		},
	};
	try {
		assert.equal(ensureXrayDocument(waivedChromeDoc), xrayChromeDoc);
	} finally {
		globalThis.Cu = prevCu;
		globalThis.Components = prevComponents;
	}
});

test('Caption scoring rejects inline prose mentions like "Fig. 1(a–c) shows..." and prefers real captions across pages', async () => {
	clearFigureIndexCache();
	// Page 2 has inline mentions at line start & wrapped mid-sentence continuations
	const page2Prose = [
		{ str: '3.1. Material quality and ferroelectric domain verification', width: 230, height: 10, fontName: 'Times-Bold', transform: [10, 0, 0, 10, 312, 620] },
		{ str: 'Fig. 1', width: 24, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 322, 602] },
		{ str: '(a–c) shows Raman spectra of exfoliated MoS2, CIPS, and h-BN', width: 220, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 346.5, 602] },
		{ str: 'The transfer characteristics of thin-CIPS devices are shown in', width: 238, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 312, 540] },
		{ str: 'Fig. 2. The hysteresis window expands under gate sweep.', width: 220, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 312, 528] },
		{ str: 'Table 1 summarizes the measured coercive fields.', width: 205, height: 9.5, fontName: 'Times-Roman', transform: [9.5, 0, 0, 9.5, 48, 500] },
	];
	assert.equal(extractCaptionsFromPageItems(page2Prose, 2).length, 0);

	// Page 3 has the real Figure 1 and Figure 2 captions below graphics
	const page3Real = [
		{ str: 'Fig. 1.', width: 27, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 520] },
		{ str: 'Raman and PFM characterization of exfoliated MoS2/CIPS/h-BN.', width: 235, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 78, 520] },
		{ str: 'Fig. 2.', width: 27, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 210] },
		{ str: 'Thin-CIPS MoS2/CIPS FeFETs and electrical switching.', width: 225, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 78, 210] },
	];
	const mockDoc = {
		numPages: 2,
		getPage: async (p) => ({
			getTextContent: async () => ({ items: p === 1 ? page2Prose : page3Real }),
		}),
	};
	const all = await extractPdfFiguresIndex(888, mockDoc);
	assert.equal(all.length, 2);
	assert.equal(all[0].label, 'Fig. 1');
	assert.equal(all[0].pageNumber, 2);
	assert.match(all[0].caption, /Raman and PFM characterization/);
	assert.equal(all[1].label, 'Fig. 2');
	assert.equal(all[1].pageNumber, 2);
});

test('Multi-panel figure crop merges axis-separated subplots, encloses axis labels, respects prose barriers, and crops below-caption tables', () => {
	const page = [0, 0, 612, 792];
	// Full-width 2-panel figure (gap = 34pt occupied by panel b y-axis title) with short 1-line caption
	const fullWidthGraphics = [
		[56, 540, 260, 690],
		[294, 540, 520, 690],
	];
	const labelAndTableText = [
		{ str: '(a)', width: 12, height: 9, transform: [9, 0, 0, 9, 44, 696] },
		{ str: 'Raman shift (cm-1)', width: 85, height: 8, transform: [8, 0, 0, 8, 120, 524] },
		{ str: 'Fig. 1. Raman spectra of flakes.', width: 140, height: 8.5, transform: [8.5, 0, 0, 8.5, 48, 502] },
		// Below-caption Table 1 at y=360 with horizontal table rules at y=342..260
		{ str: 'Table 1. Device parameters across thicknesses.', width: 190, height: 8.5, transform: [8.5, 0, 0, 8.5, 48, 360] },
		{ str: 'Sample   Thickness   Mobility', width: 140, height: 8, transform: [8, 0, 0, 8, 54, 330] },
	];
	const tableRules = [
		[48, 342, 290, 343],
		[48, 324, 290, 325],
		[48, 260, 290, 261],
	];
	const zones = buildPageTextZones(labelAndTableText, page, tableRules);
	const figCrop = findPdfFigureCrop(fullWidthGraphics, page, { kind: 'figure', pageNumber: 1, x: 48, endX: 188, y: 502 }, zones);
	assert.deepEqual(figCrop, [38, 518, 526, 711]);

	const tableCrop = findPdfFigureCrop([], page, { kind: 'table', pageNumber: 1, x: 48, endX: 238, y: 360 }, zones);
	assert.deepEqual(tableCrop, [42, 254, 296, 349]);

	// Now place right-column prose barrier between x=312..555 at y=550..680 -> left-column figure must NOT merge right-column graphic
	const proseRight = [
		...labelAndTableText,
		{ str: 'Right column body paragraph line one discussing ferroelectric polarization switching.', width: 242, height: 9.5, transform: [9.5, 0, 0, 9.5, 312, 620] },
		{ str: 'Right column body paragraph line two continuing device fabrication measurements.', width: 242, height: 9.5, transform: [9.5, 0, 0, 9.5, 312, 608] },
	];
	const blockedZones = buildPageTextZones(proseRight, page);
	const singleColGraphics = [
		[56, 540, 260, 690],
		[320, 640, 520, 720],
	];
	const leftOnlyCrop = findPdfFigureCrop(singleColGraphics, page, { kind: 'figure', pageNumber: 1, x: 48, endX: 188, y: 502 }, blockedZones);
	assert.equal(leftOnlyCrop[2], 266);
});

test('Handles kerned word splits, Elsevier/IEEE 2-line Table I headers, clipping-path exclusion, Form XObject bbox rescue, and pixel whitespace trimming', () => {
	// 1. Kerned splits ("Fig"+"ure 1.") and 2-line Elsevier/IEEE standalone table headers ("Table 1\n...", "TABLE II\n...")
	const items = [
		{ str: 'Fig', width: 12, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 520] },
		{ str: 'ure 1.', width: 24, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 60.2, 520] },
		{ str: 'Band alignment of heterostructure.', width: 150, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 88, 520] },
		{ str: 'Table 1', width: 32, height: 9, fontName: 'Times-Bold', transform: [9, 0, 0, 9, 48, 380] },
		{ str: 'Comparison of ferroelectric FET memory performance.', width: 215, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 48, 367] },
		{ str: 'TABLE II', width: 40, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 312, 380] },
		{ str: 'Summary of extracted switching times across temperatures.', width: 220, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 312, 367] },
	];
	const extracted = extractCaptionsFromPageItems(items, 3);
	assert.equal(extracted.length, 3);
	assert.equal(extracted[0].label, 'Fig. 1');
	assert.equal(extracted[1].label, 'Table 1');
	assert.match(extracted[1].caption, /Comparison of ferroelectric FET/);
	assert.equal(extracted[2].label, 'Table II');
	assert.match(extracted[2].caption, /Summary of extracted switching/);

	// 2. Ignore invisible clipping paths (OPS.endPath = 28), rescue Form XObject bbox (74/75), and cluster fine vector strokes
	const page = [0, 0, 612, 792];
	const ops = {
		fnArray: [
			91, // endPath=28 invisible clipping box -> must be ignored!
			74, 75, // Form XObject with bbox [60, 540, 220, 660] and 0 large child paths -> rescued!
			91, 91, 91, 91, 91, // 5 fine vector strokes in same 28pt grid cell around (340, 580) -> clustered!
		],
		argsArray: [
			[28, null, [20, 200, 580, 740]],
			[[1, 0, 0, 1, 0, 0], [60, 540, 220, 660]], [],
			[20, null, [332, 572, 340, 580]],
			[20, null, [336, 575, 346, 582]],
			[20, null, [338, 578, 349, 586]],
			[20, null, [334, 574, 348, 588]],
			[20, null, [333, 571, 350, 587]],
		],
	};
	const graphics = collectPdfGraphics(ops, page);
	assert.equal(graphics.some((g) => g[0] === 20 && g[2] === 580), false, 'Invisible clipping path must be excluded');
	assert.deepEqual(graphics[0], [60, 540, 220, 660]);
	assert.equal(graphics.length, 2);

	// 3. trimCanvasWhitespace trims extra white borders to uniform 6px padding and detects blank crops
	const makePixelCanvas = (w, h, drawInk) => {
		const buf = new Uint8ClampedArray(w * h * 4).fill(255);
		if (drawInk) {
			for (let y = 30; y < 50; y++) {
				for (let x = 40; x < 70; x++) {
					const idx = (y * w + x) * 4;
					buf[idx] = 20; buf[idx + 1] = 30; buf[idx + 2] = 40;
				}
			}
		}
		const canvas = { width: w, height: h };
		const ctx = { getImageData: () => ({ data: buf }) };
		return { canvas, ctx };
	};
	let drawnArgs = null;
	const mockWin = {
		document: {
			createElement: () => ({
				width: 0,
				height: 0,
				getContext: () => ({
					fillStyle: '',
					fillRect() {},
					drawImage(...args) { drawnArgs = args; },
				}),
			}),
		},
	};
	const inkSample = makePixelCanvas(120, 100, true);
	const trimmed = trimCanvasWhitespace(mockWin, inkSample.canvas, inkSample.ctx);
	assert.equal(trimmed.blank, false);
	assert.equal(trimmed.canvas.width, 42); // (70 - 40) + 12 = 42
	assert.equal(trimmed.canvas.height, 32); // (50 - 30) + 12 = 32
	assert.ok(drawnArgs);

	const blankSample = makePixelCanvas(80, 80, false);
	assert.equal(trimCanvasWhitespace(mockWin, blankSample.canvas, blankSample.ctx).blank, true);
});

test('Recognizes space-delimited, Chinese, and Supplementary/Extended Data captions while rejecting Chinese inline mentions', () => {
	const items = [
		// Bold label + plain title, no punctuation (ACS/Cell style "Figure 1 Title")
		{ str: 'Figure 1', width: 34, height: 8.5, fontName: 'Arial-BoldMT', transform: [8.5, 0, 0, 8.5, 48, 600] },
		{ str: 'Schematic of the device stack.', width: 130, height: 8.5, fontName: 'ArialMT', transform: [8.5, 0, 0, 8.5, 86, 600] },
		// Chinese caption without delimiter
		{ str: '图 2 钙钛矿薄膜的形貌表征', width: 120, height: 9, fontName: 'SimSun', transform: [9, 0, 0, 9, 48, 420] },
		// Chinese inline mention at line start must be rejected
		{ str: '图3显示了不同温度下的衰减曲线', width: 140, height: 9, fontName: 'SimSun', transform: [9, 0, 0, 9, 48, 300] },
		// Nature supplementary and extended data
		{ str: 'Supplementary Fig. 1 | Raman spectra of flakes.', width: 200, height: 8.5, fontName: 'Arial-BoldMT', transform: [8.5, 0, 0, 8.5, 312, 200] },
		{ str: 'Extended Data Fig. 2 | Switching statistics.', width: 190, height: 8.5, fontName: 'Arial-BoldMT', transform: [8.5, 0, 0, 8.5, 312, 120] },
	];
	const out = extractCaptionsFromPageItems(items, 1);
	const labels = out.map((e) => e.label);
	assert.deepEqual(labels, ['Fig. 1', '图 2', 'Supplementary Fig. 1', 'Extended Data Fig. 2']);
	assert.equal(out.some((e) => e.label.includes('3')), false);
	assert.deepEqual(extractCaptionsFromPageItems([{ str: 'Plain body paragraph without captions.', width: 150, transform: [1, 0, 0, 1, 48, 300] }], 1), []);
});

test('Scientific paper figure/table matching handles 2-col isolation, wide subplot gaps, side captions, booktabs tables, and appendix labels', () => {
	const page = [0, 0, 612, 792];
	// 1. Two-column gutter isolation: Fig. 1 in left column must not merge Fig. 2 in right column (18pt gutter across x=306)
	const leftFig = [48, 520, 294, 650];
	const rightFig = [312, 520, 564, 650];
	const zonesEmpty = buildPageTextZones([], page, []);
	const cropLeft = findPdfFigureCrop([leftFig, rightFig], page, { kind: 'figure', pageNumber: 1, x: 48, endX: 290, y: 500 }, zonesEmpty);
	assert.deepEqual(cropLeft, [42, 514, 300, 656]);

	// 2. Multi-panel figure with 64pt gap bridged by axis label + Appendix caption extraction
	const panelA = [48, 520, 220, 660];
	const panelB = [284, 520, 460, 660];
	const zonesPanel = buildPageTextZones([
		{ str: 'Intensity (a.u.)', width: 52, height: 8, transform: [8, 0, 0, 8, 226, 585] },
	], page, []);
	const cropMulti = findPdfFigureCrop([panelA, panelB], page, { kind: 'figure', pageNumber: 1, x: 48, endX: 460, y: 500 }, zonesPanel);
	assert.deepEqual(cropMulti, [42, 514, 466, 666]);

	const appendixItems = [
		{ str: 'Fig. A1: Supplemental XRD patterns.', width: 160, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 495] },
		{ str: 'Additional line of caption.', width: 110, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 48, 482] },
	];
	const appOut = extractCaptionsFromPageItems(appendixItems, 1);
	assert.equal(appOut.length, 1);
	assert.equal(appOut[0].label, 'Fig. A1');
	assert.equal(appOut[0].bottomY, 482);

	// 3. Side-caption layout (figure on left, caption in right column at same Y)
	const sideFig = [48, 340, 310, 520];
	const cropSide = findPdfFigureCrop([sideFig], page, { kind: 'figure', pageNumber: 1, x: 330, endX: 550, y: 460 }, zonesEmpty);
	assert.deepEqual(cropSide, [42, 334, 316, 526]);

	// 4. Booktabs table with wide data rows inside rules (must NOT become prose barriers) and narrower spanner midrule
	const topRule = [48, 620, 560, 621];
	const midRule = [210, 595, 560, 596];
	const botRule = [48, 440, 560, 441];
	const tableText = [
		{ str: 'Table 1. Performance comparison across benchmarks.', width: 230, height: 9, transform: [9, 0, 0, 9, 48, 636] },
		{ str: 'Method A baseline with full configuration and metrics', width: 220, height: 8.5, transform: [8.5, 0, 0, 8.5, 52, 560] },
		{ str: 'Method B proposed with full configuration and metrics', width: 220, height: 8.5, transform: [8.5, 0, 0, 8.5, 52, 548] },
	];
	const tableZones = buildPageTextZones(tableText, page, [topRule, midRule, botRule]);
	const tableCrop = findPdfFigureCrop([], page, { kind: 'table', pageNumber: 1, x: 48, endX: 280, y: 636 }, tableZones);
	assert.deepEqual(tableCrop, [42, 434, 566, 627]);

	// 5. Appendix/Supplemental variant prefixes + vertically unaligned separate figures with 52pt gap do not merge
	const varItems = [
		{ str: 'Appendix Fig. A2: Calibration curves.', width: 160, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 520] },
		{ str: 'Supplemental Table S3. Hyperparameters.', width: 170, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 320] },
	];
	const varOut = extractCaptionsFromPageItems(varItems, 2);
	assert.deepEqual(varOut.map((e) => e.label), ['Appendix Fig. A2', 'Supplemental Table S3']);

	const lowerFig = [48, 250, 290, 380];
	const upperUnalignedFig = [140, 432, 540, 580];
	const stackedCrop = findPdfFigureCrop([lowerFig, upperUnalignedFig], page, { kind: 'figure', pageNumber: 2, x: 48, endX: 290, y: 230 }, zonesEmpty);
	assert.deepEqual(stackedCrop, [42, 244, 296, 386]);
});

test('Stacked framed figures keep the preceding multiline caption out of the lower crop', () => {
	const page = [0, 0, 595, 842];
	const row = (str, y, width, x = 129) => ({str, width, height:8, transform:[8,0,0,8,x,y]});
	const text = [
		row('Figure 1. (a) and (c) Height profiles from the sample.',658,396),
		row('The two maps were obtained under the same conditions.',649,398),
		row('The contrast does not correlate with the local height',640,412),
		row('or the topographic features.',631,121),
		row('Intensity (a.u.)',609,68,285),
		row('Figure 2. (a) and (b) Surface potential.',330,400),
	];
	const zones = buildPageTextZones(text,page,[[119,778,551,779],[119,618,551,619],[119,602,551,603]]);
	assert.ok(zones.barriers.some(b=>b[1]===631),'short final caption line is a boundary');
	assert.ok(zones.labels.some(b=>b[1]===609),'nearby genuine axis label remains available');
	const crop = findPdfFigureCrop([[129,672,543,769],[129,346,543,592],[119,602,551,603],[119,618,551,619]],
		page,{kind:'figure',pageNumber:4,x:129,endX:540,y:330},zones);
	assert.ok(crop && crop[3]<631 && crop[3]>=617 && crop[1]<=346);
});

test('A short paragraph ending just above an image clips padding without excluding that image', () => {
	const page = [0,0,595,842];
	const row = (str,y,width) => ({str,width,height:10,transform:[10,0,0,10,76,y]});
	const text = [row('The last few lines of a paragraph describe the effect of the voltage.',560,493),
		row('This results in the gradual displacement of the domain',547,493),row('perimeter.',534,54),
		row('Figure 4. (a) and (b) Height and potential maps.',315,453)];
	const zones = buildPageTextZones(text,page);
	const crop = findPdfFigureCrop([[76,329,528,531.4]],page,{kind:'figure',pageNumber:7,x:76,endX:529,y:315},zones);
	assert.ok(crop && crop[3]>=531.4 && crop[3]<534);
});
