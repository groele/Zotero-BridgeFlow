import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainPortRegistry } from '../src/kernel/domain-ports.ts';
import {
	buildVisualFigureItems,
	filterVisualFigures,
	shortCardTitle,
} from '../src/domains/workspace/research/figure-gallery-model.ts';
import {
	parseNaturalFigureKey,
	resolvePaperGroupKey,
	sortVisualFiguresByPaper,
} from '../src/domains/workspace/research/figure-gallery-order.ts';
import {
	FIGURE_LIBRARY_PAGE_ID,
	closeFigureLibraryPage,
	openFigureLibraryPage,
} from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_GALLERY_CSS } from '../src/domains/workspace/research/figure-gallery-styles.ts';
import {
	renderSafeInlineTitle,
	toPlainTitleText,
	truncateSafeInlineMarkup,
} from '../src/domains/workspace/research/figure-gallery-title.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function createMemoryIOUtils() {
	const files = new Map();
	return {
		files,
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) { files.set(p, String(text)); },
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return raw instanceof Uint8Array ? raw : new Uint8Array(Buffer.from(String(raw)));
			},
			async write(p, bytes) { files.set(p, new Uint8Array(bytes)); },
			async remove(p) { files.delete(p); },
			async copy(src, dst) { if (files.has(src)) files.set(dst, files.get(src)); },
		},
	};
}

