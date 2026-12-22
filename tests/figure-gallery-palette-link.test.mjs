import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BridgeFlowApp } from '../src/index.ts';
import { FigurePaletteBridge, FIGURE_PALETTE_LINK_PREF, resolveFigurePaletteSource } from '../src/bridges/figure-palette-bridge.ts';
import { ColorStudioDomainModule } from '../src/domains/color-studio/module.ts';
import { closePaletteLibraryModal, PALETTE_LIBRARY_PAGE_ID } from '../src/domains/color-studio/color-palette-library-modal.ts';
import { closeAllFigureAssetBackupModals, FIGURE_ASSET_BACKUP_MODAL_ID } from '../src/domains/images/backup-modal.ts';
import { ImagesDomainModule } from '../src/domains/images/module.ts';
import { openFigureDetailModal } from '../src/domains/workspace/research/figure-gallery-detail.ts';
import { closeAllFigureLibraryPages, FIGURE_LIBRARY_PAGE_ID } from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_GALLERY_STYLE_ID } from '../src/domains/workspace/research/figure-gallery-styles.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { ColorPaletteStore } from '../src/services/color-palette-store.ts';

const ROOT = process.cwd();

function buildRgbaPixels(blocks) {
	let total = 0;
	for (const b of blocks) total += b.count;
	const data = new Uint8ClampedArray(total * 4);
	let offset = 0;
	for (const b of blocks) {
		for (let i = 0; i < b.count; i++) {
			data[offset++] = b.r;
			data[offset++] = b.g;
			data[offset++] = b.b;
			data[offset++] = b.a ?? 255;
		}
	}
	return { data, width: total, height: 1 };
}

function createMemoryPrefs(initial = {}) {
	const store = new Map(Object.entries(initial).map(([k, v]) => [`extensions.zotero.bridgeflow.${k}`, v]));
	const observers = new Map();
	let nextId = 1;
	return {
		store,
		adapter: {
			get(key) { return store.get(key); },
			set(key, value) {
				store.set(key, value);
				for (const obs of [...observers.values()]) {
					if (obs.key === key) obs.fn();
				}
			},
			clear(key) { store.delete(key); },
			registerObserver(key, fn) {
				const id = `obs-${nextId++}`;
				observers.set(id, { key, fn });
				return id;
			},
			unregisterObserver(id) { observers.delete(id); },
		},
	};
}

function createMemoryIOUtils(opts = {}) {
	const files = new Map();
	let failWrites = Boolean(opts.failWrites);
	return {
		files,
		setFailWrites(v) { failWrites = Boolean(v); },
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				if (!files.has(p)) throw new Error('ENOENT');
				return files.get(p);
			},
			async writeUTF8(p, text) {
				if (failWrites) throw new Error('DISK_FULL');
				files.set(p, String(text));
			},
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(Buffer.from(String(raw), 'utf8'));
			},
			async write(p, bytes) {
				if (failWrites) throw new Error('DISK_FULL');
				files.set(p, new Uint8Array(bytes));
			},
			async copy(src, dst) { if (files.has(src)) files.set(dst, files.get(src)); },
			async remove(p) { files.delete(p); },
		},
	};
}

