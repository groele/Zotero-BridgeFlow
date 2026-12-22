import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import {
	escapeHtml,
	extractFigureHandoutSource,
	normalizeDoi,
	stripLocalPaths,
} from '../src/domains/workspace/research/figure-gallery-handout-model.ts';
import { buildFigureHandoutHtml } from '../src/domains/workspace/research/figure-gallery-handout-html.ts';
import { exportFigureHandout } from '../src/domains/workspace/research/figure-gallery-handout.ts';
import {
	FIGURE_LIBRARY_PAGE_ID,
	closeFigureLibraryPage,
	openFigureLibraryPage,
} from '../src/domains/workspace/research/figure-gallery-page.ts';
import { HANDOUT_PREF_KEY, isHandoutEnabled } from '../src/domains/workspace/research/figure-gallery-view-state.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

const ROOT = process.cwd();
const PNG_SMALL_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
const PNG_LARGE_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcRAv+sK7jIAAAAAElFTkSuQmCC';
const PNG_SMALL_URL = `data:image/png;base64,${PNG_SMALL_B64}`;
const PNG_LARGE_URL = `data:image/png;base64,${PNG_LARGE_B64}`;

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

function createMockGalleryEnv(itemsById, locale = 'zh-CN') {
	const docListeners = new Map();
	const storageMap = new Map();
	const downloads = [];
	const blobTextByUrl = new Map();
	const activeBlobs = new Set();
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
			href: '',
			download: '',
			src: '',
			checked: false,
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
				if (k === 'id' && el.id) return el.id;
				if (k === 'class' && el.className) return el.className;
				return attrs.has(k) ? attrs.get(k) : null;
			},
			removeAttribute(k) {
				attrs.delete(k);
				if (k === 'id') el.id = '';
			},
			appendChild(child) {
				if (!child) return child;
				if (child.parentElement) child.parentElement.removeChild(child);
				child.parentElement = el;
				children.push(child);
				return child;
			},
			append(...nodes) {
				for (const n of nodes) el.appendChild(typeof n === 'string' ? makeTextNode(n) : n);
			},
			removeChild(child) {
				const idx = children.indexOf(child);
				if (idx >= 0) {
					children.splice(idx, 1);
					child.parentElement = null;
				}
				return child;
			},
			replaceChildren(...nodes) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = '';
				for (const n of nodes) el.appendChild(typeof n === 'string' ? makeTextNode(n) : n);
			},
			remove() { el.parentElement?.removeChild(el); },
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, new Set());
				listeners.get(type).add(fn);
			},
			removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
			dispatchEvent(ev) {
				const eventObj = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
				for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(eventObj);
				return true;
			},
			click() {
				if (el.tagName === 'A' && el.download) {
					const href = el.href || attrs.get('href') || '';
					let content = blobTextByUrl.get(href) ?? '';
					if (!content && href.startsWith('data:')) {
						const comma = href.indexOf(',');
						if (comma >= 0) content = decodeURIComponent(href.slice(comma + 1));
					}
					downloads.push({ filename: el.download, href, content });
				}
				el.dispatchEvent({ type: 'click' });
			},
			querySelectorAll(sel) {
				const matches = [];
				const check = (node) => {
					if (node.nodeType !== 1) return false;
					if (sel.startsWith('.')) return String(node.className || '').split(/\s+/).includes(sel.slice(1));
					const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
					if (attrMatch) {
						const val = node.getAttribute(attrMatch[1]);
						return attrMatch[2] === undefined ? val !== null : val === attrMatch[2];
					}
					return node.tagName.toLowerCase() === sel.toLowerCase();
				};
				const walk = (node) => {
					for (const child of node.children ?? []) {
						if (check(child)) matches.push(child);
						walk(child);
					}
				};
				walk(el);
				return matches;
			},
			querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
		};
		el.ownerDocument = doc;
		return el;
	};

	const doc = {
		activeElement: null,
		documentElement: null,
		head: null,
		body: null,
		createElementNS(_ns, tag) { return makeEl(tag); },
		createTextNode(v) { return makeTextNode(v); },
		getElementById(id) {
			const search = (node) => {
				if (!node) return null;
				if (node.id === id) return node;
				for (const c of node.children ?? []) {
					const found = search(c);
					if (found) return found;
				}
				return null;
			};
			return search(doc.documentElement);
		},
		addEventListener(type, fn) {
			if (!docListeners.has(type)) docListeners.set(type, new Set());
			docListeners.get(type).add(fn);
		},
		removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
	};
	doc.documentElement = makeEl('html');
	doc.documentElement.setAttribute('lang', locale);
	doc.head = makeEl('head');
	doc.body = makeEl('body');
	doc.documentElement.append(doc.head, doc.body);

	const MockBlob = class {
		constructor(parts, opts = {}) {
			this.parts = parts;
			this.type = opts.type || '';
			this.textValue = parts.map((p) => (typeof p === 'string' ? p : Buffer.from(p).toString('utf8'))).join('');
			this.size = Buffer.byteLength(this.textValue);
		}
		async arrayBuffer() {
			const buf = Buffer.from(this.textValue);
			return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
		}
	};

	const itemsApi = {
		get(id) { return itemsById.get(id); },
		getByLibraryAndKey(lib, key) {
			for (const item of itemsById.values()) {
				if (item.libraryID === lib && item.key === key) return item;
			}
			return undefined;
		},
	};

	const win = {
		document: doc,
		AbortController,
		Blob: MockBlob,
		setTimeout,
		clearTimeout,
		URL: {
			createObjectURL(blob) {
				const url = `blob:mock-${++blobSeq}`;
				activeBlobs.add(url);
				if (blob && typeof blob.textValue === 'string') blobTextByUrl.set(url, blob.textValue);
				return url;
			},
			revokeObjectURL(url) { activeBlobs.delete(url); },
		},
		localStorage: {
			getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
			setItem(k, v) { storageMap.set(k, String(v)); },
		},
		Zotero: { locale, Items: itemsApi },
	};
	doc.defaultView = win;

	return { win, doc, downloads, activeBlobs, itemsApi };
}

