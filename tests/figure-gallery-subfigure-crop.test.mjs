import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import {
	buildDragDisplayRect,
	clientPointToDisplayUV,
	computeCropPixelRect,
	computeRenderedImageBox,
	displayRectToSourceRect,
	resizeDisplayRect,
	sourceRectToDisplayRect,
} from '../src/domains/workspace/research/figure-gallery-crop-math.ts';
import { cropImageToPngDataUrl } from '../src/domains/workspace/research/figure-gallery-crop-render.ts';
import { FIGURE_LIBRARY_PAGE_ID, closeFigureLibraryPage, openFigureLibraryPage } from '../src/domains/workspace/research/figure-gallery-page.ts';
import {
	FigureBookmarksStore,
	parseFigureBookmarks,
	suggestSubfigureLabel,
} from '../src/domains/workspace/store/figure-bookmarks.ts';

const ROOT = process.cwd();
const PNG_PARENT_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
const PNG_SUB_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
const PARENT_PNG_URL = `data:image/png;base64,${PNG_PARENT_B64}`;
const SUB_PNG_URL = `data:image/png;base64,${PNG_SUB_B64}`;

function createMemoryIOUtils() {
	const files = new Map();
	let failNextJsonWrite = false;
	return {
		files,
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
				if (failNextJsonWrite && p.endsWith('.json')) {
					failNextJsonWrite = false;
					throw new Error('DISK_FULL');
				}
				files.set(p, String(text));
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

function createCropDomEnv(itemsById, locale = 'zh-CN', opts = {}) {
	const docListeners = new Map();
	const winListeners = new Map();
	const storageMap = new Map();
	const canvasOps = [];
	const downloads = [];
	const copiedPayloads = [];
	const blobByUrl = new Map();
	let blobSeq = 0;

	const resolveImageDims = opts.resolveImageDims ?? ((src) => {
		if (String(src).includes('HD_2000')) return { w: 2000, h: 1200 };
		if (String(src).includes('CROP_OUT')) return { w: 500, h: 300 };
		return { w: 1000, h: 600 };
	});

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
		let imgSrc = '';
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
			hidden: false,
			disabled: false,
			draggable: true,
			complete: true,
			tabIndex: 0,
			scrollTop: 0,
			clientWidth: lowerTag === 'div' ? 1000 : 0,
			clientHeight: lowerTag === 'div' ? 600 : 0,
			width: 0,
			height: 0,
			naturalWidth: 0,
			naturalHeight: 0,
			isContentEditable: false,
			dataset: {},
			style: {
				cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '',
				transform: '', left: '', top: '', width: '', height: '',
				setProperty() {},
			},
			children,
			get src() { return imgSrc; },
			set src(v) {
				imgSrc = String(v ?? '');
				if (lowerTag === 'img') {
					const dims = resolveImageDims(imgSrc);
					el.naturalWidth = dims.w;
					el.naturalHeight = dims.h;
					el.width = dims.w;
					el.height = dims.h;
					el.complete = true;
					el.dispatchEvent({ type: 'load' });
				}
			},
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
				const event = { target: el, defaultPrevented: false, stopped: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, ...ev };
				for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
				return event;
			},
			click(override) {
				if (el.disabled) return null;
				if (lowerTag === 'a') {
					downloads.push({ href: el.href, download: el.download });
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
		if (lowerTag === 'canvas') {
			const ops = [];
			el.getContext = () => ({
				imageSmoothingEnabled: true,
				imageSmoothingQuality: 'high',
				save() { ops.push({ op: 'save' }); },
				restore() { ops.push({ op: 'restore' }); },
				translate(x, y) { ops.push({ op: 'translate', x, y }); },
				rotate(rad) { ops.push({ op: 'rotate', rad }); },
				drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
					ops.push({ op: 'drawImage', src: img.src, natW: img.naturalWidth, natH: img.naturalHeight, sx, sy, sw, sh, dx, dy, dw, dh });
				},
			});
			el.toDataURL = (mime) => {
				canvasOps.push({ width: el.width, height: el.height, mime, ops: [...ops] });
				return SUB_PNG_URL;
			};
		}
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

	const tabMap = new Map();
	let tabSeq = 0;
	const tabHost = {
		selectedID: 'zotero-pane',
		add(spec) {
			const id = `tab-${++tabSeq}`;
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

	class MockImage {
		constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; this.width = 0; this.height = 0; }
		set src(v) {
			this._src = String(v);
			const dims = resolveImageDims(this._src);
			this.naturalWidth = dims.w;
			this.naturalHeight = dims.h;
			this.width = dims.w;
			this.height = dims.h;
			this.complete = true;
			this.onload?.();
		}
		get src() { return this._src || ''; }
	}

	class MockClipboardItem {
		constructor(items) { this.items = items; }
	}

	const win = {
		document: doc,
		AbortController,
		Blob,
		Image: MockImage,
		ClipboardItem: MockClipboardItem,
		setTimeout,
		clearTimeout,
		addEventListener(type, fn) {
			const list = winListeners.get(type) ?? [];
			list.push(fn);
			winListeners.set(type, list);
		},
		removeEventListener(type, fn) {
			const list = winListeners.get(type);
			if (!list) return;
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		localStorage: {
			getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
			setItem: (k, v) => { storageMap.set(k, String(v)); },
			removeItem: (k) => { storageMap.delete(k); },
		},
		URL: {
			createObjectURL(blob) {
				const url = `blob:crop-test-${++blobSeq}`;
				blobByUrl.set(url, blob);
				return url;
			},
			revokeObjectURL(url) { blobByUrl.delete(url); },
		},
		fetch: async (url) => {
			const blob = blobByUrl.get(url);
			if (!blob) return { ok: false };
			return { ok: true, blob: async () => blob };
		},
		navigator: {
			clipboard: {
				write: async (items) => { copiedPayloads.push(items); },
				writeText: async () => {},
			},
		},
		Zotero_Tabs: tabHost,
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
	return { win, doc, canvasOps, downloads, copiedPayloads, blobByUrl, makeEl };
}

test('Crop math: exact zoom, pan, 0/90/180/270 rotation mapping, clamping, aspect lock, and label suggestions', () => {
	const sample = { x: 0.15, y: 0.2, w: 0.35, h: 0.4 };
	for (const rot of [0, 90, 180, 270]) {
		const disp = sourceRectToDisplayRect(sample, rot);
		const back = displayRectToSourceRect(disp, rot);
		assert.ok(Math.abs(back.x - sample.x) < 1e-9, `x round-trip rot=${rot}`);
		assert.ok(Math.abs(back.y - sample.y) < 1e-9, `y round-trip rot=${rot}`);
		assert.ok(Math.abs(back.w - sample.w) < 1e-9, `w round-trip rot=${rot}`);
		assert.ok(Math.abs(back.h - sample.h) < 1e-9, `h round-trip rot=${rot}`);
	}

	// 90° CW rotated view: visual top-left [0..0.5, 0..0.25] maps to source bottom-left [x:0..0.25, y:0.5..1.0]
	const src90 = displayRectToSourceRect({ x: 0, y: 0, w: 0.5, h: 0.25 }, 90);
	assert.deepEqual(src90, { x: 0, y: 0.5, w: 0.25, h: 0.5 });
	const px90 = computeCropPixelRect(src90, 1000, 600, 90);
	// sx=0, sy=300, sw=250, sh=300 -> rotated 90 CW output is 300x250!
	assert.deepEqual(px90, { sx: 0, sy: 300, sw: 250, sh: 300, outW: 300, outH: 250 });

	// 270° CW rotated view: visual top-left [0..0.5, 0..0.25] maps to source top-right [x:0.75..1.0, y:0..0.5]
	const src270 = displayRectToSourceRect({ x: 0, y: 0, w: 0.5, h: 0.25 }, 270);
	assert.deepEqual(src270, { x: 0.75, y: 0, w: 0.25, h: 0.5 });

	// Zoomed (scale=2) + panned (panX=60, panY=-40) + rotated (90°) analytical image box
	const fakeImg = { naturalWidth: 800, naturalHeight: 400 };
	const fakeStage = { clientWidth: 1000, clientHeight: 800 };
	const box = computeRenderedImageBox(fakeImg, fakeStage, {
		zoomMode: 'actual', scale: 2, panX: 60, panY: -40, rotation: 90,
	});
	// baseW=1600, baseH=800 -> rotated 90° => visW=800, visH=1600, center=(560, 360)
	assert.deepEqual(box, { left: 160, top: -440, width: 800, height: 1600 });
	// Pointer at center of rotated zoomed image -> (0.5, 0.5)
	const centerUV = clientPointToDisplayUV(560, 360, box);
	assert.deepEqual(centerUV, { u: 0.5, v: 0.5 });

	// Move & resize clamping + aspect ratio preservation
	const moved = resizeDisplayRect({ x: 0.8, y: 0.8, w: 0.2, h: 0.2 }, 'move', 0.5, -1.5, null);
	assert.ok(Math.abs(moved.x - 0.8) < 1e-9);
	assert.equal(moved.y, 0);
	assert.ok(Math.abs(moved.w - 0.2) < 1e-9);
	assert.ok(Math.abs(moved.h - 0.2) < 1e-9);
	const dragged11 = buildDragDisplayRect(0.2, 0.2, 0.6, 0.3, 1);
	assert.ok(Math.abs(dragged11.w - dragged11.h) < 1e-9);

	// Subfigure label suggestions
	assert.equal(suggestSubfigureLabel('Fig. 2', ['Fig. 1', 'Fig. 2']), 'Fig. 2a');
	assert.equal(suggestSubfigureLabel('Fig. 2', ['Fig. 2', 'Fig. 2a', 'Fig. 2b']), 'Fig. 2c');
	assert.equal(suggestSubfigureLabel('图 3', ['图 3', '图 3a']), '图 3b');
	assert.equal(suggestSubfigureLabel('Fig. 2a', ['Fig. 2a']), 'Fig. 2a-1');
});

test('HD crop render upgrades low-res preview before cropping and applies exact rotation transform on canvas', async () => {
	const { win, doc, canvasOps } = createCropDomEnv(new Map(), 'zh-CN');
	const previewImg = doc.createElementNS('http://www.w3.org/1999/xhtml', 'img');
	previewImg.setAttribute('data-source', 'preview');
	previewImg.src = 'data:image/png;base64,PREVIEW';
	previewImg.naturalWidth = 400;
	previewImg.naturalHeight = 240;

	let hdRequested = 0;
	let revoked = 0;
	const result = await cropImageToPngDataUrl({
		doc,
		win,
		imgEl: previewImg,
		imageUrl: previewImg.src,
		sourceRect: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
		rotation: 90,
		resolveHighRes: async () => {
			hdRequested++;
			return { url: 'data:image/png;base64,HD_2000', revoke: () => { revoked++; } };
		},
	});

	assert.equal(hdRequested, 1, 'upgrades preview to HD before cropping');
	assert.equal(revoked, 1, 'revokes temporary HD URL after cropping');
	assert.ok(result);
	// HD image is 2000x1200 -> crop 0.5x0.5 is 1000x600 -> rotated 90° CW output is 600x1000
	assert.equal(result.width, 600);
	assert.equal(result.height, 1000);
	assert.equal(canvasOps.length, 1);
	assert.equal(canvasOps[0].width, 600);
	assert.equal(canvasOps[0].height, 1000);
	const drawOp = canvasOps[0].ops.find((o) => o.op === 'drawImage');
	assert.equal(drawOp.natW, 2000);
	assert.equal(drawOp.natH, 1200);
	assert.equal(drawOp.sx, 500);
	assert.equal(drawOp.sy, 300);
	assert.equal(drawOp.sw, 1000);
	assert.equal(drawOp.sh, 600);
	assert.ok(canvasOps[0].ops.some((o) => o.op === 'translate' && o.x === 600 && o.y === 0));
	assert.ok(canvasOps[0].ops.some((o) => o.op === 'rotate' && Math.abs(o.rad - Math.PI / 2) < 1e-9));

	// Rejects degenerate tiny box (< 8px)
	const tooSmall = await cropImageToPngDataUrl({
		doc,
		win,
		imgEl: previewImg,
		imageUrl: previewImg.src,
		sourceRect: { x: 0.1, y: 0.1, w: 0.002, h: 0.002 },
		rotation: 0,
	});
	assert.equal(tooSmall, null);
});

test('End-to-end 3.10.0 subfigure flow: zoom+rotate crop, cancel/delete safety, independent usability after parent removed, PNG copy/export, and PDF/parent jump-back', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'Catalysis in Cu<sub>2</sub>O', getAttachments: () => [11] };
	const pdf = { id: 11, key: 'PDF1', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const ann = { id: 21, key: 'ANN1', libraryID: 1, parentItemID: 11, annotationType: 'image' };
	const { win, doc, canvasOps, downloads, copiedPayloads } = createCropDomEnv(
		new Map([[1, paper], [11, pdf], [21, ann]]),
		'zh-CN',
	);
	// Simulate Zotero.Annotations full uncropped PNG cache to verify subfigures are NEVER overwritten by parent annotation cache
	win.Zotero.Annotations = {
		hasCacheImage: async () => true,
		getCacheImagePath: () => 'C:\\zotero\\cache\\FULL_UNCROPPED.png',
	};
	win.Zotero.File = {
		generateDataURI: async () => 'data:image/png;base64,FULL_UNCROPPED_SHOULD_NOT_REPLACE_SUBFIGURE',
	};
	globalThis.Zotero = win.Zotero;

	// Legacy v1 bookmark JSON (without cropRect / parentBookmarkId) parses cleanly
	const legacyParsed = parseFigureBookmarks(JSON.stringify({
		version: 1,
		items: [{
			id: 'fbm-legacy', sourceKey: 'att:1:PDF1|p:1|fig:fig. 1', item: '1:P1', title: 'Legacy',
			attachment: '1:PDF1', page: 1, pageLabel: '', annotation: '', figure: 'Fig. 1', kind: 'figure',
			caption: 'Cap', category: '', note: '', imageFile: '', width: 800, height: 600, createdAt: 1, updatedAt: 1,
		}],
	}));
	assert.equal(legacyParsed.items.length, 1);

	const figureBookmarks = new FigureBookmarksStore('mem-crop-e2e');
	await figureBookmarks.load();
	const parentToggle = await figureBookmarks.toggle('att:1:PDF1|p:3|fig:fig. 2', {
		item: '1:P1', title: 'Catalysis in Cu<sub>2</sub>O', attachment: '1:PDF1', annotation: '',
		page: 3, pageLabel: '3', figure: 'Fig. 2', kind: 'figure', caption: 'Multi-panel XRD & TEM',
	}, {
		attachmentID: 11, page: 3, figure: 'Fig. 2',
		thumbnailDataUrl: PARENT_PNG_URL, width: 1000, height: 600,
		anchor: { kind: 'figure', pageNumber: 3, rect: [50, 100, 500, 420] },
	});
	await figureBookmarks.update(parentToggle.id, { category: 'TEM' });
	const parentRecordBefore = { ...figureBookmarks.findById(parentToggle.id) };
	const parentImageFile = parentRecordBefore.imageFile;
	const parentImageBytesBefore = new Uint8Array(mem.files.get([...mem.files.keys()].find((k) => k.endsWith(parentImageFile))));

	// Rollback test: if JSON persistence fails during createSubfigure, cropped PNG is cleaned up (zero orphan)
	const filesBeforeFail = new Set(mem.files.keys());
	mem.setFailNextJsonWrite(true);
	const failedSub = await figureBookmarks.createSubfigure({
		parent: parentRecordBefore,
		figure: 'Fig. 2x',
		cropRect: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
		imageDataUrl: SUB_PNG_URL,
		width: 400,
		height: 240,
	});
	assert.equal(failedSub.ok, false);
	await new Promise((r) => setTimeout(r, 10));
	assert.deepEqual([...mem.files.keys()].sort(), [...filesBeforeFail].sort(), 'failed save leaves zero orphan files');

	const navigated = [];
	let snapCalls = 0;
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter().adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.10.0', rootURI: 'chrome://bridgeflow/' });
	kernel.ports.register('pdf-reader', {
		renderEvidencePage: async () => {},
		navigateReaderToFigure: async (attId, anchor) => { navigated.push({ attId, anchor }); return true; },
		renderFigureSnapshot: async () => { snapCalls++; return { url: PARENT_PNG_URL, cropped: true, width: 1000, height: 600 }; },
	});
	t.after(() => kernel.shutdown());

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	await new Promise((r) => setTimeout(r, 15));

	// Open parent figure in lightbox
	page.querySelector('.zbf-fl-card').click();
	await new Promise((r) => setTimeout(r, 15));
	const detail = page.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);

	// 1. Enter crop mode, drag a selection, then press Escape -> cancels crop ONLY without closing lightbox or writing files
	const cropBtn = detail.querySelector('[data-action="crop-subfigure"]');
	assert.ok(cropBtn && !cropBtn.hidden);
	cropBtn.click();
	const overlay = detail.querySelector('.zbf-fl-crop-overlay');
	assert.ok(overlay);
	const cropBox = overlay.querySelector('.zbf-fl-crop-box');
	const values = () => ['x', 'y', 'w', 'h'].map(k => Number(Number(cropBox.getAttribute('data-crop-' + k)).toFixed(5)));
	assert.deepEqual(values(), [0, 0, 1, 1]);
	const reset = detail.querySelector('[data-action="reset-crop"]');
	overlay.setPointerCapture = () => { throw new DOMException('Invalid pointer id', 'NotFoundError'); };
	for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
		const target = cropBox.querySelector('[data-crop-handle="' + handle + '"]');
		const west = handle.includes('w'), north = handle.includes('n');
		const x = west ? 0 : 1000, y = north ? 0 : 600;
		overlay.dispatchEvent({ type: 'pointerdown', target, button: 0, clientX: x, clientY: y });
		doc.dispatchDocEvent({ type: 'pointermove', clientX: west ? 100 : 900, clientY: north ? 60 : 540 });
		doc.dispatchDocEvent({ type: 'pointerup' });
		assert.deepEqual(values(), [west ? .1 : 0, north ? .1 : 0, /[we]/.test(handle) ? .9 : 1, /[ns]/.test(handle) ? .9 : 1], handle);
		reset.click();
		assert.deepEqual(values(), [0, 0, 1, 1]);
	}
	detail.querySelector('[data-aspect="1:1"]').click();
	assert.deepEqual(values(), [.2, 0, .6, 1]);
	overlay.dispatchEvent({ type: 'pointerdown', target: cropBox, button: 0, clientX: 300, clientY: 100 });
	doc.dispatchDocEvent({ type: 'pointermove', clientX: 400, clientY: 100 });
	assert.deepEqual(values(), [.3, 0, .6, 1]);
	doc.dispatchDocEvent({ type: 'pointercancel' });
	assert.deepEqual(values(), [.2, 0, .6, 1]);
	const filesBeforeCancel = mem.files.size;
	overlay.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 100, clientY: 100 });
	doc.dispatchDocEvent({ type: 'pointermove', clientX: 400, clientY: 300 });
	doc.dispatchDocEvent({ type: 'pointerup' });
	assert.deepEqual(values(), [.2, 0, .6, 1], 'matte drag does not replace selection');
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	assert.equal(detail.querySelector('.zbf-fl-crop-overlay'), null, 'Escape exits crop mode');
	assert.ok(page.querySelector('.zbf-fl-detail-backdrop'), 'Escape from crop keeps lightbox open');
	assert.equal(figureBookmarks.count(), 1, 'Cancel saves nothing');
	assert.equal(mem.files.size, filesBeforeCancel, 'Cancel writes zero files');

	// 2. Zoom (150%) + Rotate 90° CW -> enter crop -> drag visual top-left quarter -> confirm save
	detail.querySelector('[data-zoom-step="in"]').click();
	detail.querySelector('[data-zoom-step="in"]').click(); // 150%
	detail.querySelector('[data-action="rotate-image"]').click(); // 90° CW
	cropBtn.click();
	const activeOverlay = detail.querySelector('.zbf-fl-crop-overlay');
	assert.ok(activeOverlay);
	assert.deepEqual(values(), [.3, 0, .4, 1], 'rotated zoom opens on exactly the visible region');
	const labelInput = detail.querySelector('.zbf-fl-crop-label');
	assert.equal(labelInput.value, 'Fig. 2a', 'auto-suggests Fig. 2a');

	// Stage is 1000x600, image 1000x600 at scale=1.5 rotated 90° => visW=900, visH=1500, left=50, top=-450
	// Dragging (50, -450) -> (500, -75) covers visual [0..0.5, 0..0.25]
	activeOverlay.dispatchEvent({ type: 'pointerdown', shiftKey: true, button: 0, clientX: 50, clientY: -450 });
	doc.dispatchDocEvent({ type: 'pointermove', clientX: 500, clientY: -75 });
	doc.dispatchDocEvent({ type: 'pointerup' });

	const confirmBtn = detail.querySelector('[data-action="confirm-crop"]');
	assert.equal(confirmBtn.disabled, false);
	await confirmBtn.click();
	await new Promise((r) => setTimeout(r, 20));

	assert.equal(figureBookmarks.count(), 2, 'creates independent subfigure bookmark');
	const subRec = figureBookmarks.list().find((it) => it.parentBookmarkId === parentToggle.id);
	assert.ok(subRec, 'subfigure references parentBookmarkId');
	assert.equal(subRec.figure, 'Fig. 2a');
	assert.equal(subRec.category, 'TEM');
	assert.equal(subRec.cropRect.rotation, 90);
	assert.notEqual(subRec.imageFile, parentImageFile, 'subfigure has independent PNG file');
	assert.ok(subRec.imageFile.endsWith('.png'));

	// Verify canvas drew rotated 90° crop from exact mapped source coordinates
	assert.ok(canvasOps.length >= 1);
	const lastCrop = canvasOps.at(-1);
	assert.equal(lastCrop.width, 300);
	assert.equal(lastCrop.height, 250);

	// Verify parent record and original image bytes are 100% unchanged (non-destructive)
	const parentRecordAfter = figureBookmarks.findById(parentToggle.id);
	assert.equal(parentRecordAfter.imageFile, parentImageFile);
	assert.equal(parentRecordAfter.figure, 'Fig. 2');
	const parentImageBytesAfter = mem.files.get([...mem.files.keys()].find((k) => k.endsWith(parentImageFile)));
	assert.deepEqual(parentImageBytesAfter, parentImageBytesBefore);

	// Verify natural ordering in gallery: Fig. 2 -> Fig. 2a in same paper
	const cardIds = page.querySelectorAll('.zbf-fl-card').map((c) => c.getAttribute('data-figure-id'));
	assert.deepEqual(cardIds, [parentToggle.id, subRec.id]);
	const subCard = page.querySelector(`[data-figure-id="${subRec.id}"]`);
	assert.equal(subCard.getAttribute('data-subfigure'), 'true');
	assert.ok(subCard.querySelector('.zbf-fl-chip-sub'));

	// 3. Click "查看子图" -> inspect subfigure -> jump back to original parent -> back to subfigure
	const openSubBtn = detail.querySelector('[data-action="open-created-subfigure"]');
	assert.ok(openSubBtn);
	openSubBtn.click();
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(detail.getAttribute('data-figure-id'), subRec.id);
	assert.equal(detail.getAttribute('data-subfigure'), 'true');
	const jumpParentBtn = detail.querySelector('[data-action="jump-parent-figure"]');
	assert.ok(jumpParentBtn, 'subfigure offers jump back to parent figure');
	jumpParentBtn.click();
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(detail.getAttribute('data-figure-id'), parentToggle.id);

	// 4. Create a second subfigure Fig. 2b, delete Fig. 2b -> parent & Fig. 2a stay intact
	const subB = await figureBookmarks.createSubfigure({
		parent: parentRecordAfter,
		figure: 'Fig. 2b',
		cropRect: { x: 0.5, y: 0.5, w: 0.4, h: 0.4 },
		imageDataUrl: SUB_PNG_URL,
		width: 400,
		height: 240,
	});
	assert.equal(subB.ok, true);
	await figureBookmarks.remove(subB.record.id);
	assert.ok(figureBookmarks.findById(parentToggle.id), 'deleting subfigure keeps parent intact');
	assert.ok(figureBookmarks.findById(subRec.id), 'deleting sibling subfigure keeps Fig. 2a intact');

	// 5. Remove original parent figure -> Fig. 2a stays independently usable!
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	await figureBookmarks.remove(parentToggle.id);
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(figureBookmarks.findById(parentToggle.id), undefined);
	assert.ok(figureBookmarks.findById(subRec.id), 'subfigure survives parent deletion');
	assert.ok([...mem.files.keys()].some((k) => k.endsWith(subRec.imageFile)), 'subfigure PNG file survives parent deletion');

	// Open surviving subfigure -> shows parent-removed notice, NEVER calls PDF snapshot upgrade, copies & exports PNG, edits, and jumps to PDF!
	const snapBeforeSubOpen = snapCalls;
	page.querySelector(`[data-figure-id="${subRec.id}"]`).click();
	await new Promise((r) => setTimeout(r, 20));
	const subDetail = page.querySelector('.zbf-fl-detail-backdrop');
	assert.equal(subDetail.getAttribute('data-figure-id'), subRec.id);
	assert.equal(snapCalls, snapBeforeSubOpen, 'subfigure never overwritten by full PDF snapshot');
	const subImg = subDetail.querySelector('.zbf-fl-stage-view').querySelector('img');
	assert.ok(subImg && !subImg.src.includes('FULL_UNCROPPED'), 'subfigure never overwritten by uncropped annotation cache');
	assert.equal(subDetail.querySelector('[data-action="jump-parent-figure"]'), null, 'no broken jump-parent button after parent removed');
	assert.ok(subDetail.querySelector('[data-parent-removed="true"]'));

	// Copy PNG & Download PNG on independent subfigure
	subDetail.querySelector('[data-action="copy-image"]').click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(copiedPayloads.length, 1, 'subfigure PNG copy succeeds independently');

	subDetail.querySelector('[data-action="download-image"]').click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(downloads.length, 1, 'subfigure PNG export succeeds independently');
	assert.match(downloads[0].download, /Fig\._2a.*\.png$/);

	// Edit subfigure note independently
	subDetail.querySelector('textarea').value = 'Standalone panel note';
	subDetail.querySelectorAll('button').find((b) => b.textContent === '保存修改').click();
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(figureBookmarks.findById(subRec.id).note, 'Standalone panel note');

	// Jump back to original PDF anchor independently after parent removal
	subDetail.querySelectorAll('button').find((b) => b.textContent === '返回 PDF 位置').click();
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(navigated.length, 1);
	assert.equal(navigated[0].attId, 11);
	assert.equal(navigated[0].anchor.pageNumber, 3);
});

