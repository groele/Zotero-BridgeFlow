import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import {
	FIGURE_LIBRARY_PAGE_ID,
	closeFigureLibraryPage,
	openFigureLibraryPage,
} from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_GALLERY_CSS } from '../src/domains/workspace/research/figure-gallery-styles.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

const ROOT = process.cwd();
const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function createMemoryIOUtils() {
	const files = new Map();
	return {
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

function createMemoryPrefAdapter() {
	const map = new Map();
	return {
		get: (key) => map.get(key),
		set: (key, value) => { map.set(key, value); },
		clear: (key) => { map.delete(key); },
		registerObserver: () => 'obs-1',
		unregisterObserver: () => {},
	};
}

function createDomEnv(itemsById, locale = 'zh-CN') {
	const storageMap = new Map();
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
			open: false,
			tabIndex: 0,
			scrollTop: 0,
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
				if (k === 'open') el.open = true;
			},
			getAttribute(k) {
				if (k === 'class') return el.className || attrs.get(k) || null;
				return attrs.has(k) ? attrs.get(k) : null;
			},
			removeAttribute(k) {
				attrs.delete(k);
				if (k === 'open') el.open = false;
			},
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
		addEventListener() {},
		removeEventListener() {},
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

	const tabMap = new Map();
	const tabHost = {
		selectedID: 'zotero-pane',
		add(spec) {
			const id = `tab-${tabMap.size + 1}`;
			const container = makeEl('div');
			container.dataset.tabHostRoot = '1';
			doc.body.appendChild(container);
			tabMap.set(id, { id, spec, container, closed: false });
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
		URL: { createObjectURL: () => `blob:vert-${++blobSeq}`, revokeObjectURL() {} },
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
	return { win, doc };
}

test('Grouped vertical layout renders paper sections with natural intra-paper figure order, 3 card-size tiers, pure-image mode, and unaffected flat layouts', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	globalThis.IOUtils = createMemoryIOUtils().io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paperA = { id: 1, key: 'PA', libraryID: 1, isRegularItem: () => true, getField: () => 'Monolayer MoS<sub>2</sub> Strain', getAttachments: () => [11, 12] };
	const pdfA = { id: 11, key: 'PDFA', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const siA = { id: 12, key: 'SIA', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const paperB = { id: 2, key: 'PB', libraryID: 1, isRegularItem: () => true, getField: () => 'Perovskite Solar Cells', getAttachments: () => [21] };
	const pdfB = { id: 21, key: 'PDFB', libraryID: 1, parentItemID: 2, isPDFAttachment: () => true };

	const { win, doc } = createDomEnv(new Map([[1, paperA], [11, pdfA], [12, siA], [2, paperB], [21, pdfB]]), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-vertical-layout');
	await figureBookmarks.load();

	const addBm = async (paperRef, title, attRef, attId, figure, kind, page, w, h, ts) => {
		const res = await figureBookmarks.toggle(`att:${attRef}|p:${page}|fig:${figure.toLowerCase()}`, {
			item: paperRef, title, attachment: attRef, annotation: '',
			page, pageLabel: '', figure, kind, caption: `${figure} caption`,
		}, { attachmentID: attId, page, figure, thumbnailDataUrl: TINY_JPEG_DATA_URL, width: w, height: h });
		const rec = figureBookmarks.findById(res.id);
		rec.createdAt = ts;
		rec.updatedAt = ts;
		return res.id;
	};

	const idAF4 = await addBm('1:PA', 'Monolayer MoS<sub>2</sub> Strain', '1:PDFA', 11, 'Fig. 4', 'figure', 6, 1200, 600, 100);
	const idAS1 = await addBm('1:PA', 'Monolayer MoS<sub>2</sub> Strain', '1:SIA', 12, 'Fig. S1', 'figure', 1, 900, 900, 150);
	const idAT1 = await addBm('1:PA', 'Monolayer MoS<sub>2</sub> Strain', '1:PDFA', 11, 'Table 1', 'table', 5, 1600, 400, 200);
	const idAF1 = await addBm('1:PA', 'Monolayer MoS<sub>2</sub> Strain', '1:PDFA', 11, 'Fig. 1', 'figure', 2, 600, 1200, 500);
	const idBF2 = await addBm('1:PB', 'Perovskite Solar Cells', '1:PDFB', 21, 'Fig. 2', 'figure', 4, 800, 500, 250);
	const idBF1 = await addBm('1:PB', 'Perovskite Solar Cells', '1:PDFB', 21, 'Fig. 1', 'figure', 2, 800, 500, 300);

	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter() });
	kernel.init({ id: 'bridgeflow@groele', version: '3.12.0', rootURI: 'chrome://bridgeflow/' });
	t.after(() => kernel.shutdown());

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);

	// Switch to grouped mode
	page.querySelector('[data-layout="grouped"]').click();
	const groups = page.querySelectorAll('.zbf-fl-group');
	assert.equal(groups.length, 2);
	assert.equal(groups[0].tagName, 'DETAILS');
	assert.equal(groups[0].hasAttribute('open'), true);
	assert.equal(groups[0].querySelector('.zbf-fl-group-title').textContent, 'Monolayer MoS2 Strain');
	assert.equal(groups[0].querySelector('.zbf-fl-group-title').querySelectorAll('sub').length, 1);
	assert.equal(groups[0].querySelector('.zbf-fl-group-count').textContent, '4');
	assert.equal(groups[1].querySelector('.zbf-fl-group-title').textContent, 'Perovskite Solar Cells');
	assert.equal(groups[1].querySelector('.zbf-fl-group-count').textContent, '2');

	// Verify natural top-to-bottom order inside each paper group
	const groupAGrid = groups[0].querySelector('.zbf-fl-masonry');
	const groupBGrid = groups[1].querySelector('.zbf-fl-masonry');
	assert.equal(groupAGrid.getAttribute('data-layout'), 'grouped');
	assert.equal(groupBGrid.getAttribute('data-layout'), 'grouped');
	assert.deepEqual(
		groupAGrid.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')),
		[idAF1, idAF4, idAT1, idAS1],
	);
	assert.deepEqual(
		groupBGrid.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')),
		[idBF1, idBF2],
	);

	// Card size tiers propagate to every grouped grid
	for (const size of ['small', 'medium', 'large']) {
		page.querySelector(`[data-card-size="${size}"]`).click();
		assert.equal(page.getAttribute('data-card-size'), size);
		for (const g of page.querySelectorAll('.zbf-fl-group')) {
			const grid = g.querySelector('.zbf-fl-masonry');
			assert.equal(grid.getAttribute('data-layout'), 'grouped');
			assert.equal(grid.getAttribute('data-card-size'), size);
		}
	}

	// Pure-image mode coexists with grouped layout
	page.querySelector('[data-action="toggle-image-only"]').click();
	assert.equal(page.getAttribute('data-image-only'), 'true');
	const pureGroups = page.querySelectorAll('.zbf-fl-group');
	assert.equal(pureGroups.length, 2);
	const pureCard = pureGroups[0].querySelector('.zbf-fl-card');
	assert.ok(pureCard);
	assert.ok(pureCard.querySelector('.zbf-fl-meta'));
	assert.ok(pureCard.querySelector('.zbf-fl-card-actions'));

	// Switching to masonry / uniform restores flat grids cleanly
	page.querySelector('[data-layout="masonry"]').click();
	assert.equal(page.querySelectorAll('.zbf-fl-group').length, 0);
	assert.equal(page.querySelector('.zbf-fl-masonry').getAttribute('data-layout'), 'masonry');

	page.querySelector('[data-layout="uniform"]').click();
	assert.equal(page.querySelectorAll('.zbf-fl-group').length, 0);
	assert.equal(page.querySelector('.zbf-fl-masonry').getAttribute('data-layout'), 'uniform');
});

test('FIGURE_GALLERY_CSS renders grouped layout as full-width multi-column grids with lightweight paper headers, 3 size tiers, collapse & pure-image preservation, and non-grouped isolation', () => {
	// 1. Grouped grid inherits full-width responsive multi-column masonry grid (no forced single-column stack)
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\);/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-card-size="small"\]\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\);gap:12px\}/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-card-size="large"\]\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:20px\}/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-layout="grouped"\]\{align-items:start;width:100%\}/);
	assert.doesNotMatch(
		FIGURE_GALLERY_CSS,
		/\.zbf-fl-masonry\[data-layout="grouped"\][^{]*\{[^}]*grid-template-columns:minmax\(0,1fr\)/,
	);

	// 2. Paper group section uses full width without narrow centered outer card box, with compact recognizable header
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group\{display:block;width:100%;min-width:0\}/);
	assert.doesNotMatch(FIGURE_GALLERY_CSS, /\.zbf-fl-group\{[^}]*max-width:1080px/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group\+\.zbf-fl-group\{margin-top:22px\}/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group-head\{[^}]*border-inline-start:3px solid var\(--zbf-fl-accent\);[^}]*font-size:13\.5px;[^}]*font-weight:600;/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group-title\{[^}]*-webkit-line-clamp:1;[^}]*overflow-wrap:anywhere\}/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group-body\{padding:12px 0 0\}/);
	assert.match(FIGURE_GALLERY_CSS, /@media \(max-width:600px\)\{\.zbf-fl-group-head\{/);

	// 3. Collapse chevron and pure-image CSS rules remain preserved
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-group\[open\] \.zbf-fl-group-head::before\{transform:rotate\(45deg\)\}/);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-page\[data-image-only="true"\] \.zbf-fl-media\{border-block-end:none\}/);

	// 4. Non-grouped layouts remain unaffected
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-masonry\[data-layout="uniform"\] \.zbf-fl-media\{aspect-ratio:4\/3;/);

	// 5. File stays under the 360-line architecture limit
	const styleLines = fs.readFileSync(
		path.join(ROOT, 'src/domains/workspace/research/figure-gallery-styles.ts'),
		'utf8',
	).split(/\r?\n/).length;
	assert.ok(styleLines <= 360, `figure-gallery-styles.ts has ${styleLines} lines (limit 360)`);
});
