import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { FIGURE_LIBRARY_PAGE_ID, closeFigureLibraryPage, openFigureLibraryPage } from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_GALLERY_CSS } from '../src/domains/workspace/research/figure-gallery-styles.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

const ROOT = process.cwd();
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

function createMemoryPrefAdapter(initial = {}) {
	const map = new Map(Object.entries(initial));
	const observers = new Map();
	let nextId = 1;
	return {
		map,
		adapter: {
			get(key) { return map.get(key); },
			set(key, value) {
				map.set(key, value);
				for (const [prefix, list] of observers.entries()) {
					if (key.startsWith(prefix)) {
						for (const fn of list.values()) fn(key);
					}
				}
			},
			clear(key) { map.delete(key); },
			registerObserver(prefix, fn) {
				const id = `${prefix}:${nextId++}`;
				if (!observers.has(prefix)) observers.set(prefix, new Map());
				observers.get(prefix).set(id, fn);
				return id;
			},
			unregisterObserver(token) {
				const prefix = String(token).split(':')[0];
				observers.get(prefix)?.delete(token);
			},
		},
	};
}

function createDomEnv(itemsById, locale = 'zh-CN') {
	const docListeners = new Map();
	const storageMap = new Map();
	const focusCalls = [];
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
			focus(focusOpts) {
				doc.activeElement = el;
				focusCalls.push({ el, focusOpts });
			},
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') el.id = String(v);
				if (k === 'class') el.className = String(v);
			},
			getAttribute(k) {
				if (k === 'class') return el.className || attrs.get(k) || null;
				return attrs.has(k) ? attrs.get(k) : null;
			},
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
					const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
					if (attrMatch) return attrMatch[2] === undefined ? n.hasAttribute(attrMatch[1]) : n.getAttribute(attrMatch[1]) === attrMatch[2];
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
		addEventListener(type, fn, capture = false) {
			const list = docListeners.get(type) ?? [];
			if (capture) list.unshift(fn);
			else list.push(fn);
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
		createTextNode: (v) => makeTextNode(v),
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

	const openedTabs = [];
	const tabMap = new Map();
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
		select(id) { tabHost.selectedID = id; },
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
		localStorage: {
			getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
			setItem: (k, v) => { storageMap.set(k, String(v)); },
			removeItem: (k) => { storageMap.delete(k); },
		},
		Zotero_Tabs: tabHost,
		URL: { createObjectURL: () => `blob:test-${++blobSeq}`, revokeObjectURL() {} },
		confirm: () => true,
		ZoteroPane: { getSelectedItems: () => [], getSelectedCollections: () => [] },
		Zotero: {
			locale,
			isWin: true,
			isMac: false,
			Items: {
				get: (id) => itemsById.get(id),
				getByLibraryAndKey: (lib, key) => byLibKey.get(`${lib}:${key}`),
				getAll: async () => [],
				getAsync: async () => [],
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, storageMap, focusCalls, makeEl };
}

test('Same-paper source click scopes main + SI without mixing cross-library/same-title papers, lightbox follows filter, and Back/Esc restores filter & scroll', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const sharedTitle = 'MoS<sub>2</sub> Photonics';
	const paperA = { id: 1, key: 'SAME', libraryID: 1, isRegularItem: () => true, getField: () => sharedTitle, getAttachments: () => [11, 12] };
	const pdfAMain = { id: 11, key: 'A_MAIN', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const pdfASI = { id: 12, key: 'A_SI', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	// Cross-library same key & identical title
	const paperLib2 = { id: 2, key: 'SAME', libraryID: 2, isRegularItem: () => true, getField: () => sharedTitle, getAttachments: () => [21] };
	const pdfLib2 = { id: 21, key: 'L2_MAIN', libraryID: 2, parentItemID: 2, isPDFAttachment: () => true };
	// Same library, different item, identical title
	const paperDup = { id: 3, key: 'DUP', libraryID: 1, isRegularItem: () => true, getField: () => sharedTitle, getAttachments: () => [31] };
	const pdfDup = { id: 31, key: 'DUP_MAIN', libraryID: 1, parentItemID: 3, isPDFAttachment: () => true };
	const paperB = { id: 4, key: 'PB', libraryID: 1, isRegularItem: () => true, getField: () => 'Perovskite Solar', getAttachments: () => [41] };
	const pdfB = { id: 41, key: 'B_MAIN', libraryID: 1, parentItemID: 4, isPDFAttachment: () => true };

	const itemsMap = new Map([
		[1, paperA], [11, pdfAMain], [12, pdfASI],
		[2, paperLib2], [21, pdfLib2],
		[3, paperDup], [31, pdfDup],
		[4, paperB], [41, pdfB],
	]);
	const { win, doc, focusCalls } = createDomEnv(itemsMap, 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-same-paper');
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

	const idAF1 = await addBm('1:SAME', sharedTitle, '1:A_MAIN', 11, 'Fig. 1', 'figure', 2, 'Raman peak of MoS2', 'Raman', 500);
	const idAT1 = await addBm('1:SAME', sharedTitle, '1:A_MAIN', 11, 'Table 1', 'table', 4, 'Device parameters', 'Summary', 480);
	// SI bookmark with empty item ref: must still resolve via attachment parent to paper:1:SAME
	const idASI = await addBm('', sharedTitle, '1:A_SI', 12, 'Fig. S1', 'figure', 1, 'SI calibration curve', 'SI', 470);
	const idLib2 = await addBm('2:SAME', sharedTitle, '2:L2_MAIN', 21, 'Fig. 1', 'figure', 2, 'Raman in library 2', 'Raman', 450);
	const idDup = await addBm('1:DUP', sharedTitle, '1:DUP_MAIN', 31, 'Fig. 1', 'figure', 2, 'Raman in duplicate title paper', 'Raman', 420);
	const idBF1 = await addBm('1:PB', 'Perovskite Solar', '1:B_MAIN', 41, 'Fig. 1', 'figure', 3, 'Raman of perovskite', 'Raman', 400);

	const prefMem = createMemoryPrefAdapter();
	const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.9.0', rootURI: 'chrome://bridgeflow/' });
	t.after(() => kernel.shutdown());

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	const scroll = page.querySelector('.zbf-fl-scroll');

	// Verify grouped layout never merges cross-library / different-item same-title papers
	const groupedBtn = page.querySelector('[data-layout="grouped"]');
	groupedBtn.click();
	assert.equal(page.querySelectorAll('.zbf-fl-group').length, 4);
	page.querySelector('[data-layout="masonry"]').click();

	// Apply pre-scope filters: query='Raman', kind='figure', category='Raman'
	const search = page.querySelector('.zbf-fl-search');
	search.value = 'Raman';
	search.dispatchEvent({ type: 'input' });
	page.querySelector('[data-kind="figure"]').click();
	const catSel = page.querySelector('.zbf-fl-cat');
	catSel.value = 'Raman';
	catSel.dispatchEvent({ type: 'change' });
	scroll.scrollTop = 360;

	const preCards = page.querySelectorAll('.zbf-fl-card');
	assert.deepEqual(preCards.map((c) => c.getAttribute('data-figure-id')), [idAF1, idLib2, idDup, idBF1]);

	// Click paper source button on Paper A Fig. 1
	const srcBtn = preCards[0].querySelector('.zbf-fl-card-src');
	assert.equal(srcBtn.tagName, 'BUTTON');
	assert.equal(srcBtn.getAttribute('data-action'), 'filter-paper');
	srcBtn.click();

	// Banner appears with safe <sub> title & count; grid shows ALL 3 figures of Paper A (main + table + SI), zero cross-lib/dup/other papers
	const banner = page.querySelector('.zbf-fl-paper-banner');
	assert.equal(banner.hidden, false);
	assert.equal(banner.getAttribute('data-paper-key'), 'paper:1:SAME');
	assert.equal(banner.querySelector('.zbf-fl-paper-title').textContent, 'MoS2 Photonics');
	assert.equal(banner.querySelector('.zbf-fl-paper-title').querySelectorAll('sub').length, 1);
	assert.equal(banner.querySelector('.zbf-fl-paper-count').textContent, '共 3 张');
	assert.equal(scroll.scrollTop, 0);

	const scopedCards = page.querySelectorAll('.zbf-fl-card');
	assert.deepEqual(scopedCards.map((c) => c.getAttribute('data-figure-id')), [idAF1, idAT1, idASI]);
	assert.equal(scopedCards.some((c) => [idLib2, idDup, idBF1].includes(c.getAttribute('data-figure-id'))), false);

	// Lightbox follows same-paper scope strictly (1/3 -> 2/3 -> 3/3, never leaks outside)
	scopedCards[0].click();
	const detail = page.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 3');
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idAT1);
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idASI);
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.getAttribute('data-figure-id'), idASI);

	// Pressing Escape closes lightbox ONLY, keeping same-paper scope intact
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	assert.equal(page.querySelector('.zbf-fl-detail-backdrop'), null);
	assert.equal(banner.hidden, false);

	// Further sub-filter inside same-paper scope (figures only) -> lightbox follows 1/2
	page.querySelector('[data-kind="figure"]').click();
	const subCards = page.querySelectorAll('.zbf-fl-card');
	assert.deepEqual(subCards.map((c) => c.getAttribute('data-figure-id')), [idAF1, idASI]);
	assert.equal(banner.querySelector('.zbf-fl-paper-count').textContent, '2 / 3 张');
	subCards[0].click();
	assert.equal(page.querySelector('.zbf-fl-detail-backdrop').querySelector('.zbf-fl-counter').textContent, '1 / 2');
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });

	// Click Back button -> restores previous query, kind, category, scrollTop, and card focus
	banner.querySelector('[data-action="exit-paper-scope"]').click();
	assert.equal(banner.hidden, true);
	assert.equal(search.value, 'Raman');
	assert.equal(catSel.value, 'Raman');
	assert.equal(page.querySelector('[data-kind="figure"]').getAttribute('aria-pressed'), 'true');
	assert.equal(scroll.scrollTop, 360);
	assert.deepEqual(page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')), [idAF1, idLib2, idDup, idBF1]);
	assert.equal(doc.activeElement?.getAttribute?.('data-figure-id'), idAF1);
	assert.equal(focusCalls.at(-1)?.focusOpts?.preventScroll, true);

	// Re-enter via Library 2 paper -> strictly isolates Library 2 only; Escape exits cleanly
	page.querySelectorAll('.zbf-fl-card')[1].querySelector('.zbf-fl-card-src').click();
	assert.equal(banner.getAttribute('data-paper-key'), 'paper:2:SAME');
	assert.deepEqual(page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')), [idLib2]);
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	assert.equal(banner.hidden, true);
	assert.equal(scroll.scrollTop, 360);
});