function makePaper(id, libraryID, key, fields, creators = []) {
	return {
		id,
		libraryID,
		key,
		isRegularItem: () => true,
		isPDFAttachment: () => false,
		getField: (name) => fields[name] ?? '',
		getCreators: () => creators,
	};
}

function makeStore(ioRoot = '/mem-handout') {
	const figureBookmarks = new FigureBookmarksStore(ioRoot);
	return {
		figureBookmarks,
		research: { value: { rows: [] }, async save() { return true; } },
	};
}

async function flushTicks(count = 6) {
	for (let i = 0; i < count; i += 1) {
		await new Promise((r) => setTimeout(r, 8));
	}
}

test('Handout model: HTML escaping, local path stripping, and strict DOI normalization', () => {
	assert.equal(
		escapeHtml(`<script>alert("x&'y")</script>`),
		'&lt;script&gt;alert(&quot;x&amp;&#39;y&quot;)&lt;/script&gt;',
	);

	assert.equal(
		stripLocalPaths(String.raw`Catalyst C:\Users\Alice Smith\Desktop\secret.pdf and file:///C:/Users/alice/a.png`),
		'Catalyst and',
	);
	assert.equal(
		stripLocalPaths('Compare /Users/alice/Downloads/fig1.png with H2O/CO2 ratio on \\\\nas\\lab\\data\\fig.png'),
		'Compare with H2O/CO2 ratio on',
	);
	assert.equal(
		stripLocalPaths('详情见C:\\Users\\alice\\paper.pdf，保留正文与 zotero://open-pdf/library/items/ABC'),
		'详情见，保留正文与',
	);

	assert.deepEqual(normalizeDoi('https://dx.doi.org/10.1038/s41586-024-00001-x'), {
		doi: '10.1038/s41586-024-00001-x',
		url: 'https://doi.org/10.1038/s41586-024-00001-x',
	});
	assert.deepEqual(normalizeDoi('doi: 10.1021/jacs.4c01234#sec1'), {
		doi: '10.1021/jacs.4c01234#sec1',
		url: 'https://doi.org/10.1021/jacs.4c01234%23sec1',
	});
	assert.equal(normalizeDoi('javascript:alert(1)'), null);
	assert.equal(normalizeDoi('file:///etc/passwd'), null);
	assert.equal(normalizeDoi('10.1000/bad" onclick="alert(1)'), null);
	assert.equal(normalizeDoi('not-a-doi'), null);
});