function createDomEnv(opts = {}) {
	const locale = opts.locale ?? 'zh-CN';
	const pixelMap = opts.pixelMap ?? new Map();
	const copiedTexts = [];
	const openedTabs = [];
	const selectedTabs = [];
	const byId = new Map();
	const docListeners = new Map();

	const makeStyle = () => ({
		cssText: '',
		transform: '',
		minWidth: '',
		overflow: '',
		display: '',
		flex: '',
		setProperty(k, v) { this[k] = v; },
	});

	const matchSingle = (node, sel) => {
		if (!node || node.nodeType !== 1) return false;
		const s = sel.trim();
		if (s.startsWith('.')) {
			const cls = s.slice(1);
			return String(node.className || '').split(/\s+/).includes(cls);
		}
		const attrEq = /^\[([a-z0-9-]+)="([^"]*)"\]$/i.exec(s);
		if (attrEq) return node.getAttribute(attrEq[1]) === attrEq[2];
		const attrHas = /^\[([a-z0-9-]+)\]$/i.exec(s);
		if (attrHas) return node.getAttribute(attrHas[1]) !== null;
		return node.tagName === s.toUpperCase();
	};

	const matchesSelector = (node, sel) => sel.split(',').some((part) => matchSingle(node, part));

	const makeEl = (tag) => {
		const lower = String(tag).toLowerCase();
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const classes = new Set();
		let text = '';
		let _id = '';
		let _src = '';
		let _value = '';

		const node = {
			nodeType: 1,
			tagName: lower.toUpperCase(),
			ownerDocument: null,
			parentElement: null,
			children,
			type: '',
			title: '',
			placeholder: '',
			alt: '',
			hidden: false,
			disabled: false,
			draggable: true,
			complete: true,
			tabIndex: 0,
			scrollTop: 0,
			scrollLeft: 0,
			clientWidth: 1000,
			clientHeight: 600,
			width: 0,
			height: 0,
			naturalWidth: 0,
			naturalHeight: 0,
			style: makeStyle(),
			get id() { return _id; },
			set id(v) {
				if (_id && byId.get(_id) === node) byId.delete(_id);
				_id = String(v || '');
				if (_id) byId.set(_id, node);
			},
			get className() { return [...classes].join(' '); },
			set className(v) {
				classes.clear();
				for (const c of String(v || '').split(/\s+/).filter(Boolean)) classes.add(c);
			},
			classList: {
				add: (...cs) => cs.forEach((c) => classes.add(c)),
				remove: (...cs) => cs.forEach((c) => classes.delete(c)),
				contains: (c) => classes.has(c),
				toggle: (c, f) => { const next = f === undefined ? !classes.has(c) : Boolean(f); if (next) classes.add(c); else classes.delete(c); return next; },
			},
			get value() { return _value; },
			set value(v) { _value = String(v ?? ''); },
			get src() { return _src; },
			set src(v) {
				_src = String(v || '');
				const spec = pixelMap.get(_src);
				if (spec && !spec.error) {
					node.naturalWidth = spec.width;
					node.naturalHeight = spec.height;
					node.width = spec.width;
					node.height = spec.height;
					node.complete = true;
				}
			},
			get textContent() { return children.length ? text + children.map((c) => c.textContent).join('') : text; },
			set textContent(v) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = String(v ?? '');
			},
			get firstChild() { return children[0] ?? null; },
			get lastElementChild() { return children[children.length - 1] ?? null; },
			get options() { return children.filter((c) => c.tagName === 'OPTION'); },
			get isConnected() {
				let cur = node;
				while (cur) {
					if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
					cur = cur.parentElement;
				}
				return false;
			},
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') node.id = String(v);
				if (k === 'class') node.className = String(v);
			},
			getAttribute(k) { return attrs.get(k) ?? null; },
			hasAttribute(k) { return attrs.has(k); },
			removeAttribute(k) { attrs.delete(k); },
			append(...items) {
				for (const it of items) {
					if (!it || typeof it === 'string') { if (typeof it === 'string') text += it; continue; }
					if (it.parentElement) it.remove?.();
					it.parentElement = node;
					children.push(it);
				}
			},
			appendChild(child) { node.append(child); return child; },
			insertBefore(child, ref) {
				if (child.parentElement) child.remove?.();
				child.parentElement = node;
				const idx = ref ? children.indexOf(ref) : -1;
				if (idx >= 0) children.splice(idx, 0, child);
				else children.push(child);
				return child;
			},
			replaceChildren(...items) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = '';
				node.append(...items);
			},
			remove() {
				if (node.parentElement) {
					const idx = node.parentElement.children.indexOf(node);
					if (idx >= 0) node.parentElement.children.splice(idx, 1);
					node.parentElement = null;
				}
				if (_id && byId.get(_id) === node) byId.delete(_id);
			},
			contains(other) {
				let cur = other;
				while (cur) { if (cur === node) return true; cur = cur.parentElement; }
				return false;
			},
			matches(sel) { return matchesSelector(node, sel); },
			querySelector(sel) { return node.querySelectorAll(sel)[0] ?? null; },
			querySelectorAll(sel) {
				const out = [];
				const walk = (n) => {
					for (const c of n.children || []) {
						if (matchesSelector(c, sel)) out.push(c);
						walk(c);
					}
				};
				walk(node);
				return out;
			},
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, new Set());
				listeners.get(type).add(fn);
			},
			removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
			click() {
				if (node.disabled) return;
				const ev = { type: 'click', target: node, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
				for (const fn of [...(listeners.get('click') || [])]) fn(ev);
			},
			focus() {},
		};

		if (lower === 'canvas') {
			let drawnSrc = '';
			node.getContext = () => ({
				drawImage(img) {
					drawnSrc = String(img?.src || '');
					const spec = pixelMap.get(drawnSrc);
					if (spec?.throwOnDraw) throw new Error('TAINTED_CANVAS');
				},
				getImageData() {
					const spec = pixelMap.get(drawnSrc);
					if (!spec || spec.error) throw new Error('NO_PIXELS');
					return { data: spec.data, width: spec.width, height: spec.height };
				},
			});
		}
		return node;
	};

	const doc = {
		defaultView: null,
		head: null,
		body: null,
		documentElement: null,
		activeElement: null,
		createElementNS(_ns, tag) { const n = makeEl(tag); n.ownerDocument = doc; return n; },
		createElement(tag) { return doc.createElementNS('http://www.w3.org/1999/xhtml', tag); },
		createTextNode(v) { return { nodeType: 3, textContent: String(v ?? ''), parentElement: null, remove() {} }; },
		getElementById(id) { return byId.get(id) ?? null; },
		addEventListener(type, fn) {
			if (!docListeners.has(type)) docListeners.set(type, new Set());
			docListeners.get(type).add(fn);
		},
		removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
		querySelector(sel) { return doc.body.querySelector(sel); },
		querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
	};
	doc.documentElement = makeEl('html');
	doc.documentElement.setAttribute('lang', locale);
	doc.head = makeEl('head');
	doc.body = makeEl('body');
	doc.documentElement.append(doc.head, doc.body);

	class MockImage {
		constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; this.width = 0; this.height = 0; this._src = ''; }
		get src() { return this._src; }
		set src(v) {
			this._src = String(v || '');
			const spec = pixelMap.get(this._src);
			if (!spec || spec.error) {
				setTimeout(() => this.onerror?.(), 0);
				return;
			}
			this.naturalWidth = spec.width;
			this.naturalHeight = spec.height;
			this.width = spec.width;
			this.height = spec.height;
			this.complete = true;
			setTimeout(() => this.onload?.(), 0);
		}
	}

	const tabMap = new Map();
	let tabSeq = 0;
	const win = {
		document: doc,
		Image: MockImage,
		AbortController: globalThis.AbortController,
		setTimeout: globalThis.setTimeout,
		clearTimeout: globalThis.clearTimeout,
		navigator: {
			clipboard: {
				async writeText(text) { copiedTexts.push(String(text)); },
			},
		},
		Zotero_Tabs: {
			add(options) {
				const id = `tab-${++tabSeq}`;
				const container = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
				doc.body.appendChild(container);
				const rec = { id, container, options };
				tabMap.set(id, rec);
				openedTabs.push(rec);
				return { id, container };
			},
			select(id) { selectedTabs.push(id); },
			close(id) {
				const rec = tabMap.get(id);
				if (!rec) return;
				tabMap.delete(id);
				rec.options.onClose?.();
				rec.container.remove();
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, copiedTexts, openedTabs, selectedTabs, tabMap };
}

function makeVisualFigure(overrides = {}) {
	return {
		id: 'bm-fig-2b',
		origin: 'bookmark',
		sourceKey: '1:ATT1::p4::fig2b',
		paperKey: '1:PAPER1',
		figure: 'Fig. 2b',
		kind: 'figure',
		caption: 'Optical absorption spectra',
		category: 'Spectra',
		note: 'Sharp excitonic peak',
		title: 'Optical <i>Spectra</i> Analysis',
		item: '1:PAPER1',
		attachment: '1:ATT1',
		annotation: '',
		page: 4,
		pageLabel: '4',
		imageFile: 'fig-2b.png',
		width: 1200,
		height: 800,
		collectedAt: Date.now(),
		albumIds: [],
		isSubfigure: false,
		hasEvidenceFields: false,
		...overrides,
	};
}

async function flushMicrotasks(ms = 25) {
	await new Promise((resolve) => setTimeout(resolve, ms));
}

test('Stage 4 architecture boundary: zero cross-domain direct imports in bridge, lightbox, and color-studio', () => {
	const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src/bridges/figure-palette-bridge.ts'), 'utf8');
	assert.doesNotMatch(bridgeSrc, /domains\//, 'FigurePaletteBridge must stay port-only without domains/* imports');

	for (const rel of [
		'src/domains/workspace/research/figure-gallery-detail.ts',
		'src/domains/workspace/research/figure-gallery-detail-actions.ts',
	]) {
		const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		assert.doesNotMatch(txt, /domains\/color-studio|bridges\//, `${rel} must not import color-studio or bridges directly`);
	}
	for (const rel of [
		'src/domains/color-studio/module.ts',
		'src/domains/color-studio/color-palette-intake.ts',
		'src/domains/color-studio/color-palette-library-modal.ts',
	]) {
		const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		assert.doesNotMatch(txt, /domains\/(?:workspace|images)\//, `${rel} must not import workspace or images directly`);
	}
});

test('Stage 4 end-to-end: lightbox extracts current figure palette, opens Color Studio with source link, saves and reuses', async (t) => {
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	const memIO = createMemoryIOUtils();
	globalThis.IOUtils = memIO.io;

	const openedReaderCalls = [];
	const itemsByKey = new Map([
		['1:PAPER1', { id: 55, libraryID: 1, key: 'PAPER1', deleted: false }],
		['1:ATT1', { id: 101, parentItemID: 55, libraryID: 1, key: 'ATT1', deleted: false }],
		['1:SI_ATT', { id: 202, parentItemID: 88, libraryID: 1, key: 'SI_ATT', deleted: false }],
		['1:DELETED', { id: 999, libraryID: 1, key: 'DELETED', deleted: true }],
	]);
	const pixelMap = new Map([
		['blob:fig-2b', buildRgbaPixels([
			{ r: 30, g: 98, b: 185, count: 160 },
			{ r: 224, g: 122, b: 44, count: 120 },
			{ r: 34, g: 158, b: 112, count: 90 },
		])],
		['blob:fig-3a', buildRgbaPixels([
			{ r: 145, g: 48, b: 168, count: 150 },
			{ r: 214, g: 64, b: 78, count: 110 },
		])],
	]);
	const env = createDomEnv({ locale: 'zh-CN', pixelMap });

	globalThis.Zotero = {
		locale: 'zh-CN',
		Items: {
			getByLibraryAndKey: (lib, key) => itemsByKey.get(`${lib}:${key}`),
		},
		Reader: {
			getByItemID: () => null,
			async open(attId, loc) { openedReaderCalls.push({ attId, loc }); },
		},
		getMainWindows: () => [env.win],
		getMainWindow: () => env.win,
	};

	const prefs = createMemoryPrefs({
		'modules.images.enable': true,
		'modules.colorStudio.enable': true,
		'workspace.research.figures': true,
		[FIGURE_PALETTE_LINK_PREF]: true,
	});
	const kernel = new PluginKernel({ prefAdapter: prefs.adapter });
	const paletteStore = new ColorPaletteStore('stage4-test');
	const imagesMod = new ImagesDomainModule(kernel);
	const colorMod = new ColorStudioDomainModule(kernel, {}, paletteStore);
	const bridge = new FigurePaletteBridge(kernel);
	kernel.registerDomain(imagesMod);
	kernel.registerDomain(colorMod);
	kernel.registerBridge(bridge);

	t.after(() => {
		closePaletteLibraryModal(env.win);
		kernel.shutdown();
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	});

	await kernel.start();
	assert.equal(kernel.isBridgeActive('figure-palette-bridge'), true);
	assert.equal(kernel.ports.get('figure-palette')?.isAvailable(), true);

	// Verify SI attachment ref fallback & deleted item filtering
	const siSrc = resolveFigurePaletteSource(env.win, { sourceKey: 'gallery:si', attachmentRef: '1:SI_ATT', pageNumber: 9 });
	assert.deepEqual({ itemID: siSrc.itemID, attachmentID: siSrc.attachmentID, pageNumber: siSrc.pageNumber }, { itemID: 88, attachmentID: 202, pageNumber: 9 });
	const delSrc = resolveFigurePaletteSource(env.win, { sourceKey: 'gallery:del', itemRef: '1:DELETED', pageNumber: 1 });
	assert.deepEqual({ itemID: delSrc.itemID, attachmentID: delSrc.attachmentID }, { itemID: 0, attachmentID: 0 });

	const fig1 = makeVisualFigure();
	const fig2 = makeVisualFigure({ id: 'bm-fig-3a', figure: 'Fig. 3a', page: 7, title: 'Second Study' });
	const host = env.doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	env.doc.body.appendChild(host);

	const handle = openFigureDetailModal({
		host,
		doc: env.doc,
		item: fig1,
		items: [fig1, fig2],
		categories: ['Spectra'],
		initialImageUrl: 'blob:fig-2b',
		kernel,
		loadImage: async (item) => ({ url: item.id === fig1.id ? 'blob:fig-2b' : 'blob:fig-3a' }),
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();

	const side = host.querySelector('.zbf-fl-side');
	const stage = host.querySelector('.zbf-fl-stage');
	const extractBtn = side?.querySelector('[data-action="extract-palette"]');
	assert.ok(extractBtn && !extractBtn.hidden, 'Extract palette button should be visible inside right sidebar');
	assert.equal(stage?.querySelector('[data-action="extract-palette"]'), null, 'Extract palette button must not sit in top stage bar');

	// Trigger extraction for current figure
	extractBtn.click();
	await flushMicrotasks();

	const bar = side?.querySelector('[data-palette-bar="true"]');
	assert.ok(bar && !bar.hidden, 'Inline palette bar must appear inside right sidebar after extraction');
	assert.equal(stage?.querySelector('[data-palette-bar="true"]'), null, 'Palette bar must not sit inside stage');
	const chips = bar.querySelectorAll('.zbf-fl-palette-swatch');
	assert.ok(chips.length >= 2, 'Should extract at least 2 distinct dominant colors');
	const firstHex = chips[0].getAttribute('data-swatch-hex');
	assert.match(firstHex, /^#[0-9A-F]{6}$/);

	// Click swatch copies HEX; click copy-all copies full HEX list
	chips[0].click();
	await flushMicrotasks(5);
	assert.equal(env.copiedTexts[0], firstHex);
	bar.querySelector('[data-action="copy-palette-hex"]').click();
	await flushMicrotasks(5);
	assert.equal(env.copiedTexts[1], chips.map((c) => c.getAttribute('data-swatch-hex')).join(', '));

	// Open in Color Studio workbench with source metadata (before saving)
	bar.querySelector('[data-action="open-color-studio"]').click();
	await flushMicrotasks();
	const studioPage = env.doc.getElementById(PALETTE_LIBRARY_PAGE_ID);
	assert.ok(studioPage, 'Color Studio workbench must open');
	assert.equal(env.openedTabs.length, 1);
	assert.equal(studioPage.querySelector('.zbf-a1-stage-h1').textContent, 'Fig. 2b · P.4');
	assert.equal(studioPage.querySelector('.zbf-a1-stage-paper').textContent, 'Optical Spectra Analysis');
	assert.equal(studioPage.querySelector('.zbf-a1-save-copy').textContent, '收藏色卡');

	// Source paper link jumps to exact PDF attachment & page even before saving
	studioPage.querySelector('.zbf-a1-stage-paper').click();
	await flushMicrotasks(5);
	assert.deepEqual(openedReaderCalls, [{ attId: 101, loc: { pageIndex: 3 } }]);

	// Save inside Color Studio -> persists to ColorPaletteStore with full source linkage
	studioPage.querySelector('.zbf-a1-save-copy').click();
	await flushMicrotasks();
	const savedList = paletteStore.listSaved();
	assert.equal(savedList.length, 1);
	assert.equal(savedList[0].sourceKey, 'gallery:bm-fig-2b');
	assert.equal(savedList[0].itemID, 55);
	assert.equal(savedList[0].attachmentID, 101);
	assert.equal(savedList[0].pageNumber, 4);
	assert.equal(savedList[0].figureLabel, 'Fig. 2b');
	assert.equal(savedList[0].paperTitle, 'Optical Spectra Analysis');
	assert.equal(studioPage.querySelector('.zbf-a1-save-copy').textContent, '另存副本');

	// Verify persistence survives reload (reusable in fresh store instance)
	const reloadedStore = new ColorPaletteStore('stage4-test');
	await reloadedStore.ensureLoaded();
	assert.equal(reloadedStore.listSaved().length, 1);
	assert.equal(reloadedStore.listSaved()[0].sourceKey, 'gallery:bm-fig-2b');

	// Navigate to next figure in lightbox -> previous palette bar resets, then open second figure in already-open Studio tab
	host.querySelector('[data-nav="next"]').click();
	await flushMicrotasks();
	assert.equal(bar.hidden, true, 'Switching figure must clear previous palette bar');
	extractBtn.click();
	await flushMicrotasks();
	assert.equal(bar.hidden, false);
	bar.querySelector('[data-action="open-color-studio"]').click();
	await flushMicrotasks();
	assert.equal(env.openedTabs.length, 1, 'Must reuse existing Color Studio tab instead of opening duplicate');
	assert.equal(env.selectedTabs.at(-1), env.openedTabs[0].id);
	assert.equal(studioPage.querySelector('.zbf-a1-stage-h1').textContent, 'Fig. 3a · P.7');

	// Save directly from lightbox save button
	bar.querySelector('[data-action="save-figure-palette"]').click();
	await flushMicrotasks();
	assert.equal(paletteStore.listSaved().length, 2);
	assert.equal(bar.querySelector('[data-action="save-figure-palette"]').getAttribute('data-saved'), 'true');

	handle.close();
});

test('Stage 4 lifecycle: images.gallery.paletteLink & modules.colorStudio.enable hot-disable and re-enable', async (t) => {
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	globalThis.IOUtils = createMemoryIOUtils().io;

	const pixelMap = new Map([
		['blob:fig-en', buildRgbaPixels([
			{ r: 22, g: 112, b: 204, count: 140 },
			{ r: 210, g: 82, b: 56, count: 120 },
		])],
	]);
	const env = createDomEnv({ locale: 'en-US', pixelMap });
	globalThis.Zotero = { locale: 'en-US', getMainWindows: () => [env.win], getMainWindow: () => env.win };

	const prefs = createMemoryPrefs({
		'modules.images.enable': true,
		'modules.colorStudio.enable': true,
		'workspace.research.figures': true,
		[FIGURE_PALETTE_LINK_PREF]: false,
	});
	const kernel = new PluginKernel({ prefAdapter: prefs.adapter });
	const paletteStore = new ColorPaletteStore('stage4-toggle');
	const imagesMod = new ImagesDomainModule(kernel);
	const colorMod = new ColorStudioDomainModule(kernel, {}, paletteStore);
	const bridge = new FigurePaletteBridge(kernel);
	kernel.registerDomain(imagesMod);
	kernel.registerDomain(colorMod);
	kernel.registerBridge(bridge);

	t.after(() => {
		closePaletteLibraryModal(env.win);
		kernel.shutdown();
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	});

	await kernel.start();
	assert.equal(bridge.isAvailable(), false, 'images.gallery.paletteLink=false must disable linkage');
	const blockedRes = await bridge.extractPaletteFromImage(env.win, {
		source: { sourceKey: 'gallery:blocked' },
		imageUrl: 'blob:fig-en',
	});
	assert.equal(blockedRes.ok, false);
	assert.equal(blockedRes.errorCode, 'disabled');

	const host = env.doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	env.doc.body.appendChild(host);
	const fig = makeVisualFigure({ id: 'bm-en', figure: 'Fig. 1', title: 'English Study' });
	const handle = openFigureDetailModal({
		host,
		doc: env.doc,
		item: fig,
		categories: [],
		initialImageUrl: 'blob:fig-en',
		kernel,
		loadImage: async () => ({ url: 'blob:fig-en' }),
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();

	const extractBtn = host.querySelector('[data-action="extract-palette"]');
	assert.equal(extractBtn.textContent, 'Palette');
	assert.equal(extractBtn.hidden, true, 'Button stays hidden when images.gallery.paletteLink is false');

	// Turn images.gallery.paletteLink ON and notify bus
	prefs.adapter.set(`extensions.zotero.bridgeflow.${FIGURE_PALETTE_LINK_PREF}`, true);
	kernel.bus.emit('prefs:changed', { key: FIGURE_PALETTE_LINK_PREF, value: true });
	assert.equal(bridge.isAvailable(), true);
	assert.equal(extractBtn.hidden, false);

	// Extract palette so inline bar opens (English labels)
	extractBtn.click();
	await flushMicrotasks();
	const bar = host.querySelector('[data-palette-bar="true"]');
	assert.equal(bar.hidden, false);
	assert.equal(bar.querySelector('[data-action="open-color-studio"]').textContent, 'Open in Studio');
	assert.equal(bar.querySelector('[data-action="save-figure-palette"]').textContent, 'Save palette');

	// Hot-disable Color Studio module while lightbox & palette bar are open
	kernel.prefs.set('modules.colorStudio.enable', false);
	await flushMicrotasks();
	assert.equal(colorMod.isActive(), false);
	assert.equal(kernel.isBridgeActive('figure-palette-bridge'), false);
	assert.equal(extractBtn.hidden, true, 'Disabling Color Studio must hide button immediately');
	assert.equal(bar.hidden, true, 'Disabling Color Studio must clear & hide palette bar');

	// Re-enable Color Studio module while lightbox is still open
	kernel.prefs.set('modules.colorStudio.enable', true);
	await flushMicrotasks();
	assert.equal(colorMod.isActive(), true);
	assert.equal(kernel.isBridgeActive('figure-palette-bridge'), true);
	assert.equal(extractBtn.hidden, false, 'Re-enabling Color Studio must restore button');

	// Lightbox handle setPaletteLinkEnabled(false / true) works cleanly
	handle.setPaletteLinkEnabled(false);
	assert.equal(extractBtn.hidden, true);
	handle.setPaletteLinkEnabled(true);
	assert.equal(extractBtn.hidden, false);

	handle.close();
});

test('Stage 4 error handling & close/abort safety: no-image, corrupt canvas, save-failed, and close during extraction', async (t) => {
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	const memIO = createMemoryIOUtils({ failWrites: true });
	globalThis.IOUtils = memIO.io;

	const pixelMap = new Map([
		['blob:tainted', { data: new Uint8ClampedArray(16), width: 2, height: 2, throwOnDraw: true }],
		['blob:ok', buildRgbaPixels([
			{ r: 44, g: 130, b: 201, count: 150 },
			{ r: 230, g: 126, b: 34, count: 120 },
		])],
	]);
	const env = createDomEnv({ locale: 'zh-CN', pixelMap });
	globalThis.Zotero = { locale: 'zh-CN', getMainWindows: () => [env.win], getMainWindow: () => env.win };

	const prefs = createMemoryPrefs({
		'modules.images.enable': true,
		'modules.colorStudio.enable': true,
		'workspace.research.figures': true,
		[FIGURE_PALETTE_LINK_PREF]: true,
	});
	const kernel = new PluginKernel({ prefAdapter: prefs.adapter });
	const paletteStore = new ColorPaletteStore('stage4-errors');
	const imagesMod = new ImagesDomainModule(kernel);
	const colorMod = new ColorStudioDomainModule(kernel, {}, paletteStore);
	const bridge = new FigurePaletteBridge(kernel);
	kernel.registerDomain(imagesMod);
	kernel.registerDomain(colorMod);
	kernel.registerBridge(bridge);

	t.after(() => {
		closePaletteLibraryModal(env.win);
		kernel.shutdown();
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	});

	await kernel.start();

	// 1. No image -> structured no-image error
	const host = env.doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	env.doc.body.appendChild(host);
	const handleNoImg = openFigureDetailModal({
		host,
		doc: env.doc,
		item: makeVisualFigure({ id: 'bm-noimg' }),
		categories: [],
		kernel,
		loadImage: async () => null,
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();
	host.querySelector('[data-action="extract-palette"]').click();
	await flushMicrotasks();
	assert.equal(host.querySelector('[data-palette-bar="true"]').hidden, true);
	assert.match(host.querySelector('.zbf-fl-side-status').textContent, /暂无可用图像/);
	handleNoImg.close();

	// 2. Tainted/corrupt canvas -> structured extract-failed error
	const handleTainted = openFigureDetailModal({
		host,
		doc: env.doc,
		item: makeVisualFigure({ id: 'bm-tainted' }),
		categories: [],
		initialImageUrl: 'blob:tainted',
		kernel,
		loadImage: async () => ({ url: 'blob:tainted' }),
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();
	host.querySelector('[data-action="extract-palette"]').click();
	await flushMicrotasks();
	assert.equal(host.querySelector('[data-palette-bar="true"]').hidden, true);
	assert.match(host.querySelector('.zbf-fl-side-status').textContent, /无法读取|提取/);
	handleTainted.close();

	// 3. Save failure (disk full) -> clear status error without crashing or dropping extracted swatches
	const handleSaveErr = openFigureDetailModal({
		host,
		doc: env.doc,
		item: makeVisualFigure({ id: 'bm-saveerr' }),
		categories: [],
		initialImageUrl: 'blob:ok',
		kernel,
		loadImage: async () => ({ url: 'blob:ok' }),
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();
	host.querySelector('[data-action="extract-palette"]').click();
	await flushMicrotasks();
	const bar = host.querySelector('[data-palette-bar="true"]');
	assert.equal(bar.hidden, false);
	bar.querySelector('[data-action="save-figure-palette"]').click();
	await flushMicrotasks();
	assert.equal(bar.querySelector('[data-action="save-figure-palette"]').getAttribute('data-saved'), 'false');
	assert.match(host.querySelector('.zbf-fl-side-status').textContent, /保存配色失败/);
	assert.equal(bar.hidden, false, 'Swatches remain visible for copying even when disk save fails');
	handleSaveErr.close();

	// 4. Close lightbox while extraction is in-flight -> AbortSignal fires and late resolution is safely ignored
	let aborted = false;
	let resolveSlow = null;
	const slowPort = {
		isAvailable: () => true,
		subscribeAvailability: () => () => {},
		async extractPaletteFromImage(_win, _input, signal) {
			signal?.addEventListener?.('abort', () => { aborted = true; });
			return await new Promise((resolve) => { resolveSlow = resolve; });
		},
		async openInColorStudio() { return { ok: true, opened: true }; },
	};
	const handleSlow = openFigureDetailModal({
		host,
		doc: env.doc,
		item: makeVisualFigure({ id: 'bm-slow' }),
		categories: [],
		initialImageUrl: 'blob:ok',
		palettePort: slowPort,
		loadImage: async () => ({ url: 'blob:ok' }),
		onJump: async () => true,
		onSaveEdit: async () => true,
		onRemove: async () => true,
	});
	await flushMicrotasks();
	host.querySelector('[data-action="extract-palette"]').click();
	await flushMicrotasks(5);
	handleSlow.close();
	assert.equal(aborted, true, 'Closing lightbox must abort in-flight palette extraction');
	resolveSlow?.({ ok: true, swatches: [{ hex: '#112233', rgb: 'rgb(17, 34, 51)', hsl: 'hsl(210, 50%, 13%)', r: 17, g: 34, b: 51, ratio: 1, luminance: 0.02, pixelCount: 100 }] });
	await flushMicrotasks();
	assert.equal(host.querySelector('[data-palette-bar="true"]'), null, 'Closed lightbox must stay removed after late resolution');
});

test('Real BridgeFlowApp startup: wires FigurePaletteBridge, figure-gallery-page kernel/hot-toggle, and Figure Library backup entry', async (t) => {
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	const prevURL = globalThis.URL;
	const memIO = createMemoryIOUtils();
	globalThis.IOUtils = memIO.io;

	const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
	const pngDataUrl = `data:image/png;base64,${pngB64}`;
	const samplePixels = buildRgbaPixels([
		{ r: 24, g: 92, b: 178, count: 160 },
		{ r: 218, g: 112, b: 42, count: 120 },
		{ r: 38, g: 156, b: 110, count: 90 },
	]);
	const pixelMap = new Map([[pngDataUrl, samplePixels]]);
	let blobSeq = 0;
	const mockURL = {
		createObjectURL() {
			const url = `blob:real-startup-${++blobSeq}`;
			pixelMap.set(url, samplePixels);
			return url;
		},
		revokeObjectURL() {},
	};

	const env = createDomEnv({ locale: 'zh-CN', pixelMap });
	env.win.Blob = globalThis.Blob;
	env.win.URL = mockURL;
	env.win.Zotero = null;
	const itemsByKey = new Map([
		['1:PAPER_REAL', { id: 501, libraryID: 1, key: 'PAPER_REAL', deleted: false, getField: () => 'Real Startup Paper' }],
		['1:ATT_REAL', { id: 601, parentItemID: 501, libraryID: 1, key: 'ATT_REAL', deleted: false }],
	]);
	const zoteroHost = {
		locale: 'zh-CN',
		Libraries: { userLibraryID: 1 },
		Items: {
			getByLibraryAndKey: (lib, key) => itemsByKey.get(`${lib}:${key}`),
			get: (id) => [...itemsByKey.values()].find((it) => it.id === id) ?? null,
		},
		getMainWindows: () => [env.win],
		getMainWindow: () => env.win,
	};
	// Intentionally omit Zotero.zoterobridgeflow so figure-gallery-page must pass kernel explicitly
	globalThis.Zotero = zoteroHost;
	env.win.Zotero = zoteroHost;

	const prefs = createMemoryPrefs({
		'modules.workspace.enable': false,
		'modules.inspector.enable': false,
		'modules.wordCite.enable': false,
		'modules.visualNotes.enable': false,
		'modules.dailyFolder.enable': false,
		'modules.pdfReader.enable': false,
		'modules.images.enable': true,
		'modules.colorStudio.enable': true,
		'workspace.research.figures': true,
		[FIGURE_PALETTE_LINK_PREF]: true,
		'images.gallery.assetBackup': true,
		'inspector.lookup.cacheDirectory': '/real-startup-cache',
	});
	const app = new BridgeFlowApp({ prefAdapter: prefs.adapter });

	t.after(async () => {
		closeAllFigureLibraryPages();
		closeAllFigureAssetBackupModals();
		closePaletteLibraryModal(env.win);
		await app.shutdown();
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
		globalThis.URL = prevURL;
	});

	await app.start();
	assert.equal(app.kernel.isBridgeActive('figure-palette-bridge'), true, 'BridgeFlowApp must register and start FigurePaletteBridge');
	assert.equal(app.kernel.ports.get('figure-palette')?.isAvailable(), true);
	assert.equal(typeof app.kernel.ports.get('images')?.openAssetBackup, 'function');

	// Seed a real bookmarked figure in app.images.figureBookmarks
	const savedBm = await app.images.figureBookmarks.toggle('att:1:ATT_REAL|p:3|fig:fig. 4a', {
		item: '1:PAPER_REAL',
		title: 'Real Startup Paper',
		attachment: '1:ATT_REAL',
		annotation: '',
		page: 3,
		pageLabel: '3',
		figure: 'Fig. 4a',
		kind: 'figure',
		caption: 'Catalytic performance',
	}, { thumbnailDataUrl: pngDataUrl, width: 800, height: 600 });
	assert.equal(savedBm.ok, true);

	// Open real Figure Library page through ImagesDomainModule -> figure-gallery-page.ts
	assert.equal(app.images.openFigureLibrary(env.win), true);
	await flushMicrotasks(40);
	const page = env.doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.ok(page, 'Figure Library page must mount');

	// Verify Gecko [hidden] CSS guard is present for buttons and palette bar
	const styleEl = env.doc.getElementById(FIGURE_GALLERY_STYLE_ID);
	assert.ok(styleEl && /\.zbf-fl-btn\[hidden\],\.zbf-fl-palette-bar\[hidden\]\{display:none!important\}/.test(styleEl.textContent));

	// Verify Figure Library topbar backup entry works even with Workspace disabled, and hot-toggles cleanly
	const backupBtn = page.querySelector('[data-action="open-asset-backup"]');
	assert.ok(backupBtn && backupBtn.hidden === false, 'Figure Library backup button must be visible when assetBackup is enabled');
	assert.equal(app.kernel.commands.query('备份', env.win).some((c) => c.id === 'cmd:images-asset-backup'), true);
	backupBtn.click();
	assert.ok(env.doc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID), 'Clicking Figure Library backup button must open backup modal');

	prefs.adapter.set('extensions.zotero.bridgeflow.images.gallery.assetBackup', false);
	assert.equal(backupBtn.hidden, true, 'Disabling images.gallery.assetBackup must hide gallery backup button live');
	assert.equal(env.doc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID), null, 'Disabling assetBackup must close open backup modal');
	assert.equal(app.kernel.commands.query('备份', env.win).some((c) => c.id === 'cmd:images-asset-backup'), false);

	prefs.adapter.set('extensions.zotero.bridgeflow.images.gallery.assetBackup', true);
	assert.equal(backupBtn.hidden, false, 'Re-enabling images.gallery.assetBackup must restore gallery backup button live');

	// Click card in Figure Library page -> opens detail lightbox with kernel & paletteLinkEnabled wired
	const card = page.querySelector('.zbf-fl-card');
	assert.ok(card, 'Figure card must render');
	card.click();
	await flushMicrotasks(40);

	const extractBtn = page.querySelector('[data-action="extract-palette"]');
	assert.ok(extractBtn && extractBtn.hidden === false, 'Extract palette button must appear in real gallery lightbox');

	extractBtn.click();
	await flushMicrotasks(40);
	const bar = page.querySelector('[data-palette-bar="true"]');
	assert.ok(bar && bar.hidden === false, 'Palette bar must appear after extraction through FigurePaletteBridge');
	assert.ok(bar.querySelectorAll('.zbf-fl-palette-swatch').length >= 2);

	// Open Color Studio workbench from real gallery lightbox
	bar.querySelector('[data-action="open-color-studio"]').click();
	await flushMicrotasks(40);
	const studioPage = env.doc.getElementById(PALETTE_LIBRARY_PAGE_ID);
	assert.ok(studioPage, 'Color Studio workbench must open from real gallery lightbox');
	assert.equal(studioPage.querySelector('.zbf-a1-stage-h1').textContent, 'Fig. 4a · P.3');
	assert.equal(studioPage.querySelector('.zbf-a1-stage-paper').textContent, 'Real Startup Paper');

	// Hot-toggle images.gallery.paletteLink OFF -> hides button and clears palette bar live
	prefs.adapter.set(`extensions.zotero.bridgeflow.${FIGURE_PALETTE_LINK_PREF}`, false);
	assert.equal(extractBtn.hidden, true, 'Hot-disabling images.gallery.paletteLink must hide button live');
	assert.equal(bar.hidden, true, 'Hot-disabling images.gallery.paletteLink must clear palette bar live');

	// Hot-toggle images.gallery.paletteLink back ON -> restores button live
	prefs.adapter.set(`extensions.zotero.bridgeflow.${FIGURE_PALETTE_LINK_PREF}`, true);
	assert.equal(extractBtn.hidden, false, 'Hot-enabling images.gallery.paletteLink must restore button live');

	// Hot-toggle modules.colorStudio.enable OFF -> stops bridge & hides button; ON -> restarts bridge & restores button
	prefs.adapter.set('extensions.zotero.bridgeflow.modules.colorStudio.enable', false);
	await flushMicrotasks(25);
	assert.equal(app.kernel.isBridgeActive('figure-palette-bridge'), false);
	assert.equal(extractBtn.hidden, true);

	prefs.adapter.set('extensions.zotero.bridgeflow.modules.colorStudio.enable', true);
	await flushMicrotasks(25);
	assert.equal(app.kernel.isBridgeActive('figure-palette-bridge'), true);
	assert.equal(extractBtn.hidden, false);

	// Starting Figure Library with images.gallery.paletteLink=false starts hidden and hot-enables cleanly
	closeAllFigureLibraryPages();
	prefs.adapter.set(`extensions.zotero.bridgeflow.${FIGURE_PALETTE_LINK_PREF}`, false);
	assert.equal(app.images.openFigureLibrary(env.win), true);
	await flushMicrotasks(40);
	const page2 = env.doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	page2.querySelector('.zbf-fl-card').click();
	await flushMicrotasks(40);
	const extractBtn2 = page2.querySelector('[data-action="extract-palette"]');
	assert.equal(extractBtn2.hidden, true, 'Button must start hidden when images.gallery.paletteLink is false');
	prefs.adapter.set(`extensions.zotero.bridgeflow.${FIGURE_PALETTE_LINK_PREF}`, true);
	assert.equal(extractBtn2.hidden, false, 'Hot-enabling paletteLink from initially-false state must show button live');
});
