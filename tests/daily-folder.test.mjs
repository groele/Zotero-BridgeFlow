import test from 'node:test';
import assert from 'node:assert/strict';
import {
	addSelectedItemsToDailyCollection,
	buildDailyPathSegments,
	formatDailyDate,
	gotoDailyCollection,
	scanExistingDailyDates,
} from '../src/domains/daily-folder/collection-tree.ts';
import { reconcileDailyFolderTree } from '../src/domains/daily-folder/daily-reconcile.ts';
import {
	openDailyCollectionInMatrix,
	openDailyCollectionInWorkspace,
} from '../src/domains/daily-folder/daily-bridges.ts';
import {
	backfillDailyCollectionsByDateAdded,
	buildDailyReadingDigestMarkdown,
} from '../src/domains/daily-folder/daily-digest.ts';
import {
	DAILY_FOLDER_BUTTON_ID,
	DAILY_FOLDER_MENUITEM_ID,
	DailyFolderDomainModule,
} from '../src/domains/daily-folder/module.ts';
import { DAILY_FOLDER_POPUP_ID } from '../src/domains/daily-folder/calendar-popup.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';

function makeMockWin() {
	const byId = new Map();
	const collections = [];
	let nextId = 10;
	let selectedCollectionId = null;

	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const el = {
			tagName: tag.toUpperCase(),
			localName: tag.toLowerCase(),
			namespaceURI: 'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul',
			id: '',
			className: '',
			textContent: '',
			title: '',
			isConnected: true,
			children,
			style: {},
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
			getAttribute(k) { return attrs.get(k) ?? null; },
			append(...nodes) { for (const n of nodes) { children.push(n); if (n?.id) byId.set(n.id, n); } },
			appendChild(n) { children.push(n); if (n?.id) byId.set(n.id, n); return n; },
			insertBefore(n, ref) {
				const idx = children.indexOf(ref);
				if (idx >= 0) children.splice(idx, 0, n);
				else children.push(n);
				if (n?.id) byId.set(n.id, n);
				return n;
			},
			querySelector() { return null; },
			remove() { el.isConnected = false; if (el.id) byId.delete(el.id); },
			contains(node) {
				if (node === el) return true;
				return children.some((c) => (typeof c.contains === 'function' ? c.contains(node) : c === node));
			},
			getBoundingClientRect: () => ({ left: 400, bottom: 44, top: 20, width: 26, height: 24 }),
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				listeners.set(type, (listeners.get(type) || []).filter((l) => l !== fn));
			},
			click() {
				for (const fn of listeners.get('click') || []) fn({ shiftKey: false, stopPropagation() {}, preventDefault() {} });
			},
		};
		return new Proxy(el, {
			set(target, prop, value) {
				target[prop] = value;
				if (prop === 'textContent') children.length = 0;
				if (prop === 'id' && value) byId.set(String(value), target);
				return true;
			},
		});
	};

	const toolbar = makeEl('toolbar');
	toolbar.id = 'zotero-items-toolbar';
	const itemMenu = makeEl('menupopup');
	itemMenu.id = 'zotero-itemmenu';
	const head = makeEl('head');
	const body = makeEl('body');
	body.appendChild(toolbar);
	body.appendChild(itemMenu);

	const doc = {
		head,
		body,
		documentElement: body,
		getElementById: (id) => byId.get(id) || null,
		querySelector: (sel) => (sel === '#zotero-items-toolbar' ? toolbar : null),
		addEventListener() {},
		removeEventListener() {},
		createElementNS(_ns, tag) { return makeEl(tag); },
		createXULElement(tag) { return makeEl(tag); },
	};

	class MockCollection {
		constructor() {
			this.id = nextId++;
			this.name = '';
			this.libraryID = 1;
			this.parentID = null;
		}
		async saveTx() { collections.push(this); }
		async getChildCollections() { return collections.filter((c) => c.parentID === this.id); }
		getChildItems() { return items.filter((it) => it.collections.includes(this.id)); }
	}
	const items = [
		{
			id: 101,
			collections: [],
			isRegularItem: () => true,
			inCollection: function (cid) { return this.collections.includes(cid); },
			addToCollection: function (cid) { if (!this.collections.includes(cid)) this.collections.push(cid); },
			async saveTx() {},
		},
	];

	const win = {
		innerWidth: 1280,
		innerHeight: 800,
		document: doc,
		addEventListener() {},
		removeEventListener() {},
		Zotero: {
			Libraries: { userLibraryID: 1 },
			Collection: MockCollection,
			Collections: {
				getByLibrary: (libId) => collections.filter((c) => c.libraryID === libId),
				getByParent: (pid) => collections.filter((c) => c.parentID === pid),
			},
			getActiveZoteroPane: () => ({
				getSelectedLibraryIDs: () => [1],
				getSelectedItems: () => items,
				collectionsView: {
					selectCollection: async (id) => { selectedCollectionId = id; },
				},
			}),
		},
	};
	return { win, toolbar, collections, getSelectedCollectionId: () => selectedCollectionId };
}

