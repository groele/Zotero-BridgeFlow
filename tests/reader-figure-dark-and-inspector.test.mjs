import test from 'node:test';
import assert from 'node:assert/strict';
import {
	isReaderDarkModeActive,
	ReaderFigureDarkProtectController,
} from '../src/domains/visual-notes/reader/figure-dark-protect.ts';
import {
	clearFigureIndexCache,
	extractCaptionsFromPageItems,
	extractPdfFiguresIndex,
} from '../src/domains/visual-notes/reader/figure-index-extract.ts';
import { ReaderFigureInspectorController } from '../src/domains/visual-notes/reader/figure-inspector-controller.ts';
import { FigureInspectorPanel } from '../src/domains/visual-notes/reader/figure-inspector-panel.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { awaitCrossCompartment, ensureXrayDocument } from '../src/services/host/host-queries.ts';

function makeMockDoc() {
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
			click() {
				for (const fn of listeners.get('click') || []) fn({ stopPropagation() {}, preventDefault() {} });
			},
		};
		return new Proxy(el, {
			set(target, prop, value) {
				target[prop] = value;
				if (prop === 'id' && value) byId.set(String(value), target);
				return true;
			},
		});
	};
	const head = makeEl('head');
	const body = makeEl('body');
	return {
		head,
		body,
		documentElement: body,
		getElementById: (id) => byId.get(id) || null,
		querySelector: (sel) => body.querySelector(sel),
		querySelectorAll: (sel) => body.querySelectorAll(sel),
		addEventListener() {},
		removeEventListener() {},
		createElementNS: (_ns, tag) => makeEl(tag),
	};
}

test('isReaderDarkModeActive detects dark theme attributes, classes, and invert filter', () => {
	assert.equal(isReaderDarkModeActive({ documentElement: { getAttribute: () => 'light', classList: { contains: () => false }, style: {} } }), false);
	assert.equal(isReaderDarkModeActive({ documentElement: { getAttribute: (k) => (k === 'data-color-scheme' ? 'dark' : ''), classList: { contains: () => false }, style: {} } }), true);
	assert.equal(isReaderDarkModeActive({ documentElement: { getAttribute: () => '', classList: { contains: (c) => c === 'dark-mode' }, style: {} } }), true);
	assert.equal(isReaderDarkModeActive({ documentElement: { getAttribute: () => '', classList: { contains: () => false }, style: { filter: 'invert(90%)' } } }), true);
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
		getPage: async (p) => {
			getPageCalls++;
			return { getTextContent: async () => ({ items: p === 1 ? page1Items : page2Items }) };
		},
	};

	const first = await extractPdfFiguresIndex(777, mockPdfDoc);
	assert.equal(first.length, 3);
	assert.equal(getPageCalls, 2);

	// Second call hits cache without touching pdfDoc.getPage
	const second = await extractPdfFiguresIndex(777, mockPdfDoc);
	assert.equal(second.length, 3);
	assert.equal(getPageCalls, 2);

	clearFigureIndexCache(777);
	await extractPdfFiguresIndex(777, mockPdfDoc);
	assert.equal(getPageCalls, 4);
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
		{ id: 'f1', kind: 'figure', label: 'Fig. 1', caption: 'Architecture', pageNumber: 2 },
		{ id: 't1', kind: 'table', label: 'Table 1', caption: 'Latency', pageNumber: 5 },
	]);
	assert.equal(panel.isOpen(), true);

	const panelEl = doc.getElementById('zbf-fig-inspector-panel');
	const items = panelEl.querySelectorAll('.zbf-fi-item');
	assert.equal(items.length, 2);

	const backBtn = panelEl.querySelector('.zbf-fi-back');
	assert.equal(backBtn.hidden, true);

	items[1].click();
	assert.deepEqual(jumped, ['t1']);
	assert.equal(backBtn.hidden, false);

	backBtn.click();
	assert.equal(backed, 1);
	assert.equal(backBtn.hidden, true);
});

test('ReaderFigureInspectorController and ReaderFigureDarkProtectController mount buttons before primaryDoc is ready', () => {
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
	const darkCtrl = new ReaderFigureDarkProtectController(kernel);
	figCtrl.start();
	darkCtrl.start();

	figCtrl.attachReader(reader);
	darkCtrl.attachReader(reader);

	assert.equal(tablist.children.length, 2, 'Expected Figure Inspector icon button appended beside #viewOutline');
	assert.match(tablist.children[1].className, /zbf-fig-inspector-btn/);
	assert.equal(tablist.children[1].getAttribute('role'), 'tab');
	assert.equal(customSections.children.length, 1, 'Expected Dark Protect button mounted in .custom-sections');

	figCtrl.stop();
	darkCtrl.stop();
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
	const xrayChromeDoc = makeMockDoc();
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
