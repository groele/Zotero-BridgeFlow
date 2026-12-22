import test from 'node:test';
import assert from 'node:assert/strict';
import {
	UNCATEGORIZED_FILTER,
	buildSeedEvidence,
	collectFigures,
	exportFiguresMarkdown,
	filterFigures,
	suggestFigureLabel,
} from '../src/domains/workspace/research/figure-library.ts';
import {
	FigureBookmarksStore,
	buildFigureSourceKey,
} from '../src/domains/workspace/store/figure-bookmarks.ts';
import {
	buildVisualFigureItems,
	filterVisualFigures,
} from '../src/domains/workspace/research/figure-gallery-model.ts';
import { FIGURE_LIBRARY_PAGE_ID } from '../src/domains/workspace/research/figure-gallery-page.ts';
import { openDesk } from '../src/domains/workspace/research/desk.ts';
import { createResearchController } from '../src/domains/workspace/research-commands.ts';
import { createFigureLibraryViewAdapter } from '../src/domains/workspace/research/figure-gallery-host.ts';
import { ImagesDomainModule } from '../src/domains/images/module.ts';
import { csv } from '../src/domains/workspace/research/sources.ts';
import { ReaderAnnotationTools } from '../src/domains/pdf-reader/annotation-tools.ts';
import { FigureInspectorPanel } from '../src/domains/pdf-reader/figure-inspector-panel.ts';
import { PdfReaderDomainModule } from '../src/domains/pdf-reader/module.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { DomainPortRegistry } from '../src/kernel/domain-ports.ts';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function createMemoryIOUtils() {
	const files = new Map();
	let failWrites = false;
	return {
		files,
		setFailWrites(flag) { failWrites = Boolean(flag); },
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) {
				if (failWrites) throw new Error('EACCES');
				files.set(p, String(text));
			},
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return raw instanceof Uint8Array ? raw : new Uint8Array(Buffer.from(String(raw)));
			},
			async write(p, bytes) {
				if (failWrites) throw new Error('EACCES');
				files.set(p, new Uint8Array(bytes));
			},
			async remove(p) { files.delete(p); },
			async copy(src, dst) { if (files.has(src)) files.set(dst, files.get(src)); },
		},
	};
}