function createRichDom(itemsById, locale = 'zh-CN', opts = {}) {
	const withTextNodes = opts.withTextNodes !== false;
	const openedTabs = [];
	const tabMap = new Map();
	const docListeners = new Map();
	let blobSeq = 0;

	const makeTextNode = (value) => ({
		nodeType: 3,
		tagName: '#TEXT',
		parentElement: null,
		children: [],
		data: String(value ?? ''),
		get textContent() { return this.data; },
		set textContent(v) { this.data = String(v ?? ''); },
		remove() {
			if (!this.parentElement) return;
			const idx = this.parentElement.children.indexOf(this);
			if (idx >= 0) this.parentElement.children.splice(idx, 1);
			this.parentElement = null;
		},
	});

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let text = '';
		let explicitValue = null;
		const el = {
			nodeType: 1,
			tagName: String(tag).toUpperCase(),
			ownerDocument: null,
			parentElement: null,
			id: '',
			type: '',
			className: '',
			title: '',
			placeholder: '',
			alt: '',
			src: '',
			hidden: false,
			disabled: false,
			draggable: true,
			tabIndex: 0,
			scrollTop: 0,
			isContentEditable: false,
			dataset: {},
			style: { cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '', transform: '', setProperty() {} },
			children,
			get value() {
				if (explicitValue !== null) return explicitValue;
				if (el.tagName === 'SELECT') return el.options[0]?.value ?? '';
				return '';
			},
			set value(v) { explicitValue = String(v ?? ''); },
			get options() { return children.filter((c) => c.tagName === 'OPTION'); },
			get isConnected() {
				let cur = el;
				while (cur) {
					if (cur === doc.documentElement || cur === doc.body || cur.dataset?.tabHostRoot === '1') return true;
					cur = cur.parentElement;
				}
				return false;
			},
			get textContent() {
				if (children.length) return text + children.map((c) => c.textContent).join('');
				return text;
			},
			set textContent(v) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = String(v ?? '');
			},
			contains(node) {
				let cur = node;
				while (cur) {
					if (cur === el) return true;
					cur = cur.parentElement;
				}
				return false;
			},
			focus() { doc.activeElement = el; },
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') el.id = String(v);
				if (k === 'class') el.className = String(v);
			},
			getAttribute(k) {
				if (k === 'class') return el.className || attrs.get(k) || null;
				return attrs.has(k) ? attrs.get(k) : null;
			},
			getAttributeNames() { return [...attrs.keys()]; },
			removeAttribute(k) { attrs.delete(k); },
			hasAttribute(k) { return attrs.has(k); },
			appendChild(node) {
				if (node.parentElement) node.remove();
				node.parentElement = el;
				children.push(node);
				return node;
			},
			append(...nodes) { for (const n of nodes) el.appendChild(n); },
			replaceChildren(...nodes) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = '';
				for (const n of nodes) el.appendChild(n);
			},
			remove() {
				if (!el.parentElement) return;
				const idx = el.parentElement.children.indexOf(el);
				if (idx >= 0) el.parentElement.children.splice(idx, 1);
				el.parentElement = null;
			},
			addEventListener(type, fn) {
				const list = listeners.get(type) ?? [];
				list.push(fn);
				listeners.set(type, list);
			},
			removeEventListener(type, fn) {
				const list = listeners.get(type);
				if (!list) return;
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			dispatchEvent(ev) {
				const event = { target: el, defaultPrevented: false, stopped: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, ...ev };
				for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
				return event;
			},
			click(override) {
				if (el.disabled) return null;
				return el.dispatchEvent({ type: 'click', ...override });
			},
			querySelectorAll(sel) {
				const out = [];
				const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
				const matchOne = (n, part) => {
					if (n.nodeType !== 1) return false;
					if (part.startsWith('.')) return n.className.split(/\s+/).includes(part.slice(1));
					if (part.startsWith('#')) return n.id === part.slice(1);
					const attrMatch = /^\[([^=\]]+)="([^"]+)"\]$/.exec(part);
					if (attrMatch) return n.getAttribute(attrMatch[1]) === attrMatch[2];
					return n.tagName.toLowerCase() === part.toLowerCase();
				};
				const walk = (node) => {
					for (const c of node.children) {
						if (parts.some((p) => matchOne(c, p))) out.push(c);
						if (c.children?.length) walk(c);
					}
				};
				walk(el);
				return out;
			},
			querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
		};
		el.ownerDocument = doc;
		return el;
	};

	const doc = {
		defaultView: null,
		documentElement: null,
		head: null,
		body: null,
		activeElement: null,
		addEventListener(type, fn) {
			const list = docListeners.get(type) ?? [];
			list.push(fn);
			docListeners.set(type, list);
		},
		removeEventListener(type, fn) {
			const list = docListeners.get(type);
			if (!list) return;
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		dispatchDocEvent(ev) {
			const event = { defaultPrevented: false, stopped: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, ...ev };
			for (const fn of [...(docListeners.get(event.type) ?? [])]) fn(event);
			return event;
		},
		createElementNS(_ns, tag) { return makeEl(tag); },
		...(withTextNodes ? { createTextNode: (v) => makeTextNode(v) } : {}),
		getElementById(id) {
			const walk = (node) => {
				if (!node || node.nodeType !== 1) return null;
				if (node.id === id) return node;
				for (const c of node.children) {
					const hit = walk(c);
					if (hit) return hit;
				}
				return null;
			};
			return walk(doc.documentElement);
		},
		querySelector(sel) { return doc.documentElement.querySelector(sel); },
		querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
	};
	doc.documentElement = makeEl('html');
	doc.head = makeEl('head');
	doc.body = makeEl('body');
	doc.documentElement.append(doc.head, doc.body);

	const byLibKey = new Map();
	for (const it of itemsById.values()) byLibKey.set(`${it.libraryID}:${it.key}`, it);

	const tabHost = {
		selectedID: 'zotero-pane',
		add(spec) {
			const id = `tab-${openedTabs.length + 1}`;
			const container = makeEl('div');
			container.dataset.tabHostRoot = '1';
			doc.body.appendChild(container);
			const rec = { id, spec, container, closed: false };
			openedTabs.push(rec);
			tabMap.set(id, rec);
			tabHost.selectedID = id;
			return { id, container };
		},
		select(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) throw new Error('Tab missing');
			tabHost.selectedID = id;
		},
		close(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) return;
			rec.closed = true;
			rec.container.remove();
			rec.spec.onClose?.();
		},
	};

	const win = {
		document: doc,
		AbortController,
		Blob,
		Zotero_Tabs: tabHost,
		URL: {
			createObjectURL: () => `blob:test-${++blobSeq}`,
			revokeObjectURL() {},
		},
		confirm: () => true,
		ZoteroPane: { getSelectedItems: () => [], getSelectedCollections: () => [] },
		Zotero: {
			locale,
			Items: {
				get: (id) => itemsById.get(id),
				getByLibraryAndKey: (lib, key) => byLibKey.get(`${lib}:${key}`),
				getAll: async () => [],
				getAsync: async () => [],
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, openedTabs, makeEl };
}

test('Default same-paper grouping: A Fig.4, B Fig.1, A Fig.1 renders compactly as A Fig.1, A Fig.4, B Fig.1 with no headers or forced line breaks', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paperA = { id: 1, key: 'PA', libraryID: 1, isRegularItem: () => true, getField: () => 'Paper A', getAttachments: () => [11] };
	const pdfA = { id: 11, key: 'PDFA', libraryID: 1, parentItemID: 1, attachmentFilename: 'a.pdf', isPDFAttachment: () => true };
	const paperB = { id: 2, key: 'PB', libraryID: 1, isRegularItem: () => true, getField: () => 'Paper B', getAttachments: () => [21] };
	const pdfB = { id: 21, key: 'PDFB', libraryID: 1, parentItemID: 2, attachmentFilename: 'b.pdf', isPDFAttachment: () => true };

	const { win, doc } = createRichDom(new Map([[1, paperA], [11, pdfA], [2, paperB], [21, pdfB]]), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-group-basic');
	await figureBookmarks.load();

	const addBm = async (paperRef, title, attRef, attId, figure, page, ts) => {
		const res = await figureBookmarks.toggle(`att:${attRef}|p:${page}|fig:${figure.toLowerCase()}`, {
			item: paperRef, title, attachment: attRef, annotation: '',
			page, pageLabel: '', figure, kind: 'figure', caption: `${title} ${figure}`,
		}, { attachmentID: attId, page, figure, thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 800, height: 500 });
		const rec = figureBookmarks.findById(res.id);
		rec.createdAt = ts;
		rec.updatedAt = ts;
		return res.id;
	};

	// Saved in exact user prompt time sequence: A Fig.4 (t=100), B Fig.1 (t=200), A Fig.1 (t=300)
	const idA4 = await addBm('1:PA', 'Paper A', '1:PDFA', 11, 'Fig. 4', 6, 100);
	const idB1 = await addBm('1:PB', 'Paper B', '1:PDFB', 21, 'Fig. 1', 2, 200);
	const idA1 = await addBm('1:PA', 'Paper A', '1:PDFA', 11, 'Fig. 1', 2, 300);

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};
	const kernel = { ports: new DomainPortRegistry(), prefs: { get: () => true } };

	openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} });
	t.after(() => closeFigureLibraryPage(win));
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	const gridEl = pageEl.querySelector('.zbf-fl-masonry');
	assert.ok(gridEl);

	// 1. Direct children are strictly compact cards: zero group header bars, zero wrapper rows / forced line breaks
	assert.equal(gridEl.children.length, 3);
	assert.equal(gridEl.children.every((child) => child.className === 'zbf-fl-card'), true);
	assert.deepEqual(
		gridEl.children.map((card) => card.getAttribute('data-figure-id')),
		[idA1, idA4, idB1],
	);

	// 2. CSS uses row-major grid (never column-major column-count) so left-to-right visual order matches DOM & lightbox
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\{[^}]*display:grid;[^}]*grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
	assert.doesNotMatch(FIGURE_GALLERY_CSS, /column-count\s*:/);

	// 3. Lightbox switching follows exact visual order: A Fig.1 -> A Fig.4 -> B Fig.1
	gridEl.children[0].click();
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);
	assert.equal(detail.getAttribute('data-figure-id'), idA1);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 3');
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idA4);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '2 / 3');
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idB1);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '3 / 3');
});

