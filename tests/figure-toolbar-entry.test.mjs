import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { insertInMainToolbarSlot } from '../src/services/main-toolbar-slot.ts';
import { COLOR_STUDIO_PALETTE_BTN_ID, ColorStudioDomainModule } from '../src/domains/color-studio/module.ts';
import { DAILY_FOLDER_BUTTON_ID, DailyFolderDomainModule } from '../src/domains/daily-folder/module.ts';
import { syncVisualNotesToolbarGroup } from '../src/domains/visual-notes/gallery/gallery-cover-hydrator.ts';
import { WorkspaceDomainModule } from '../src/domains/workspace/module.ts';
import { ImagesDomainModule } from '../src/domains/images/module.ts';
import { createFigureLibraryViewAdapter } from '../src/domains/workspace/research/figure-gallery-host.ts';
import { FIGURE_LIBRARY_PAGE_ID } from '../src/domains/workspace/research/figure-gallery-page.ts';
import {
	FIGURE_LIBRARY_TOOLBAR_BTN_ID,
	FigureLibraryToolbarController,
} from '../src/domains/workspace/research/figure-toolbar-button.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

function createMemoryPrefAdapter(initial = {}) {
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

function createToolbarDom(locale = 'zh-CN', opts = {}) {
	const openedTabs = [];
	const tabMap = new Map();
	const timers = new Map();
	let nextTimer = 1;

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const el = {
			tagName: String(tag).toUpperCase(),
			id: '',
			type: '',
			className: '',
			title: '',
			value: '',
			hidden: false,
			disabled: false,
			textContent: '',
			parentElement: null,
			children,
			dataset: {},
			style: { cssText: '', minWidth: '', overflow: '', display: '', setProperty() {} },
			get nextSibling() {
				if (!el.parentElement) return null;
				const idx = el.parentElement.children.indexOf(el);
				return idx >= 0 ? (el.parentElement.children[idx + 1] ?? null) : null;
			},
			get lastElementChild() { return children[children.length - 1] ?? null; },
			get options() { return children.filter((c) => c.tagName === 'OPTION'); },
			get isConnected() {
				let cur = el;
				while (cur) {
					if (cur === doc.documentElement || cur === doc.body || cur.dataset?.tabHostRoot === '1') return true;
					cur = cur.parentElement;
				}
				return false;
			},
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') el.id = String(v);
			},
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
				const idx = children.indexOf(ref);
				if (idx < 0) throw new Error('Reference node is not a child of this node');
				if (child.parentElement) child.remove();
				child.parentElement = el;
				const nextIdx = children.indexOf(ref);
				children.splice(nextIdx, 0, child);
				return child;
			},
			replaceChildren(...nodes) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				el.textContent = '';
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
				while (cur) {
					if (cur === el) return true;
					cur = cur.parentElement;
				}
				return false;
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
			ownerDocument: null,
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
	const nativeBtn = makeEl('toolbarbutton');
	nativeBtn.id = 'zotero-tb-add';
	const spacer = makeEl('spacer');
	spacer.setAttribute('flex', '1');
	const rightBtn = makeEl('toolbarbutton');
	rightBtn.id = 'zotero-tb-sync';
	toolbar.append(nativeBtn, spacer, rightBtn);
	if (!opts.deferToolbar) doc.body.appendChild(toolbar);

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

	const win = {
		document: doc,
		closed: false,
		AbortController,
		Blob,
		URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
		Zotero_Tabs: tabs,
		Zotero: {
			locale,
			Items: {
				get: () => undefined,
				getByLibraryAndKey: () => undefined,
				getAll: async () => [],
				getAsync: async () => [],
			},
		},
		...(opts.noPane ? {} : {
			ZoteroPane: {
				getSelectedItems: () => [],
				getSelectedCollections: () => [],
			},
		}),
		addEventListener() {},
		removeEventListener() {},
		setTimeout(fn) {
			const id = nextTimer++;
			timers.set(id, fn);
			return id;
		},
		clearTimeout(id) { timers.delete(id); },
		flushTimers() {
			const pending = [...timers.entries()];
			timers.clear();
			for (const [, fn] of pending) fn();
		},
		pendingTimerCount: () => timers.size,
		mountDeferredToolbar() { if (!toolbar.isConnected) doc.body.appendChild(toolbar); },
	};
	doc.defaultView = win;
	return { win, doc, toolbar, tabs, openedTabs };
}

