import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import {
	buildFiguresMarkdownDigest,
	sanitizeAlbumFilename,
} from '../src/domains/workspace/research/figure-gallery-export.ts';
import {
	FIGURE_LIBRARY_PAGE_ID,
	closeFigureLibraryPage,
	openFigureLibraryPage,
} from '../src/domains/workspace/research/figure-gallery-page.ts';
import {
	FigureBookmarksStore,
	parseFigureBookmarks,
} from '../src/domains/workspace/store/figure-bookmarks.ts';

const ROOT = process.cwd();
const PNG_A_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
const PNG_B_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
const PNG_A_URL = `data:image/png;base64,${PNG_A_B64}`;
const PNG_B_URL = `data:image/png;base64,${PNG_B_B64}`;

function createMemoryIOUtils() {
	const files = new Map();
	let failNextJsonWrite = false;
	let activeWrites = 0;
	let maxConcurrentWrites = 0;
	let writeDelayMs = 0;
	return {
		files,
		getMaxConcurrentWrites: () => maxConcurrentWrites,
		setWriteDelayMs(ms) { writeDelayMs = ms; },
		setFailNextJsonWrite(v) { failNextJsonWrite = Boolean(v); },
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) {
				activeWrites += 1;
				maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites);
				try {
					if (writeDelayMs > 0) await new Promise((r) => setTimeout(r, writeDelayMs));
					if (failNextJsonWrite && p.endsWith('.json')) {
						failNextJsonWrite = false;
						throw new Error('DISK_FULL');
					}
					files.set(p, String(text));
				} finally {
					activeWrites -= 1;
				}
			},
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

