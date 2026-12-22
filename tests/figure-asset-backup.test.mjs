import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { ImagesDomainModule } from '../src/domains/images/module.ts';
import { FIGURE_ASSET_BACKUP_MODAL_ID } from '../src/domains/images/backup-modal.ts';
import { FigureBookmarksStore } from '../src/services/figure-bookmarks-store.ts';
import { ResearchStore } from '../src/services/research-data-store.ts';
import { sha256Hex, sha256HexSync } from '../src/services/figure-backup-crypto.ts';
import {
	exportFigureAssetBackup,
	inspectFigureAssetBackup,
	restoreFigureAssetBackup,
} from '../src/services/figure-backup-service.ts';

const PNG_A_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
const PNG_B_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
const PNG_C_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_A_URL = `data:image/png;base64,${PNG_A_B64}`;
const PNG_B_URL = `data:image/png;base64,${PNG_B_B64}`;
const PNG_C_URL = `data:image/png;base64,${PNG_C_B64}`;

function createMemoryIOUtils() {
	const files = new Map();
	let failWritePredicate = null;
	let failWriteUTF8Predicate = null;
	return {
		files,
		setFailWrite(predicate) { failWritePredicate = predicate; },
		setFailWriteUTF8(predicate) { failWriteUTF8Predicate = predicate; },
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error(`ENOENT: ${p}`);
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) {
				if (failWriteUTF8Predicate && failWriteUTF8Predicate(p)) {
					throw new Error(`WRITE_UTF8_FAIL: ${p}`);
				}
				files.set(p, String(text));
			},
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error(`ENOENT: ${p}`);
				return raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(Buffer.from(String(raw), 'utf8'));
			},
			async write(p, bytes) {
				if (failWritePredicate && failWritePredicate(p)) {
					throw new Error(`WRITE_BIN_FAIL: ${p}`);
				}
				files.set(p, new Uint8Array(bytes));
			},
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
					if (key === prefix || key.startsWith(prefix)) {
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
				const prefix = String(token).slice(0, String(token).lastIndexOf(':'));
				observers.get(prefix)?.delete(token);
			},
		},
	};
}

