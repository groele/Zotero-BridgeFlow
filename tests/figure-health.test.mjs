import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { ImagesDomainModule } from '../src/domains/images/module.ts';
import { FIGURE_HEALTH_MODAL_ID } from '../src/domains/images/health-modal.ts';
import { FigureBookmarksStore } from '../src/services/figure-bookmarks-store.ts';
import { ResearchStore } from '../src/services/research-data-store.ts';
import {
	formatFigureHealthIssuesMarkdown,
	formatFigureHealthReportJson,
} from '../src/services/figure-health-export.ts';
import {
	locateFigureHealthSource,
	scanFigureCollectionHealth,
} from '../src/services/figure-health-service.ts';

const PNG_A_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
const PNG_B_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

function createSpyIOUtils(opts = {}) {
	const files = new Map();
	const mutations = [];
	const throwOnExists = opts.throwOnExists ?? null;
	return {
		files,
		mutations,
		resetMutations() { mutations.length = 0; },
		io: {
			async makeDirectory(p) { mutations.push(['makeDirectory', p]); },
			async exists(p) {
				if (throwOnExists && throwOnExists(p)) throw new Error(`IO_ERR: ${p}`);
				return files.has(p);
			},
			async stat(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error(`ENOENT: ${p}`);
				const size = raw instanceof Uint8Array ? raw.byteLength : Buffer.byteLength(String(raw), 'utf8');
				return { size };
			},
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error(`ENOENT: ${p}`);
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) {
				mutations.push(['writeUTF8', p]);
				files.set(p, String(text));
			},
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error(`ENOENT: ${p}`);
				return raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(Buffer.from(String(raw), 'utf8'));
			},
			async write(p, bytes) {
				mutations.push(['write', p]);
				files.set(p, new Uint8Array(bytes));
			},
			async remove(p) {
				mutations.push(['remove', p]);
				files.delete(p);
			},
			async copy(src, dst) {
				mutations.push(['copy', src, dst]);
				if (files.has(src)) files.set(dst, files.get(src));
			},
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
	const selectedItems = [];
	const openedReaders = [];
	const downloadedFiles = [];

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let text = '';
		const el = {
			nodeType: 1,
			tagName: String(tag).toUpperCase(),
			ownerDocument: null,
			parentElement: null,
			id: '',
			type: '',
			className: '',
			href: '',
			download: '',
			hidden: false,
			disabled: false,
			children,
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
				if (el.tagName === 'A' && el.download) {
					downloadedFiles.push({ filename: el.download, href: el.href });
				}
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
		setTimeout,
		ZoteroPane: {
			getSelectedLibraryIDs: () => [libraryID],
			selectItem: (id) => { selectedItems.push(id); },
		},
		Zotero: {
			locale,
			Libraries: {
				userLibraryID: 1,
				get: (id) => ({ libraryID: id, libraryType: id === 1 ? 'user' : 'group', groupID: id === 1 ? 0 : id * 100 }),
			},
			Users: { getCurrentUserID: () => 501 },
			Items: {
				getByLibraryAndKey: (lib, key) => itemsByLibKey.get(`${lib}:${key}`) ?? null,
			},
			Reader: {
				async open(attID, loc) {
					openedReaders.push({ attID, loc });
					return { itemID: attID, tabID: `tab-${attID}` };
				},
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, selectedItems, openedReaders, downloadedFiles };
}

function withEnv(memIO, zotero, fn) {
	const prevIO = globalThis.IOUtils;
	const prevPath = globalThis.PathUtils;
	const prevZotero = globalThis.Zotero;
	globalThis.IOUtils = memIO ? memIO.io : undefined;
	globalThis.PathUtils = { join: (...parts) => parts.join('/') };
	globalThis.Zotero = zotero;
	return Promise.resolve().then(fn).finally(() => {
		globalThis.IOUtils = prevIO;
		globalThis.PathUtils = prevPath;
		globalThis.Zotero = prevZotero;
	});
}

function waitTick(ms = 20) {
	return new Promise((r) => setTimeout(r, ms));
}

test('health scan distinguishes normal, missing, and unverifiable, avoids false positives on optional cache and unbookmarked parent, and filters to current library', async () => {
	const memIO = createSpyIOUtils();
	const hostItems = new Map([
		['1:P1', { id: 10, key: 'P1', libraryID: 1, deleted: false }],
		['1:ATT1', { id: 11, key: 'ATT1', libraryID: 1, parentItemID: 10, deleted: false, fileExists: async () => true }],
		['1:P2', { id: 20, key: 'P2', libraryID: 1, deleted: false }],
		['1:ATT2', { id: 21, key: 'ATT2', libraryID: 1, parentItemID: 20, deleted: false, fileExists: async () => true }],
		['1:P3', { id: 30, key: 'P3', libraryID: 1, deleted: false }],
		['1:ATT3', { id: 31, key: 'ATT3', libraryID: 1, parentItemID: 30, deleted: false, fileExists: async () => false }],
		['1:P4', { id: 40, key: 'P4', libraryID: 1, deleted: true }],
		['1:ATT4', { id: 41, key: 'ATT4', libraryID: 1, parentItemID: 40, deleted: true }],
		['1:P5', { id: 50, key: 'P5', libraryID: 1, deleted: false }],
		['1:ATT5', { id: 51, key: 'ATT5', libraryID: 1, parentItemID: 50, deleted: false }], // no fileExists/getFilePath -> unverifiable!
		['1:P6', { id: 60, key: 'P6', libraryID: 1, deleted: false }],
		['1:ATT6', { id: 61, key: 'ATT6', libraryID: 1, parentItemID: 60, deleted: false, fileExists: async () => true }],
		['1:ANN6', { id: 62, key: 'ANN6', libraryID: 1, parentItemID: 61, deleted: true }],
	]);
	const { win } = createFakeDomWindow({ locale: 'zh-CN', libraryID: 1, itemsByLibKey: hostItems });

	await withEnv(memIO, win.Zotero, async () => {
		const store = new FigureBookmarksStore('/cache-hc-1');
		const alb = await store.createAlbum({ name: 'Spectra' });
		assert.equal(alb.ok, true);

		// 1. Healthy original with cache + valid album -> ok
		await store.toggle('att:1:ATT1|p:1|fig:fig. 1', {
			item: '1:P1', title: 'Paper 1', attachment: '1:ATT1', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 1', kind: 'figure', caption: 'Clean',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });
		const fig1 = store.list().find((b) => b.figure === 'Fig. 1');
		await store.setBookmarkAlbums(fig1.id, [alb.album.id]);

		// 2. Healthy original with OPTIONAL absent cache (imageFile === '') -> MUST be ok!
		await store.toggle('att:1:ATT2|p:2|fig:fig. 2', {
			item: '1:P2', title: 'Paper 2', attachment: '1:ATT2', annotation: '',
			page: 2, pageLabel: '2', figure: 'Fig. 2', kind: 'figure', caption: 'Optional cache',
		}, {});

		// 3. Healthy subfigure whose parent was later unbookmarked -> MUST be ok!
		await store.toggle('att:1:ATT2|p:3|fig:fig. 2p', {
			item: '1:P2', title: 'Paper 2', attachment: '1:ATT2', annotation: '',
			page: 3, pageLabel: '3', figure: 'Fig. 2p', kind: 'figure', caption: 'Parent to remove',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });
		const parentToRemove = store.list().find((b) => b.figure === 'Fig. 2p');
		const subStandalone = await store.createSubfigure({
			parent: {
				id: parentToRemove.id, item: '1:P2', title: 'Paper 2', attachment: '1:ATT2',
				annotation: '', page: 3, pageLabel: '3', figure: 'Fig. 2p', kind: 'figure', caption: '', category: '',
			},
			figure: 'Fig. 2pa',
			cropRect: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
			imageDataUrl: PNG_B_URL,
			width: 200,
			height: 200,
		});
		assert.equal(subStandalone.ok, true);
		await store.remove(parentToRemove.id);

		// 4. Missing attachment file + missing recorded cache file -> missing
		await store.toggle('att:1:ATT3|p:4|fig:fig. 3', {
			item: '1:P3', title: 'Paper 3', attachment: '1:ATT3', annotation: '',
			page: 4, pageLabel: '4', figure: 'Fig. 3', kind: 'figure', caption: 'Lost files',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });
		const fig3 = store.list().find((b) => b.figure === 'Fig. 3');
		await store.images.remove(fig3.imageFile);

		// 5. Missing source item & attachment + dangling album ID -> missing
		await store.toggle('att:1:ATT4|p:5|fig:fig. 4', {
			item: '1:P4', title: 'Deleted Paper', attachment: '1:ATT4', annotation: '',
			page: 5, pageLabel: '5', figure: 'Fig. 4', kind: 'figure', caption: 'Deleted',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });
		const fig4 = store.value.items.find((b) => b.figure === 'Fig. 4');
		fig4.albumIds = ['alb-deleted-ghost'];

		// 6. Unverifiable attachment local file (host attachment lacks fileExists/getFilePath) -> unverifiable
		await store.toggle('att:1:ATT5|p:6|fig:fig. 5', {
			item: '1:P5', title: 'Unverifiable File Paper', attachment: '1:ATT5', annotation: '',
			page: 6, pageLabel: '6', figure: 'Fig. 5', kind: 'figure', caption: 'Unverifiable',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });

		// 6b. Empty 0-byte cached image file -> missing (empty_cache_file)
		await store.toggle('att:1:ATT1|p:8|fig:fig. 8', {
			item: '1:P1', title: 'Paper 1', attachment: '1:ATT1', annotation: '',
			page: 8, pageLabel: '8', figure: 'Fig. 8', kind: 'figure', caption: 'Empty cache',
		}, { thumbnailDataUrl: PNG_A_URL, width: 400, height: 300 });
		const fig8 = store.list().find((b) => b.figure === 'Fig. 8');
		memIO.files.set(store.images.resolvePath(fig8.imageFile), new Uint8Array(0));

		// 7. Missing annotation + missing subfigure cropped image -> missing
		const subBroken = await store.createSubfigure({
			parent: {
				id: fig1.id, item: '1:P6', title: 'Paper 6', attachment: '1:ATT6',
				annotation: '1:ANN6', page: 7, pageLabel: '7', figure: 'Fig. 6', kind: 'annotation', caption: '', category: '',
			},
			figure: 'Fig. 6a',
			cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 },
			imageDataUrl: PNG_B_URL,
			width: 200,
			height: 200,
		});
		assert.equal(subBroken.ok, true);
		await store.images.remove(subBroken.record.imageFile);

		// 8. Other library record (library 2) -> skipped from current library 1 scan!
		await store.toggle('att:2:GATT1|p:1|fig:fig. g1', {
			item: '2:GP1', title: 'Group Paper', attachment: '2:GATT1', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. G1', kind: 'figure', caption: 'Other lib',
		}, { thumbnailDataUrl: PNG_A_URL, width: 300, height: 200 });

		// Freeze baseline & clear spy mutations to prove strict read-only scan
		const storeBefore = JSON.stringify(store.value);
		const filesBefore = [...memIO.files.keys()].sort();
		memIO.resetMutations();

		const report = await scanFigureCollectionHealth(store, { win, batchSize: 2 });

		// Strict read-only assertions
		assert.deepEqual(memIO.mutations, []);
		assert.equal(JSON.stringify(store.value), storeBefore);
		assert.deepEqual([...memIO.files.keys()].sort(), filesBefore);

		// Summary & scoping assertions
		assert.equal(report.libraryID, 1);
		assert.equal(report.summary.totalInStore, 9);
		assert.equal(report.summary.totalInScope, 8);
		assert.equal(report.summary.scanned, 8);
		assert.equal(report.summary.skippedOtherLibrary, 1);
		assert.equal(report.summary.originals, 6);
		assert.equal(report.summary.subfigures, 2);
		assert.equal(report.summary.ok, 3); // Fig. 1, Fig. 2 (optional cache), Fig. 2pa (unbookmarked parent)
		assert.equal(report.summary.missing, 4); // Fig. 3, Fig. 4, Fig. 6a, Fig. 8 (0-byte cache)
		assert.equal(report.summary.unverifiable, 1); // Fig. 5
		assert.equal(report.summary.optionalCacheCount, 1);
		assert.equal(report.summary.unbookmarkedParentCount, 1);
		assert.equal(report.summary.danglingAlbumLinks, 1);
		assert.equal(report.summary.cancelled, false);

		// Verify individual classifications
		const byFig = new Map(report.records.map((r) => [r.figure, r]));
		assert.equal(byFig.get('Fig. 1').status, 'ok');
		assert.equal(byFig.get('Fig. 2').status, 'ok');
		assert.equal(byFig.get('Fig. 2').optionalCacheAbsent, true);
		assert.equal(byFig.get('Fig. 2').checks.cache, 'optional_absent');
		assert.equal(byFig.get('Fig. 2pa').status, 'ok');
		assert.equal(byFig.get('Fig. 2pa').parentUnbookmarked, true);
		assert.equal(byFig.get('Fig. 2pa').checks.parentFigure, 'parent_unbookmarked');

		assert.equal(byFig.get('Fig. 3').status, 'missing');
		assert.equal(byFig.get('Fig. 3').issues.some((i) => i.code === 'missing_attachment_file'), true);
		assert.equal(byFig.get('Fig. 3').issues.some((i) => i.code === 'missing_cache_file'), true);

		assert.equal(byFig.get('Fig. 4').status, 'missing');
		assert.equal(byFig.get('Fig. 4').issues.some((i) => i.code === 'missing_source_item'), true);
		assert.equal(byFig.get('Fig. 4').issues.some((i) => i.code === 'missing_attachment'), true);
		assert.equal(byFig.get('Fig. 4').issues.some((i) => i.code === 'missing_album_link'), true);

		assert.equal(byFig.get('Fig. 5').status, 'unverifiable');
		assert.equal(byFig.get('Fig. 5').issues.some((i) => i.code === 'attachment_file_unverifiable'), true);

		assert.equal(byFig.get('Fig. 6a').status, 'missing');
		assert.equal(byFig.get('Fig. 6a').issues.some((i) => i.code === 'missing_annotation'), true);
		assert.equal(byFig.get('Fig. 6a').issues.some((i) => i.code === 'missing_subfigure_image'), true);

		assert.equal(byFig.get('Fig. 8').status, 'missing');
		assert.equal(byFig.get('Fig. 8').issues.some((i) => i.code === 'empty_cache_file'), true);

		// Export JSON & bilingual Markdown check
		const jsonObj = JSON.parse(formatFigureHealthReportJson(report));
		assert.equal(jsonObj.format, 'zotero-bridgeflow-figure-health');
		assert.equal(jsonObj.issues.length, 5);
		assert.equal(jsonObj.issues.some((r) => r.figure === 'Fig. 2' || r.figure === 'Fig. 2pa'), false);

		const zhMd = formatFigureHealthIssuesMarkdown(report);
		assert.match(zhMd, /科研图像收藏健康检查问题清单/);
		assert.match(zhMd, /缺失项 \(4\)/);
		assert.match(zhMd, /不可核验项 \(1\)/);
		assert.doesNotMatch(zhMd, /### \[原图\] Fig\. 2\b/);

		globalThis.Zotero.locale = 'en-US';
		const enMd = formatFigureHealthIssuesMarkdown(report);
		assert.match(enMd, /Scientific Figure Collection Health Report/);
		assert.match(enMd, /Missing Items \(4\)/);
		assert.match(enMd, /Unverifiable Items \(1\)/);
	});
});

test('missing host APIs or IOUtils classify checks as unverifiable rather than missing', async () => {
	const memIO = createSpyIOUtils();
	await withEnv(memIO, undefined, async () => {
		const store = new FigureBookmarksStore('/cache-hc-unv');
		await store.toggle('att:1:A1|p:1|fig:fig. 1', {
			item: '1:P1', title: 'Offline Paper', attachment: '1:A1', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 1', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_A_URL, width: 200, height: 200 });

		// Simulate host without Zotero.Items and without IOUtils
		globalThis.IOUtils = undefined;
		const report = await scanFigureCollectionHealth(store, { libraryID: 1 });
		assert.equal(report.summary.scanned, 1);
		assert.equal(report.summary.missing, 0);
		assert.equal(report.summary.unverifiable, 1);
		const rec = report.records[0];
		assert.equal(rec.checks.sourceItem, 'unverifiable');
		assert.equal(rec.checks.attachment, 'unverifiable');
		assert.equal(rec.checks.cache, 'unverifiable');
	});
});

test('batched scanning reports incremental progress and supports clean mid-scan cancellation', async () => {
	const memIO = createSpyIOUtils();
	const hostItems = new Map();
	for (let i = 1; i <= 6; i += 1) {
		hostItems.set(`1:P${i}`, { id: i * 10, key: `P${i}`, libraryID: 1, deleted: false });
		hostItems.set(`1:A${i}`, { id: i * 10 + 1, key: `A${i}`, libraryID: 1, parentItemID: i * 10, deleted: false, fileExists: async () => true });
	}
	const { win } = createFakeDomWindow({ locale: 'en-US', libraryID: 1, itemsByLibKey: hostItems });

	await withEnv(memIO, win.Zotero, async () => {
		const store = new FigureBookmarksStore('/cache-hc-batch');
		for (let i = 1; i <= 6; i += 1) {
			await store.toggle(`att:1:A${i}|p:${i}|fig:fig. ${i}`, {
				item: `1:P${i}`, title: `Paper ${i}`, attachment: `1:A${i}`, annotation: '',
				page: i, pageLabel: String(i), figure: `Fig. ${i}`, kind: 'figure', caption: '',
			}, { thumbnailDataUrl: PNG_A_URL, width: 100, height: 100 });
		}

		const ctrl = new AbortController();
		const progressEvents = [];
		let yieldCount = 0;
		const report = await scanFigureCollectionHealth(store, {
			win,
			batchSize: 2,
			signal: ctrl.signal,
			onProgress: (p) => {
				progressEvents.push(p);
				if (p.batchIndex === 1) ctrl.abort();
			},
			yieldBatch: async () => {
				yieldCount += 1;
				await waitTick(1);
			},
		});

		assert.equal(report.summary.cancelled, true);
		assert.equal(report.summary.totalInScope, 6);
		assert.equal(report.summary.scanned, 2);
		assert.equal(progressEvents.length, 1);
		assert.equal(progressEvents[0].scanned, 2);
		assert.equal(yieldCount, 0);
	});
});

test('locateFigureHealthSource navigates to annotation, PDF page, parent item fallback, and handles missing source cleanly', async () => {
	const memIO = createSpyIOUtils();
	const hostItems = new Map([
		['1:P1', { id: 101, key: 'P1', libraryID: 1, deleted: false }],
		['1:A1', { id: 102, key: 'A1', libraryID: 1, parentItemID: 101, deleted: false }],
		['1:ANN1', { id: 103, key: 'ANN1', libraryID: 1, parentItemID: 102, deleted: false }],
		['1:P2', { id: 201, key: 'P2', libraryID: 1, deleted: false }],
	]);
	const { win, selectedItems, openedReaders } = createFakeDomWindow({ locale: 'zh-CN', libraryID: 1, itemsByLibKey: hostItems });

	await withEnv(memIO, win.Zotero, async () => {
		// 1. Annotation navigation
		const r1 = await locateFigureHealthSource({
			item: '1:P1', attachment: '1:A1', annotation: '1:ANN1', page: 3,
		}, { win });
		assert.equal(r1.ok, true);
		assert.equal(r1.target, 'annotation');
		assert.equal(openedReaders[0].attID, 102);
		assert.deepEqual(openedReaders[0].loc, { pageIndex: 2, annotationID: 'ANN1' });

		// 2. Attachment PDF page navigation
		const r2 = await locateFigureHealthSource({
			item: '1:P1', attachment: '1:A1', annotation: '', page: 5,
		}, { win });
		assert.equal(r2.ok, true);
		assert.equal(r2.target, 'attachment');
		assert.deepEqual(openedReaders[1].loc, { pageIndex: 4 });

		// 3. Attachment missing -> falls back to ZoteroPane.selectItem on source paper
		const r3 = await locateFigureHealthSource({
			item: '1:P2', attachment: '1:MISSING_ATT', annotation: '', page: 1,
		}, { win });
		assert.equal(r3.ok, true);
		assert.equal(r3.target, 'item');
		assert.deepEqual(selectedItems, [201]);

		// 4. Both item and attachment missing -> clean failure
		const r4 = await locateFigureHealthSource({
			item: '1:GONE', attachment: '1:GONE_ATT', annotation: '', page: 1,
		}, { win });
		assert.equal(r4.ok, false);
		assert.equal(r4.target, 'none');
	});
});

test('Spotlight command opens bilingual lightweight report, supports cancel/locate/export, and hot-disables via images.gallery.healthCheck', async () => {
	const memIO = createSpyIOUtils();
	const prefMem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.modules.images.enable': true,
		'extensions.zotero.bridgeflow.workspace.research.figures': true,
		'extensions.zotero.bridgeflow.images.gallery.healthCheck': true,
	});
	const hostItems = new Map([
		['1:P1', { id: 10, key: 'P1', libraryID: 1, deleted: false }],
		['1:A1', { id: 11, key: 'A1', libraryID: 1, parentItemID: 10, deleted: false, fileExists: async () => false }],
		['1:P2', { id: 20, key: 'P2', libraryID: 1, deleted: false }],
		['1:A2', { id: 21, key: 'A2', libraryID: 1, parentItemID: 20, deleted: false, fileExists: async () => true }],
	]);
	const { win: zhWin, doc: zhDoc, openedReaders, downloadedFiles } = createFakeDomWindow({ locale: 'zh-CN', libraryID: 1, itemsByLibKey: hostItems });
	const { win: enWin } = createFakeDomWindow({ locale: 'en-US', libraryID: 1, itemsByLibKey: hostItems });

	await withEnv(memIO, {
		...zhWin.Zotero,
		Prefs: prefMem.adapter,
		getMainWindows: () => [zhWin],
		getMainWindow: () => zhWin,
	}, async () => {
		const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });
		const store = new FigureBookmarksStore('/cache-hc-ui');
		const research = new ResearchStore('/cache-hc-ui');

		await store.toggle('att:1:A1|p:2|fig:fig. 1', {
			item: '1:P1', title: 'Broken Attachment Paper', attachment: '1:A1', annotation: '',
			page: 2, pageLabel: '2', figure: 'Fig. 1', kind: 'figure', caption: '',
		}, { thumbnailDataUrl: PNG_A_URL, width: 300, height: 200 });
		await store.toggle('att:1:A2|p:1|fig:fig. 2', {
			item: '1:P2', title: 'Healthy Paper', attachment: '1:A2', annotation: '',
			page: 1, pageLabel: '1', figure: 'Fig. 2', kind: 'figure', caption: '',
		}, {}); // optional absent cache -> ok!

		const imagesMod = new ImagesDomainModule(kernel, { figureBookmarks: store, research }, null);
		await imagesMod.start();

		// 1. Bilingual Spotlight command discovery
		const zhCmd = kernel.commands.query('健康检查', zhWin).find((c) => c.id === 'cmd:images-health-check');
		assert.ok(zhCmd);
		assert.match(zhCmd.title, /科研图像收藏健康检查/);

		globalThis.Zotero.locale = 'en-US';
		const enCmd = kernel.commands.query('health', enWin).find((c) => c.id === 'cmd:images-health-check');
		assert.ok(enCmd);
		assert.match(enCmd.title, /Figure collection health check/);
		globalThis.Zotero.locale = 'zh-CN';

		// 2. Open modal via Spotlight command -> renders lightweight report
		memIO.resetMutations();
		zhCmd.action();
		await waitTick(35);

		const modal = zhDoc.getElementById(FIGURE_HEALTH_MODAL_ID);
		assert.ok(modal);
		const summary = modal.querySelector('[data-role="health-summary"]');
		assert.match(summary.textContent, /正常 1/);
		assert.match(summary.textContent, /缺失 1/);

		// 3. Locate source button inside issue row works
		const locateBtn = modal.querySelector('[data-action="locate-source"]');
		assert.ok(locateBtn);
		locateBtn.click();
		await waitTick(20);
		assert.equal(openedReaders.length, 1);
		assert.equal(openedReaders[0].attID, 11);

		// 4. Switch filter to Normal ("ok") shows Fig. 2 with optional cache note & default download export works
		const okFilterBtn = modal.querySelector('[data-filter="ok"]');
		assert.ok(okFilterBtn);
		okFilterBtn.click();
		const listEl = modal.querySelector('[data-role="health-list"]');
		assert.match(listEl.textContent, /Fig\. 2/);
		assert.match(listEl.textContent, /可选本地缓存未生成/);

		modal.querySelector('[data-action="export-json"]').click();
		await waitTick(15);
		assert.equal(downloadedFiles.length, 1);
		assert.match(downloadedFiles[0].filename, /^bridgeflow-figure-health-\d{8}-\d{6}\.json$/);

		// 5. Export JSON & Markdown via openHealthCheck callback (strictly read-only)
		const exported = [];
		let releaseBatch;
		const slowGate = new Promise((r) => { releaseBatch = r; });
		imagesMod.openHealthCheck(zhWin, {
			scanOptions: { batchSize: 1, yieldBatch: () => slowGate },
			onExport: (payload) => { exported.push(payload); return true; },
		});
		await waitTick(15);

		// Cancel in-flight scan via UI button
		const modal2 = zhDoc.getElementById(FIGURE_HEALTH_MODAL_ID);
		const cancelBtn = modal2.querySelector('[data-action="cancel-scan"]');
		assert.equal(cancelBtn.disabled, false);
		cancelBtn.click();
		releaseBatch();
		await waitTick(25);
		assert.match(modal2.querySelector('[data-role="health-progress"]').textContent, /已取消扫描/);

		// Trigger JSON and Markdown export buttons
		modal2.querySelector('[data-action="export-json"]').click();
		modal2.querySelector('[data-action="export-md"]').click();
		await waitTick(15);
		assert.equal(exported.length, 2);
		assert.equal(exported[0].format, 'json');
		assert.equal(exported[1].format, 'md');
		assert.deepEqual(memIO.mutations, []);

		// 6. Hot-disable via images.gallery.healthCheck = false -> closes modal & hides command immediately
		prefMem.adapter.set('extensions.zotero.bridgeflow.images.gallery.healthCheck', false);
		kernel.bus.emit('prefs:changed', { key: 'images.gallery.healthCheck', value: false });
		assert.equal(zhDoc.getElementById(FIGURE_HEALTH_MODAL_ID), null);
		assert.equal(imagesMod.isHealthCheckEnabled(), false);
		assert.equal(imagesMod.openHealthCheck(zhWin), false);
		assert.equal(kernel.commands.query('健康检查', zhWin).some((c) => c.id === 'cmd:images-health-check'), false);

		// 7. Re-enable restores command; stop() cleans up any open modal
		prefMem.adapter.set('extensions.zotero.bridgeflow.images.gallery.healthCheck', true);
		kernel.bus.emit('prefs:changed', { key: 'images.gallery.healthCheck', value: true });
		assert.equal(imagesMod.isHealthCheckEnabled(), true);
		assert.equal(imagesMod.openHealthCheck(zhWin), true);
		assert.ok(zhDoc.getElementById(FIGURE_HEALTH_MODAL_ID));

		imagesMod.stop();
		assert.equal(zhDoc.getElementById(FIGURE_HEALTH_MODAL_ID), null);
	});
});