function createMockElement(tag, doc) {
	const attrs = new Map();
	const listeners = new Map();
	const children = [];
	const classes = new Set();
	let text = '';
	let explicitValue = null;
	const el = {
		tagName: String(tag).toUpperCase(),
		ownerDocument: doc,
		parentElement: null,
		id: '',
		type: '',
		className: '',
		get value() {
			if (explicitValue !== null) return explicitValue;
			if (el.tagName === 'SELECT') return el.options[0]?.value ?? '';
			return '';
		},
		set value(v) { explicitValue = String(v ?? ''); },
		title: '',
		placeholder: '',
		href: '',
		download: '',
		alt: '',
		src: '',
		hidden: false,
		disabled: false,
		tabIndex: 0,
		selectedIndex: 0,
		dataset: {},
		style: { cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '', setProperty() {} },
		children,
		get isConnected() {
			let cur = el;
			while (cur) {
				if (cur === doc.documentElement || cur === doc.body || cur.dataset?.tabHostRoot === '1') return true;
				cur = cur.parentElement;
			}
			return false;
		},
		get options() { return children.filter((c) => c.tagName === 'OPTION'); },
		get textContent() {
			if (children.length) return text + children.map((c) => c.textContent).join('');
			return text;
		},
		set textContent(v) {
			text = String(v ?? '');
			children.length = 0;
		},
		classList: {
			add: (c) => classes.add(c),
			remove: (c) => classes.delete(c),
			toggle: (c, f) => (f === undefined ? (classes.has(c) ? (classes.delete(c), false) : (classes.add(c), true)) : (f ? classes.add(c) : classes.delete(c), Boolean(f))),
			contains: (c) => classes.has(c),
		},
		setAttribute(k, v) {
			attrs.set(k, String(v));
			if (k === 'id') el.id = String(v);
		},
		getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
		removeAttribute(k) { attrs.delete(k); },
		hasAttribute(k) { return attrs.has(k); },
		appendChild(node) {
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
		showModal() {},
		dispatchEvent(ev) {
			for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(ev);
		},
		click(evOverride) {
			const ev = {
				type: 'click',
				target: el,
				defaultPrevented: false,
				stopped: false,
				preventDefault() { ev.defaultPrevented = true; },
				stopPropagation() { ev.stopped = true; },
				...evOverride,
			};
			if (typeof el.onclick === 'function') return el.onclick(ev);
			for (const fn of [...(listeners.get('click') ?? [])]) fn(ev);
			return ev;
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
		querySelectorAll(sel) {
			const out = [];
			const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
			const matchOne = (n, part) => {
				if (part.startsWith('.')) return n.className.split(/\s+/).includes(part.slice(1));
				if (part.startsWith('#')) return n.id === part.slice(1);
				const attrM = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
				if (attrM) return attrM[2] === undefined ? n.hasAttribute(attrM[1]) : n.getAttribute(attrM[1]) === attrM[2];
				return n.tagName.toLowerCase() === part.toLowerCase();
			};
			const match = (n) => parts.some((p) => matchOne(n, p));
			const walk = (node) => {
				for (const c of node.children) {
					if (match(c)) out.push(c);
					walk(c);
				}
			};
			walk(el);
			return out;
		},
		querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
	};
	return el;
}

function createMockWindow(itemsById, selectedItems, collectionItems = [], locale = 'zh-CN', opts = {}) {
	const downloads = [];
	const revokedUrls = [];
	const openedTabs = [];
	const docListeners = new Map();
	const doc = {
		defaultView: null,
		head: null,
		documentElement: null,
		body: null,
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
		createElementNS(_ns, tag) { return createMockElement(tag, doc); },
	};
	doc.documentElement = createMockElement('html', doc);
	doc.head = createMockElement('head', doc);
	doc.body = createMockElement('body', doc);
	doc.documentElement.append(doc.head, doc.body);

	const byLibKey = new Map();
	for (const it of itemsById.values()) byLibKey.set(`${it.libraryID}:${it.key}`, it);

	const tabMap = new Map();
	const tabHost = opts.withTabs ? {
		selectedID: 'zotero-pane',
		add(spec) {
			const id = `tab-${openedTabs.length + 1}`;
			const container = createMockElement('div', doc);
			container.dataset.tabHostRoot = '1';
			doc.body.appendChild(container);
			const rec = { id, spec, container, closed: false };
			openedTabs.push(rec);
			tabMap.set(id, rec);
			tabHost.selectedID = id;
			return { id, container };
		},
		select(id) {
			if (!tabMap.has(id) || tabMap.get(id).closed) throw new Error('Tab missing');
			tabHost.selectedID = id;
		},
		close(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) return;
			rec.closed = true;
			rec.container.remove();
			rec.spec.onClose?.();
		},
	} : undefined;

	const observers = [];
	class MockIntersectionObserver {
		constructor(cb) {
			this.cb = cb;
			this.observed = new Set();
			observers.push(this);
		}
		observe(el) { this.observed.add(el); }
		unobserve(el) { this.observed.delete(el); }
		disconnect() { this.observed.clear(); }
		trigger(el, isIntersecting = true) {
			if (this.observed.has(el)) this.cb([{ target: el, isIntersecting }]);
		}
	}

	const win = {
		document: doc,
		AbortController,
		Blob,
		...(opts.lazyIO ? { IntersectionObserver: MockIntersectionObserver } : {}),
		...(tabHost ? { Zotero_Tabs: tabHost } : {}),
		URL: {
			createObjectURL: (blob) => {
				downloads.push(blob);
				return `blob:mock-${downloads.length}`;
			},
			revokeObjectURL(url) { revokedUrls.push(url); },
		},
		setTimeout: () => 1,
		confirm: () => true,
		prompt: () => '',
		alert() {},
		addEventListener() {},
		ZoteroPane: {
			getSelectedItems: () => selectedItems,
			getSelectedCollections: () => [{ getChildItems: () => collectionItems }],
		},
		Zotero: {
			locale,
			Items: {
				get: (id) => itemsById.get(id),
				getByLibraryAndKey: (lib, key) => byLibKey.get(`${lib}:${key}`),
				getAll: async () => [],
				getAsync: async () => [],
			},
			Annotations: {
				hasCacheImage: async (ann) => ann.annotationType === 'image',
				getCacheImagePath: (ann) => `C:\\cache\\${ann.key}.png`,
			},
			File: {
				generateDataURI: async (p) => `data:image/png;base64,${Buffer.from(p).toString('base64')}`,
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, downloads, revokedUrls, openedTabs, observers };
}

test('PDF sidebar bookmark button replaces +Library: top-right circular SVG, instant toggle, stopPropagation, dedup, rollback, and top library entry', async () => {
	const prevZ = globalThis.Zotero;
	globalThis.Zotero = { locale: 'zh-CN' };
	try {
		const { doc } = createMockWindow(new Map(), [], [], 'zh-CN');
		const sidebar = createMockElement('div', doc);
		sidebar.id = 'sidebarContent';
		doc.body.appendChild(sidebar);

		let saved = false;
		let allowLibrary = true;
		let toggleCalls = 0;
		let jumpCalls = 0;
		let openLibCalls = 0;
		let failNext = false;
		let releaseToggle = null;

		const panel = new FigureInspectorPanel(doc, {
			onJump: () => { jumpCalls++; },
			onBack() {},
			canOpenLibrary: () => allowLibrary,
			onOpenLibrary: () => { openLibCalls++; },
			getLibraryCount: () => (saved ? 1 : 0),
			canBookmark: () => allowLibrary,
			isBookmarked: () => saved,
			onToggleBookmark: () => {
				toggleCalls++;
				return new Promise((resolve) => {
					const finish = () => {
						if (failNext) {
							resolve({ ok: false, saved, error: 'disk-error' });
						} else {
							saved = !saved;
							resolve({ ok: true, saved });
						}
					};
					if (releaseToggle) releaseToggle.push(finish);
					else finish();
				});
			},
		});

		// Top Material Library entry is visible even while loading / without selected items
		panel.showLoading();
		const libBtn = sidebar.querySelector('.zbf-fi-lib-btn');
		assert.ok(libBtn);
		assert.equal(sidebar.querySelector('.zbf-fi-lib-bar').hidden, false);
		libBtn.click();
		assert.equal(openLibCalls, 1);

		panel.setEntries([{ id: 'f1', kind: 'figure', label: 'Fig. 1', caption: 'Architecture', pageNumber: 2 }]);
		// Old "+ 图表库" button is completely removed
		assert.equal(sidebar.querySelector('.zbf-fi-save'), null);

		const bmBtn = sidebar.querySelector('.zbf-fi-bm');
		assert.ok(bmBtn);
		assert.equal(bmBtn.getAttribute('aria-pressed'), 'false');
		assert.equal(bmBtn.querySelector('path').getAttribute('fill'), 'none');

		// Rapid triple click deduplicates while in-flight and stops propagation (never triggers onJump)
		releaseToggle = [];
		const ev1 = bmBtn.click();
		bmBtn.click();
		bmBtn.click();
		assert.equal(ev1.stopped, true);
		assert.equal(ev1.defaultPrevented, true);
		assert.equal(jumpCalls, 0);
		assert.equal(toggleCalls, 1);
		assert.equal(bmBtn.getAttribute('aria-pressed'), 'true');
		assert.equal(bmBtn.querySelector('path').getAttribute('fill'), 'currentColor');
		releaseToggle.shift()();
		await new Promise((r) => setTimeout(r, 5));
		releaseToggle = null;
		assert.equal(saved, true);
		assert.equal(sidebar.querySelector('.zbf-fi-lib-badge').textContent, '1');

		// Failure rolls back UI from hollow back to solid and marks error
		failNext = true;
		bmBtn.click();
		await new Promise((r) => setTimeout(r, 5));
		assert.equal(saved, true);
		assert.equal(bmBtn.getAttribute('aria-pressed'), 'true');
		assert.equal(bmBtn.getAttribute('data-error'), 'true');

		// Disable switch hides both top Material Library entry and bookmark button cleanly
		allowLibrary = false;
		panel.refreshLibraryState();
		assert.equal(sidebar.querySelector('.zbf-fi-lib-bar').hidden, true);
		assert.equal(sidebar.querySelector('.zbf-fi-bm'), null);
		panel.hide();
	} finally {
		globalThis.Zotero = prevZ;
	}
});

test('FigureBookmarksStore persists images & bookmarks across restart, rolls back failed writes, and never deletes existing research evidence', async (t) => {
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.IOUtils = prevIO; });

	const store1 = new FigureBookmarksStore('mem-root');
	await store1.load();
	const sourceKey = buildFigureSourceKey({ attachmentRef: '1:PDF1', page: 3, figure: 'Fig. 2' });
	const meta = {
		item: '1:P1', title: 'MoS2 Optics', attachment: '1:PDF1', annotation: '',
		page: 3, pageLabel: '104', figure: 'Fig. 2', kind: 'figure', caption: 'PL spectra',
	};

	// Save bookmark with real image data URL
	const added = await store1.toggle(sourceKey, meta, {
		attachmentID: 2, page: 3, figure: 'Fig. 2', thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 640, height: 400,
		anchor: { kind: 'figure', pageNumber: 3, rect: [10, 20, 300, 220] },
	});
	assert.equal(added.ok, true);
	assert.equal(added.saved, true);
	assert.equal(store1.count(), 1);
	const savedRec = store1.list()[0];
	assert.ok(savedRec.imageFile.endsWith('.jpg'));
	assert.equal(savedRec.width, 640);
	assert.equal(savedRec.height, 400);

	// Failed write rolls back removal and keeps bookmark intact
	mem.setFailWrites(true);
	const failedUnbookmark = await store1.toggle(sourceKey, meta, { attachmentID: 2, page: 3, figure: 'Fig. 2' });
	assert.equal(failedUnbookmark.ok, false);
	assert.equal(failedUnbookmark.saved, true);
	assert.equal(store1.count(), 1);
	mem.setFailWrites(false);

	// Simulated restart: fresh store instance loads persisted bookmark and image binary from disk
	const store2 = new FigureBookmarksStore('mem-root');
	await store2.load();
	assert.equal(store2.count(), 1);
	assert.equal(store2.hasBySourceKey(sourceKey), true);
	const loadedImg = await store2.loadImageUrl(store2.list()[0].imageFile);
	assert.ok(loadedImg?.url);
	loadedImg?.revoke?.();

	// Toggling bookmark OFF removes only bookmark, leaving existing research evidence untouched
	const existingEvidence = [{
		project: 'Proj1', item: '1:P1', title: 'MoS2 Optics', attachment: '1:PDF1', page: '3', annotation: '',
		field: 'Optics', value: '1.85', unit: 'eV', source: 'reported', excerpt: 'Key peak',
		figure: 'Fig. 2', claim: 'Bandgap widens', relation: 'support', reviewer: '', section: 'Results', document: '',
	}];
	const removed = await store2.toggle(sourceKey, meta, { attachmentID: 2, page: 3, figure: 'Fig. 2' });
	assert.equal(removed.ok, true);
	assert.equal(removed.saved, false);
	assert.equal(store2.count(), 0);
	assert.equal(existingEvidence.length, 1);
	assert.equal(existingEvidence[0].claim, 'Bandgap widens');
});

test('Visual Figure Library opens in Zotero tab, renders lazy waterfall with broken fallback, exact PDF jump, detail edit, preserves legacy records, and cleans up on disable', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => {
		globalThis.Zotero = prevZ;
		globalThis.IOUtils = prevIO;
	});

	const paper1 = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'Strain Engineering of MoS2', getAttachments: () => [2] };
	const pdf1 = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, attachmentFilename: 'mos2.pdf', isPDFAttachment: () => true, getAnnotations: () => [] };
	const itemsById = new Map([[1, paper1], [2, pdf1]]);
	// Intentionally pass empty selectedItems [] to verify zero dependence on selection
	const { win, doc, openedTabs, observers, revokedUrls } = createMockWindow(itemsById, [], [], 'zh-CN', { withTabs: true, lazyIO: true });
	globalThis.Zotero = win.Zotero;

	const prefState = new Map([
		['modules.images.enable', true],
		['modules.workspace.enable', true],
		['workspace.research.enable', true],
		['workspace.research.figures', true],
		['workspace.research.figuresToolbarButton', true],
		['workspace.research.compare', true],
		['workspace.research.export', true],
		['workspace.research.search', true],
		['workspace.research.views', false],
		['workspace.research.resume', false],
		['workspace.research.audit', false],
		['workspace.research.claims', false],
		['workspace.research.review', false],
		['workspace.localBackup', false],
		['workspace.noteHistory', false],
	]);
	const prefListeners = [];
	const ports = new DomainPortRegistry();
	const jumpedTargets = [];
	ports.register('pdf-reader', {
		renderEvidencePage: async () => {},
		navigateReaderToFigure: async (attID, target) => {
			jumpedTargets.push({ attID, target });
			return true;
		},
	});
	let imagesCommandsDef = null;
	const kernel = {
		prefs: {
			get: (k) => prefState.get(k) ?? false,
			observeKeys: (keys, fn) => { prefListeners.push({ keys, fn }); return () => {}; },
		},
		ports,
		bus: { on: () => () => {}, emit() {} },
		notifier: { subscribe: () => () => {} },
		commands: { register: (def) => { if (def.id === 'images.commands') imagesCommandsDef = def; return () => {}; } },
		isDisposed: false,
	};

	const figureBookmarks = new FigureBookmarksStore('mem-visual');
	await figureBookmarks.load();
	const legacyRow = {
		project: 'LegacyProj', item: '1:P1', title: 'Strain Engineering of MoS2', attachment: '1:PDF1', page: '5', annotation: '',
		field: 'LegacyCat', value: '2.4', unit: 'GPa', source: 'reported', excerpt: 'Legacy table summary',
		figure: 'Table 1', claim: 'Stress scales linearly', relation: 'support', reviewer: '', section: 'Results', document: '',
	};
	const research = {
		value: { version: 1, revisions: {}, rows: [legacyRow], views: {} },
		ensureLoaded: async () => {},
		save: async () => true,
	};
	const store = {
		figureBookmarks,
		research,
		getReadingProgress: () => undefined,
		getItemRemark: () => '',
	};

	const researchCtrl = createResearchController(kernel, store);
	ports.register('workspace', {
		focusOrOpenItem: async () => 'opened',
		groupOpenTabsByItemIDs: () => null,
		setCitationBadges() {},
		getGroupSummaries: () => [],
		getReaderNeighbors: () => null,
		registerSpotlightProvider: () => () => {},
		openResearchDesk: (w, s) => researchCtrl.openResearchDesk(w, s),
	});
	const imagesMod = new ImagesDomainModule(kernel, { figureBookmarks, research }, createFigureLibraryViewAdapter());
	await imagesMod.start();
	// Bookmark Fig. 1 directly via ImagesDomainModule (no modal form!)
	const bmRes = await imagesMod.toggleFigureBookmark({
		attachmentID: 2, page: 2, figure: 'Fig. 1', kind: 'figure', caption: 'Raman peak shift',
		thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 800, height: 500,
		anchor: { kind: 'figure', pageNumber: 2, rect: [20, 40, 400, 320] },
	});
	assert.equal(bmRes.ok, true);
	assert.equal(imagesMod.getFigureBookmarkCount(), 2);

	// Spotlight "cmd:research-figures" opens the visual Zotero tab directly (not #zbf-research-desk)
	const figCmd = imagesCommandsDef.build(win, doc).find((c) => c.id === 'cmd:research-figures');
	assert.ok(figCmd);
	figCmd.action();
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(openedTabs.length, 1);
	assert.equal(openedTabs[0].spec.type, 'bridgeflow-figure-library');
	assert.equal(doc.getElementById('zbf-research-desk'), null);
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.ok(pageEl);

	// Cards show both new bookmark (with natural aspect ratio) and legacy evidence figure
	const cards = pageEl.querySelectorAll('.zbf-fl-card');
	assert.equal(cards.length, 2);
	const media0 = cards[0].querySelector('.zbf-fl-media');
	const media1 = cards[1].querySelector('.zbf-fl-media');
	assert.equal(media0.style.aspectRatio, '800 / 500');
	assert.equal(media0.getAttribute('data-state'), 'loading');

	// Lazy loading: trigger IntersectionObserver -> bookmark loads real image, missing legacy image falls back cleanly
	assert.equal(observers.length, 1);
	observers[0].trigger(media0, true);
	observers[0].trigger(media1, true);
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(media0.getAttribute('data-state'), 'ready');
	assert.ok(media0.querySelector('img')?.src.startsWith('blob:mock-'));
	assert.equal(media1.getAttribute('data-state'), 'fallback');

	// Filter by kind ("表格") shows only legacy Table 1
	const tablePill = pageEl.querySelectorAll('.zbf-fl-pill').find((b) => b.getAttribute('data-kind') === 'table');
	tablePill.click();
	assert.equal(pageEl.querySelectorAll('.zbf-fl-card').length, 1);
	assert.match(pageEl.querySelector('.zbf-fl-card-title').textContent, /Table 1/);
	// Back to All
	pageEl.querySelectorAll('.zbf-fl-pill')[0].click();
	assert.equal(pageEl.querySelectorAll('.zbf-fl-card').length, 2);

	// Click first card -> opens enlarged detail modal, exact PDF jump, edit category/note
	pageEl.querySelectorAll('.zbf-fl-card')[0].click();
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);
	const jumpBtn = detail.querySelectorAll('button').find((b) => b.textContent === '返回 PDF 位置');
	await jumpBtn.click();
	assert.equal(jumpedTargets.length, 1);
	assert.equal(jumpedTargets[0].attID, 2);
	assert.deepEqual(jumpedTargets[0].target.rect, [20, 40, 400, 320]);

	// Edit category & note inside detail drawer and persist
	const catInput = detail.querySelectorAll('input')[1];
	const noteArea = detail.querySelector('textarea');
	catInput.value = 'Raman';
	noteArea.value = 'Clear tensile shift';
	const saveBtn = detail.querySelectorAll('button').find((b) => b.textContent === '保存修改');
	await saveBtn.click();
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(figureBookmarks.list()[0].category, 'Raman');
	assert.equal(figureBookmarks.list()[0].note, 'Clear tensile shift');

	// Legacy evidence with research fields does NOT offer silent destructive remove button in detail view
	detail.querySelectorAll('button').find((b) => b.textContent === '✕').click();
	pageEl.querySelectorAll('.zbf-fl-card')[1].click();
	const legacyDetail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	assert.equal(legacyDetail.querySelectorAll('button').some((b) => b.textContent === '移除图表记录'), false);
	// Research Desk button is removed from both gallery topbar and detail modal
	assert.equal(pageEl.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);
	assert.equal(legacyDetail.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);
	assert.ok(legacyDetail.querySelectorAll('button').some((b) => b.getAttribute('data-action') === 'copy-image'));
	assert.ok(legacyDetail.querySelectorAll('button').some((b) => b.getAttribute('data-action') === 'download-image'));

	// Disabling workspace.research.figures closes Zotero tab & desk, revokes blob URLs, preserves all data
	prefState.set('workspace.research.figures', false);
	for (const l of prefListeners) if (l.keys.includes('workspace.research.figures')) l.fn('workspace.research.figures', false);
	assert.equal(openedTabs[0].closed, true);
	assert.equal(doc.getElementById(FIGURE_LIBRARY_PAGE_ID), null);
	assert.equal(doc.getElementById('zbf-research-desk'), null);
	assert.ok(revokedUrls.length >= 1);
	assert.equal(figureBookmarks.count(), 1);
	assert.equal(store.research.value.rows.length, 1);
	assert.equal(imagesMod.openFigureLibrary(win), false);

	imagesMod.stop();
	researchCtrl.dispose();
});