test('3.10.0 independent setting images.gallery.cropSubfigure: schema, bilingual FTL, dependency independence, live hot-toggle, and roadmap alignment', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	// 1. Prefs schema, prefs.js, prefs.xhtml, bilingual FTL
	const xhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const zhFtl = fs.readFileSync(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'), 'utf8');
	const enFtl = fs.readFileSync(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'), 'utf8');
	const imagesPanel = xhtml.match(/<html:section id="zbf-panel-images"[\s\S]*?<\/html:section>/)?.[0] || '';

	assert.ok('images.gallery.cropSubfigure' in PREF_SCHEMA);
	assert.ok(prefsJs.includes('"extensions.zotero.bridgeflow.images.gallery.cropSubfigure"'));
	assert.match(imagesPanel, /id="zbf-chk-images-crop-subfigure"[^>]*preference="extensions\.zotero\.bridgeflow\.images\.gallery\.cropSubfigure"/);
	for (const key of ['zbf-pref-images-crop-subfigure', 'zbf-desc-images-crop-subfigure']) {
		assert.ok(zhFtl.includes(`${key} =`), `Missing zh-CN FTL: ${key}`);
		assert.ok(enFtl.includes(`${key} =`), `Missing en-US FTL: ${key}`);
	}

	// 2. Dependency independence from Workspace
	const { doc: prefDoc, makeEl } = createCropDomEnv(new Map(), 'en-US');
	const subGallery = makeEl('div'); subGallery.id = 'zbf-sub-images-gallery';
	const chkCrop = makeEl('checkbox'); chkCrop.id = 'zbf-chk-images-crop-subfigure';
	subGallery.appendChild(chkCrop);
	prefDoc.body.appendChild(subGallery);

	const prefs = new UnifiedPrefService({ adapter: createMemoryPrefAdapter().adapter });
	prefs.seedDefaults();
	prefs.set('modules.workspace.enable', false);
	prefs.set('workspace.research.enable', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkCrop.disabled, false);

	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkCrop.disabled, true);
	prefs.set('workspace.research.figures', true);
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(prefDoc, prefs);
	assert.equal(chkCrop.disabled, true);

	// 3. Live hot-disable during active crop mode in open lightbox (en-US UI)
	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'Hot Crop Paper', getAttachments: () => [2] };
	const pdf = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, isPDFAttachment: () => true };
	const { win, doc } = createCropDomEnv(new Map([[1, paper], [2, pdf]]), 'en-US');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-hot-crop');
	await figureBookmarks.load();
	const parent = await figureBookmarks.toggle('att:1:PDF1|p:1|fig:fig. 1', {
		item: '1:P1', title: 'Hot Crop Paper', attachment: '1:PDF1', annotation: '',
		page: 1, pageLabel: '', figure: 'Fig. 1', kind: 'figure', caption: 'Full figure',
	}, { attachmentID: 2, page: 1, figure: 'Fig. 1', thumbnailDataUrl: PARENT_PNG_URL, width: 1000, height: 600 });
	await figureBookmarks.createSubfigure({
		parent: figureBookmarks.findById(parent.id),
		figure: 'Fig. 1a',
		cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 },
		imageDataUrl: SUB_PNG_URL,
		width: 500,
		height: 300,
	});

	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter().adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.10.0', rootURI: 'chrome://bridgeflow/' });
	t.after(() => kernel.shutdown());
	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const page = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	await new Promise((r) => setTimeout(r, 15));

	// Open parent, enter crop mode
	page.querySelector(`[data-figure-id="${parent.id}"]`).click();
	await new Promise((r) => setTimeout(r, 15));
	const detail = page.querySelector('.zbf-fl-detail-backdrop');
	const cropBtn = detail.querySelector('[data-action="crop-subfigure"]');
	assert.equal(cropBtn.hidden, false);
	assert.equal(cropBtn.textContent, 'Crop');
	cropBtn.click();
	assert.ok(detail.querySelector('.zbf-fl-crop-overlay'));

	// Hot-disable while cropping -> cancels overlay cleanly, hides crop button, preserves existing subfigure!
	kernel.prefs.set('images.gallery.cropSubfigure', false);
	assert.equal(detail.querySelector('.zbf-fl-crop-overlay'), null);
	assert.equal(cropBtn.hidden, true);
	assert.equal(figureBookmarks.count(), 2, 'hot-disable preserves existing subfigures');
	assert.equal(page.querySelectorAll('.zbf-fl-card').length, 2, 'existing subfigure stays visible in gallery');

	// Hot re-enable restores crop button live
	kernel.prefs.set('images.gallery.cropSubfigure', true);
	assert.equal(cropBtn.hidden, false);

	// 4. Roadmap status & no multi-image comparison
	const roadmap = fs.readFileSync(path.join(ROOT, 'docs/research-image-roadmap.md'), 'utf8');
	assert.ok(roadmap.includes('3.10.0'));
	assert.match(roadmap, /绝不开发或规划「多图对比」及「固定图片对比」/);
});