test('formatDailyDate, scanExistingDailyDates, and gotoDailyCollection create and navigate hierarchy', async () => {
	const d = new Date(2026, 11, 7); // 2026-12-07
	assert.equal(formatDailyDate(d, 'YYYY-MM-DD'), '2026-12-07');
	assert.equal(formatDailyDate(d, 'YYYY.MM.DD'), '2026.12.07');

	const { win, collections, getSelectedCollectionId } = makeMockWin();
	const missing = await gotoDailyCollection(win, d, {
		rootName: 'Daily Folder',
		dateFormat: 'YYYY-MM-DD',
		createIfMissing: false,
	});
	assert.equal(missing, null);
	assert.equal(collections.length, 0);

	const created = await gotoDailyCollection(win, d, {
		rootName: 'Daily Folder',
		dateFormat: 'YYYY-MM-DD',
		createIfMissing: true,
	});
	assert.ok(created);
	assert.equal(collections.map((c) => c.name).join(' / '), 'Daily Folder / 2026 / 2026-12 / 2026-12-07');
	assert.equal(getSelectedCollectionId(), created.id);

	const scanned = await scanExistingDailyDates(win, 'Daily Folder', 'YYYY-MM-DD');
	assert.equal(scanned.has('2026-12-07'), true);
	assert.equal(scanned.get('2026-12-07'), 0);

	const filed = await addSelectedItemsToDailyCollection(win, d, {
		rootName: 'Daily Folder',
		dateFormat: 'YYYY-MM-DD',
	});
	assert.equal(filed.added, 1);
	const scannedAfter = await scanExistingDailyDates(win, 'Daily Folder', 'YYYY-MM-DD');
	assert.equal(scannedAfter.get('2026-12-07'), 1);
});

test('DailyFolderDomainModule mounts toolbar button, registers commands, toggles popup, and cleans up on stop', async () => {
	const { win, toolbar } = makeMockWin();
	const kernel = new PluginKernel();
	const mod = new DailyFolderDomainModule(kernel);
	kernel.registerDomain(mod);
	await kernel.start();
	kernel.onMainWindowLoad(win);

	const btn = win.document.getElementById(DAILY_FOLDER_BUTTON_ID);
	assert.ok(btn, 'Expected toolbar button mounted');
	assert.equal(toolbar.children.length, 1);
	assert.ok(win.document.getElementById(DAILY_FOLDER_MENUITEM_ID), 'Expected item context menuitem mounted');

	const cmds = kernel.commands.query('>', win);
	assert.ok(cmds.some((c) => c.title.includes('Daily Folder Calendar') || c.title.includes('每日文件夹日历')));
	assert.ok(cmds.some((c) => c.title.includes("Today's Folder") || c.title.includes('今日文件夹')));
	assert.ok(cmds.some((c) => c.title.includes('File Selected Items') || c.title.includes('归档到今日文件夹')));

	btn.click();
	assert.ok(win.document.getElementById(DAILY_FOLDER_POPUP_ID), 'Expected calendar popup opened on click');

	btn.click();
	assert.equal(win.document.getElementById(DAILY_FOLDER_POPUP_ID), null, 'Expected calendar popup closed on second click');

	mod.stop();
	assert.equal(win.document.getElementById(DAILY_FOLDER_BUTTON_ID), null, 'Expected button removed on stop');
	assert.equal(win.document.getElementById(DAILY_FOLDER_MENUITEM_ID), null, 'Expected menuitem removed on stop');
	kernel.shutdown();
});

