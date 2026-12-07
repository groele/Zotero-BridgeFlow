import test from 'node:test';
import assert from 'node:assert/strict';
import { TypedEventBus } from '../src/kernel/event-bus.ts';
import { UnifiedClipboardService } from '../src/services/clipboard-service.ts';
import {
	extractReferenceEntryAtDestination,
	extractReferenceFromTextItems,
	extractReferenceQueryFromLink,
	formatMatchedItemSummary,
	isLikelyCitationLink,
} from '../src/domains/visual-notes/reader/citation-preview-extract.ts';
import { CitationPreviewCard } from '../src/domains/visual-notes/reader/citation-preview-card.ts';
import { ReaderCitationPreviewController } from '../src/domains/visual-notes/reader/citation-preview-controller.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';

function makeMockDoc() {
	const byId = new Map();
	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const el = {
			tagName: tag.toUpperCase(),
			id: '',
			className: '',
			textContent: '',
			type: '',
			isConnected: true,
			children,
			style: {},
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
			remove() {
				el.isConnected = false;
				if (el.id) byId.delete(el.id);
			},
			getBoundingClientRect: () => ({ left: 100, top: 100, right: 460, bottom: 260, width: 360, height: 160 }),
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener() {},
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
	const doc = {
		head,
		body,
		documentElement: body,
		defaultView: { innerWidth: 1200, innerHeight: 800 },
		getElementById: (id) => byId.get(id) || null,
		querySelector: () => null,
		querySelectorAll: () => [],
		createElementNS: (_ns, tag) => makeEl(tag),
		addEventListener() {},
		removeEventListener() {},
	};
	return doc;
}

test('UnifiedClipboardService.copyPdfAttachment copies single PDF and supports multi-attachment chooser', async () => {
	const prevZotero = globalThis.Zotero;
	const prevCc = globalThis.Cc;
	const prevCi = globalThis.Ci;

	const clipboardTransfers = [];
	globalThis.Cc = {
		'@mozilla.org/widget/transferable;1': {
			createInstance: () => {
				const flavors = [];
				const data = new Map();
				return {
					init() {},
					addDataFlavor(f) { flavors.push(f); },
					setTransferData(f, val) { data.set(f, val); },
					flavors,
					data,
				};
			},
		},
		'@mozilla.org/widget/clipboard;1': {
			getService: () => ({
				setData(t) { clipboardTransfers.push(t); },
			}),
		},
	};
	globalThis.Ci = {
		nsITransferable: 'nsITransferable',
		nsIClipboard: { kGlobalClipboard: 1 },
	};

	const mainPdf = {
		id: 101,
		deleted: false,
		attachmentFilename: 'paper-main.pdf',
		isPDFAttachment: () => true,
		fileExists: async () => true,
		getFilePathAsync: async () => 'C:\\Zotero\\storage\\ABC\\paper-main.pdf',
		getField: () => 'Main Paper',
	};
	const siPdf = {
		id: 102,
		deleted: false,
		attachmentFilename: 'paper-si.pdf',
		isPDFAttachment: () => true,
		fileExists: async () => true,
		getFilePathAsync: async () => 'C:\\Zotero\\storage\\DEF\\paper-si.pdf',
		getField: () => '[补充材料] SI',
	};
	const itemsMap = new Map([[101, mainPdf], [102, siPdf]]);
	globalThis.Zotero = {
		Items: { get: (id) => itemsMap.get(id) },
		File: { pathToFile: (p) => ({ path: p, exists: () => true }) },
	};

	try {
		const bus = new TypedEventBus();
		const svc = new UnifiedClipboardService({ formatItems: async () => ({ html: '', text: '', styleID: '' }) }, bus);

		// Direct PDF attachment copy
		const res1 = await svc.copyPdfAttachment(101);
		assert.equal(res1.ok, true);
		assert.equal(res1.filename, 'paper-main.pdf');
		assert.equal(clipboardTransfers.length, 1);
		assert.equal(clipboardTransfers[0].flavors[0], 'application/x-moz-file');
		assert.equal(clipboardTransfers[0].data.get('application/x-moz-file').path, 'C:\\Zotero\\storage\\ABC\\paper-main.pdf');

		// Regular item with multiple PDFs -> chooser picks SI
		const regularItem = {
			id: 100,
			deleted: false,
			isRegularItem: () => true,
			getBestAttachment: async () => mainPdf,
			getAttachments: () => [101, 102],
		};
		let chooserCalledWith = 0;
		const res2 = await svc.copyPdfAttachment(regularItem, {
			chooseAttachment: async (list) => {
				chooserCalledWith = list.length;
				return list[1];
			},
		});
		assert.equal(chooserCalledWith, 2);
		assert.equal(res2.ok, true);
		assert.equal(res2.filename, 'paper-si.pdf');

		// Cancelled chooser
		const res3 = await svc.copyPdfAttachment(regularItem, { chooseAttachment: async () => null });
		assert.equal(res3.ok, false);
		assert.equal(res3.reason, 'cancelled');

		// No PDF
		const emptyItem = { id: 103, deleted: false, isRegularItem: () => true, getAttachments: () => [] };
		const res4 = await svc.copyPdfAttachment(emptyItem);
		assert.equal(res4.ok, false);
		assert.equal(res4.reason, 'no-pdf');
	} finally {
		globalThis.Zotero = prevZotero;
		globalThis.Cc = prevCc;
		globalThis.Ci = prevCi;
	}
});

test('Citation preview extractors resolve DOI, arXiv, and PDF destination reference entries', async () => {
	assert.equal(isLikelyCitationLink('#figure.1', 'Fig. 1'), false);
	assert.equal(isLikelyCitationLink('#section.2', 'Section 2'), false);
	assert.equal(isLikelyCitationLink('#cite.smith2020', '[1]'), true);
	assert.equal(isLikelyCitationLink('https://doi.org/10.1038/s41586-020-2649-2', '[12]'), true);
	assert.deepEqual(
		extractReferenceQueryFromLink('https://doi.org/10.1038/s41586-020-2649-2', '[12]'),
		{ kind: 'doi', query: '10.1038/s41586-020-2649-2' },
	);
	assert.deepEqual(
		extractReferenceQueryFromLink('https://arxiv.org/abs/2305.10403', 'arXiv'),
		{ kind: 'arxiv', query: 'arXiv:2305.10403' },
	);
	assert.deepEqual(
		extractReferenceQueryFromLink('#cite.smith2020', '[1]'),
		{ kind: 'internal', query: '[1]', destName: 'cite.smith2020' },
	);

	const textItems = [
		{ str: '[1]', transform: [1, 0, 0, 1, 50, 500] },
		{ str: 'Smith, J. & Doe, A. (2020). Neural scaling-', transform: [1, 0, 0, 1, 72, 500] },
		{ str: 'laws in scientific discovery. Nature, 580, 12-18.', transform: [1, 0, 0, 1, 72, 486] },
		{ str: '[2] Next Reference Should Stop Here (2021).', transform: [1, 0, 0, 1, 50, 470] },
	];
	const single = extractReferenceFromTextItems(textItems, 500);
	assert.equal(single, '[1] Smith, J. & Doe, A. (2020). Neural scalinglaws in scientific discovery. Nature, 580, 12-18.');

	const mockPdfDoc = {
		getDestination: async (name) => (name === 'cite.smith2020' ? [{ num: 9 }, { name: 'XYZ' }, 50, 500] : null),
		getPageIndex: async () => 8,
		getPage: async (pageNum) => {
			assert.equal(pageNum, 9);
			return { getTextContent: async () => ({ items: textItems }) };
		},
	};
	const resolved = await extractReferenceEntryAtDestination(mockPdfDoc, 'cite.smith2020');
	assert.match(resolved, /Smith, J\. & Doe, A\. \(2020\)/);
	assert.ok(!resolved.includes('Next Reference Should Stop Here'));
});

test('CitationPreviewCard renders Reference Linker match state and dispatches actions', () => {
	const doc = makeMockDoc();
	const opened = [];
	const located = [];
	const copied = [];
	const card = new CitationPreviewCard(doc, {
		onOpenPdf: (id) => opened.push(id),
		onLocateLibrary: (id) => located.push(id),
		onCopyCitation: (item) => copied.push(item),
		onCopyText: () => {},
	});

	const mockItem = {
		id: 42,
		getField: (f) => (f === 'title' ? 'Attention Is All You Need' : f === 'publicationTitle' ? 'NeurIPS' : f === 'date' ? '2017' : ''),
		getCreators: () => [{ lastName: 'Vaswani', firstName: 'Ashish' }],
	};
	const summary = formatMatchedItemSummary(mockItem);
	assert.equal(summary.title, 'Attention Is All You Need');
	assert.equal(summary.venue, 'NeurIPS');

	card.showResult(
		{ left: 120, top: 120, right: 180, bottom: 140 },
		'Vaswani et al. (2017)',
		[{ itemID: 42, title: 'Attention Is All You Need', score: 99, source: 'physical-exact', item: mockItem }],
	);

	const cardEl = doc.getElementById('zbf-cite-preview-card');
	assert.ok(cardEl, 'Expected floating citation preview card');
	const buttons = [];
	const walk = (n) => {
		if (!n) return;
		if (n.tagName === 'BUTTON') buttons.push(n);
		for (const c of n.children || []) walk(c);
	};
	walk(cardEl);
	const openBtn = buttons.find((b) => b.textContent === 'Open PDF');
	const locateBtn = buttons.find((b) => b.textContent === 'Show in Library');
	const copyBtn = buttons.find((b) => b.textContent === 'Copy Citation');
	assert.ok(openBtn && locateBtn && copyBtn);

	locateBtn.click();
	copyBtn.click();
	openBtn.click();
	assert.deepEqual(located, [42]);
	assert.equal(copied.length, 1);
	assert.deepEqual(opened, [42]);
	assert.equal(card.isOpen(), false);
});

test('ReaderCitationPreviewController retries attachReader when primaryDoc initializes after chromeDoc', async () => {
	const store = new Map();
	const kernel = new PluginKernel({
		prefAdapter: {
			get: (k) => store.get(k),
			set: (k, v) => store.set(k, v),
			clear: (k) => store.delete(k),
		},
	});
	const chromeDoc = makeMockDoc();
	const primaryDoc = makeMockDoc();
	const addedListeners = [];
	primaryDoc.addEventListener = (type) => { addedListeners.push(type); };
	const primaryWin = { document: primaryDoc, getSelection: () => null };
	const reader = {
		type: 'pdf',
		_iframeWindow: { document: chromeDoc },
		_internalReader: { _primaryView: {} },
	};

	const ctrl = new ReaderCitationPreviewController(kernel);
	ctrl.start();
	ctrl.attachReader(reader);
	assert.equal(addedListeners.length, 0);

	// Now primaryDoc becomes available before the retry timer fires
	reader._internalReader._primaryView._iframeWindow = primaryWin;
	await new Promise((r) => setTimeout(r, 240));
	assert.ok(addedListeners.includes('mouseover'), 'Expected mouseover listener attached after retry');

	// Verify stop() cleanly detaches without throwing
	ctrl.stop();
	kernel.shutdown();
});