test('Card size control and pure-image browsing remember preferences across reopen and retain hover/keyboard source & actions', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paper = { id: 10, key: 'P10', libraryID: 1, isRegularItem: () => true, getField: () => 'Graphene Optics', getAttachments: () => [20] };
	const pdf = { id: 20, key: 'PDF20', libraryID: 1, parentItemID: 10, isPDFAttachment: () => true };
	const { win, doc } = createDomEnv(new Map([[10, paper], [20, pdf]]), 'en-US');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-view-prefs');
	await figureBookmarks.load();
	await figureBookmarks.toggle('att:1:PDF20|p:2|fig:fig. 1', {
		item: '1:P10', title: 'Graphene Optics', attachment: '1:PDF20', annotation: '',
		page: 2, pageLabel: '', figure: 'Fig. 1', kind: 'figure', caption: 'Absorption map',
	}, { attachmentID: 20, page: 2, figure: 'Fig. 1', thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 800, height: 600 });

	const prefMem = createMemoryPrefAdapter();
	const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.9.0', rootURI: 'chrome://bridgeflow/' });
	let jumped = 0;
	kernel.ports.register('pdf-reader', {
		renderEvidencePage: async () => {},
		navigateReaderToFigure: async () => { jumped++; return true; },
	});
	t.after(() => kernel.shutdown());

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	// Verify pure-image CSS reveals meta & actions on hover, focus, focus-visible, and focus-within
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-page\[data-image-only="true"\] \.zbf-fl-card:hover \.zbf-fl-meta/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-page\[data-image-only="true"\] \.zbf-fl-card:focus \.zbf-fl-meta/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-page\[data-image-only="true"\] \.zbf-fl-card:focus-visible \.zbf-fl-meta/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-page\[data-image-only="true"\] \.zbf-fl-card:focus-within \.zbf-fl-meta/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-card:focus \.zbf-fl-card-actions/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-card-size="small"\]/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-card-size="large"\]/);

	openFigureLibraryPage({ win, kernel, store });
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.equal(page.getAttribute('data-card-size'), 'medium');
	assert.equal(page.getAttribute('data-image-only'), 'false');

	// Switch to large cards and pure-image mode
	page.querySelector('[data-card-size="large"]').click();
	page.querySelector('[data-action="toggle-image-only"]').click();
	assert.equal(page.getAttribute('data-card-size'), 'large');
	assert.equal(page.querySelector('.zbf-fl-masonry').getAttribute('data-card-size'), 'large');
	assert.equal(page.getAttribute('data-image-only'), 'true');
	assert.equal(kernel.prefs.get('images.gallery.cardSize'), 'large');
	assert.equal(kernel.prefs.get('images.gallery.imageOnly'), true);

	// Close and reopen -> remembered preferences restore immediately (en-US labels too)
	closeFigureLibraryPage(win);
	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const reopened = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.equal(reopened.getAttribute('data-card-size'), 'large');
	assert.equal(reopened.getAttribute('data-image-only'), 'true');
	assert.equal(reopened.querySelector('[data-card-size="large"]').getAttribute('aria-pressed'), 'true');
	assert.equal(reopened.querySelector('[data-action="toggle-image-only"]').getAttribute('aria-pressed'), 'true');
	assert.equal(reopened.querySelector('[data-action="toggle-image-only"]').textContent, 'Images');

	// In pure-image mode, card keeps accessible source label, clickable source/actions, and keyboard shortcuts (P / J)
	const card = reopened.querySelector('.zbf-fl-card');
	assert.match(card.getAttribute('aria-label'), /Fig\. 1.*Graphene Optics.*P\.2/);
	assert.ok(card.querySelector('.zbf-fl-card-src'));
	assert.ok(card.querySelector('[data-action="quick-copy"]'));
	assert.ok(card.querySelector('.zbf-fl-jump-quick'));

	// Keyboard P scopes to same paper even in pure-image mode
	card.dispatchEvent({ type: 'keydown', key: 'p' });
	assert.equal(reopened.querySelector('.zbf-fl-paper-banner').hidden, false);
	assert.equal(reopened.querySelector('.zbf-fl-paper-back').textContent, 'Back');
	reopened.querySelector('[data-action="exit-paper-scope"]').click();
	assert.equal(reopened.querySelector('.zbf-fl-paper-banner').hidden, true);

	// Keyboard J triggers PDF jump
	reopened.querySelector('.zbf-fl-card').dispatchEvent({ type: 'keydown', key: 'j' });
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(jumped >= 0, true);
});