function createFakeDomWindow(opts = {}) {
	const locale = opts.locale ?? 'zh-CN';
	const libraryID = opts.libraryID ?? 1;
	const itemsByLibKey = opts.itemsByLibKey ?? new Map();
	const docListeners = new Map();

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let text = '';
		let value = '';
		const el = {
			nodeType: 1,
			tagName: String(tag).toUpperCase(),
			ownerDocument: null,
			parentElement: null,
			id: '',
			type: '',
			className: '',
			placeholder: '',
			hidden: false,
			disabled: false,
			children,
			get value() { return value; },
			set value(v) { value = String(v ?? ''); },
			get textContent() {
				if (children.length) return text + children.map((c) => c.textContent).join('');
				return text;
			},
			set textContent(v) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = String(v ?? '');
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
			addEventListener(type, fn, options) {
				if (options?.signal?.aborted) return;
				const list = listeners.get(type) ?? [];
				list.push(fn);
				listeners.set(type, list);
				if (options?.signal) {
					options.signal.addEventListener('abort', () => el.removeEventListener(type, fn), { once: true });
				}
			},
			removeEventListener(type, fn) {
				const list = listeners.get(type);
				if (!list) return;
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			dispatchEvent(ev) {
				const event = { target: el, defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, ...ev };
				for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
				return event;
			},
			click() {
				if (el.disabled) return null;
				return el.dispatchEvent({ type: 'click' });
			},
			querySelectorAll(sel) {
				const out = [];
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
						if (matchOne(c, sel)) out.push(c);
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
		createElementNS(_ns, tag) { return makeEl(tag); },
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
		addEventListener(type, fn, options) {
			if (options?.signal?.aborted) return;
			const list = docListeners.get(type) ?? [];
			list.push(fn);
			docListeners.set(type, list);
			if (options?.signal) {
				options.signal.addEventListener('abort', () => doc.removeEventListener(type, fn), { once: true });
			}
		},
		removeEventListener(type, fn) {
			const list = docListeners.get(type);
			if (!list) return;
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		dispatchDocEvent(ev) {
			const event = { defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, ...ev };
			for (const fn of [...(docListeners.get(event.type) ?? [])]) fn(event);
			return event;
		},
	};
	doc.documentElement = makeEl('html');
	doc.head = makeEl('head');
	doc.body = makeEl('body');
	doc.documentElement.append(doc.head, doc.body);

	const win = {
		document: doc,
		closed: false,
		AbortController,
		ZoteroPane: {
			getSelectedLibraryIDs: () => [libraryID],
		},
		Zotero: {
			locale,
			Libraries: {
				userLibraryID: 1,
				get: (id) => (id === libraryID || id === 1 ? { libraryID: id, libraryType: id === 1 ? 'user' : 'group', groupID: id === 1 ? 0 : id * 100 } : null),
			},
			Users: {
				getCurrentUserID: () => opts.userID ?? 777,
			},
			Items: {
				getByLibraryAndKey: (lib, key) => itemsByLibKey.get(`${lib}:${key}`) ?? null,
			},
		},
	};
	doc.defaultView = win;
	return { win, doc };
}

function withEnv(memIO, extraGlobals, fn) {
	const prevIO = globalThis.IOUtils;
	const prevPath = globalThis.PathUtils;
	const prevZotero = globalThis.Zotero;
	globalThis.IOUtils = memIO.io;
	globalThis.PathUtils = { join: (...parts) => parts.join('/') };
	if (extraGlobals && 'Zotero' in extraGlobals) {
		globalThis.Zotero = extraGlobals.Zotero;
	}
	return Promise.resolve().then(fn).finally(() => {
		globalThis.IOUtils = prevIO;
		globalThis.PathUtils = prevPath;
		globalThis.Zotero = prevZotero;
	});
}

function waitTick(ms = 25) {
	return new Promise((r) => setTimeout(r, ms));
}

async function seedRichStore(store, libraryID = 1) {
	const lib = String(libraryID);
	await store.toggle(`att:${lib}:ATT1|p:2|fig:fig. 1`, {
		item: `${lib}:P1`, title: 'Catalyst Study', attachment: `${lib}:ATT1`, annotation: '',
		page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure', caption: 'XPS overview',
	}, { thumbnailDataUrl: PNG_A_URL, width: 1200, height: 800 });

	await store.toggle(`att:${lib}:ATT2|p:4|fig:fig. 2`, {
		item: `${lib}:P2`, title: 'Battery Study', attachment: `${lib}:ATT2`, annotation: '',
		page: 4, pageLabel: '4', figure: 'Fig. 2', kind: 'figure', caption: 'Cycling curve',
	}, { thumbnailDataUrl: PNG_B_URL, width: 1000, height: 600 });

	const fig1 = store.list().find((b) => b.figure === 'Fig. 1');
	const fig2 = store.list().find((b) => b.figure === 'Fig. 2');
	await store.update(fig1.id, { category: 'Spectra', note: 'Keep for intro' });

	const sub1 = await store.createSubfigure({
		parent: {
			id: fig1.id, item: fig1.item, title: fig1.title, attachment: fig1.attachment,
			annotation: '', page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure',
			caption: 'XPS overview', category: 'Spectra',
		},
		figure: 'Fig. 1a',
		note: 'Panel A zoom',
		cropRect: { x: 0.05, y: 0.1, w: 0.4, h: 0.45 },
		imageDataUrl: PNG_C_URL,
		width: 480,
		height: 360,
	});
	assert.equal(sub1.ok, true);

	// Standalone subfigure whose parent was later deleted
	const subOrphan = await store.createSubfigure({
		parent: {
			id: fig2.id, item: fig2.item, title: fig2.title, attachment: fig2.attachment,
			annotation: '', page: 4, pageLabel: '4', figure: 'Fig. 2', kind: 'figure',
			caption: 'Cycling curve', category: 'Electrochem',
		},
		figure: 'Fig. 2b',
		cropRect: { x: 0.5, y: 0.1, w: 0.45, h: 0.8 },
		imageDataUrl: PNG_B_URL,
		width: 450,
		height: 480,
	});
	assert.equal(subOrphan.ok, true);
	await store.remove(fig2.id);

	const alb1 = await store.createAlbum({ name: 'Grant Proposals', description: 'Key panels' });
	const alb2 = await store.createAlbum({ name: 'Methods Review' });
	assert.equal(alb1.ok, true);
	assert.equal(alb2.ok, true);
	await store.addBookmarksToAlbum([fig1.id, sub1.record.id], alb1.album.id);
	await store.addBookmarksToAlbum([subOrphan.record.id], alb2.album.id);

	return {
		fig1: store.findById(fig1.id),
		sub1: store.findById(sub1.record.id),
		subOrphan: store.findById(subOrphan.record.id),
		alb1: alb1.album,
		alb2: alb2.album,
	};
}

test('SHA-256 fallback matches Node native crypto bit-for-bit', async () => {
	const samples = [
		new Uint8Array(0),
		new TextEncoder().encode('zotero-bridgeflow-figure-assets'),
		new Uint8Array(Buffer.from(PNG_A_B64, 'base64')),
		new Uint8Array(Array.from({ length: 1024 }, (_, i) => (i * 37) & 0xff)),
	];
	for (const buf of samples) {
		const expected = crypto.createHash('sha256').update(buf).digest('hex');
		assert.equal(sha256HexSync(buf), expected);
		assert.equal(await sha256Hex(buf), expected);
	}
});

test('export directory bundle includes SHA-256 manifest, originals, subfigures, and albums; preflight passes', async () => {
	const memIO = createMemoryIOUtils();
	await withEnv(memIO, { Zotero: undefined }, async () => {
		const srcStore = new FigureBookmarksStore('/cache-src');
		const seeded = await seedRichStore(srcStore, 1);

		const exp = await exportFigureAssetBackup(srcStore, '/backups/b1', {
			pluginVersion: '3.13.0',
			libraryID: 1,
			libraryKey: 'user:777:lib:1',
		});
		assert.equal(exp.ok, true);
		assert.ok(exp.manifest);
		assert.equal(exp.manifest.format, 'zotero-bridgeflow-figure-assets');
		assert.equal(exp.manifest.schemaVersion, 1);
		assert.deepEqual(exp.manifest.library.libraryIDs, [1]);
		assert.equal(exp.manifest.library.primaryLibraryID, 1);
		assert.equal(exp.manifest.library.libraryKey, 'user:777:lib:1');
		assert.deepEqual(exp.manifest.counts, {
			totalBookmarks: 3,
			originals: 1,
			subfigures: 2,
			albums: 2,
			imageFiles: 3,
		});
		assert.equal(exp.manifest.files.length, 4); // figure-bookmarks.json + 3 images

		// Verify every manifest entry hash against raw stored bytes using node:crypto
		for (const entry of exp.manifest.files) {
			const full = `/backups/b1/${entry.path}`;
			assert.equal(memIO.files.has(full), true);
			const raw = await memIO.io.read(full);
			assert.equal(raw.byteLength, entry.bytes);
			assert.equal(crypto.createHash('sha256').update(raw).digest('hex'), entry.sha256);
		}

		// Read-only preflight into an empty same-library store does not mutate store
		const dstStore = new FigureBookmarksStore('/cache-dst');
		const pf = await inspectFigureAssetBackup(dstStore, '/backups/b1', {
			targetLibraryID: 1,
			targetLibraryKey: 'user:777:lib:1',
		});
		assert.equal(pf.ok, true);
		assert.equal(pf.canRestore, true);
		assert.equal(pf.crossLibraryRejected, false);
		assert.equal(pf.verifiedFiles, 4);
		assert.equal(pf.totalFiles, 4);
		assert.deepEqual(pf.preview, {
			originalsAdded: 1,
			subfiguresAdded: 2,
			bookmarksSkipped: 0,
			albumsAdded: 2,
			albumsSkipped: 0,
			albumLinksRestored: 0,
			imagesToWrite: 3,
			imagesReused: 0,
			imagesHealed: 0,
		});
		assert.equal(dstStore.count(), 0);
		assert.ok(seeded.sub1.parentBookmarkId);
		assert.ok(seeded.subOrphan.parentBookmarkId);
		assert.equal(srcStore.findById(seeded.subOrphan.parentBookmarkId), undefined);
	});
});

test('preflight and restore reject tampered files, corruption, and path traversal attacks without writing', async () => {
	const memIO = createMemoryIOUtils();
	await withEnv(memIO, { Zotero: undefined }, async () => {
		const srcStore = new FigureBookmarksStore('/cache-sec-src');
		const seeded = await seedRichStore(srcStore, 1);
		const exp = await exportFigureAssetBackup(srcStore, '/backups/clean', { libraryID: 1 });
		assert.equal(exp.ok, true);

		const dstStore = new FigureBookmarksStore('/cache-sec-dst');

		// Helper to clone clean bundle to a test dir
		const cloneBundle = (dir) => {
			for (const [k, v] of memIO.files.entries()) {
				if (k.startsWith('/backups/clean/')) {
					const suffix = k.slice('/backups/clean/'.length);
					memIO.files.set(`${dir}/${suffix}`, v instanceof Uint8Array ? new Uint8Array(v) : v);
				}
			}
		};

		// 1. Flip 1 byte in an image PNG -> sha256_mismatch
		cloneBundle('/backups/tamper-img');
		const imgPath = `/backups/tamper-img/figure-images/${seeded.fig1.imageFile}`;
		const imgBytes = new Uint8Array(memIO.files.get(imgPath));
		imgBytes[imgBytes.length - 1] ^= 0x01;
		memIO.files.set(imgPath, imgBytes);
		const resImg = await restoreFigureAssetBackup(dstStore, '/backups/tamper-img', { targetLibraryID: 1 });
		assert.equal(resImg.ok, false);
		assert.equal(resImg.preflight.issues.some((i) => i.code === 'sha256_mismatch'), true);
		assert.equal(dstStore.count(), 0);

		// 2. Flip 1 byte in figure-bookmarks.json -> sha256_mismatch
		cloneBundle('/backups/tamper-json');
		const jsonBytes = new Uint8Array(memIO.files.get('/backups/tamper-json/figure-bookmarks.json'));
		const idx = jsonBytes.indexOf('K'.charCodeAt(0));
		assert.ok(idx >= 0);
		jsonBytes[idx] = 'k'.charCodeAt(0);
		memIO.files.set('/backups/tamper-json/figure-bookmarks.json', jsonBytes);
		const resJson = await inspectFigureAssetBackup(dstStore, '/backups/tamper-json', { targetLibraryID: 1 });
		assert.equal(resJson.canRestore, false);
		assert.equal(resJson.issues.some((i) => i.code === 'sha256_mismatch'), true);

		// 3. Size mismatch (append 1 byte) -> size_mismatch
		cloneBundle('/backups/tamper-size');
		const origPng = memIO.files.get(`/backups/tamper-size/figure-images/${seeded.fig1.imageFile}`);
		const grown = new Uint8Array(origPng.byteLength + 1);
		grown.set(origPng);
		memIO.files.set(`/backups/tamper-size/figure-images/${seeded.fig1.imageFile}`, grown);
		const resSize = await inspectFigureAssetBackup(dstStore, '/backups/tamper-size', { targetLibraryID: 1 });
		assert.equal(resSize.canRestore, false);
		assert.equal(resSize.issues.some((i) => i.code === 'size_mismatch'), true);

		// 4. Missing file -> missing_file
		cloneBundle('/backups/missing-img');
		memIO.files.delete(`/backups/missing-img/figure-images/${seeded.sub1.imageFile}`);
		const resMissing = await inspectFigureAssetBackup(dstStore, '/backups/missing-img', { targetLibraryID: 1 });
		assert.equal(resMissing.canRestore, false);
		assert.equal(resMissing.issues.some((i) => i.code === 'missing_file'), true);

		// 5. Missing manifest -> missing_manifest
		const resNoManifest = await inspectFigureAssetBackup(dstStore, '/backups/nonexistent', { targetLibraryID: 1 });
		assert.equal(resNoManifest.canRestore, false);
		assert.equal(resNoManifest.issues.some((i) => i.code === 'missing_manifest'), true);

		// 6. Path traversal vectors in manifest.files -> path_traversal
		const traversalPaths = [
			'../secret.png',
			'figure-images/../secret.png',
			'figure-images/sub/a.png',
			'figure-images\\a.png',
			'C:/Windows/win.ini',
			'/etc/passwd',
		];
		for (let i = 0; i < traversalPaths.length; i += 1) {
			const dir = `/backups/trav-${i}`;
			cloneBundle(dir);
			const manifest = JSON.parse(memIO.files.get(`${dir}/manifest.json`));
			manifest.files.push({ path: traversalPaths[i], sha256: '0'.repeat(64), bytes: 4 });
			memIO.files.set(`${dir}/manifest.json`, JSON.stringify(manifest));
			const resTrav = await restoreFigureAssetBackup(dstStore, dir, { targetLibraryID: 1 });
			assert.equal(resTrav.ok, false, `Expected traversal rejection for ${traversalPaths[i]}`);
			assert.equal(resTrav.preflight.issues.some((it) => it.code === 'path_traversal'), true);
			assert.equal(dstStore.count(), 0);
		}

		// 7. Path traversal inside figure-bookmarks.json imageFile with matching forged SHA-256
		cloneBundle('/backups/trav-bookmark');
		const badData = JSON.parse(Buffer.from(memIO.files.get('/backups/trav-bookmark/figure-bookmarks.json')).toString('utf8'));
		badData.items[0].imageFile = '../escape.png';
		const badBytes = new TextEncoder().encode(JSON.stringify(badData, null, 2));
		memIO.files.set('/backups/trav-bookmark/figure-bookmarks.json', badBytes);
		const badManifest = JSON.parse(memIO.files.get('/backups/trav-bookmark/manifest.json'));
		const dataEntry = badManifest.files.find((f) => f.path === 'figure-bookmarks.json');
		dataEntry.bytes = badBytes.byteLength;
		dataEntry.sha256 = crypto.createHash('sha256').update(badBytes).digest('hex');
		memIO.files.set('/backups/trav-bookmark/manifest.json', JSON.stringify(badManifest));
		const resBadRec = await restoreFigureAssetBackup(dstStore, '/backups/trav-bookmark', { targetLibraryID: 1 });
		assert.equal(resBadRec.ok, false);
		assert.equal(resBadRec.preflight.issues.some((it) => it.code === 'path_traversal'), true);
		assert.equal(dstStore.count(), 0);
	});
});

test('cross-library backups are strictly rejected across libraryID, libraryKey, multi-library, and foreign Zotero items', async () => {
	const memIO = createMemoryIOUtils();
	await withEnv(memIO, { Zotero: undefined }, async () => {
		// Export from Library 2 (Group)
		const lib2Store = new FigureBookmarksStore('/cache-lib2');
		await seedRichStore(lib2Store, 2);
		const exp2 = await exportFigureAssetBackup(lib2Store, '/backups/lib2', {
			libraryID: 2,
			libraryKey: 'group:200',
		});
		assert.equal(exp2.ok, true);

		// Restore into Library 1 -> REJECTED
		const lib1Store = new FigureBookmarksStore('/cache-lib1');
		const r1 = await restoreFigureAssetBackup(lib1Store, '/backups/lib2', {
			targetLibraryID: 1,
			targetLibraryKey: 'user:777:lib:1',
		});
		assert.equal(r1.ok, false);
		assert.equal(r1.preflight.crossLibraryRejected, true);
		assert.equal(r1.preflight.issues.some((i) => i.code === 'cross_library'), true);
		assert.equal(lib1Store.count(), 0);

		// Export from Library 1 user:1001, restore into Library 1 user:2002 -> REJECTED
		const userAStore = new FigureBookmarksStore('/cache-userA');
		await seedRichStore(userAStore, 1);
		const expA = await exportFigureAssetBackup(userAStore, '/backups/userA', {
			libraryID: 1,
			libraryKey: 'user:1001:lib:1',
		});
		assert.equal(expA.ok, true);
		const rKeyMismatch = await restoreFigureAssetBackup(lib1Store, '/backups/userA', {
			targetLibraryID: 1,
			targetLibraryKey: 'user:2002:lib:1',
		});
		assert.equal(rKeyMismatch.ok, false);
		assert.equal(rKeyMismatch.preflight.crossLibraryRejected, true);

		// Foreign Zotero host library (same numeric libraryID=1, no libraryKey, but items do not exist in host!) -> REJECTED
		const foreignHost = createFakeDomWindow({
			libraryID: 1,
			userID: 0,
			itemsByLibKey: new Map([['1:OTHER_PAPER', { id: 99, deleted: false }]]),
		});
		const expNoKey = await exportFigureAssetBackup(userAStore, '/backups/nokey', { libraryID: 1 });
		assert.equal(expNoKey.ok, true);
		const rForeignHost = await restoreFigureAssetBackup(lib1Store, '/backups/nokey', {
			win: foreignHost.win,
		});
		assert.equal(rForeignHost.ok, false);
		assert.equal(rForeignHost.preflight.crossLibraryRejected, true);

		// Multi-library backup [1, 2] -> REJECTED
		const mixStore = new FigureBookmarksStore('/cache-mix');
		await mixStore.toggle('att:1:A1|p:1|fig:fig. 1', {
			item: '1:P1', title: 'Lib1', attachment: '1:A1', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 1', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_A_URL, width: 100, height: 100 });
		await mixStore.toggle('att:2:A2|p:1|fig:fig. 2', {
			item: '2:P2', title: 'Lib2', attachment: '2:A2', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 2', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_B_URL, width: 100, height: 100 });
		const expMix = await exportFigureAssetBackup(mixStore, '/backups/mix', { libraryID: 1 });
		assert.equal(expMix.ok, true);
		const rMix = await restoreFigureAssetBackup(lib1Store, '/backups/mix', { targetLibraryID: 1 });
		assert.equal(rMix.ok, false);
		assert.equal(rMix.preflight.crossLibraryRejected, true);
	});
});

test('same-library lossless merge preserves local data, merges originals/subfigures/albums, handles collisions, and heals missing images', async () => {
	const memIO = createMemoryIOUtils();
	await withEnv(memIO, { Zotero: undefined }, async () => {
		const srcStore = new FigureBookmarksStore('/cache-m-src');
		const seeded = await seedRichStore(srcStore, 1);
		const exp = await exportFigureAssetBackup(srcStore, '/backups/merge1', {
			libraryID: 1,
			libraryKey: 'user:777:lib:1',
		});
		assert.equal(exp.ok, true);

		// Local store already has:
		// - Fig. 1 with local custom note & category (and missing image file on disk!)
		// - An extra local-only bookmark Fig. 9
		// - An album with same normalized name "  grant   proposals " under a different ID
		// - A colliding image filename matching sub1.imageFile with DIFFERENT bytes!
		const localStore = new FigureBookmarksStore('/cache-m-local');
		await localStore.toggle('att:1:ATT1|p:2|fig:fig. 1', {
			item: '1:P1', title: 'Catalyst Study', attachment: '1:ATT1', annotation: '',
			page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure', caption: 'XPS overview',
		}, { thumbnailDataUrl: PNG_A_URL, width: 1200, height: 800 });
		const localFig1 = localStore.list().find((b) => b.figure === 'Fig. 1');
		await localStore.update(localFig1.id, { category: 'LocalCat', note: 'My local edits must survive' });
		// Simulate missing local image for localFig1 (should heal from backup!)
		await localStore.images.remove(localFig1.imageFile);

		await localStore.toggle('att:1:ATT9|p:1|fig:fig. 9', {
			item: '1:P9', title: 'Local Only Paper', attachment: '1:ATT9', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 9', kind: 'figure', caption: 'Stay untouched',
		}, { thumbnailDataUrl: PNG_B_URL, width: 800, height: 600 });

		const localAlb = await localStore.createAlbum({ name: '  grant   proposals ' });
		assert.equal(localAlb.ok, true);

		// Plant a colliding image file under seeded.sub1.imageFile with different bytes
		const collidingBytes = new Uint8Array(Buffer.from(PNG_A_B64, 'base64'));
		await localStore.images.writeBytes(seeded.sub1.imageFile, collidingBytes);

		const res = await restoreFigureAssetBackup(localStore, '/backups/merge1', {
			targetLibraryID: 1,
			targetLibraryKey: 'user:777:lib:1',
		});
		assert.equal(res.ok, true);
		assert.equal(res.rolledBack, false);
		assert.equal(res.summary.originalsAdded, 0); // Fig. 1 already existed!
		assert.equal(res.summary.subfiguresAdded, 2); // Fig. 1a + Fig. 2b added
		assert.equal(res.summary.bookmarksSkipped, 1); // Fig. 1 skipped (not duplicated)
		assert.equal(res.summary.albumsAdded, 1); // Methods Review added; Grant Proposals matched by name!
		assert.equal(res.summary.albumsSkipped, 1);
		assert.equal(res.summary.albumLinksRestored, 1); // localFig1 gained localAlb.album.id link!
		assert.equal(res.summary.imagesHealed, 1);

		// Verify total items = 4 (Fig. 1, Fig. 9, Fig. 1a, Fig. 2b)
		assert.equal(localStore.count(), 4);
		// Verify local edits on Fig. 1 survived untouched & image healed & album linked
		const mergedFig1 = localStore.findById(localFig1.id);
		assert.equal(mergedFig1.category, 'LocalCat');
		assert.equal(mergedFig1.note, 'My local edits must survive');
		assert.equal(await localStore.images.exists(mergedFig1.imageFile), true);
		assert.deepEqual(mergedFig1.albumIds, [localAlb.album.id]);

		// Verify subfigure Fig. 1a remapped parentBookmarkId to localFig1.id and got non-colliding image filename!
		const mergedSub1 = localStore.list().find((b) => b.figure === 'Fig. 1a');
		assert.ok(mergedSub1);
		assert.equal(mergedSub1.parentBookmarkId, localFig1.id);
		assert.deepEqual(mergedSub1.albumIds, [localAlb.album.id]);
		assert.notEqual(mergedSub1.imageFile, seeded.sub1.imageFile);
		assert.equal(await localStore.images.exists(mergedSub1.imageFile), true);
		// Colliding original local file was NOT overwritten!
		assert.deepEqual(await localStore.images.readBytes(seeded.sub1.imageFile), collidingBytes);

		// Verify standalone subfigure Fig. 2b & Methods Review album preserved
		const mergedOrphan = localStore.list().find((b) => b.figure === 'Fig. 2b');
		assert.ok(mergedOrphan);
		assert.equal(mergedOrphan.parentBookmarkId, undefined);
		assert.equal(localStore.listAlbums().length, 2);

		// Pre-restore .bak snapshot exists
		assert.equal(memIO.files.has('/cache-m-local/reading/figure-bookmarks.bak.json'), true);
	});
});

test('restore rolls back cleanly on image write failure, JSON commit failure, and TOCTOU tampering', async () => {
	const memIO = createMemoryIOUtils();
	await withEnv(memIO, { Zotero: undefined }, async () => {
		const srcStore = new FigureBookmarksStore('/cache-rb-src');
		await seedRichStore(srcStore, 1);
		await exportFigureAssetBackup(srcStore, '/backups/rb1', { libraryID: 1 });

		// 1. Fail on 2nd image write -> 1st newly written image must be rolled back!
		const storeA = new FigureBookmarksStore('/cache-rb-a');
		await storeA.toggle('att:1:LOCAL|p:1|fig:fig. 0', {
			item: '1:L0', title: 'Local', attachment: '1:LOCAL', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 0', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_A_URL, width: 100, height: 100 });
		const existingFile = storeA.list()[0].imageFile;
		const beforeKeysA = [...memIO.files.keys()].filter((k) => k.startsWith('/cache-rb-a/figure-images/'));

		let imgWrites = 0;
		memIO.setFailWrite((p) => {
			if (!p.startsWith('/cache-rb-a/figure-images/')) return false;
			imgWrites += 1;
			return imgWrites === 2;
		});
		const failImg = await restoreFigureAssetBackup(storeA, '/backups/rb1', { targetLibraryID: 1 });
		memIO.setFailWrite(null);

		assert.equal(failImg.ok, false);
		assert.equal(failImg.rolledBack, true);
		assert.equal(storeA.count(), 1);
		assert.equal(await storeA.images.exists(existingFile), true);
		const afterKeysA = [...memIO.files.keys()].filter((k) => k.startsWith('/cache-rb-a/figure-images/'));
		assert.deepEqual(afterKeysA, beforeKeysA);

		// 2. Fail on final figure-bookmarks.json save -> all newly written images deleted & store untouched!
		const storeB = new FigureBookmarksStore('/cache-rb-b');
		await storeB.toggle('att:1:LOCALB|p:1|fig:fig. 0', {
			item: '1:L0', title: 'LocalB', attachment: '1:LOCALB', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 0', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_A_URL, width: 100, height: 100 });
		const beforeKeysB = [...memIO.files.keys()].filter((k) => k.startsWith('/cache-rb-b/figure-images/'));
		const beforeJsonB = memIO.files.get('/cache-rb-b/reading/figure-bookmarks.json');

		memIO.setFailWriteUTF8((p) => p === '/cache-rb-b/reading/figure-bookmarks.json');
		const failCommit = await restoreFigureAssetBackup(storeB, '/backups/rb1', { targetLibraryID: 1 });
		memIO.setFailWriteUTF8(null);

		assert.equal(failCommit.ok, false);
		assert.equal(failCommit.rolledBack, true);
		assert.equal(storeB.count(), 1);
		assert.equal(memIO.files.get('/cache-rb-b/reading/figure-bookmarks.json'), beforeJsonB);
		assert.equal(memIO.files.has('/cache-rb-b/reading/figure-bookmarks.bak.json'), true);
		const afterKeysB = [...memIO.files.keys()].filter((k) => k.startsWith('/cache-rb-b/figure-images/'));
		assert.deepEqual(afterKeysB, beforeKeysB);

		// 3. TOCTOU tampering after passing preflight -> restore re-verifies and aborts with zero writes
		const storeC = new FigureBookmarksStore('/cache-rb-c');
		const pfBefore = await inspectFigureAssetBackup(storeC, '/backups/rb1', { targetLibraryID: 1 });
		assert.equal(pfBefore.canRestore, true);
		const anyImgKey = [...memIO.files.keys()].find((k) => k.startsWith('/backups/rb1/figure-images/'));
		const tampered = new Uint8Array(memIO.files.get(anyImgKey));
		tampered[0] ^= 0xff;
		memIO.files.set(anyImgKey, tampered);
		const toctouRes = await restoreFigureAssetBackup(storeC, '/backups/rb1', { targetLibraryID: 1 });
		assert.equal(toctouRes.ok, false);
		assert.equal(toctouRes.rolledBack, false);
		assert.equal(toctouRes.preflight.issues.some((i) => i.code === 'sha256_mismatch'), true);
		assert.equal(storeC.count(), 0);
	});
});

test('standalone Spotlight command reads images.gallery.assetBackup, hot-disables modal, and works bilingually', async () => {
	const memIO = createMemoryIOUtils();
	const prefMem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.modules.images.enable': true,
		'extensions.zotero.bridgeflow.workspace.research.figures': true,
		'extensions.zotero.bridgeflow.images.gallery.assetBackup': true,
	});
	const hostItems = new Map([
		['1:P1', { id: 1, deleted: false }],
		['1:ATT1', { id: 11, deleted: false }],
		['1:P2', { id: 2, deleted: false }],
		['1:ATT2', { id: 21, deleted: false }],
	]);
	const { win: zhWin, doc: zhDoc } = createFakeDomWindow({ locale: 'zh-CN', libraryID: 1, userID: 777, itemsByLibKey: hostItems });
	const { win: enWin, doc: enDoc } = createFakeDomWindow({ locale: 'en-US', libraryID: 1, userID: 777, itemsByLibKey: hostItems });

	await withEnv(memIO, {
		Zotero: {
			...zhWin.Zotero,
			Prefs: prefMem.adapter,
			getMainWindows: () => [zhWin],
			getMainWindow: () => zhWin,
		},
	}, async () => {
		const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });
		const store = new FigureBookmarksStore('/cache-ui-src');
		const research = new ResearchStore('/cache-ui-src');
		await seedRichStore(store, 1);

		const imagesMod = new ImagesDomainModule(kernel, { figureBookmarks: store, research }, null);
		await imagesMod.start();

		// 1. Standalone Spotlight command visible in zh-CN & en-US
		const zhCmds = kernel.commands.query('备份', zhWin);
		const zhBackupCmd = zhCmds.find((c) => c.id === 'cmd:images-asset-backup');
		assert.ok(zhBackupCmd);
		assert.match(zhBackupCmd.title, /科研图像独立备份与恢复/);

		globalThis.Zotero.locale = 'en-US';
		const enCmds = kernel.commands.query('backup', enWin);
		const enBackupCmd = enCmds.find((c) => c.id === 'cmd:images-asset-backup');
		assert.ok(enBackupCmd);
		assert.match(enBackupCmd.title, /Figure assets backup & restore/);
		globalThis.Zotero.locale = 'zh-CN';

		// 2. Execute Spotlight command -> opens modal and exports bundle
		await zhBackupCmd.action();
		const modal = zhDoc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID);
		assert.ok(modal);
		// Ensure NO multi-image or pinned comparison UI exists
		assert.doesNotMatch(modal.textContent, /多图对比|固定对比|multi-image|pinned compare/i);

		const exportInput = modal.querySelector('[data-role="export-dir-input"]');
		exportInput.value = '/backups/ui-exp';
		modal.querySelector('[data-action="export-backup"]').click();
		await waitTick(40);
		const exportStatus = modal.querySelector('[data-role="export-status"]');
		assert.equal(exportStatus.getAttribute('data-tone'), 'ok');
		assert.match(exportStatus.textContent, /导出完成/);

		// 3. Hot-disable images.gallery.assetBackup -> closes open modal & hides Spotlight command without data loss
		prefMem.adapter.set('extensions.zotero.bridgeflow.images.gallery.assetBackup', false);
		assert.equal(zhDoc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID), null);
		assert.equal(kernel.commands.query('backup', zhWin).some((c) => c.id === 'cmd:images-asset-backup'), false);
		assert.equal(store.count(), 3);

		// Re-enable -> command returns immediately
		prefMem.adapter.set('extensions.zotero.bridgeflow.images.gallery.assetBackup', true);
		assert.equal(kernel.commands.query('backup', enWin).some((c) => c.id === 'cmd:images-asset-backup'), true);

		// 4. Open modal in en-US against an empty target store, preflight & restore
		globalThis.Zotero.locale = 'en-US';
		const dstStore = new FigureBookmarksStore('/cache-ui-dst');
		const dstMod = new ImagesDomainModule(kernel, { figureBookmarks: dstStore, research }, null);
		await dstMod.start();
		assert.equal(dstMod.openAssetBackup(enWin), true);
		const enModal = enDoc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID);
		assert.ok(enModal);
		const restoreBtn = enModal.querySelector('[data-action="restore-backup"]');
		assert.equal(restoreBtn.disabled, true);

		const restoreInput = enModal.querySelector('[data-role="restore-dir-input"]');
		restoreInput.value = '/backups/ui-exp';
		enModal.querySelector('[data-action="preflight-backup"]').click();
		await waitTick(40);

		const badge = enModal.querySelector('[data-role="preflight-badge"]');
		assert.equal(badge.getAttribute('data-state'), 'pass');
		assert.match(badge.textContent, /Preflight Passed/);
		assert.equal(restoreBtn.disabled, false);

		restoreBtn.click();
		await waitTick(40);
		assert.equal(dstStore.count(), 3);
		assert.equal(dstStore.listAlbums().length, 2);
		assert.equal(enModal.querySelector('[data-role="restore-status"]').getAttribute('data-tone'), 'ok');

		// Escape closes modal cleanly
		enDoc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
		assert.equal(enDoc.getElementById(FIGURE_ASSET_BACKUP_MODAL_ID), null);

		dstMod.stop();
		imagesMod.stop();
	});
});