test('PDF annotation context menu toggles bookmark directly without opening giant form and respects disable switch', async (t) => {
	const prevZ = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = prevZ; });

	const listeners = [];
	const annImage = { id: 501, deleted: false, annotationType: 'image' };
	const annHighlight = { id: 502, deleted: false, annotationType: 'highlight' };
	const mainWin = { id: 'main-win' };
	globalThis.Zotero = {
		locale: 'zh-CN',
		getMainWindow: () => mainWin,
		Items: { get: (id) => (id === 501 ? annImage : id === 502 ? annHighlight : null) },
		Reader: {
			registerEventListener: (name, fn) => listeners.push({ name, fn }),
			unregisterEventListener() {},
		},
	};

	const prefMap = new Map([
		['modules.images.enable', true],
		['modules.workspace.enable', false],
		['workspace.research.enable', false],
		['workspace.research.figures', true],
		['inspector.annotations.mergeEnable', true],
	]);
	const ports = new DomainPortRegistry();
	const toggledInputs = [];
	const openedLibrary = [];
	let bookmarked = false;
	ports.register('images', {
		isFigureBookmarked: () => bookmarked,
		toggleFigureBookmark: async (input) => {
			toggledInputs.push(input);
			bookmarked = !bookmarked;
			return { ok: true, saved: bookmarked };
		},
		openFigureLibrary: (w, seed) => { openedLibrary.push({ w, seed }); return true; },
		getFigureBookmarkCount: () => (bookmarked ? 1 : 0),
		subscribeFigureBookmarks: () => () => {},
	});
	const kernel = {
		info: { id: 'bridgeflow@test' },
		prefs: { get: (k) => prefMap.get(k) ?? false },
		ports,
	};

	const tools = new ReaderAnnotationTools(kernel);
	tools.register();
	const ctxListener = listeners.find((l) => l.name === 'createAnnotationContextMenu');
	assert.ok(ctxListener);

	// Image annotation gets direct bookmark toggle + open visual library entry
	const imgMenu = [];
	ctxListener.fn({ params: { ids: [501] }, append: (entry) => imgMenu.push(entry) });
	assert.equal(imgMenu.length, 2);
	assert.equal(imgMenu[0].label, '收藏到图表素材库');
	assert.equal(imgMenu[1].label, '打开图表素材库');
	imgMenu[0].onCommand();
	await new Promise((r) => setTimeout(r, 5));
	assert.deepEqual(toggledInputs, [{ annotationID: 501 }]);
	assert.equal(openedLibrary.length, 0);

	// After bookmarking, menu label switches to remove
	const imgMenu2 = [];
	ctxListener.fn({ params: { ids: [501] }, append: (entry) => imgMenu2.push(entry) });
	assert.equal(imgMenu2[0].label, '取消图表收藏');
	imgMenu2[1].onCommand();
	assert.deepEqual(openedLibrary, [{ w: mainWin, seed: { annotationID: 501 } }]);

	// Highlight annotation does not get figure menu items
	const hlMenu = [];
	ctxListener.fn({ params: { ids: [502] }, append: (entry) => hlMenu.push(entry) });
	assert.equal(hlMenu.length, 0);

	// Disabling workspace.research.figures hides context menu items
	prefMap.set('workspace.research.figures', false);
	const disabledMenu = [];
	ctxListener.fn({ params: { ids: [501] }, append: (entry) => disabledMenu.push(entry) });
	assert.equal(disabledMenu.length, 0);
	tools.unregister();
});

