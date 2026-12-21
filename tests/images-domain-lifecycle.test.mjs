import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BridgeFlowApp } from '../src/index.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { FIGURE_LIBRARY_PAGE_ID } from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_LIBRARY_TOOLBAR_BTN_ID } from '../src/domains/workspace/research/figure-toolbar-button.ts';
import { canUseFigureLibrary, toggleInspectorFigureBookmark } from '../src/domains/pdf-reader/figure-inspector-bookmarks.ts';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function createMemoryPrefs(initial = {}) {
	const store = new Map(Object.entries(initial).map(([k, v]) => [`extensions.zotero.bridgeflow.${k}`, v]));
	const observers = new Map();
	let nextId = 1;
	return {
		store,
		adapter: {
			get: (k) => store.get(k),
			set: (k, v) => {
				store.set(k, v);
				for (const obs of [...observers.values()]) {
					if (obs.key === k) obs.cb(v);
				}
			},
			clear: (k) => store.delete(k),
			registerObserver: (k, cb) => {
				const id = `obs-${nextId++}`;
				observers.set(id, { key: k, cb });
				return id;
			},
			unregisterObserver: (id) => { observers.delete(id); },
		},
	};
}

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

function createMainWindowMock(itemsById, locale = 'zh-CN') {
	const openedTabs = [];
	const tabMap = new Map();
	const revokedUrls = [];
	let blobSeq = 0;

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let text = '';
		let explicitValue = null;
		const el = {
			tagName: String(tag).toUpperCase(),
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
			clientWidth: 0,
			clientHeight: 0,
			naturalWidth: 0,
			naturalHeight: 0,
			parentElement: null,
			children,
			dataset: {},
			style: { cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '', transform: '', setProperty() {} },
			ownerDocument: null,
			get value() {
				if (explicitValue !== null) return explicitValue;
				if (el.tagName === 'SELECT') return el.options[0]?.value ?? '';
				return '';
			},
			set value(v) { explicitValue = String(v ?? ''); },
			get options() { return children.filter((c) => c.tagName === 'OPTION'); },
			get nextSibling() {
				if (!el.parentElement) return null;
				const idx = el.parentElement.children.indexOf(el);
				return idx >= 0 ? (el.parentElement.children[idx + 1] ?? null) : null;
			},
			get lastElementChild() { return children[children.length - 1] ?? null; },
			get isConnected() {
				let cur = el;
				while (cur) {
					if (cur === doc.documentElement || cur === doc.body || cur.dataset?.tabHostRoot === '1') return true;
					cur = cur.parentElement;
				}
				return false;
			},
			get textContent() {
				return children.length ? text + children.map((c) => c.textContent).join('') : text;
			},
			set textContent(v) { text = String(v ?? ''); children.length = 0; },
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
			getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
			removeAttribute(k) { attrs.delete(k); },
			hasAttribute(k) { return attrs.has(k); },
			appendChild(child) {
				if (child.parentElement) child.remove();
				child.parentElement = el;
				children.push(child);
				return child;
			},
			append(...nodes) { for (const n of nodes) el.appendChild(n); },
			insertBefore(child, ref) {
				if (!ref) return el.appendChild(child);
				if (child.parentElement) child.remove();
				child.parentElement = el;
				const idx = children.indexOf(ref);
				if (idx < 0) children.push(child);
				else children.splice(idx, 0, child);
				return child;
			},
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
			contains(node) {
				let cur = node;
				while (cur) { if (cur === el) return true; cur = cur.parentElement; }
				return false;
			},
			focus() { doc.activeElement = el; },
			showModal() { el.open = true; },
			close() {
				el.open = false;
				for (const fn of [...(listeners.get('close') ?? [])]) fn({ type: 'close', target: el });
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
			click() {
				const ev = { type: 'click', target: el, preventDefault() {}, stopPropagation() {} };
				for (const fn of [...(listeners.get('click') ?? [])]) fn(ev);
				return ev;
			},
			querySelectorAll(sel) {
				const out = [];
				const matchOne = (node, part) => {
					if (part === ':scope > spacer[flex="1"]') {
						return node.parentElement === el && node.tagName === 'SPACER' && node.getAttribute('flex') === '1';
					}
					if (part.startsWith('#')) return node.id === part.slice(1);
					if (part.startsWith('.')) return node.className.split(/\s+/).includes(part.slice(1));
					const attrM = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
					if (attrM) return attrM[2] === undefined ? node.hasAttribute(attrM[1]) : node.getAttribute(attrM[1]) === attrM[2];
					return node.tagName.toLowerCase() === part.toLowerCase();
				};
				const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
				const walk = (node) => {
					for (const c of node.children) {
						if (parts.some((p) => matchOne(c, p))) out.push(c);
						walk(c);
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
		createXULElement(tag) { return makeEl(tag); },
		getElementById(id) {
			const walk = (node) => {
				if (!node) return null;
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

	const toolbar = makeEl('toolbar');
	toolbar.id = 'zotero-items-toolbar';
	const spacer = makeEl('spacer');
	spacer.setAttribute('flex', '1');
	toolbar.appendChild(spacer);
	doc.body.appendChild(toolbar);

	const tabs = {
		selectedID: 'zotero-pane',
		_tabs: [],
		add(spec) {
			const id = `tab-${openedTabs.length + 1}`;
			const container = makeEl('div');
			container.dataset.tabHostRoot = '1';
			doc.body.appendChild(container);
			const rec = { id, spec, container, closed: false };
			openedTabs.push(rec);
			tabMap.set(id, rec);
			tabs.selectedID = id;
			return { id, container };
		},
		select(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) throw new Error('Tab closed');
			tabs.selectedID = id;
		},
		close(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) return;
			rec.closed = true;
			rec.container.remove();
			rec.spec.onClose?.();
		},
	};

	const itemsApi = {
		get: (id) => itemsById.get(id),
		getByLibraryAndKey: (lib, key) => [...itemsById.values()].find((it) => it.libraryID === lib && it.key === key),
		getAll: async () => [...itemsById.keys()],
		getAsync: async (ids) => ids.map((id) => itemsById.get(id)).filter(Boolean),
	};

	const win = {
		document: doc,
		closed: false,
		AbortController,
		Blob,
		URL: {
			createObjectURL: () => `blob:img-${++blobSeq}`,
			revokeObjectURL: (u) => revokedUrls.push(u),
		},
		Zotero_Tabs: tabs,
		Zotero: { locale, Items: itemsApi },
		ZoteroPane: { getSelectedItems: () => [], getSelectedCollections: () => [] },
		addEventListener() {},
		removeEventListener() {},
		setTimeout,
		clearTimeout,
		confirm: () => true,
		alert() {},
	};
	doc.defaultView = win;
	return { win, doc, toolbar, tabs, openedTabs, revokedUrls };
}

test('modules.images.enable is declared with default true in PREF_SCHEMA and prefs.js', () => {
	assert.equal(PREF_SCHEMA['modules.images.enable'].defaultValue, true);
	const prefsJs = fs.readFileSync(path.resolve(process.cwd(), 'prefs.js'), 'utf8');
	assert.match(prefsJs, /pref\("extensions\.zotero\.bridgeflow\.modules\.images\.enable",\s*true\);/);
});

test('ImagesDomainModule operates independently with workspace and workspace.research.enable disabled, shares single stores without conflict, and preserves data across hot toggle & multi-window', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const memIO = createMemoryIOUtils();
	globalThis.IOUtils = memIO.io;
	t.after(() => {
		globalThis.Zotero = prevZ;
		globalThis.IOUtils = prevIO;
	});

	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'Perovskite Optoelectronics', getAttachments: () => [2] };
	const pdf = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, attachmentFilename: 'perovskite.pdf', isPDFAttachment: () => true, getAnnotations: () => [] };
	const ann = { id: 3, key: 'ANN1', libraryID: 1, parentItemID: 2, deleted: false, annotationType: 'image', annotationComment: 'Fig. 4: PL map', annotationPosition: '{"pageIndex":2}' };
	const itemsById = new Map([[1, paper], [2, pdf], [3, ann]]);

	const w1 = createMainWindowMock(itemsById, 'zh-CN');
	const w2 = createMainWindowMock(itemsById, 'en-US');
	const readerListeners = new Map();
	globalThis.Zotero = {
		locale: 'zh-CN',
		getMainWindows: () => [w1.win, w2.win],
		getMainWindow: () => w1.win,
		Items: w1.win.Zotero.Items,
		Reader: {
			registerEventListener: (name, fn) => readerListeners.set(name, fn),
			unregisterEventListener: (name) => readerListeners.delete(name),
		},
		ItemPaneManager: { registerSection: () => 'sec', unregisterSection() {} },
	};

	const cacheRoot = 'mem-images-lifecycle';
	// Seed legacy research-data.json on disk to verify zero loss & coexistence
	const legacyResearchPath = `${cacheRoot}/reading/research-data.json`;
	memIO.files.set(legacyResearchPath, JSON.stringify({
		version: 1,
		revisions: {},
		views: {},
		rows: [{
			project: 'Legacy', item: '1:P1', title: 'Perovskite Optoelectronics', attachment: '1:PDF1', page: '6', annotation: '',
			field: 'XRD', value: '14.1', unit: 'deg', source: 'reported', excerpt: 'Main (110) peak',
			figure: 'Table S1', claim: 'High crystallinity', relation: 'support', reviewer: '', section: 'SI', document: '',
		}],
	}));

	const memPrefs = createMemoryPrefs({
		'inspector.lookup.cacheDirectory': cacheRoot,
		'modules.images.enable': true,
		'modules.pdfReader.enable': true,
		'modules.workspace.enable': false,
		'modules.inspector.enable': false,
		'modules.wordCite.enable': false,
		'modules.visualNotes.enable': false,
		'modules.dailyFolder.enable': false,
		'modules.colorStudio.enable': false,
		'workspace.research.enable': false,
		'workspace.research.figures': true,
		'workspace.research.figuresToolbarButton': true,
	});
	const app = new BridgeFlowApp({ prefAdapter: memPrefs.adapter });
	app.init({ id: 'bridgeflow@test', version: '3.5.2', rootURI: 'chrome://test/' });
	await app.start();
	t.after(() => app.shutdown());

	// 1. Single shared store instances across Services, Images, and Workspace (zero double-store conflict)
	assert.strictEqual(app.images.figureBookmarks, app.services.figureBookmarks);
	assert.strictEqual(app.workspace.store.figureBookmarks, app.services.figureBookmarks);
	assert.strictEqual(app.images.research, app.services.research);
	assert.strictEqual(app.workspace.store.research, app.services.research);

	// 2. Active state & ports while workspace and workspace.research.enable are BOTH false
	assert.equal(app.workspace.isActive(), false);
	assert.equal(app.images.isActive(), true);
	assert.equal(app.pdfReader.isActive(), true);
	assert.equal(app.kernel.ports.has('workspace'), false);
	assert.equal(app.kernel.ports.has('images'), true);
	assert.equal(canUseFigureLibrary(app.kernel), true);

	// Toolbar buttons mounted in both windows
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// PDF reader Figure Inspector bookmark & annotation context menu work via images port
	const inspectorRes = await toggleInspectorFigureBookmark(app.kernel, {
		label: 'Fig. 1', kind: 'figure', pageNumber: 2, pageLabel: '2', caption: 'Absorption spectrum',
	}, {
		attachmentID: 2, viewWin: null, pdfDoc: null, chromeDoc: w1.doc,
		cachedThumb: { url: TINY_JPEG_DATA_URL, width: 640, height: 480 },
	});
	assert.equal(inspectorRes.ok, true);
	assert.equal(inspectorRes.saved, true);
	assert.equal(app.kernel.ports.get('images')?.getFigureBookmarkCount(), 2, '1 new bookmark + 1 legacy research figure');

	const ctxMenu = [];
	readerListeners.get('createAnnotationContextMenu')?.({ params: { ids: [3] }, doc: w1.doc, append: (e) => ctxMenu.push(e) });
	assert.equal(ctxMenu.length, 2, 'annotation context menu exposes bookmark and open library without workspace');

	// Clicking toolbar opens Figure Library tab in both windows, renders cards & enlarged detail viewer (读图面板)
	w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).click();
	w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).click();
	assert.equal(w1.openedTabs.length, 1);
	assert.equal(w2.openedTabs.length, 1);
	const page1 = w1.doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.ok(page1);
	assert.equal(page1.querySelectorAll('.zbf-fl-card').length, 2);

	// Open enlarged detail viewer modal & verify Research Desk button is removed while copy/export controls exist
	page1.querySelectorAll('.zbf-fl-card')[0].click();
	const detail = page1.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);
	assert.equal(page1.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);
	assert.equal(detail.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);
	assert.ok(detail.querySelectorAll('button').some((b) => b.getAttribute('data-action') === 'copy-image'));
	assert.equal(w1.doc.getElementById('zbf-research-desk'), null);

	// 3. Hot disable modules.images.enable -> cleans UI in all windows, unregisters port & command, preserves data
	let pdfSyncCount = 0;
	const origSync = app.pdfReader.figureInspector.syncFigureLibraryState.bind(app.pdfReader.figureInspector);
	app.pdfReader.figureInspector.syncFigureLibraryState = () => { pdfSyncCount++; origSync(); };

	app.kernel.prefs.set('modules.images.enable', false);
	await app.kernel.syncDomainStates();
	assert.equal(app.images.isActive(), false);
	assert.equal(app.kernel.ports.has('images'), false);
	assert.equal(canUseFigureLibrary(app.kernel), false);
	assert.equal(w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w1.openedTabs[0].closed, true);
	assert.equal(w2.openedTabs[0].closed, true);
	assert.equal(app.kernel.commands.query('>', w1.win).some((c) => c.id === 'cmd:research-figures'), false);
	assert.ok(pdfSyncCount >= 1, 'PDF reader figure inspector synced on images disable');
	// Data preserved in memory and on disk
	assert.equal(app.services.figureBookmarks.count(), 1);
	assert.equal(app.services.research.value.rows.length, 1);

	// 4. Hot re-enable modules.images.enable -> restores toolbar, port, command, PDF reader sync & all data
	app.kernel.prefs.set('modules.images.enable', true);
	await app.kernel.syncDomainStates();
	assert.equal(app.images.isActive(), true);
	assert.equal(app.kernel.ports.has('images'), true);
	assert.equal(canUseFigureLibrary(app.kernel), true);
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(app.kernel.ports.get('images')?.getFigureBookmarkCount(), 2);
	assert.equal(app.kernel.commands.query('>', w1.win).some((c) => c.id === 'cmd:research-figures'), true);

	// 5. Re-enabling workspace + workspace.research.enable shares live data with zero overwrite and unlocks Research Desk bridge
	app.kernel.prefs.set('modules.workspace.enable', true);
	app.kernel.prefs.set('workspace.research.enable', true);
	await app.kernel.syncDomainStates();
	assert.equal(app.workspace.isActive(), true);
	assert.equal(app.workspace.store.figureBookmarks.count(), 1);
	assert.equal(app.workspace.store.research.value.rows.length, 1);

	// Open Figure Library on both windows and verify Research Desk button stays removed
	w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).click();
	w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).click();
	assert.equal(w1.openedTabs.length, 2);
	assert.equal(w2.openedTabs.length, 2);
	const reopenPage1 = w1.doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.equal(reopenPage1.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);

	// 6. Multi-window unload isolation: unloading Window 2 closes Window 2's toolbar & library tab without affecting Window 1
	app.onMainWindowUnload(w2.win);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w2.openedTabs[1].closed, true);
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w1.openedTabs[1].closed, false);
});