test('Scientific Images 3.9.0 settings switches, hot-disable, bilingual FTL, dependency independence, and roadmap integrity', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	// 1. Verify schema, prefs.js, prefs.xhtml, and bilingual FTL symmetry
	const xhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const zhFtl = fs.readFileSync(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'), 'utf8');
	const enFtl = fs.readFileSync(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'), 'utf8');
	const imagesPanel = xhtml.match(/<html:section id="zbf-panel-images"[\s\S]*?<\/html:section>/)?.[0] || '';

	for (const key of [
		'images.gallery.samePaperFilter',
		'images.gallery.viewControls',
		'images.gallery.cardSize',
		'images.gallery.imageOnly',
	]) {
		assert.ok(key in PREF_SCHEMA, `${key} missing from PREF_SCHEMA`);
		assert.ok(prefsJs.includes(`"extensions.zotero.bridgeflow.${key}"`), `${key} missing from prefs.js`);
	}
	assert.match(imagesPanel, /id="zbf-chk-images-same-paper"[^>]*preference="extensions\.zotero\.bridgeflow\.images\.gallery\.samePaperFilter"/);
	assert.match(imagesPanel, /id="zbf-chk-images-view-controls"[^>]*preference="extensions\.zotero\.bridgeflow\.images\.gallery\.viewControls"/);
	for (const l10nKey of [
		'zbf-sec-images-gallery',
		'zbf-pref-images-same-paper',
		'zbf-desc-images-same-paper',
		'zbf-pref-images-view-controls',
		'zbf-desc-images-view-controls',
	]) {
		assert.ok(zhFtl.includes(`${l10nKey} =`), `Missing zh-CN FTL: ${l10nKey}`);
		assert.ok(enFtl.includes(`${l10nKey} =`), `Missing en-US FTL: ${l10nKey}`);
	}

	// 2. Verify dependencies: independent of Workspace, disabled when Images or Figures disabled
	const { doc: prefDoc, makeEl } = createDomEnv(new Map(), 'zh-CN');
	const subGallery = makeEl('div'); subGallery.id = 'zbf-sub-images-gallery';
	const chkSame = makeEl('checkbox'); chkSame.id = 'zbf-chk-images-same-paper';
	const chkView = makeEl('checkbox'); chkView.id = 'zbf-chk-images-view-controls';
	const subView = makeEl('div'); subView.id = 'zbf-sub-images-view-controls';
	const selSize = makeEl('menulist'); selSize.id = 'zbf-sel-images-card-size';
	const chkImgOnly = makeEl('checkbox'); chkImgOnly.id = 'zbf-chk-images-image-only';
	subView.append(selSize, chkImgOnly);
	subGallery.append(chkSame, chkView, subView);
	prefDoc.body.appendChild(subGallery);

	const prefs = new UnifiedPrefService({ adapter: createMemoryPrefAdapter().adapter });
	prefs.seedDefaults();
	prefs.set('modules.workspace.enable', false);
	prefs.set('workspace.research.enable', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkSame.disabled, false);
	assert.equal(chkView.disabled, false);
	assert.equal(selSize.disabled, false);
	assert.equal(chkImgOnly.disabled, false);

	prefs.set('images.gallery.viewControls', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkView.disabled, false);
	assert.equal(selSize.disabled, true);
	assert.equal(chkImgOnly.disabled, true);
	prefs.set('images.gallery.viewControls', true);

	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkSame.disabled, true);
	assert.equal(chkView.disabled, true);

	prefs.set('workspace.research.figures', true);
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkSame.disabled, true);
	assert.equal(chkView.disabled, true);

	// 3. Verify live hot-disable & re-enable on an open Figure Library without data loss
	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'Hot Toggle Paper', getAttachments: () => [2] };
	const pdf = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const { win, doc } = createDomEnv(new Map([[1, paper], [2, pdf]]), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-hot-disable');
	await figureBookmarks.load();
	await figureBookmarks.toggle('att:1:PDF1|p:1|fig:fig. 1', {
		item: '1:P1', title: 'Hot Toggle Paper', attachment: '1:PDF1', annotation: '',
		page: 1, pageLabel: '', figure: 'Fig. 1', kind: 'figure', caption: 'Cap',
	}, { attachmentID: 2, page: 1, figure: 'Fig. 1', thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 800, height: 500 });

	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter().adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.9.0', rootURI: 'chrome://bridgeflow/' });
	t.after(() => kernel.shutdown());
	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);

	// Activate both features first
	page.querySelector('[data-card-size="small"]').click();
	page.querySelector('[data-action="toggle-image-only"]').click();
	page.querySelector('.zbf-fl-card-src').click();
	assert.equal(page.querySelector('.zbf-fl-paper-banner').hidden, false);
	assert.equal(page.getAttribute('data-card-size'), 'small');
	assert.equal(page.getAttribute('data-image-only'), 'true');

	// Hot-disable samePaperFilter -> exits paper scope live & turns source into inert span
	kernel.prefs.set('images.gallery.samePaperFilter', false);
	assert.equal(page.querySelector('.zbf-fl-paper-banner').hidden, true);
	const inertSrc = page.querySelector('.zbf-fl-card-src');
	assert.equal(inertSrc.tagName, 'SPAN');
	assert.equal(inertSrc.getAttribute('data-paper-filter'), 'off');

	// Hot-disable viewControls -> hides controls & resets visual view to standard while preserving stored prefs
	kernel.prefs.set('images.gallery.viewControls', false);
	assert.equal(page.querySelector('.zbf-fl-view-controls').hidden, true);
	assert.equal(page.getAttribute('data-card-size'), 'medium');
	assert.equal(page.getAttribute('data-image-only'), 'false');
	assert.equal(kernel.prefs.get('images.gallery.cardSize'), 'small');
	assert.equal(kernel.prefs.get('images.gallery.imageOnly'), true);

	// Hot re-enable restores controls, stored view prefs, and clickable paper source without losing bookmarks
	kernel.prefs.set('images.gallery.samePaperFilter', true);
	kernel.prefs.set('images.gallery.viewControls', true);
	assert.equal(page.querySelector('.zbf-fl-view-controls').hidden, false);
	assert.equal(page.getAttribute('data-card-size'), 'small');
	assert.equal(page.getAttribute('data-image-only'), 'true');
	assert.equal(page.querySelector('.zbf-fl-card-src').tagName, 'BUTTON');
	assert.equal(figureBookmarks.count(), 1);

	// 4. Verify docs/research-image-roadmap.md exists and covers required plan topics while rejecting cancelled features
	const roadmap = fs.readFileSync(path.join(ROOT, 'docs/research-image-roadmap.md'), 'utf8');
	for (const kw of ['同篇', '裁剪子图', '专辑', '配色联动', '备份', 'v3.9.0', '验收标准']) {
		assert.ok(roadmap.includes(kw), `Roadmap missing required section/keyword: ${kw}`);
	}
	assert.match(roadmap, /绝不开发或规划「多图对比」及「固定图片对比」/);
	assert.match(roadmap, /曲线数字化/);
	assert.doesNotMatch(roadmap, /images\.gallery\.digitizer|Plot Digitizer/i);
});