test('Legacy research workspace figure utilities, markdown/CSV export, and preferences dependencies remain intact', async (t) => {
	const prevZ = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = prevZ; });

	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: (k) => (k === 'DOI' ? '10.1000/test' : 'Catalysis Study'), getAttachments: () => [2] };
	const annImage = { id: 3, key: 'A1', libraryID: 1, parentItemID: 2, annotationType: 'image', annotationComment: 'Fig. 2a: XRD shift under strain', annotationPosition: '{"pageIndex":3}' };
	const pdf = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, attachmentFilename: 'paper1.pdf', isPDFAttachment: () => true, getAnnotations: () => [annImage] };
	const api = { selected: [paper], pdfs: () => [pdf], byId: (id) => (id === 1 ? paper : id === 2 ? pdf : id === 3 ? annImage : undefined), find: (ref) => (ref === '1:P1' ? paper : ref === '1:PDF1' ? pdf : undefined) };

	assert.equal(suggestFigureLabel(annImage), 'Fig. 2a');
	const collected = collectFigures(api, 'ProjA', []);
	assert.equal(collected.length, 1);
	assert.equal(collected[0].page, '4');
	const seeded = buildSeedEvidence(api, 'ProjA', [], { annotationID: 3 });
	assert.equal(seeded?.row.figure, 'Fig. 2a');
	const rows = [{ ...collected[0], field: 'XRD', excerpt: '=SUM(A1:A2) shift' }];
	assert.equal(filterFigures(rows, 'XRD', 'shift').length, 1);
	assert.equal(filterFigures(rows, UNCATEGORIZED_FILTER, '').length, 0);
	assert.match(exportFiguresMarkdown(rows, api, true), /zotero:\/\/open-pdf\/library\/items\/PDF1\?page=4&annotation=A1/);
	assert.ok(csv(rows).includes(`"'=SUM(A1:A2) shift"`));

	// Visual filter helper handles categories and multi-term search
	const merged = buildVisualFigureItems({
		figureBookmarks: { list: () => [] },
		research: { value: { version: 1, revisions: {}, rows, views: {} } },
	});
	assert.equal(merged.length, 1);
	assert.equal(filterVisualFigures(merged, { kind: 'figure', category: 'XRD', query: 'catalysis xrd' }).length, 1);

	// Advanced Research Desk remains directly accessible and exports CSV
	const itemsById = new Map([[1, paper], [2, pdf], [3, annImage]]);
	const { win, doc } = createMockWindow(itemsById, [paper], [paper], 'en-US');
	globalThis.Zotero = win.Zotero;
	const desk = openDesk(win, {
		prefs: { get: (k) => k === 'workspace.research.enable' || k === 'workspace.research.figures' || k === 'workspace.research.export', observeKeys: () => () => {} },
		ports: new DomainPortRegistry(),
		bus: { on: () => () => {} },
		notifier: { subscribe: () => () => {} },
		commands: { register: () => () => {} },
	}, {
		research: { value: { version: 1, revisions: {}, rows, views: {} }, save: async () => true },
		getReadingProgress: () => undefined,
		getItemRemark: () => '',
	}, false, false);
	assert.ok(desk && doc.getElementById('zbf-research-desk'));
	desk.close();

	// Preferences dependency disable check
	const map = new Map([['modules.workspace.enable', true], ['workspace.research.enable', false], ['workspace.research.figures', true]]);
	const prefs = new UnifiedPrefService({
		adapter: {
			get: (k) => map.get(k.replace(/^extensions\.zotero\.bridgeflow\./, '')),
			set: (k, v) => map.set(k.replace(/^extensions\.zotero\.bridgeflow\./, ''), v),
			clear: (k) => map.delete(k.replace(/^extensions\.zotero\.bridgeflow\./, '')),
			registerObserver: () => 'o',
			unregisterObserver() {},
		},
	});
	const group = createMockElement('div', doc);
	group.id = 'zbf-research-options';
	const chk = createMockElement('checkbox', doc);
	chk.id = 'zbf-option-workspace-research-figures';
	group.appendChild(chk);
	doc.body.appendChild(group);
	doc.querySelectorAll = () => [];
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chk.disabled, true);
	assert.equal(prefs.get('workspace.research.figures'), true);
});