test('Main text + SI stay in one paper group, cross-library same-title papers never merge, and intra-group natural figure/page ordering works', () => {
	const paperA = { id: 1, key: 'SAMEKEY', libraryID: 1, isRegularItem: () => true };
	const pdfAMain = { id: 11, key: 'MAIN_A', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const pdfASI = { id: 12, key: 'SI_A', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const paperALib2 = { id: 2, key: 'SAMEKEY', libraryID: 2, isRegularItem: () => true };
	const pdfALib2 = { id: 21, key: 'MAIN_A2', libraryID: 2, parentItemID: 2, isPDFAttachment: () => true };
	const paperB = { id: 3, key: 'PB', libraryID: 1, isRegularItem: () => true };
	const paperDupTitle = { id: 4, key: 'PDUP', libraryID: 1, isRegularItem: () => true };
	const byId = new Map([
		[1, paperA], [11, pdfAMain], [12, pdfASI],
		[2, paperALib2], [21, pdfALib2], [3, paperB], [4, paperDupTitle],
	]);
	const byRef = new Map([...byId.values()].map((it) => [`${it.libraryID}:${it.key}`, it]));
	const api = {
		find: (ref) => byRef.get(ref),
		byId: (id) => byId.get(id),
	};

	const items = [
		// Paper A (lib 1) main + SI mixed across timestamps (latest = 500)
		{ id: 'a-s10', item: '', attachment: '1:SI_A', annotation: '', figure: 'Fig. S10', kind: 'figure', page: 12, collectedAt: 120 },
		{ id: 'a-s2', item: '1:SAMEKEY', attachment: '1:SI_A', annotation: '', figure: 'Supplementary Fig. 2', kind: 'figure', page: 3, collectedAt: 130 },
		{ id: 'a-s1', item: '1:SAMEKEY', attachment: '1:SI_A', annotation: '', figure: 'Fig. S1', kind: 'figure', page: 1, collectedAt: 110 },
		{ id: 'a-ts1', item: '1:SAMEKEY', attachment: '1:SI_A', annotation: '', figure: 'Table S1', kind: 'table', page: 2, collectedAt: 105 },
		{ id: 'a-f10', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Fig. 10', kind: 'figure', page: 11, collectedAt: 140 },
		{ id: 'a-f2b', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Fig. 2b', kind: 'figure', page: 4, collectedAt: 150 },
		{ id: 'a-f2a', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Fig. 2(a)', kind: 'figure', page: 4, collectedAt: 500 },
		{ id: 'a-f1', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Fig. 1', kind: 'figure', page: 2, collectedAt: 100 },
		{ id: 'a-t1', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Table 1', kind: 'table', page: 5, collectedAt: 160 },
		{ id: 'a-ed1', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'Extended Data Fig. 1', kind: 'figure', page: 1, collectedAt: 170 },
		{ id: 'a-p10', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'P.10', kind: 'annotation', page: 10, collectedAt: 180 },
		{ id: 'a-p2', item: '1:SAMEKEY', attachment: '1:MAIN_A', annotation: '', figure: 'P.2', kind: 'annotation', page: 2, collectedAt: 190 },
		// Library 2 paper with identical key SAMEKEY and identical title (latest = 400) -> MUST NOT merge with lib 1!
		{ id: 'lib2-f1', item: '2:SAMEKEY', attachment: '2:MAIN_A2', annotation: '', figure: 'Fig. 1', kind: 'figure', page: 1, collectedAt: 400 },
		// Library 1 unrelated Paper B (latest = 300)
		{ id: 'b-f1', item: '1:PB', attachment: '1:PDFB', annotation: '', figure: 'Fig. 1', kind: 'figure', page: 1, collectedAt: 300 },
		// Library 1 different paper with identical title (latest = 200) -> MUST NOT merge with Paper A!
		{ id: 'dup-f1', item: '1:PDUP', attachment: '1:PDFDUP', annotation: '', figure: 'Fig. 1', kind: 'figure', page: 1, collectedAt: 200 },
		// Two ref-less records -> never merge by title
		{ id: 'orphan-1', item: '', attachment: '', annotation: '', figure: 'Fig. 2', kind: 'figure', page: 2, collectedAt: 90 },
		{ id: 'orphan-2', item: '', attachment: '', annotation: '', figure: 'Fig. 1', kind: 'figure', page: 1, collectedAt: 50 },
	];

	// Verify SI record missing `item` resolves to canonical parent `paper:1:SAMEKEY`
	assert.equal(resolvePaperGroupKey(items[0], api), 'paper:1:SAMEKEY');
	assert.equal(resolvePaperGroupKey(items[7], api), 'paper:1:SAMEKEY');
	assert.equal(resolvePaperGroupKey(items[12], api), 'paper:2:SAMEKEY');
	assert.notEqual(resolvePaperGroupKey(items[7], api), resolvePaperGroupKey(items[12], api));
	assert.notEqual(resolvePaperGroupKey(items[15], api), resolvePaperGroupKey(items[16], api));

	const sorted = sortVisualFiguresByPaper(items, api);
	assert.deepEqual(sorted.map((it) => it.id), [
		// Paper A (lib 1, latest 500): Main Figs -> Main Tables -> Extended Data -> SI Figs -> SI Tables -> Unnumbered by page
		'a-f1', 'a-f2a', 'a-f2b', 'a-f10',
		'a-t1',
		'a-ed1',
		'a-s1', 'a-s2', 'a-s10',
		'a-ts1',
		'a-p2', 'a-p10',
		// Paper A in Library 2 (latest 400) stays strictly separate
		'lib2-f1',
		// Paper B (latest 300)
		'b-f1',
		// Same-title different parent in Library 1 (latest 200)
		'dup-f1',
		// Ref-less singletons by recency
		'orphan-1',
		'orphan-2',
	]);

	// Chinese figure/table natural numbering check
	const zhSorted = sortVisualFiguresByPaper([
		{ id: 'z-s2', item: '1:Z1', attachment: '1:ZF', annotation: '', figure: '附图 2', kind: 'figure', page: 2, collectedAt: 10 },
		{ id: 'z-10', item: '1:Z1', attachment: '1:ZF', annotation: '', figure: '图 10', kind: 'figure', page: 9, collectedAt: 20 },
		{ id: 'z-2', item: '1:Z1', attachment: '1:ZF', annotation: '', figure: '图2', kind: 'figure', page: 3, collectedAt: 30 },
		{ id: 'z-t1', item: '1:Z1', attachment: '1:ZF', annotation: '', figure: '表 1', kind: 'table', page: 4, collectedAt: 40 },
		{ id: 'z-ts1', item: '1:Z1', attachment: '1:ZF', annotation: '', figure: '附表 1', kind: 'table', page: 1, collectedAt: 50 },
	]);
	assert.deepEqual(zhSorted.map((it) => it.id), ['z-2', 'z-10', 'z-t1', 'z-s2', 'z-ts1']);

	// Sub-panel regex must not treat leading word "A" in caption as sub-panel letter
	assert.equal(parseNaturalFigureKey('Fig. 1 A study of strain', 'figure').suffix, '');
	assert.equal(parseNaturalFigureKey('Fig. 1a Overview', 'figure').suffix, 'a');
});

test('Safe title markup handling: renders <sub>/<sup>/<i> cleanly without XSS, matches search queries, and keeps visual/filter/lightbox order in sync', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const richTitleA = 'Strain Engineering of MoS<sub>2</sub> & Ca<sup>2+</sup> <span class="nocase">in <i>in situ</i> Ti<sub>3</sub>C<sub>2</sub></span>';
	const xssTitleB = '<script>alert(1)</script><img src=x onerror=alert(1)>WS<sub onclick="alert(1)" style="position:fixed">2</sub> Film';
	const paperA = { id: 1, key: 'PA', libraryID: 1, isRegularItem: () => true, getField: () => richTitleA, getAttachments: () => [11, 12] };
	const pdfAMain = { id: 11, key: 'MAIN_A', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const pdfASI = { id: 12, key: 'SI_A', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const paperB = { id: 2, key: 'PB', libraryID: 1, isRegularItem: () => true, getField: () => xssTitleB, getAttachments: () => [21] };
	const pdfB = { id: 21, key: 'PDFB', libraryID: 1, parentItemID: 2, isPDFAttachment: () => true };

	const { win, doc, makeEl } = createRichDom(new Map([[1, paperA], [11, pdfAMain], [12, pdfASI], [2, paperB], [21, pdfB]]), 'en-US');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-title-safe');
	await figureBookmarks.load();

	const addBm = async (paperRef, title, attRef, attId, figure, kind, page, caption, category, ts) => {
		const res = await figureBookmarks.toggle(`att:${attRef}|p:${page}|fig:${figure.toLowerCase()}`, {
			item: paperRef, title, attachment: attRef, annotation: '',
			page, pageLabel: '', figure, kind, caption,
		}, { attachmentID: attId, page, figure, thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 800, height: 500 });
		await figureBookmarks.update(res.id, { category });
		const rec = figureBookmarks.findById(res.id);
		rec.createdAt = ts;
		return res.id;
	};

	const idAS1 = await addBm('1:PA', richTitleA, '1:SI_A', 12, 'Fig. S1', 'figure', 1, 'SI spectrum of MoS<sub>2</sub>', 'Raman', 100);
	const idB1 = await addBm('1:PB', xssTitleB, '1:PDFB', 21, 'Fig. 1', 'figure', 2, 'WS<sub>2</sub> Raman', 'Raman', 200);
	const idA1 = await addBm('1:PA', richTitleA, '1:MAIN_A', 11, 'Fig. 1', 'figure', 3, 'Main plot of MoS<sub>2</sub>', 'Raman', 300);
	const idAT1 = await addBm('1:PA', richTitleA, '1:MAIN_A', 11, 'Table 1', 'table', 4, 'Parameters of MoS<sub>2</sub>', 'Summary', 250);

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};
	const kernel = { ports: new DomainPortRegistry(), prefs: { get: () => true } };

	// 1. Unit checks for plain text extraction, truncation, malformed tags & fallback DOM
	assert.equal(toPlainTitleText(richTitleA), 'Strain Engineering of MoS2 & Ca2+ in in situ Ti3C2');
	assert.equal(toPlainTitleText('MoS<sub>2'), 'MoS2');
	assert.equal(toPlainTitleText('MoS</sub>2'), 'MoS2');
	assert.equal(toPlainTitleText('MoS<sub/>2'), 'MoS2');
	assert.equal(toPlainTitleText('T < 300 K'), 'T < 300 K');

	const trunc = truncateSafeInlineMarkup('Photoluminescence enhancement in monolayer MoS<sub>2</sub> heterojunctions under uniaxial strain', 48);
	assert.doesNotMatch(trunc, /<sub[^>]*(?!>)$/);
	assert.ok(trunc.endsWith('…'));
	assert.ok(toPlainTitleText(trunc).length <= 47);

	const shortTitle = shortCardTitle({
		id: 'x', origin: 'bookmark', sourceKey: '', figure: 'Fig. 1', kind: 'figure',
		caption: 'Raman shift of MoS<sub>2</sub>', category: '', note: '', title: richTitleA,
		item: '1:PA', attachment: '1:MAIN_A', annotation: '', page: 1, pageLabel: '',
		imageFile: '', width: 0, height: 0, collectedAt: 0, hasEvidenceFields: false,
	});
	assert.equal(shortTitle, 'Fig. 1 · Raman shift of MoS2');

	// Deep nesting capped cleanly without crash; malformed & non-allowlisted tags stay inert
	const hostBox = makeEl('div');
	renderSafeInlineTitle(doc, hostBox, `${'<sub>'.repeat(12)}x${'</sub>'.repeat(12)} <svg onload=alert(1)>`);
	assert.equal(hostBox.querySelectorAll('sub').length, 4);
	assert.equal(hostBox.querySelector('svg'), null);
	assert.ok(hostBox.textContent.includes('<svg onload=alert(1)>'));

	// Minimal doc without createTextNode still strips raw <sub> tags instead of leaking markup
	const minimalEnv = createRichDom(new Map(), 'en-US', { withTextNodes: false });
	const fallbackNode = minimalEnv.makeEl('span');
	renderSafeInlineTitle(minimalEnv.doc, fallbackNode, 'MoS<sub>2</sub> Photonics');
	assert.equal(fallbackNode.textContent, 'MoS2 Photonics');
	assert.doesNotMatch(fallbackNode.textContent, /<sub>/i);

	// 2. Full page rendering + search + filter + lightbox order consistency
	openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} });
	t.after(() => closeFigureLibraryPage(win));
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	await new Promise((r) => setTimeout(r, 15));

	// Full order: Paper A (A Fig.1, A Table 1, A Fig.S1), then Paper B (B Fig.1)
	const allCards = pageEl.querySelectorAll('.zbf-fl-card');
	assert.deepEqual(allCards.map((c) => c.getAttribute('data-figure-id')), [idA1, idAT1, idAS1, idB1]);

	// Card 0 renders real <sub>/<sup>/<i> nodes, zero raw tags in textContent or tooltip, clean img.alt
	const src0 = allCards[0].querySelector('.zbf-fl-card-src');
	assert.equal(src0.textContent, 'Strain Engineering of MoS2 & Ca2+ in in situ Ti3C2');
	assert.equal(src0.title, 'Strain Engineering of MoS2 & Ca2+ in in situ Ti3C2');
	assert.deepEqual(src0.querySelectorAll('sub').map((n) => n.textContent), ['2', '3', '2']);
	assert.deepEqual(src0.querySelectorAll('sup').map((n) => n.textContent), ['2+']);
	assert.deepEqual(src0.querySelectorAll('i').map((n) => n.textContent), ['in situ']);
	assert.equal(src0.querySelector('span'), null);
	assert.doesNotMatch(allCards[0].querySelector('.zbf-fl-card-title').textContent, /<sub>/i);
	assert.deepEqual(allCards[0].querySelector('.zbf-fl-card-title').querySelectorAll('sub').map((n) => n.textContent), ['2']);

	// Card 3 (XSS title) creates ZERO <script> or <img> elements and strips onclick/style from <sub>
	const src3 = allCards[3].querySelector('.zbf-fl-card-src');
	assert.equal(src3.querySelector('script'), null);
	assert.equal(src3.querySelector('img'), null);
	const safeSub = src3.querySelector('sub');
	assert.ok(safeSub);
	assert.equal(safeSub.textContent, '2');
	assert.deepEqual(safeSub.getAttributeNames(), []);
	assert.ok(src3.textContent.includes('<script>alert(1)</script>'));
	assert.doesNotMatch(src3.textContent, /<sub/i);

	// Searching "MoS2" matches paper titled "MoS<sub>2</sub>" and preserves grouped order
	const searchInput = pageEl.querySelector('.zbf-fl-search');
	searchInput.value = 'MoS2';
	searchInput.dispatchEvent({ type: 'input' });
	assert.deepEqual(
		pageEl.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')),
		[idA1, idAT1, idAS1],
	);

	// Filtering by kind "figure" + search "MoS2" keeps [A Fig.1, A Fig.S1] in both grid and lightbox
	const figPill = pageEl.querySelectorAll('.zbf-fl-pill').find((b) => b.getAttribute('data-kind') === 'figure');
	figPill.click();
	const filteredCards = pageEl.querySelectorAll('.zbf-fl-card');
	assert.deepEqual(filteredCards.map((c) => c.getAttribute('data-figure-id')), [idA1, idAS1]);

	// Open lightbox on filtered list -> verifies safe <sub> in detail metadata & exact filtered switching
	filteredCards[0].click();
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	const metaLine = detail.querySelector('.zbf-fl-side-meta-line');
	assert.equal(metaLine.textContent, 'Strain Engineering of MoS2 & Ca2+ in in situ Ti3C2 · P.3');
	assert.equal(metaLine.title, 'Strain Engineering of MoS2 & Ca2+ in in situ Ti3C2 · P.3');
	assert.deepEqual(metaLine.querySelectorAll('sub').map((n) => n.textContent), ['2', '3', '2']);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 2');
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idAS1);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '2 / 2');

	// Verify model helper directly matches filtered order
	const modelItems = buildVisualFigureItems(store);
	assert.deepEqual(
		filterVisualFigures(modelItems, { kind: 'figure', category: 'Raman', query: 'mos2' }).map((it) => it.id),
		[idA1, idAS1],
	);
});