test('Main toolbar Figure Library button sits next to Color Studio icon in canonical order regardless of mount sequence', (t) => {
	const prevZ = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = prevZ; });

	// Sequence A: cold startup order (workspace -> visualNotes -> colorStudio -> dailyFolder)
	const envA = createToolbarDom('zh-CN');
	const memA = createMemoryPrefAdapter();
	const kernelA = new PluginKernel({ prefAdapter: memA.adapter });
	kernelA.init({ id: 'bridgeflow@groele', version: '3.5.1', rootURI: 'chrome://bridgeflow/' });
	globalThis.Zotero = { ...envA.win.Zotero, getMainWindows: () => [envA.win] };

	const figCtrlA = new FigureLibraryToolbarController({ isVisible: () => true, onOpen() {} });
	figCtrlA.attachWindow(envA.win);
	syncVisualNotesToolbarGroup({
		doc: envA.doc, zh: true, galEnabled: true, hubEnabled: true, isOpen: false, existingGroup: null,
		onToggleGallery() {}, onOpenHub() {},
	});
	const csModA = new ColorStudioDomainModule(kernelA, {});
	csModA.start();
	const dfModA = new DailyFolderDomainModule(kernelA, {});
	dfModA.start();
	dfModA.onMainWindowLoad(envA.win);
	t.after(() => { figCtrlA.dispose(); csModA.stop(); dfModA.stop(); kernelA.shutdown(); });

	const idsA = envA.toolbar.children.map((c) => c.id || c.tagName);
	assert.deepEqual(idsA, [
		'zotero-tb-add',
		'zbf-items-tb-group',
		COLOR_STUDIO_PALETTE_BTN_ID,
		FIGURE_LIBRARY_TOOLBAR_BTN_ID,
		DAILY_FOLDER_BUTTON_ID,
		'SPACER',
		'zotero-tb-sync',
	]);

	// Sequence B: hot-toggle Figure Library OFF then ON while all sibling buttons exist
	let visibleB = false;
	const figCtrlB = new FigureLibraryToolbarController({ isVisible: () => visibleB, onOpen() {} });
	figCtrlA.dispose();
	assert.equal(envA.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	figCtrlB.attachWindow(envA.win);
	visibleB = true;
	figCtrlB.syncAll();
	assert.deepEqual(envA.toolbar.children.map((c) => c.id || c.tagName), [
		'zotero-tb-add',
		'zbf-items-tb-group',
		COLOR_STUDIO_PALETTE_BTN_ID,
		FIGURE_LIBRARY_TOOLBAR_BTN_ID,
		DAILY_FOLDER_BUTTON_ID,
		'SPACER',
		'zotero-tb-sync',
	]);

	// Sequence C: Color Studio disabled -> Figure Library stays between Visual Notes group and Daily Folder
	kernelA.prefs.set('figureStudio.showToolbarButton', false);
	visibleB = false;
	figCtrlB.syncAll();
	visibleB = true;
	figCtrlB.syncAll();
	assert.deepEqual(envA.toolbar.children.map((c) => c.id || c.tagName), [
		'zotero-tb-add',
		'zbf-items-tb-group',
		FIGURE_LIBRARY_TOOLBAR_BTN_ID,
		DAILY_FOLDER_BUTTON_ID,
		'SPACER',
		'zotero-tb-sync',
	]);
	// Re-enabling Color Studio inserts right before Figure Library
	kernelA.prefs.set('figureStudio.showToolbarButton', true);
	assert.deepEqual(envA.toolbar.children.map((c) => c.id || c.tagName), [
		'zotero-tb-add',
		'zbf-items-tb-group',
		COLOR_STUDIO_PALETTE_BTN_ID,
		FIGURE_LIBRARY_TOOLBAR_BTN_ID,
		DAILY_FOLDER_BUTTON_ID,
		'SPACER',
		'zotero-tb-sync',
	]);
	figCtrlB.dispose();
});