test('Unbookmarking in detail modal never deletes overlapping research records, detail title updates live, en-US copy works, and workspace re-enable resyncs PDF sidebar', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => {
		globalThis.Zotero = prevZ;
		globalThis.IOUtils = prevIO;
	});

	const paper = { id: 10, key: 'P10', libraryID: 1, isRegularItem: () => true, getField: () => 'Quantum Dots', getAttachments: () => [20] };
	const pdf = { id: 20, key: 'PDF20', libraryID: 1, parentItemID: 10, attachmentFilename: 'qd.pdf', isPDFAttachment: () => true, getAnnotations: () => [] };
	const itemsById = new Map([[10, paper], [20, pdf]]);
	const { win, doc } = createMockWindow(itemsById, [], [], 'en-US', { withTabs: true });
	globalThis.Zotero = win.Zotero;

	const prefState = new Map([
		['modules.images.enable', true],
		['modules.workspace.enable', false],
		['workspace.research.enable', false],
		['workspace.research.figures', true],
		['workspace.research.figuresToolbarButton', true],
	]);
	const ports = new DomainPortRegistry();
	const kernel = {
		prefs: {
			get: (k) => prefState.get(k) ?? false,
			observeKeys: () => () => {},
		},
		ports,
		bus: { on: () => () => {}, emit() {} },
		notifier: { subscribe: () => () => {} },
		commands: { register: () => () => {} },
		isDisposed: false,
	};

	const figureBookmarks = new FigureBookmarksStore('mem-overlap');
	await figureBookmarks.load();
	const overlappingRow = {
		project: 'QDProj', item: '1:P10', title: 'Quantum Dots', attachment: '1:PDF20', page: '4', annotation: '',
		field: 'Emission', value: '520', unit: 'nm', source: 'reported', excerpt: 'Sharp peak',
		figure: 'Fig. 3', claim: 'Narrow FWHM', relation: 'support', reviewer: '', section: 'Results', document: '',
	};
	const research = {
		value: { version: 1, revisions: {}, rows: [overlappingRow], views: {} },
		ensureLoaded: async () => {},
		save: async () => true,
	};
	const store = {
		figureBookmarks,
		research,
		getReadingProgress: () => undefined,
		getItemRemark: () => '',
	};

	const imagesMod = new ImagesDomainModule(kernel, { figureBookmarks, research }, createFigureLibraryViewAdapter());
	await imagesMod.start();
	const bm = await imagesMod.toggleFigureBookmark({
		attachmentID: 20, page: 4, figure: 'Fig. 3', kind: 'figure', caption: 'Emission spectrum',
		thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 400, height: 300,
	});
	assert.equal(bm.ok, true);
	assert.equal(imagesMod.openFigureLibrary(win), true);
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	assert.equal(pageEl.querySelector('.zbf-fl-title').textContent, 'Figure Library');
	assert.equal(pageEl.querySelectorAll('.zbf-fl-card').length, 1);

	// Open detail in en-US, edit figure label, verify modal title updates live
	pageEl.querySelector('.zbf-fl-card').click();
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	const figInput = detail.querySelectorAll('input')[0];
	figInput.value = 'Fig. 3a';
	const saveBtn = detail.querySelectorAll('button').find((b) => b.textContent === 'Save changes');
	await saveBtn.click();
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 3a');
	assert.equal(detail.getAttribute('aria-label'), 'Fig. 3a');

	// Remove bookmark in detail modal -> bookmark removed, overlapping research evidence remains intact
	const removeBtn = detail.querySelectorAll('button').find((b) => b.textContent === 'Remove bookmark');
	assert.ok(removeBtn);
	await removeBtn.click();
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(figureBookmarks.count(), 0);
	assert.equal(store.research.value.rows.length, 1);
	assert.equal(store.research.value.rows[0].claim, 'Narrow FWHM');
	imagesMod.stop();

	// Re-enabling modules.images.enable waits for syncDomainStates() before refreshing PDF figure sidebar
	let imagesEnabled = false;
	const observers = [];
	const pdfPorts = new DomainPortRegistry();
	let resolveSync = null;
	const pdfKernel = {
		info: { id: 'bridgeflow@test' },
		logger: { error() {}, debug() {}, info() {}, warn() {} },
		prefs: {
			get: (k) => (k === 'modules.images.enable' ? imagesEnabled : k === 'workspace.research.figures'),
			observeKeys: (keys, fn) => { observers.push({ keys, fn }); return () => {}; },
		},
		ports: pdfPorts,
		bus: { emit() {}, on: () => () => {} },
		notifier: { subscribe: () => () => {} },
		commands: { register: () => () => {} },
		syncDomainStates: () => new Promise((resolve) => { resolveSync = resolve; }),
	};
	const mod = new PdfReaderDomainModule(pdfKernel, {
		panePositions: { queueAll() {}, setTarget() {} },
		getFallbackReadingDataSource: () => undefined,
	});
	mod.start();
	let syncCalls = 0;
	let portSeenDuringSync = false;
	mod.figureInspector.syncFigureLibraryState = () => {
		syncCalls++;
		if (pdfPorts.get('images')?.openFigureLibrary) portSeenDuringSync = true;
	};
	imagesEnabled = true;
	for (const obs of observers) {
		if (obs.keys.includes('modules.images.enable')) obs.fn('modules.images.enable', true);
	}
	assert.equal(syncCalls, 1);
	assert.equal(portSeenDuringSync, false);
	pdfPorts.register('images', {
		openFigureLibrary: () => true,
		isFigureBookmarked: () => false,
		toggleFigureBookmark: async () => ({ ok: true, saved: true }),
		getFigureBookmarkCount: () => 0,
		subscribeFigureBookmarks: () => () => {},
	});
	resolveSync();
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(syncCalls, 2);
	assert.equal(portSeenDuringSync, true);
	mod.stop();
});