function createAlbumDomEnv(itemsById, locale = 'zh-CN') {
	const docListeners = new Map();
	const storageMap = new Map();
	const downloads = [];
	const blobByUrl = new Map();
	const blobTextByUrl = new Map();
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
		const lowerTag = String(tag).toLowerCase();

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
			href: '',
			download: '',
			src: '',
			hidden: false,
			disabled: false,
			draggable: true,
			tabIndex: 0,
			scrollTop: 0,
			isContentEditable: false,
			dataset: {},
			style: {
				cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '',
				transform: '', backgroundColor: '', setProperty() {},
			},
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
				const event = {
					target: el,
					defaultPrevented: false,
					stopped: false,
					preventDefault() { event.defaultPrevented = true; },
					stopPropagation() { event.stopped = true; },
					...ev,
				};
				for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
				return event;
			},
			click(override) {
				if (el.disabled) return null;
				if (lowerTag === 'a') {
					downloads.push({
						href: el.href,
						download: el.download,
						text: blobTextByUrl.get(el.href) ?? null,
					});
					return null;
				}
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
			const event = {
				defaultPrevented: false,
				stopped: false,
				preventDefault() { event.defaultPrevented = true; },
				stopPropagation() { event.stopped = true; },
				...ev,
			};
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
			rec.spec.onClose?.();
			rec.container.remove();
		},
	};

	const win = {
		document: doc,
		Zotero_Tabs: tabHost,
		AbortController,
		Blob: class FakeBlob {
			constructor(parts, init) {
				this.parts = parts;
				this.type = init?.type || '';
				this.textContent = parts.map((p) => (typeof p === 'string' ? p : '')).join('');
			}
			async arrayBuffer() {
				const first = this.parts[0];
				if (first instanceof Uint8Array) return first.buffer.slice(first.byteOffset, first.byteOffset + first.byteLength);
				return new TextEncoder().encode(this.textContent).buffer;
			}
		},
		URL: {
			createObjectURL(blob) {
				const u = `blob:test-album-${++blobSeq}`;
				blobByUrl.set(u, blob);
				if (blob?.textContent !== undefined) blobTextByUrl.set(u, blob.textContent);
				return u;
			},
			revokeObjectURL() {},
		},
		async fetch(url) {
			const blob = blobByUrl.get(url);
			return { ok: Boolean(blob), async blob() { return blob; } };
		},
		setTimeout,
		clearTimeout,
		localStorage: {
			getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
			setItem: (k, v) => { storageMap.set(k, String(v)); },
		},
		Zotero: {
			locale,
			Items: {
				get: (id) => itemsById.get(id) ?? null,
				getByLibraryAndKey: (lib, key) => byLibKey.get(`${lib}:${key}`) ?? null,
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, downloads };
}

function makePaper(id, libraryID, key, title) {
	return {
		id, libraryID, key, deleted: false,
		getField: (f) => (f === 'title' ? title : ''),
		isAttachment: () => false,
		isAnnotation: () => false,
	};
}

function makeAttachment(id, libraryID, key, parentItemID, title) {
	return {
		id, libraryID, key, parentItemID, deleted: false,
		getField: (f) => (f === 'title' ? title : ''),
		isAttachment: () => true,
		isAnnotation: () => false,
	};
}

function flushMicrotasks() {
	return new Promise((resolve) => setTimeout(resolve, 25));
}

function withGlobals(memIO, fn) {
	const prevIO = globalThis.IOUtils;
	const prevPath = globalThis.PathUtils;
	globalThis.IOUtils = memIO.io;
	globalThis.PathUtils = { join: (...parts) => parts.join('/') };
	return Promise.resolve().then(fn).finally(() => {
		globalThis.IOUtils = prevIO;
		globalThis.PathUtils = prevPath;
	});
}

test('albums store: legacy v1 cache compatibility, serialized writes, rollback, multi-album & safe delete keeping originals and subfigures', async () => {
	const memIO = createMemoryIOUtils();
	const legacyJson = JSON.stringify({
		version: 1,
		items: [
			{
				id: 'fbm-legacy-1',
				sourceKey: 'att:1:ATT1|p:2|fig:fig. 1',
				item: '1:P1',
				title: 'Legacy Paper',
				attachment: '1:ATT1',
				page: 2,
				pageLabel: '2',
				annotation: '',
				figure: 'Fig. 1',
				kind: 'figure',
				caption: 'Legacy overview',
				category: 'Spectra',
				note: 'Legacy note',
				imageFile: 'legacy-1.png',
				width: 1200,
				height: 800,
				createdAt: 1000,
				updatedAt: 1000,
			},
		],
	});

	// Direct schema parse compatibility
	const parsedLegacy = parseFigureBookmarks(legacyJson);
	assert.equal(parsedLegacy.version, 1);
	assert.equal(parsedLegacy.items.length, 1);
	assert.equal(parsedLegacy.albums, undefined);

	await withGlobals(memIO, async () => {
		memIO.files.set('/cache/reading/figure-bookmarks.json', legacyJson);
		memIO.files.set('/cache/figure-images/legacy-1.png', Buffer.from(PNG_A_B64, 'base64'));

		const store = new FigureBookmarksStore('/cache');
		await store.load();
		assert.equal(store.count(), 1);
		assert.deepEqual(store.listAlbums(), []);

		// Create cropped subfigure from legacy parent
		const subRes = await store.createSubfigure({
			parent: {
				id: 'fbm-legacy-1',
				item: '1:P1',
				title: 'Legacy Paper',
				attachment: '1:ATT1',
				annotation: '',
				page: 2,
				pageLabel: '2',
				figure: 'Fig. 1',
				kind: 'figure',
				caption: 'Legacy overview',
				category: 'Spectra',
			},
			figure: 'Fig. 1a',
			cropRect: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
			imageDataUrl: PNG_B_URL,
			width: 480,
			height: 320,
		});
		assert.equal(subRes.ok, true);
		const subId = subRes.record.id;
		const subImagePath = `/cache/figure-images/${subRes.record.imageFile}`;
		assert.equal(memIO.files.has(subImagePath), true);

		// Concurrent mutations are strictly serialized (maxConcurrentWrites === 1)
		memIO.setWriteDelayMs(8);
		const [c1, c2, dup] = await Promise.all([
			store.createAlbum({ name: 'Grant Fig.1' }),
			store.createAlbum({ name: 'Methods Review' }),
			store.createAlbum({ name: '  grant   fig.1  ' }),
		]);
		memIO.setWriteDelayMs(0);
		assert.equal(memIO.getMaxConcurrentWrites(), 1);
		assert.equal(c1.ok, true);
		assert.equal(c2.ok, true);
		assert.equal(dup.ok, false);
		assert.match(dup.error, /exists/i);

		const alb1 = c1.album;
		const alb2 = c2.album;

		// Single image & subfigure belong to multiple albums
		const bAdd1 = await store.addBookmarksToAlbum(['fbm-legacy-1', subId], alb1.id);
		const bAdd2 = await store.addBookmarksToAlbum(['fbm-legacy-1', subId], alb2.id);
		assert.equal(bAdd1.ok, true);
		assert.equal(bAdd1.changed, 2);
		assert.equal(bAdd2.ok, true);
		assert.equal(bAdd2.changed, 2);
		assert.deepEqual(store.findById('fbm-legacy-1').albumIds, [alb1.id, alb2.id]);
		assert.deepEqual(store.findById(subId).albumIds, [alb1.id, alb2.id]);

		// Rename validation + success + rollback on disk write error
		const emptyRename = await store.renameAlbum(alb1.id, { name: '   ' });
		assert.equal(emptyRename.ok, false);
		const dupRename = await store.renameAlbum(alb1.id, { name: 'methods review' });
		assert.equal(dupRename.ok, false);
		const okRename = await store.renameAlbum(alb1.id, { name: 'Keyote Intro' });
		assert.equal(okRename.ok, true);
		assert.equal(store.findAlbumById(alb1.id).name, 'Keyote Intro');

		memIO.setFailNextJsonWrite(true);
		const failedRename = await store.renameAlbum(alb1.id, { name: 'Should Rollback' });
		assert.equal(failedRename.ok, false);
		assert.equal(store.findAlbumById(alb1.id).name, 'Keyote Intro');

		// Batch remove from one album keeps membership in the other album
		const bRem = await store.removeBookmarksFromAlbum([subId], alb2.id);
		assert.equal(bRem.ok, true);
		assert.equal(bRem.changed, 1);
		assert.deepEqual(store.findById(subId).albumIds, [alb1.id]);
		assert.deepEqual(store.findById('fbm-legacy-1').albumIds, [alb1.id, alb2.id]);

		// Delete album 1 -> strips album1 from both original & subfigure, preserves BOTH items & image files
		const deleted = await store.deleteAlbum(alb1.id);
		assert.equal(deleted, true);
		assert.equal(store.findAlbumById(alb1.id), undefined);
		assert.equal(store.count(), 2);
		assert.ok(store.findById('fbm-legacy-1'));
		assert.ok(store.findById(subId));
		assert.deepEqual(store.findById('fbm-legacy-1').albumIds, [alb2.id]);
		assert.equal(store.findById(subId).albumIds, undefined);
		assert.equal(memIO.files.has('/cache/figure-images/legacy-1.png'), true);
		assert.equal(memIO.files.has(subImagePath), true);

		// Reload from disk verifies durable serialization
		const reloaded = new FigureBookmarksStore('/cache');
		await reloaded.load();
		assert.equal(reloaded.listAlbums().length, 1);
		assert.equal(reloaded.listAlbums()[0].id, alb2.id);
		assert.equal(reloaded.count(), 2);
		assert.deepEqual(reloaded.findById('fbm-legacy-1').albumIds, [alb2.id]);
		assert.equal(reloaded.findById(subId).albumIds, undefined);
	});
});

test('albums UI: create/rename/delete, multi-album lightbox, batch add/remove, filter & lightbox consistency, album export & hot-disable', async () => {
	const memIO = createMemoryIOUtils();
	const itemsById = new Map();
	const p1 = makePaper(1, 1, 'P1', 'Catalyst Paper Alpha');
	const a1Main = makeAttachment(11, 1, 'A1M', 1, 'Alpha Main.pdf');
	const a1SI = makeAttachment(12, 1, 'A1S', 1, 'Alpha SI.pdf');
	const p2 = makePaper(2, 1, 'P2', 'Battery Paper Beta');
	const a2Main = makeAttachment(21, 1, 'A2M', 2, 'Beta Main.pdf');
	for (const obj of [p1, a1Main, a1SI, p2, a2Main]) itemsById.set(obj.id, obj);

	const { win, doc, downloads } = createAlbumDomEnv(itemsById, 'zh-CN');
	const prefMem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.modules.images.enable': true,
		'extensions.zotero.bridgeflow.workspace.research.figures': true,
		'extensions.zotero.bridgeflow.images.gallery.samePaperFilter': true,
		'extensions.zotero.bridgeflow.images.gallery.viewControls': true,
		'extensions.zotero.bridgeflow.images.gallery.cropSubfigure': true,
		'extensions.zotero.bridgeflow.images.gallery.albums': true,
	});
	const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });

	await withGlobals(memIO, async () => {
		const figureBookmarks = new FigureBookmarksStore('/cache-ui');
		await figureBookmarks.toggle('att:1:A1M|p:2|fig:fig. 1', {
			item: '1:P1', title: 'Catalyst Paper Alpha', attachment: '1:A1M', annotation: '',
			page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure', caption: 'XPS spectra',
		}, { thumbnailDataUrl: PNG_A_URL, width: 1000, height: 600 });
		await figureBookmarks.toggle('att:1:A1S|p:5|fig:fig. s1', {
			item: '1:P1', title: 'Catalyst Paper Alpha', attachment: '1:A1S', annotation: '',
			page: 5, pageLabel: 'S5', figure: 'Fig. S1', kind: 'figure', caption: 'SI XRD pattern',
		}, { thumbnailDataUrl: PNG_A_URL, width: 1000, height: 600 });
		await figureBookmarks.toggle('att:1:A2M|p:3|fig:fig. 2', {
			item: '1:P2', title: 'Battery Paper Beta', attachment: '1:A2M', annotation: '',
			page: 3, pageLabel: '3', figure: 'Fig. 2', kind: 'figure', caption: 'Cycling stability',
		}, { thumbnailDataUrl: PNG_B_URL, width: 1000, height: 600 });

		const fig1 = figureBookmarks.list().find((b) => b.figure === 'Fig. 1');
		const figS1 = figureBookmarks.list().find((b) => b.figure === 'Fig. S1');
		const fig2 = figureBookmarks.list().find((b) => b.figure === 'Fig. 2');
		await figureBookmarks.update(fig1.id, { category: 'Spectra' });
		await figureBookmarks.update(fig2.id, { category: 'Electrochem' });

		const subRes = await figureBookmarks.createSubfigure({
			parent: {
				id: fig1.id, item: fig1.item, title: fig1.title, attachment: fig1.attachment,
				annotation: '', page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure',
				caption: 'XPS spectra', category: 'Spectra',
			},
			figure: 'Fig. 1a',
			cropRect: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
			imageDataUrl: PNG_B_URL,
			width: 400,
			height: 300,
		});
		assert.equal(subRes.ok, true);
		const fig1a = subRes.record;

		const store = { figureBookmarks, research: { value: { rows: [] }, save: async () => true } };
		assert.equal(openFigureLibraryPage({ win, kernel, store }), true);
		const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
		assert.ok(page);

		// 1. Inline create two albums via album strip
		const newBtn = page.querySelector('[data-action="new-album"]');
		const albumInput = page.querySelector('[data-role="album-name-input"]');
		const confirmAlbumBtn = page.querySelector('[data-action="confirm-album-form"]');
		newBtn.click();
		albumInput.value = '基金灵感';
		confirmAlbumBtn.click();
		await flushMicrotasks();

		newBtn.click();
		albumInput.value = '表征专题';
		confirmAlbumBtn.click();
		await flushMicrotasks();

		assert.equal(figureBookmarks.listAlbums().length, 2);
		const [albGrant, albChar] = figureBookmarks.listAlbums();

		// 2. Inline rename second album
		page.querySelector(`[data-album-id="${albChar.id}"]`).click();
		page.querySelector('[data-action="rename-album"]').click();
		albumInput.value = '光谱与表征';
		confirmAlbumBtn.click();
		await flushMicrotasks();
		assert.equal(figureBookmarks.findAlbumById(albChar.id).name, '光谱与表征');

		// Switch back to All figures
		page.querySelector('[data-album-id=""]').click();

		// 3. Batch add Fig. 1, Fig. 1a (subfigure), Fig. 2 to albGrant; then remove Fig. 2 from albGrant
		page.querySelector('[data-action="toggle-batch"]').click();
		for (const id of [fig1.id, fig1a.id, fig2.id]) {
			page.querySelector(`[data-figure-id="${id}"]`).click();
		}
		const batchAlbumSelect = page.querySelector('[data-role="batch-album-select"]');
		batchAlbumSelect.value = albGrant.id;
		page.querySelector('[data-action="batch-add-album"]').click();
		await flushMicrotasks();
		assert.equal(figureBookmarks.findById(fig1.id).albumIds.includes(albGrant.id), true);
		assert.equal(figureBookmarks.findById(fig1a.id).albumIds.includes(albGrant.id), true);
		assert.equal(figureBookmarks.findById(fig2.id).albumIds.includes(albGrant.id), true);

		// Batch add Fig. 1 and Fig. 2 to albChar (multi-album membership!)
		page.querySelector('[data-figure-id="' + fig1a.id + '"]').click(); // deselect fig1a
		batchAlbumSelect.value = albChar.id;
		page.querySelector('[data-action="batch-add-album"]').click();
		await flushMicrotasks();
		assert.deepEqual(figureBookmarks.findById(fig1.id).albumIds, [albGrant.id, albChar.id]);
		assert.deepEqual(figureBookmarks.findById(fig2.id).albumIds, [albGrant.id, albChar.id]);

		// Batch remove Fig. 2 from albGrant (still remains in albChar!)
		page.querySelector('[data-figure-id="' + fig1.id + '"]').click(); // deselect fig1, only fig2 selected
		batchAlbumSelect.value = albGrant.id;
		page.querySelector('[data-action="batch-remove-album"]').click();
		await flushMicrotasks();
		assert.deepEqual(figureBookmarks.findById(fig2.id).albumIds, [albChar.id]);

		// Exit batch mode
		page.querySelector('[data-action="clear-selection"]').click();

		// 4. Filter consistency: Album + category + search + same-paper + lightbox
		page.querySelector(`[data-album-id="${albChar.id}"]`).click();
		const albCharCards = page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id'));
		assert.deepEqual(new Set(albCharCards), new Set([fig1.id, fig2.id]));

		// Lightbox strictly follows album filter
		page.querySelector(`[data-figure-id="${fig1.id}"]`).click();
		assert.equal(page.querySelector('.zbf-fl-counter').textContent, '1 / 2');
		// Toggle albGrant off and back on inside lightbox sidebar, and quick-create a 3rd album
		const quickInput = page.querySelector('[data-role="detail-new-album-input"]');
		quickInput.value = '组会汇报';
		page.querySelector('[data-action="detail-create-album"]').click();
		await flushMicrotasks();
		assert.equal(figureBookmarks.listAlbums().length, 3);
		const albTalk = figureBookmarks.listAlbums()[2];
		assert.equal(figureBookmarks.findById(fig1.id).albumIds.includes(albTalk.id), true);

		// Close lightbox
		doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
		assert.equal(page.querySelector('.zbf-fl-detail-backdrop'), null);

		// Combine Album (albChar) + Category (Spectra)
		const catChipSpectra = page.querySelector('[data-category="Spectra"]');
		assert.ok(catChipSpectra);
		catChipSpectra.click();
		assert.deepEqual(
			page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')),
			[fig1.id],
		);
		// Reset category back to All
		page.querySelector('[data-category=""]').click();

		// Combine Album (albChar) + Search query
		const searchInput = page.querySelector('.zbf-fl-search');
		searchInput.value = 'Cycling';
		searchInput.dispatchEvent({ type: 'input' });
		assert.deepEqual(
			page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')),
			[fig2.id],
		);
		searchInput.value = '';
		searchInput.dispatchEvent({ type: 'input' });

		// Same-paper scope entered from Album (albChar) shows full paper (incl. SI Fig. S1), and Back restores Album (albChar)
		page.querySelector(`[data-figure-id="${fig1.id}"]`).querySelector('[data-action="filter-paper"]').click();
		const scopedIds = new Set(page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id')));
		assert.equal(scopedIds.has(fig1.id), true);
		assert.equal(scopedIds.has(fig1a.id), true);
		assert.equal(scopedIds.has(figS1.id), true);
		assert.equal(scopedIds.has(fig2.id), false);

		// Intersect Same-paper + Album (albGrant)
		page.querySelector(`[data-album-id="${albGrant.id}"]`).click();
		assert.deepEqual(
			new Set(page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id'))),
			new Set([fig1.id, fig1a.id]),
		);

		// Exit same-paper scope -> restores albChar!
		page.querySelector('[data-action="exit-paper-scope"]').click();
		assert.equal(page.querySelector(`[data-album-id="${albChar.id}"]`).getAttribute('aria-pressed'), 'true');
		assert.deepEqual(
			new Set(page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id'))),
			new Set([fig1.id, fig2.id]),
		);

		// 5. Export by album (Markdown & PNG)
		downloads.length = 0;
		page.querySelector('[data-action="export-album-md"]').click();
		assert.equal(downloads.length, 1);
		assert.equal(downloads[0].download, sanitizeAlbumFilename('光谱与表征', 'md'));
		assert.match(downloads[0].text, /^# 光谱与表征/);
		assert.match(downloads[0].text, /Fig\. 1/);
		assert.match(downloads[0].text, /Fig\. 2/);
		assert.doesNotMatch(downloads[0].text, /Fig\. S1/);

		downloads.length = 0;
		page.querySelector('[data-action="export-album-png"]').click();
		await new Promise((r) => setTimeout(r, 260));
		assert.equal(downloads.length, 2);
		assert.ok(downloads.every((d) => d.download.endsWith('.png')));

		// 6. Hot-disable while album filter + lightbox are open
		page.querySelector(`[data-figure-id="${fig1.id}"]`).click();
		assert.equal(page.querySelector('[data-role="detail-albums"]').hidden, false);

		kernel.prefs.set('images.gallery.albums', false);
		assert.equal(page.querySelector('.zbf-fl-album-strip').hidden, true);
		assert.equal(page.querySelector('[data-role="detail-albums"]').hidden, true);
		// Active album filter cleared -> all 4 figures visible again!
		assert.equal(page.querySelectorAll('.zbf-fl-card').length, 4);
		assert.equal(page.querySelectorAll('.zbf-fl-chip-album').length, 0);
		// Stored albums intact!
		assert.equal(figureBookmarks.listAlbums().length, 3);

		// Re-enable live -> album strip & detail picker restore immediately
		kernel.prefs.set('images.gallery.albums', true);
		assert.equal(page.querySelector('.zbf-fl-album-strip').hidden, false);
		assert.equal(page.querySelector('[data-role="detail-albums"]').hidden, false);
		doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });

		// 7. Two-step delete album -> keeps original figure & cropped subfigure intact
		page.querySelector(`[data-album-id="${albGrant.id}"]`).click();
		const delBtn = page.querySelector('[data-action="delete-album"]');
		delBtn.click(); // 1st click arms confirm
		assert.equal(delBtn.getAttribute('data-confirm'), 'true');
		assert.ok(figureBookmarks.findAlbumById(albGrant.id));
		delBtn.click(); // 2nd click confirms delete
		await flushMicrotasks();
		assert.equal(figureBookmarks.findAlbumById(albGrant.id), undefined);
		assert.equal(figureBookmarks.count(), 4);
		assert.ok(figureBookmarks.findById(fig1.id));
		assert.ok(figureBookmarks.findById(fig1a.id));
		assert.equal(page.querySelectorAll('.zbf-fl-card').length, 4);

		closeFigureLibraryPage(win);
		kernel.shutdown();
	});
});