test('Toolbar button renders colorful picture-bookmark SVG, bilingual tooltip & a11y, opens visual tab with zero selection/PDF, and re-click activates existing tab', async (t) => {
	const prevZ = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = prevZ; });

	// Test zh-CN with no ZoteroPane / no selected items / no open PDF
	const zhEnv = createToolbarDom('zh-CN', { noPane: true });
	const enEnv = createToolbarDom('en-US');
	globalThis.Zotero = zhEnv.win.Zotero;

	const mem = createMemoryPrefAdapter({
		'modules.images.enable': true,
		'modules.workspace.enable': false,
		'workspace.research.enable': false,
		'workspace.research.figures': true,
		'workspace.research.figuresToolbarButton': true,
	});
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	const figureBookmarks = new FigureBookmarksStore('mem-tb-open');
	const research = { value: { version: 1, revisions: {}, rows: [], views: {} }, ensureLoaded: async () => {}, save: async () => true };

	const imagesMod = new ImagesDomainModule(kernel, { figureBookmarks, research }, createFigureLibraryViewAdapter());
	await imagesMod.start();
	t.after(() => { imagesMod.stop(); kernel.shutdown(); });
	globalThis.Zotero = zhEnv.win.Zotero;
	imagesMod.onMainWindowLoad(zhEnv.win);
	globalThis.Zotero = enEnv.win.Zotero;
	imagesMod.onMainWindowLoad(enEnv.win);
	globalThis.Zotero = zhEnv.win.Zotero;

	const zhBtn = zhEnv.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID);
	const enBtn = enEnv.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID);
	assert.ok(zhBtn && enBtn);

	// Bilingual tooltip + ARIA + colorful picture-bookmark SVG
	assert.equal(zhBtn.type, 'button');
	assert.equal(zhBtn.title, '打开图表素材库');
	assert.equal(zhBtn.getAttribute('aria-label'), '打开图表素材库');
	assert.equal(enBtn.title, 'Open Figure Library');
	assert.equal(enBtn.getAttribute('aria-label'), 'Open Figure Library');

	const svg = zhBtn.querySelector('svg');
	assert.ok(svg);
	assert.equal(svg.getAttribute('viewBox'), '0 0 24 24');
	assert.equal(svg.getAttribute('width'), '20');
	assert.equal(svg.getAttribute('height'), '20');
	assert.equal(svg.getAttribute('aria-hidden'), 'true');
	assert.ok(svg.querySelectorAll('linearGradient').length >= 3, 'uses colorful vector gradients');
	assert.ok(svg.querySelector('rect'), 'picture frame present');
	assert.ok(svg.querySelector('circle'), 'picture sun highlight present');
	assert.ok(svg.querySelectorAll('path').length >= 3, 'landscape peaks and bookmark ribbon present');

	// First click opens visual Figure Library tab even without selected item or open PDF
	zhBtn.click();
	assert.equal(zhEnv.openedTabs.length, 1);
	assert.equal(zhEnv.openedTabs[0].spec.type, 'bridgeflow-figure-library');
	assert.equal(zhEnv.tabs.selectedID, 'tab-1');
	assert.ok(zhEnv.doc.getElementById(FIGURE_LIBRARY_PAGE_ID));

	// Switch away, repeat click activates existing tab without opening a duplicate
	zhEnv.tabs.selectedID = 'zotero-pane';
	zhBtn.click();
	assert.equal(zhEnv.openedTabs.length, 1);
	assert.equal(zhEnv.tabs.selectedID, 'tab-1');

	// Closing tab externally and clicking again reopens cleanly
	zhEnv.tabs.close('tab-1');
	assert.equal(zhEnv.doc.getElementById(FIGURE_LIBRARY_PAGE_ID), null);
	zhBtn.click();
	assert.equal(zhEnv.openedTabs.length, 2);
	assert.equal(zhEnv.tabs.selectedID, 'tab-2');
});