test('Handout HTML builder: one section per figure, print pagination, CSP, bilingual, default no personal notes', () => {
	const entries = [
		{
			index: 1,
			total: 2,
			figure: 'Fig. 1 <script>alert(1)</script>',
			kind: 'figure',
			isSubfigure: false,
			parentFigure: '',
			pageText: '第 4 页',
			category: 'TEM',
			source: {
				title: 'MoS2 & <img src=x onerror=alert(1)> Study',
				authors: 'Zhang, Wei; Li, Ming',
				year: '2025',
				venue: 'Nature Catalysis',
				doi: '10.1038/s41929-025-00001-0',
				doiUrl: 'https://doi.org/10.1038/s41929-025-00001-0',
			},
			caption: 'Original caption <svg onload=alert(1)>',
			personalNote: 'PRIVATE_NOTE_DO_NOT_LEAK',
			imageState: 'embedded',
			imageDataUrl: PNG_SMALL_URL,
			imageBytes: 68,
			width: 400,
			height: 300,
		},
		{
			index: 2,
			total: 2,
			figure: 'Fig. 1a',
			kind: 'figure',
			isSubfigure: true,
			parentFigure: 'Fig. 1',
			pageText: '第 4 页',
			category: 'TEM',
			source: {
				title: 'MoS2 Study',
				authors: 'Zhang, Wei',
				year: '2025',
				venue: 'Nature Catalysis',
				doi: '',
				doiUrl: '',
			},
			caption: '',
			personalNote: 'SUBFIGURE_PRIVATE_NOTE',
			imageState: 'missing',
			imageDataUrl: '',
			imageBytes: 0,
			width: 0,
			height: 0,
		},
	];

	const zhHtml = buildFigureHandoutHtml({ entries, locale: 'zh-CN', generatedAt: Date.UTC(2026, 11, 22) });
	assert.match(zhHtml, /^<!DOCTYPE html>/);
	assert.match(zhHtml, /<html lang="zh-CN">/);
	assert.match(zhHtml, /Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"/);
	assert.equal(zhHtml.includes('<script'), false, 'must never contain raw script tags');
	assert.equal(zhHtml.includes('<img src=x'), false, 'must escape malicious img payload');
	assert.equal(zhHtml.includes('<svg onload'), false, 'must escape malicious svg payload');
	assert.equal(zhHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
	assert.equal(zhHtml.includes('PRIVATE_NOTE_DO_NOT_LEAK'), false, 'personal notes must be excluded by default');
	assert.equal(zhHtml.includes('SUBFIGURE_PRIVATE_NOTE'), false);
	assert.equal((zhHtml.match(/<section class="zbf-ho-section"/g) ?? []).length, 2, 'must emit one section per figure');
	assert.match(zhHtml, /@media print\{[\s\S]*break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always/);
	assert.match(zhHtml, /href="https:\/\/doi\.org\/10\.1038\/s41929-025-00001-0"/);
	assert.match(zhHtml, /src="data:image\/png;base64,/);
	assert.match(zhHtml, /data-image-state="missing"/);
	assert.match(zhHtml, /图片缺失/);
	assert.match(zhHtml, /子图 · 源自 Fig\. 1/);

	const enHtmlWithNotes = buildFigureHandoutHtml({
		entries,
		locale: 'en-US',
		includePersonalNotes: true,
		generatedAt: Date.UTC(2026, 11, 22),
	});
	assert.match(enHtmlWithNotes, /<html lang="en">/);
	assert.match(enHtmlWithNotes, /Lab Meeting Figure Handout/);
	assert.match(enHtmlWithNotes, /Subfigure of Fig\. 1/);
	assert.match(enHtmlWithNotes, /Image unavailable/);
	assert.equal(enHtmlWithNotes.includes('PRIVATE_NOTE_DO_NOT_LEAK'), true, 'explicit opt-in includes personal notes');
});

test('exportFigureHandout: enforces memory limits, handles missing images, revokes blobs, and supports abort', async () => {
	const mem = createMemoryIOUtils();
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	globalThis.IOUtils = mem.io;
	try {
		const paper = makePaper(
			101,
			1,
			'PAPER1',
			{
				title: 'Catalysis in C:\\Users\\alice\\Downloads\\secret.pdf',
				date: '2025-06-01',
				publicationTitle: 'JACS',
				DOI: '10.1021/jacs.5c00001',
			},
			[{ lastName: 'Wang', firstName: 'Lin' }],
		);
		const itemsById = new Map([[101, paper]]);
		const env = createMockGalleryEnv(itemsById, 'en-US');
		globalThis.Zotero = env.win.Zotero;
		const store = makeStore('/mem-handout-limits');
		const kernel = new PluginKernel();

		const mkItem = (id, figure, page, imageFile = '') => ({
			id,
			origin: 'bookmark',
			sourceKey: `sk:${id}`,
			figure,
			kind: 'figure',
			caption: `Caption for ${figure}`,
			category: 'Spectra',
			note: `Secret personal remark for ${figure}`,
			title: paper.getField('title'),
			item: '1:PAPER1',
			attachment: '',
			annotation: '',
			page,
			pageLabel: '',
			imageFile,
			width: 200,
			height: 150,
			collectedAt: 1000,
			albumIds: [],
			isSubfigure: false,
			hasEvidenceFields: false,
		});

		const smallBytes = Buffer.from(PNG_SMALL_B64, 'base64').byteLength; // 68 bytes
		const largeBytes = Buffer.from(PNG_LARGE_B64, 'base64').byteLength; // 82 bytes
		assert.ok(largeBytes > smallBytes);

		const revoked = [];
		const items = [
			mkItem('f1', 'Fig. 1', 2, 'fig-aaaa1111.png'),
			mkItem('f2', 'Fig. 2', 3, 'fig-bbbb2222.png'),
			mkItem('f3', 'Fig. 3', 4, 'fig-cccc3333.png'),
			mkItem('f4', 'Fig. 4', 5, ''),
		];

		// Limit single image to smallBytes (omits f2 which is largeBytes) and total to smallBytes (embeds f1, omits f3 by total budget, marks f4 missing)
		const downloaded = [];
		const res = await exportFigureHandout({
			win: env.win,
			doc: env.doc,
			kernel,
			store,
			api: {
				find: (ref) => {
					const [lib, key] = ref.split(':');
					return env.itemsApi.getByLibraryAndKey(Number(lib), key);
				},
				byId: (id) => env.itemsApi.get(id),
			},
			items,
			locale: 'en-US',
			budget: { maxSingleImageBytes: smallBytes, maxTotalBytes: smallBytes },
			loadImage: async (item) => {
				const revoke = () => revoked.push(item.id);
				if (item.id === 'f1') return { url: PNG_SMALL_URL, revoke };
				if (item.id === 'f2') return { url: PNG_LARGE_URL, revoke };
				if (item.id === 'f3') return { url: PNG_SMALL_URL, revoke };
				return null;
			},
			downloadHtml: (html, filename) => {
				downloaded.push({ html, filename });
				return true;
			},
		});

		assert.equal(res.ok, true);
		assert.equal(res.embeddedCount, 1);
		assert.equal(res.budgetOmittedCount, 2);
		assert.equal(res.missingCount, 1);
		assert.ok(res.embeddedBytes <= smallBytes, 'total embedded bytes must stay within maxTotalBytes');
		assert.deepEqual(revoked, ['f1', 'f2', 'f3'], 'every loaded image handle must be revoked');
		assert.equal(downloaded.length, 1);
		const html = downloaded[0].html;
		assert.equal(html.includes('C:\\Users\\alice'), false, 'must strip local Windows path from title');
		assert.equal(html.includes('fig-aaaa1111.png'), false, 'must never leak cache image filename');
		assert.equal(html.includes('Secret personal remark'), false, 'personal remarks excluded by default');
		assert.match(html, /Wang, Lin \(2025\) · JACS/);
		assert.match(html, /https:\/\/doi\.org\/10\.1021\/jacs\.5c00001/);

		// Abort mid-export: must revoke loaded handle and produce zero downloads
		const abortCtrl = new AbortController();
		const abortDownloads = [];
		const abortRevoked = [];
		const abortRes = await exportFigureHandout({
			win: env.win,
			doc: env.doc,
			kernel,
			store,
			items: items.slice(0, 3),
			signal: abortCtrl.signal,
			loadImage: async (item) => {
				if (item.id === 'f2') abortCtrl.abort();
				return { url: PNG_SMALL_URL, revoke: () => abortRevoked.push(item.id) };
			},
			downloadHtml: (h, f) => {
				abortDownloads.push({ h, f });
				return true;
			},
		});
		assert.equal(abortRes.ok, false);
		assert.equal(abortRes.canceled, true);
		assert.equal(abortDownloads.length, 0, 'aborted export must never trigger a download');
		assert.deepEqual(abortRevoked, ['f1', 'f2'], 'aborted export must still revoke loaded image handle');
	} finally {
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	}
});

test('Gallery integration: filtered order with original + subfigure, missing image notice, cancel button, and hot disable', async () => {
	const mem = createMemoryIOUtils();
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	globalThis.IOUtils = mem.io;

	const paperA = makePaper(
		1,
		1,
		'PAPA',
		{ title: 'Paper Alpha', date: '2024', publicationTitle: 'Science', DOI: '10.1126/science.aaa1111' },
		[{ lastName: 'Chen', firstName: 'Hao' }],
	);
	const paperB = makePaper(
		2,
		1,
		'PAPB',
		{ title: 'Paper Beta /Users/bob/private/beta.pdf', date: '2025', publicationTitle: 'Nature', DOI: '10.1038/s41586-025-22222-x' },
		[{ lastName: 'Li', firstName: 'Mei' }],
	);
	const itemsById = new Map([[1, paperA], [2, paperB]]);
	const env = createMockGalleryEnv(itemsById, 'zh-CN');
	const prefMem = createMemoryPrefAdapter({
		[`extensions.zotero.bridgeflow.${HANDOUT_PREF_KEY}`]: true,
	});
	env.win.Zotero.Prefs = prefMem.adapter;
	globalThis.Zotero = env.win.Zotero;

	const kernel = new PluginKernel({ prefAdapter: prefMem.adapter });
	const store = makeStore('/mem-handout-gallery');

	try {
		assert.equal(isHandoutEnabled(kernel), true);

		// Add original figure on Paper A (with image), subfigure on Paper A (with image), and missing-image figure on Paper B
		const bm1 = await store.figureBookmarks.toggle(
			'att:1:ATT1:p3:fig1',
			{ item: '1:PAPA', title: 'Paper Alpha', attachment: '1:ATT1', page: 3, pageLabel: '3', annotation: '', figure: 'Fig. 1', kind: 'figure', caption: 'Alpha overview' },
			{ thumbnailDataUrl: PNG_SMALL_URL, width: 320, height: 240 },
		);
		await store.figureBookmarks.update(bm1.id, { note: 'INTERNAL_LAB_NOTE_ALPHA' });

		const sub = await store.figureBookmarks.createSubfigure({
			parent: {
				id: bm1.id,
				item: '1:PAPA',
				title: 'Paper Alpha',
				attachment: '1:ATT1',
				annotation: '',
				page: 3,
				pageLabel: '3',
				figure: 'Fig. 1',
				kind: 'figure',
				caption: 'Alpha overview',
				category: '',
			},
			figure: 'Fig. 1a',
			category: '',
			note: 'INTERNAL_SUB_NOTE',
			cropRect: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
			imageDataUrl: PNG_LARGE_URL,
			width: 120,
			height: 120,
		});
		assert.equal(sub.ok, true);

		const bm2 = await store.figureBookmarks.toggle(
			'att:1:ATT2:p9:fig2',
			{ item: '1:PAPB', title: 'Paper Beta /Users/bob/private/beta.pdf', attachment: '1:ATT2', page: 9, pageLabel: 'S9', annotation: '', figure: 'Fig. S2', kind: 'figure', caption: 'Beta missing image' },
			{},
		);
		await store.figureBookmarks.update(bm2.id, { note: 'INTERNAL_LAB_NOTE_BETA' });

		const opened = openFigureLibraryPage({ win: env.win, kernel, store });
		assert.equal(opened, true);
		const page = env.doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
		assert.ok(page);

		// Enter batch selection mode
		const batchToggle = page.querySelector('[data-action="toggle-batch"]');
		batchToggle.click();

		const handoutGroup = page.querySelector('.zbf-fl-batch-handout-group');
		const handoutBtn = page.querySelector('[data-action="export-handout"]');
		const notesCheck = page.querySelector('[data-role="handout-include-notes"]');
		const handoutStatus = page.querySelector('[data-role="handout-status"]');
		assert.ok(handoutGroup && handoutBtn && notesCheck && handoutStatus);
		assert.equal(handoutGroup.hidden, false);
		assert.equal(notesCheck.checked, false, 'personal notes checkbox defaults to unchecked');
		assert.equal(handoutBtn.disabled, true, 'disabled until at least one figure is selected');

		// Change sort mode to 'recent' and verify exported order follows current filtered & sorted order
		const sortSelect = page.querySelector('.zbf-fl-sort');
		sortSelect.value = 'recent';
		sortSelect.dispatchEvent({ type: 'change' });

		const cardsInUiOrder = page.querySelectorAll('.zbf-fl-card');
		assert.equal(cardsInUiOrder.length, 3);
		const expectedIdOrder = cardsInUiOrder.map((c) => c.getAttribute('data-figure-id'));
		// Select all 3 cards (includes original Fig. 1, subfigure Fig. 1a, and missing-image Fig. S2)
		const selectAllBtn = page.querySelector('[data-action="select-all"]');
		selectAllBtn.click();
		assert.equal(handoutBtn.disabled, false);

		handoutBtn.click();
		await flushTicks(8);

		assert.equal(env.downloads.length, 1);
		assert.match(env.downloads[0].filename, /\.html$/i);
		const exportedHtml = env.downloads[0].content;
		assert.equal(exportedHtml.includes('INTERNAL_LAB_NOTE_ALPHA'), false);
		assert.equal(exportedHtml.includes('INTERNAL_SUB_NOTE'), false);
		assert.equal(exportedHtml.includes('INTERNAL_LAB_NOTE_BETA'), false);
		assert.equal(exportedHtml.includes('/Users/bob/private'), false);

		// Verify section order matches UI filtered/sorted card order!
		const figHeadings = [...exportedHtml.matchAll(/<h2 class="zbf-ho-fig">([^<]+)<\/h2>/g)].map((m) => m[1]);
		const labelById = new Map([
			[bm1.id, 'Fig. 1'],
			[sub.record.id, 'Fig. 1a'],
			[bm2.id, 'Fig. S2'],
		]);
		assert.deepEqual(figHeadings, expectedIdOrder.map((id) => labelById.get(id)));
		assert.match(exportedHtml, /data-subfigure="true"/);
		assert.match(exportedHtml, /data-image-state="missing"/);
		assert.match(handoutStatus.textContent, /缺图 1 张/);

		// Test hot disable while open AND mid-export cancellation!
		const origRead = mem.io.read;
		let releaseSlowRead;
		mem.io.read = async (p) => {
			await new Promise((resolve) => { releaseSlowRead = resolve; });
			return origRead(p);
		};
		const beforeCount = env.downloads.length;
		handoutBtn.click();
		await flushTicks(2);

		const cancelBtn = page.querySelector('[data-action="cancel-handout"]');
		assert.equal(cancelBtn.hidden, false, 'cancel button visible during active export');
		assert.equal(cancelBtn.disabled, false, 'cancel button clickable during active export');

		// Click cancel mid-export
		cancelBtn.click();
		releaseSlowRead?.();
		await flushTicks(6);
		assert.equal(env.downloads.length, beforeCount, 'canceling mid-export must not download');
		assert.match(handoutStatus.textContent, /已取消/);

		// Start another slow export, then hot-disable images.gallery.handout mid-flight
		handoutBtn.click();
		await flushTicks(2);
		prefMem.adapter.set(`extensions.zotero.bridgeflow.${HANDOUT_PREF_KEY}`, false);
		releaseSlowRead?.();
		await flushTicks(6);

		assert.equal(isHandoutEnabled(kernel), false);
		assert.equal(handoutGroup.hidden, true, 'hot-disabling images.gallery.handout hides handout controls immediately');
		assert.equal(env.downloads.length, beforeCount, 'hot-disable mid-export cancels download safely');
		assert.equal(store.figureBookmarks.count(), 3, 'hot-disable never deletes bookmarks or images');

		// Restore pref -> handout controls reappear without reopening the page
		mem.io.read = origRead;
		prefMem.adapter.set(`extensions.zotero.bridgeflow.${HANDOUT_PREF_KEY}`, true);
		await flushTicks(3);
		assert.equal(isHandoutEnabled(kernel), true);
		assert.equal(handoutGroup.hidden, false, 're-enabling restores handout controls live');

		// Filter to Paper Alpha only, check include-notes, verify only filtered selected subset exports with personal notes
		const searchInput = page.querySelector('.zbf-fl-search');
		searchInput.value = 'Alpha';
		searchInput.dispatchEvent({ type: 'input' });
		assert.equal(page.querySelectorAll('.zbf-fl-card').length, 2);
		notesCheck.checked = true;
		const countBeforeFiltered = env.downloads.length;
		handoutBtn.click();
		await flushTicks(8);
		assert.equal(env.downloads.length, countBeforeFiltered + 1);
		const filteredHtml = env.downloads[env.downloads.length - 1].content;
		assert.equal((filteredHtml.match(/<section class="zbf-ho-section"/g) ?? []).length, 2);
		assert.equal(filteredHtml.includes('Fig. S2'), false, 'filtered-out item must not be exported');
		assert.equal(filteredHtml.includes('INTERNAL_LAB_NOTE_ALPHA'), true, 'checked opt-in includes personal note');

		// Closing page mid-export aborts cleanly with zero download
		mem.io.read = async (p) => {
			await new Promise((resolve) => { releaseSlowRead = resolve; });
			return origRead(p);
		};
		const countBeforeDispose = env.downloads.length;
		handoutBtn.click();
		await flushTicks(2);
		closeFigureLibraryPage(env.win);
		releaseSlowRead?.();
		await flushTicks(6);
		assert.equal(env.downloads.length, countBeforeDispose, 'closing page mid-export must cancel cleanly');
	} finally {
		closeFigureLibraryPage(env.win);
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	}
});

test('Handout modules obey 360-line limit, XHTML namespace, zero as-any, and scope boundaries', () => {
	const files = [
		'src/domains/workspace/research/figure-gallery-handout-model.ts',
		'src/domains/workspace/research/figure-gallery-handout-html.ts',
		'src/domains/workspace/research/figure-gallery-handout.ts',
		'src/domains/workspace/research/figure-gallery-handout-runner.ts',
		'src/domains/workspace/research/figure-gallery-batch-bar.ts',
		'src/domains/workspace/research/figure-gallery-view-state.ts',
		'src/domains/workspace/research/figure-gallery-icons.ts',
		'src/domains/workspace/research/figure-gallery-styles.ts',
		'src/domains/workspace/research/figure-gallery-page.ts',
	];
	for (const rel of files) {
		const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		const lines = txt.split(/\r?\n/).length;
		assert.ok(lines <= 360, `${rel} exceeds 360-line limit (${lines})`);
		assert.equal(/\.createElement\(/.test(txt), false, `${rel} must use createElementNS`);
		assert.equal(/@ts-ignore|@ts-nocheck/.test(txt), false, `${rel} must not use TS suppressions`);
	}
	for (const rel of files.slice(0, 4)) {
		const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		assert.equal(/\bas\s+any\b/.test(txt), false, `${rel} must not use as any`);
		assert.equal(/curve\s*digitiz|digitize\s*curve|multi-?figure\s*compar|fixed\s*compar/i.test(txt), false);
	}
});