test('albums settings, independent pref dependency, markdown digest helper & en-US bilingual UI', async () => {
	assert.equal(PREF_SCHEMA['images.gallery.albums']?.defaultValue, true);

	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const prefsXhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const zhFtl = fs.readFileSync(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'), 'utf8');
	const enFtl = fs.readFileSync(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'), 'utf8');

	assert.match(prefsJs, /pref\("extensions\.zotero\.bridgeflow\.images\.gallery\.albums",\s*true\);/);
	assert.match(prefsXhtml, /id="zbf-chk-images-albums"[^>]*images\.gallery\.albums/);
	assert.match(zhFtl, /zbf-pref-images-albums\s*=/);
	assert.match(enFtl, /zbf-pref-images-albums\s*=/);
	assert.match(zhFtl, /zbf-desc-images-albums\s*=/);
	assert.match(enFtl, /zbf-desc-images-albums\s*=/);

	// Pref dependencies: independent of Workspace module, subordinate to Images + Figures
	const prefMem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.modules.workspace.enable': false,
		'extensions.zotero.bridgeflow.workspace.research.enable': false,
		'extensions.zotero.bridgeflow.modules.images.enable': true,
		'extensions.zotero.bridgeflow.workspace.research.figures': true,
	});
	const prefsSvc = new UnifiedPrefService({ adapter: prefMem.adapter });
	const makeMockNode = (id) => {
		const attrs = new Map();
		const children = [];
		return {
			id,
			disabled: false,
			hidden: false,
			children,
			setAttribute(k, v) { attrs.set(k, String(v)); },
			getAttribute(k) { return attrs.get(k) ?? null; },
			removeAttribute(k) { attrs.delete(k); },
			querySelectorAll() { return children; },
		};
	};
	const subGallery = makeMockNode('zbf-sub-images-gallery');
	const chkAlbums = makeMockNode('zbf-chk-images-albums');
	subGallery.children.push(chkAlbums);
	const byId = new Map([
		['zbf-sub-images-gallery', subGallery],
		['zbf-chk-images-albums', chkAlbums],
	]);
	const mockDoc = {
		defaultView: { Zotero: { isWin: true, isMac: false } },
		getElementById: (id) => byId.get(id) ?? null,
		querySelectorAll: () => [],
	};

	updatePreferenceDependencies(mockDoc, prefsSvc);
	assert.equal(subGallery.getAttribute('data-disabled'), 'false');
	assert.equal(chkAlbums.disabled, false);

	prefsSvc.set('modules.images.enable', false);
	updatePreferenceDependencies(mockDoc, prefsSvc);
	assert.equal(subGallery.getAttribute('data-disabled'), 'true');
	assert.equal(chkAlbums.disabled, true);

	// Bilingual en-US gallery UI check
	const memIO = createMemoryIOUtils();
	const itemsById = new Map([[1, makePaper(1, 1, 'P1', 'English Paper')]]);
	const { win, doc } = createAlbumDomEnv(itemsById, 'en-US');
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter({}).adapter });
	await withGlobals(memIO, async () => {
		const figureBookmarks = new FigureBookmarksStore('/cache-en');
		const store = { figureBookmarks, research: { value: { rows: [] }, save: async () => true } };
		assert.equal(openFigureLibraryPage({ win, kernel, store }), true);
		const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
		assert.match(page.querySelector('[data-action="new-album"]').textContent, /New album/);
		assert.match(page.querySelector('[data-album-id=""]').textContent, /All figures/);
		closeFigureLibraryPage(win);
		kernel.shutdown();
	});

	// Album markdown digest formatting helper
	const md = buildFiguresMarkdownDigest(
		[{
			id: '1', origin: 'bookmark', sourceKey: 'k', figure: 'Fig. 3', kind: 'figure',
			caption: 'Summary', category: 'TEM', note: 'Clear lattice', title: 'Paper X',
			item: '1:P1', attachment: '1:A1', annotation: '', page: 4, pageLabel: '4',
			imageFile: '', width: 0, height: 0, collectedAt: 1, albumIds: ['alb-1'],
			isSubfigure: false, hasEvidenceFields: false,
		}],
		{
			album: { id: 'alb-1', name: 'TEM Showcase', createdAt: 1, updatedAt: 1 },
			albumNames: new Map([['alb-1', 'TEM Showcase']]),
		},
	);
	assert.match(md, /^# TEM Showcase\n- Figures: 1/);
	assert.match(md, /- Albums: `TEM Showcase`/);
});