test('Switch linkage: independent toolbar pref, figures pref, images module hot-toggle, and decoupling from workspace/research with multi-window & unload isolation', async (t) => {
	const prevZ = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = prevZ; });

	const w1 = createToolbarDom('zh-CN');
	const w2 = createToolbarDom('en-US', { deferToolbar: true });
	globalThis.Zotero = {
		locale: 'zh-CN',
		getMainWindows: () => [w1.win, w2.win],
		getMainWindow: () => w1.win,
		Items: w1.win.Zotero.Items,
	};

	const mem = createMemoryPrefAdapter({
		'modules.images.enable': true,
		'modules.workspace.enable': true,
		'workspace.research.enable': true,
		'workspace.research.figures': true,
		'workspace.research.figuresToolbarButton': true,
	});
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.5.1', rootURI: 'chrome://bridgeflow/' });
	const ws = new WorkspaceDomainModule(kernel, { setFallbackReadingDataSource() {} });
	const images = new ImagesDomainModule(kernel, { figureBookmarks: ws.store.figureBookmarks, research: ws.store.research }, createFigureLibraryViewAdapter());
	kernel.registerDomain(ws);
	kernel.registerDomain(images);
	await kernel.start();
	t.after(() => kernel.shutdown());

	// Window 1 mounted immediately; Window 2 deferred toolbar retries and mounts cleanly once toolbar appears
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.ok(w2.win.pendingTimerCount() >= 1);
	w2.win.mountDeferredToolbar();
	w2.win.flushTimers();
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// Open tab on w1, then disable ONLY independent toolbar button pref -> removes button, keeps tab & port open
	w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).click();
	assert.equal(w1.openedTabs.length, 1);
	kernel.prefs.set('workspace.research.figuresToolbarButton', false);
	assert.equal(w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w1.openedTabs[0].closed, false, 'hiding toolbar button does not close open library tab');
	assert.equal(kernel.ports.get('images')?.openFigureLibrary?.(w1.win), true, 'sidebar/port entry stays active');

	// Re-enable toolbar button pref -> remounts once per window without duplicates
	kernel.prefs.set('workspace.research.figuresToolbarButton', true);
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// Disabling workspace.research.enable and modules.workspace.enable leaves toolbar button, open tab, and images port intact
	kernel.prefs.set('workspace.research.enable', false);
	kernel.prefs.set('modules.workspace.enable', false);
	await kernel.syncDomainStates();
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w1.openedTabs[0].closed, false);
	assert.equal(kernel.ports.has('images'), true);

	// Disable figures switch -> removes buttons AND closes open library tab
	kernel.prefs.set('workspace.research.figures', false);
	assert.equal(w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w1.openedTabs[0].closed, true);

	// Re-enable figures -> buttons return
	kernel.prefs.set('workspace.research.figures', true);
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// Disable Images domain module -> stops images and removes all buttons; re-enable restores single button
	kernel.prefs.set('modules.images.enable', false);
	await kernel.syncDomainStates();
	assert.equal(w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(kernel.ports.has('images'), false);

	// Inject a stale duplicate button before re-enabling to verify dedup on remount
	const stale = w1.doc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
	stale.id = FIGURE_LIBRARY_TOOLBAR_BTN_ID;
	insertInMainToolbarSlot(w1.doc, w1.toolbar, stale, FIGURE_LIBRARY_TOOLBAR_BTN_ID);
	kernel.prefs.set('modules.images.enable', true);
	await kernel.syncDomainStates();
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);
	assert.equal(w2.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// Unloading Window 2 cleans only Window 2; Window 1 stays intact
	kernel.onMainWindowUnload(w2.win);
	assert.equal(w2.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
	assert.equal(w1.toolbar.querySelectorAll(`#${FIGURE_LIBRARY_TOOLBAR_BTN_ID}`).length, 1);

	// Shutdown cleans Window 1 cleanly
	kernel.shutdown();
	assert.equal(w1.doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID), null);
});

test('Preferences dependencies disable toolbar button checkbox whenever images or figures switch is off, independent of workspace/research', () => {
	const { doc } = createToolbarDom('zh-CN');
	const group = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	group.id = 'zbf-sub-research-figures-toolbar';
	const chk = doc.createElementNS('http://www.w3.org/1999/xhtml', 'checkbox');
	chk.id = 'zbf-option-workspace-research-figures-toolbar';
	group.appendChild(chk);
	doc.body.appendChild(group);

	const mem = createMemoryPrefAdapter({
		'modules.images.enable': true,
		'modules.workspace.enable': true,
		'workspace.research.enable': true,
		'workspace.research.figures': true,
		'workspace.research.figuresToolbarButton': true,
	});
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });

	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, false);

	prefs.set('workspace.research.enable', false);
	prefs.set('modules.workspace.enable', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, false);

	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, true);

	prefs.set('workspace.research.figures', true);
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, true);

	prefs.set('modules.images.enable', true);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, false);
});
