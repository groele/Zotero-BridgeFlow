import test from 'node:test';
import assert from 'node:assert/strict';

import {
	ensureDailyCollectionOnly,
	fileItemsToDailyCollection,
	isDailyLibraryWritable,
} from '../src/domains/daily-folder/collection-tree.ts';
import { executeBatchLookup } from '../src/domains/inspector/lookup/citation-batch-lookup.ts';
import { CitationLookupEngine } from '../src/domains/inspector/lookup/citation-lookup-engine.ts';
import { CitationHistoryStore } from '../src/services/citation-history-store.ts';
import { extractReferenceQueryFromLink } from '../src/domains/pdf-reader/citation-preview-extract.ts';
import { CitationPreviewCard } from '../src/domains/pdf-reader/citation-preview-card.ts';
import { FigurePinManager } from '../src/domains/pdf-reader/figure-pin-window.ts';

function makeFakeDoc() {
	class FakeEl {
		constructor(tag, doc) {
			this.tagName = tag.toUpperCase();
			this.ownerDocument = doc;
			this.children = [];
			this.attrs = new Map();
			this.style = {};
			this.listeners = new Map();
			this.parentNode = null;
			this.className = '';
			this.id = '';
			this.disabled = false;
			this._text = '';
		}
		get isConnected() { return this.parentNode !== null; }
		get textContent() { return this._text; }
		set textContent(v) { this._text = String(v ?? ''); if (v === '') this.children = []; }
		setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); }
		getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
		removeAttribute(k) { this.attrs.delete(k); }
		appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
		append(...nodes) { for (const n of nodes) this.appendChild(n); }
		remove() {
			if (!this.parentNode) return;
			this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
			this.parentNode = null;
		}
		addEventListener(type, fn) {
			const arr = this.listeners.get(type) || [];
			arr.push(fn);
			this.listeners.set(type, arr);
		}
		removeEventListener(type, fn) {
			const arr = this.listeners.get(type) || [];
			this.listeners.set(type, arr.filter((f) => f !== fn));
		}
		dispatchEvent(ev) {
			for (const fn of [...(this.listeners.get(ev.type) || [])]) fn(ev);
		}
		getBoundingClientRect() { return { left: 0, top: 0, right: 360, bottom: 160, width: 360, height: 160 }; }
		querySelector(sel) {
			const cls = sel.startsWith('.') ? sel.slice(1) : null;
			const id = sel.startsWith('#') ? sel.slice(1) : null;
			for (const c of this.children) {
				if (cls && String(c.className || '').split(/\s+/).includes(cls)) return c;
				if (id && c.id === id) return c;
				const deep = c.querySelector?.(sel);
				if (deep) return deep;
			}
			return null;
		}
	}
	const docListeners = new Map();
	const doc = {
		head: null,
		body: null,
		documentElement: null,
		defaultView: { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout },
		createElement(tag) { return new FakeEl(tag, doc); },
		createElementNS(_ns, tag) { return new FakeEl(tag, doc); },
		getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
		querySelector(sel) { return doc.documentElement.querySelector(sel); },
		addEventListener(type, fn) {
			const arr = docListeners.get(type) || [];
			arr.push(fn);
			docListeners.set(type, arr);
		},
		removeEventListener(type, fn) {
			const arr = docListeners.get(type) || [];
			docListeners.set(type, arr.filter((f) => f !== fn));
		},
	};
	doc.documentElement = new FakeEl('html', doc);
	doc.head = new FakeEl('head', doc);
	doc.body = new FakeEl('body', doc);
	doc.documentElement.append(doc.head, doc.body);
	return doc;
}

test('v1.9.7 Daily-Folder: isDailyLibraryWritable rejects feed and read-only libraries', () => {
	const libs = new Map([
		[1, { libraryID: 1, editable: true, libraryType: 'user' }],
		[2, { libraryID: 2, editable: false, libraryType: 'group' }],
		[3, { libraryID: 3, editable: true, libraryType: 'feed' }],
	]);
	const win = { Zotero: { Libraries: { get: (id) => libs.get(id) } } };
	assert.equal(isDailyLibraryWritable(win, 1), true);
	assert.equal(isDailyLibraryWritable(win, 2), false);
	assert.equal(isDailyLibraryWritable(win, 3), false);
});