test('DailyFolder supports hierarchy modes, dateAdded backfill, digest markdown, and Workspace/Matrix ports', async () => {
	const d = new Date(2026, 11, 7); // 2026-12-07 (ISO week 50)
	assert.deepEqual(buildDailyPathSegments(d, 'YYYY-MM-DD', 'year-month-day'), ['2026', '2026-12', '2026-12-07']);
	assert.deepEqual(buildDailyPathSegments(d, 'YYYY-MM-DD', 'year-week-day'), ['2026', '2026-12', '2026-12-07']);
	assert.deepEqual(buildDailyPathSegments(d, 'YYYY-MM-DD', 'year-day'), ['2026', '2026-12', '2026-12-07']);

	const { win } = makeMockWin();
	const nowIso = new Date().toISOString();
	const oldIso = '2020-01-01T00:00:00Z';
	const libItems = [
		{
			id: 201,
			dateAdded: nowIso,
			firstCreator: 'Zhang',
			collections: [],
			isRegularItem: () => true,
			getField: (f) => (f === 'title' ? 'Quantum Transport Paper' : f === 'year' ? '2026' : ''),
			inCollection: function (cid) { return this.collections.includes(cid); },
			addToCollection: function (cid) { if (!this.collections.includes(cid)) this.collections.push(cid); },
			async saveTx() {},
		},
		{
			id: 202,
			dateAdded: oldIso,
			collections: [],
			isRegularItem: () => true,
			getField: () => 'Old Paper',
			inCollection: function (cid) { return this.collections.includes(cid); },
			addToCollection: function (cid) { if (!this.collections.includes(cid)) this.collections.push(cid); },
			async saveTx() {},
		},
	];
	win.Zotero.Items = { getAll: async () => libItems };
	const origGetByParent = win.Zotero.Collections.getByParent;
	const origGetByLibrary = win.Zotero.Collections.getByLibrary;
	const attachChildGetter = (c) => {
		c.getChildItems = () => libItems.filter((it) => it.collections.includes(c.id));
		return c;
	};
	win.Zotero.Collections.getByParent = (pid) => origGetByParent(pid).map(attachChildGetter);
	win.Zotero.Collections.getByLibrary = (lid) => origGetByLibrary(lid).map(attachChildGetter);

	const res = await backfillDailyCollectionsByDateAdded(win, 7, { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-month-day' });
	assert.equal(res.scanned, 1);
	assert.equal(res.filed, 1);

	const digest = await buildDailyReadingDigestMarkdown(win, new Date(), { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-month-day' });
	assert.equal(digest.count, 1);
	assert.match(digest.markdown, /Quantum Transport Paper/);

	const kernel = new PluginKernel();
	let openedIds = [];
	let matrixCall = null;
	kernel.ports.register('workspace', {
		focusOrOpenItem: async (req) => { openedIds.push(req.itemID); return 'opened'; },
		groupOpenTabsByItemIDs: (name, ids) => ({ groupId: name, count: ids.length }),
		setCitationBadges() {},
		getGroupSummaries: () => [],
		getReaderNeighbors: () => null,
		registerSpotlightProvider: () => () => {},
	});
	kernel.ports.register('visual-notes', {
		openMatrix: (_w, title, ids) => { matrixCall = { title, ids }; },
		openHub() {},
		toggleGallery() {},
		refreshLibraryViews() {},
	});

	const wsRes = await openDailyCollectionInWorkspace(kernel, win, new Date(), { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD' });
	assert.equal(wsRes.opened, 1);
	assert.deepEqual(openedIds, [201]);

	const mxCount = await openDailyCollectionInMatrix(kernel, win, new Date(), { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD' });
	assert.equal(mxCount, 1);
	assert.deepEqual(matrixCall?.ids, [201]);
	kernel.shutdown();
});

test('DailyFolder reconciles misplaced year-day folders and duplicate siblings into canonical YYYY/YYYY-MM/YYYY-MM-DD', async () => {
	let nextId = 500;
	const allColls = [];
	const itemColls = new Map([[1001, new Set()], [1002, new Set()]]);
	class FakeColl {
		constructor(id, name, parentID = null) {
			this.id = id;
			this.name = name;
			this.libraryID = 1;
			this.parentID = parentID;
			this.erased = false;
		}
		async getChildCollections() {
			return allColls.filter((c) => !c.erased && c.parentID === this.id);
		}
		getChildItems() {
			const res = [];
			for (const [itemId, set] of itemColls.entries()) {
				if (set.has(this.id)) {
					res.push({
						id: itemId,
						libraryID: 1,
						inCollection: (cid) => itemColls.get(itemId).has(cid),
						addToCollection: (cid) => itemColls.get(itemId).add(cid),
						removeFromCollection: (cid) => itemColls.get(itemId).delete(cid),
						saveTx: async () => {},
					});
				}
			}
			return res;
		}
		async saveTx() {
			if (!this.id) {
				this.id = nextId++;
				allColls.push(this);
			}
		}
		async eraseTx() {
			this.erased = true;
		}
	}
	const root = new FakeColl(1, 'Daily Folder', null);
	const y2026 = new FakeColl(2, '2026', 1);
	const m202612 = new FakeColl(3, '2026-12', 2);
	const canonDay1 = new FakeColl(4, '2026-12-01', 3);
	const misplacedDay1 = new FakeColl(5, '2026-12-01', 2);
	const misplacedDay2 = new FakeColl(6, '2026-12-02', 2);
	allColls.push(root, y2026, m202612, canonDay1, misplacedDay1, misplacedDay2);
	itemColls.get(1001).add(4);
	itemColls.get(1002).add(5);

	let selectedId = null;
	const win = {
		Zotero: {
			Collection: function () { return new FakeColl(0, '', null); },
			Collections: {
				getByLibrary: () => allColls.filter((c) => !c.erased),
				getByParent: (pid) => allColls.filter((c) => !c.erased && c.parentID === pid),
			},
			Libraries: { userLibraryID: 1, get: () => ({ libraryID: 1, editable: true, libraryType: 'user' }) },
			getActiveZoteroPane: () => ({
				getSelectedLibraryID: () => 1,
				collectionsView: { selectCollection: async (id) => { selectedId = id; } },
			}),
		},
	};
	await reconcileDailyFolderTree(win, 'Daily Folder', 1);
	assert.equal(misplacedDay1.erased, true);
	assert.equal(misplacedDay2.parentID, m202612.id);
	assert.equal(itemColls.get(1001).has(canonDay1.id), true);
	assert.equal(itemColls.get(1002).has(canonDay1.id), true);

	const target = await gotoDailyCollection(win, new Date(2026, 11, 1), {
		rootName: 'Daily Folder',
		dateFormat: 'YYYY-MM-DD',
		createIfMissing: false,
	});
	assert.equal(target?.id, canonDay1.id);
	assert.equal(selectedId, canonDay1.id);
});

test('calendar scans and navigation never mutate custom duplicates or legacy dates', async () => {
	const nodes = [];
	let writes = 0;
	for (const [id,name,parentID] of [[1,'Daily Folder',null],[2,'Research',1],[3,'Research',1],[4,'2026-12-01',1],[5,'2026',1],[6,'2026-12',5],[7,'2026-12-01',6]]) {
		nodes.push({ id, name, parentID, getChildCollections: () => nodes.filter(n => n.parentID === id),
			getChildItems: () => [4,7].includes(id) ? [10] : [], eraseTx: () => writes++, saveTx: () => writes++ });
	}
	const win = { Zotero: { Collections: { getByLibrary: () => nodes }, Libraries: {userLibraryID: 1},
		getActiveZoteroPane: () => ({ collectionsView: { selectCollection() {} } }) } };
	const opts = { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', createIfMissing: false };
	assert.equal((await scanExistingDailyDates(win, opts.rootName, opts.dateFormat)).get('2026-12-01'), 1);
	assert.equal((await gotoDailyCollection(win, new Date(2026,11,1), opts)).id, 7);
	nodes.pop();
	assert.equal((await gotoDailyCollection(win, new Date(2026,11,1), opts)).id, 4);
	assert.equal(writes, 0);
});
