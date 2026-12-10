import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { bindActionBtn } from '../src/prefs/helpers.ts';
import { FigurePinManager } from '../src/domains/visual-notes/reader/figure-pin-window.ts';
import { backfillDailyCollectionsByDateAdded } from '../src/domains/daily-folder/daily-digest.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('v2.0.0 FTL: XUL button keys zbf-btn-export-workspace and zbf-btn-enable-mod define .label attribute', () => {
	for (const locale of ['en-US', 'zh-CN']) {
		const ftl = fs.readFileSync(path.join(ROOT_DIR, 'locale', locale, 'zotero-bridgeflow.ftl'), 'utf8');
		assert.match(ftl, /^zbf-btn-export-workspace\s*=\s*\r?\n\s+\.label\s*=/m, `${locale} zbf-btn-export-workspace must have .label`);
		assert.match(ftl, /^zbf-btn-enable-mod\s*=\s*\r?\n\s+\.label\s*=/m, `${locale} zbf-btn-enable-mod must have .label`);
	}
});

test('v2.0.0 Prefs: bindActionBtn catches rejected async handlers without unhandled rejection', async () => {
	let captured = null;
	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = { logError: (err) => { captured = err; } };
	const listeners = new Map();
	const btn = { addEventListener: (t, fn) => listeners.set(t, fn) };
	try {
		bindActionBtn(btn, async () => { throw new Error('boom-async'); });
		listeners.get('click')();
		await new Promise((r) => setTimeout(r, 20));
		assert.ok(captured instanceof Error);
		assert.equal(captured.message, 'boom-async');
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('v2.0.0 FigurePinManager: toggleCrossTab stays on mainDoc when originDoc.defaultView is null', () => {
	const prevZotero = globalThis.Zotero;
	const createEl = (doc) => ({
		tagName: 'DIV',
		ownerDocument: doc,
		children: [],
		style: {},
		attrs: new Map(),
		setAttribute(k, v) { this.attrs.set(k, String(v)); },
		removeAttribute(k) { this.attrs.delete(k); },
		appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
		append(...n) { for (const x of n) this.appendChild(x); },
		addEventListener() {},
		removeEventListener() {},
		querySelector() { return null; },
		remove() {},
	});
	const makeDoc = (defaultView) => {
		const doc = {
			defaultView,
			head: null,
			body: null,
			documentElement: null,
			createElementNS: () => createEl(doc),
			getElementById: () => null,
		};
		doc.head = createEl(doc);
		doc.body = createEl(doc);
		doc.documentElement = createEl(doc);
		return doc;
	};
	const mainDoc = makeDoc({ innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} });
	const originDoc = makeDoc({ closed: false, innerWidth: 1000, innerHeight: 800, addEventListener() {}, removeEventListener() {} });
	globalThis.Zotero = { getMainWindow: () => ({ document: mainDoc }) };
	try {
		const mgr = new FigurePinManager();
		mgr.pin(originDoc, { id: 'fig-null', label: 'Fig. 1', caption: 'Cap', pageIndex: 0 });
		assert.equal(mgr.toggleCrossTab('fig-null'), true);
		originDoc.defaultView = null;
		assert.equal(mgr.toggleCrossTab('fig-null'), true, 'Must remain cross-tab when originDoc.defaultView is null');
		mgr.closeAll();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('v2.0.0 Daily-Folder: backfillDailyCollectionsByDateAdded pins original libraryID across await', async () => {
	let activeLib = 1;
	const createdInLibs = [];
	class FakeColl {
		constructor() { this.id = 0; this.name = ''; this.libraryID = 0; this.parentID = null; }
		async saveTx() { this.id = createdInLibs.length + 10; createdInLibs.push(this.libraryID); }
	}
	const win = {
		Zotero: {
			Collection: FakeColl,
			Collections: { getByLibrary: () => [], getByParent: () => [] },
			Libraries: { userLibraryID: 1, get: (id) => ({ libraryID: id, editable: true, libraryType: 'user' }) },
			getActiveZoteroPane: () => ({ getSelectedLibraryID: () => activeLib }),
			Items: {
				getAll: async () => {
					activeLib = 2; // simulate library switch mid-await
					return [{ id: 1, libraryID: 1, isRegularItem: () => true, dateAdded: new Date().toISOString(), inCollection: () => false, addToCollection() {}, saveTx: async () => {} }];
				},
			},
		},
	};
	const res = await backfillDailyCollectionsByDateAdded(win, 7, { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD' });
	assert.equal(res.filed, 1);
	assert.ok(createdInLibs.length > 0);
	assert.ok(createdInLibs.every((id) => id === 1), `Expected all collections created in library 1, got ${createdInLibs}`);
});