test('v1.9.7 Daily-Folder: concurrent ensureDailyCollectionOnly deduplicates collection creation', async () => {
	let nextId = 10;
	const created = [];
	const byLib = [];
	const childrenByParent = new Map();
	class FakeCollection {
		constructor() {
			this.id = 0;
			this.name = '';
			this.libraryID = 1;
			this.parentID = null;
		}
		async getChildCollections() { return childrenByParent.get(this.id) || []; }
		async saveTx(options) {
			assert.equal(options?.skipSelect, true, 'Do not switch the active collection during background filing');
			await new Promise((r) => setTimeout(r, 15));
			this.id = nextId++;
			created.push({ id: this.id, name: this.name, parentID: this.parentID });
			if (!this.parentID) byLib.push(this);
			else {
				const arr = childrenByParent.get(this.parentID) || [];
				arr.push(this);
				childrenByParent.set(this.parentID, arr);
			}
		}
	}
	const win = {
		Zotero: {
			Collection: FakeCollection,
			Collections: { getByLibrary: () => byLib },
			Libraries: { userLibraryID: 1, get: () => ({ editable: true, libraryType: 'user' }) },
		},
	};
	const date = new Date(2026, 11, 9);
	const opts = { rootName: 'Daily', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-month-day' };
	const [r1, r2] = await Promise.all([
		ensureDailyCollectionOnly(win, date, opts, 1),
		ensureDailyCollectionOnly(win, date, opts, 1),
	]);
	assert.equal(r1?.collection?.id, r2?.collection?.id);
	assert.equal(created.length, 4, `Expected 4 collections (root/year/month/day), got ${created.length}`);
});

test('v1.9.7 Daily-Folder: fileItemsToDailyCollection skips cross-library items', async () => {
	const addedTo = [];
	const dayColl = { id: 99, name: '2026-12-09', getChildCollections: async () => [] };
	const yearColl = { id: 2, name: '2026', getChildCollections: async () => [dayColl] };
	const rootColl = { id: 1, name: 'Daily', parentID: null, getChildCollections: async () => [yearColl] };
	class FakeColl {
		constructor() { this.id = 99; this.name = ''; this.libraryID = 1; this.parentID = null; }
		async getChildCollections() { return []; }
		async saveTx() {}
	}
	const win = {
		Zotero: {
			Collection: FakeColl,
			Collections: { getByLibrary: () => [rootColl] },
			Libraries: { userLibraryID: 1, get: (id) => ({ libraryID: id, editable: id === 1, libraryType: 'user' }) },
		},
	};
	const itemSameLib = {
		id: 101, libraryID: 1, isRegularItem: () => true, inCollection: () => false,
		addToCollection: (cid) => addedTo.push(cid), saveTx: async () => {},
	};
	const itemOtherLib = {
		id: 102, libraryID: 2, isRegularItem: () => true, inCollection: () => false,
		addToCollection: (cid) => addedTo.push(cid), saveTx: async () => {},
	};
	const res = await fileItemsToDailyCollection(
		win,
		[itemSameLib, itemOtherLib],
		new Date(2026, 11, 9),
		{ rootName: 'Daily', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-day' },
		1,
	);
	assert.equal(res.added, 1);
	assert.deepEqual(addedTo, [99]);
});

test('v1.9.7 Batch Lookup: clears stale data-l10n-id before rendering progress and results', async () => {
	const doc = makeFakeDoc();
	const statusDiv = doc.createElement('div');
	doc.body.appendChild(statusDiv);
	statusDiv.setAttribute('data-l10n-id', 'zbf-lookup-status-error');
	statusDiv.setAttribute('data-l10n-args', '{"foo":"bar"}');
	const engine = {
		async resolveRich(raw) {
			return { parsed: null, historyMatched: false, candidates: [{ itemID: 7, title: `Hit ${raw}`, score: 95, source: 'doi' }] };
		},
	};
	await executeBatchLookup({
		lines: ['10.1000/abc-1234', '10.1000/def-5678'],
		doc,
		statusDiv,
		engine,
		useHistory: false,
		signal: new AbortController().signal,
		isActive: () => true,
		onLocate: () => true,
		onSelectAll: () => {},
	});
	assert.equal(statusDiv.getAttribute('data-l10n-id'), null);
	assert.equal(statusDiv.getAttribute('data-l10n-args'), null);
	assert.ok(statusDiv.querySelector('.viewflow-lookup-card'));
});

test('v1.9.7 Lookup Engine: Zotero.Search 0-hit DOI prefilter returns empty without calling Items.getAll', async () => {
	const prevZotero = globalThis.Zotero;
	let getAllCalls = 0;
	globalThis.Zotero = {
		Libraries: { userLibraryID: 1 },
		Search: class {
			addCondition() {}
			async search() { return []; }
		},
		Items: {
			async getAsync() { return []; },
			async getAll() { getAllCalls++; return []; },
		},
	};
	try {
		const engine = new CitationLookupEngine(new CitationHistoryStore());
		const res = await engine.resolveRich('10.1000/nonexistent-doi-197', { libraryID: 1, useHistory: false });
		assert.equal(res.candidates.length, 0);
		assert.equal(getAllCalls, 0, 'Items.getAll should not be called when DOI search succeeds with 0 hits');
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('v1.9.7 Reader Citation Preview: malformed percent-encoding in DOI link does not throw', () => {
	const target = extractReferenceQueryFromLink('https://doi.org/10.1000/abc%ZZdef', '[1]');
	assert.equal(target.kind, 'doi');
	assert.equal(target.query, '10.1000/abc%ZZdef');
});

test('v1.9.7 Reader Citation Preview: hide() cleans up active resize listeners', () => {
	const doc = makeFakeDoc();
	let added = 0;
	let removed = 0;
	const origAdd = doc.addEventListener;
	const origRemove = doc.removeEventListener;
	doc.addEventListener = (type, fn, cap) => {
		if (type === 'mousemove' || type === 'mouseup') added++;
		return origAdd(type, fn, cap);
	};
	doc.removeEventListener = (type, fn, cap) => {
		if (type === 'mousemove' || type === 'mouseup') removed++;
		return origRemove(type, fn, cap);
	};
	const card = new CitationPreviewCard(doc, {
		onOpenPdf: () => {},
		onLocateLibrary: () => {},
		onCopyCitation: () => {},
		onCopyText: () => {},
	});
	card.showLoading({ left: 10, top: 10, right: 50, bottom: 30 }, '10.1000/test');
	const handle = doc.querySelector('.zbf-cp-resize');
	assert.ok(handle);
	handle.dispatchEvent({ type: 'mousedown', clientX: 100, clientY: 100, preventDefault() {}, stopPropagation() {} });
	assert.equal(added, 2);
	card.hide();
	assert.equal(removed, 2, 'hide() must remove active mousemove/mouseup resize listeners');
});

test('v1.9.7 FigurePinManager: toggleCrossTab stays on mainDoc when originDoc window is closed', () => {
	const prevZotero = globalThis.Zotero;
	const mainDoc = makeFakeDoc();
	const originDoc = makeFakeDoc();
	originDoc.defaultView = { closed: false, innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
	globalThis.Zotero = { getMainWindow: () => ({ document: mainDoc }) };
	try {
		const mgr = new FigurePinManager();
		mgr.pin(originDoc, { id: 'fig-1', label: 'Fig. 1', caption: 'Test', pageIndex: 0 });
		assert.equal(mgr.toggleCrossTab('fig-1'), true);
		originDoc.defaultView.closed = true;
		assert.equal(mgr.toggleCrossTab('fig-1'), true, 'Should remain cross-tab when origin window is closed');
		mgr.closeAll();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});
