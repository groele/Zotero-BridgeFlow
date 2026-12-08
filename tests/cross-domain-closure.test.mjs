import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { buildOrphanBannerModel, formatRecoverReceipt, OrphanSelectionState } from '../src/domains/inspector/word-panel/word-cite-orphan-model.ts';
import { createOrphanAccordionDom, renderOrphanCardDom } from '../src/domains/inspector/word-panel/word-cite-orphan-ui.ts';
import { createWordCiteBodyState, renderWordCitePanel } from '../src/domains/inspector/word-panel/word-cite-panel-ui.ts';
import { assembleWordCiteViewModel } from '../src/domains/inspector/word-panel/word-cite-panel-model.ts';
import { createReminderCardDom, renderReminderCardDom } from '../src/domains/inspector/word-panel/word-cite-reminders-ui.ts';
import { ReminderUiState } from '../src/domains/inspector/word-panel/word-cite-reminders-model.ts';
import { handleWordCiteReceiptAction, openWordCiteItemInWorkspace } from '../src/domains/inspector/word-panel/word-cite-requests.ts';
import { CitationPreviewCard } from '../src/domains/visual-notes/reader/citation-preview-card.ts';
import { syncGallerySelectionBar } from '../src/domains/visual-notes/gallery/gallery-selection-bar.ts';
import { buildDailyReadingDigestMarkdown } from '../src/domains/daily-folder/daily-digest.ts';
import { focusOrOpenTrackedItem } from '../src/domains/workspace/tabs/tab-actions-helpers.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { encodeRemarkForExtra } from '../src/services/brief-note-codec.ts';

function makeMockDoc(lang = 'zh-CN') {
	const byId = new Map();
	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const classes = new Set();
		const children = [];
		const el = {
			tagName: tag.toUpperCase(),
			localName: tag.toLowerCase(),
			id: '',
			type: '',
			textContent: '',
			title: '',
			hidden: false,
			disabled: false,
			checked: false,
			tabIndex: -1,
			children,
			style: {},
			isConnected: true,
			classList: {
				add(...names) { for (const n of names) classes.add(n); },
				remove(...names) { for (const n of names) classes.delete(n); },
				toggle(name, force) {
					const next = force === undefined ? !classes.has(name) : Boolean(force);
					if (next) classes.add(name); else classes.delete(name);
					return next;
				},
				contains(name) { return classes.has(name); },
			},
			get className() { return [...classes].join(' '); },
			set className(v) {
				classes.clear();
				for (const p of String(v || '').split(/\s+/).filter(Boolean)) classes.add(p);
			},
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
			getAttribute(k) { return attrs.get(k) ?? null; },
			removeAttribute(k) { attrs.delete(k); },
			append(...nodes) { for (const n of nodes) { children.push(n); n.parentNode = el; if (n?.id) byId.set(n.id, n); } },
			appendChild(n) { children.push(n); n.parentNode = el; if (n?.id) byId.set(n.id, n); return n; },
			replaceChildren(...nodes) { children.length = 0; el.append(...nodes); },
			remove() { el.isConnected = false; if (el.id) byId.delete(el.id); },
			contains(node) {
				if (node === el) return true;
				return children.some((c) => (typeof c.contains === 'function' ? c.contains(node) : c === node));
			},
			closest(sel) {
				if (sel === 'button' && el.localName === 'button') return el;
				return null;
			},
			querySelector(sel) {
				if (sel.startsWith('#')) return byId.get(sel.slice(1)) ?? null;
				return null;
			},
			querySelectorAll() { return []; },
			getBoundingClientRect: () => ({ left: 100, top: 100, right: 200, bottom: 120, width: 100, height: 20 }),
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				listeners.set(type, (listeners.get(type) || []).filter((l) => l !== fn));
			},
			click() {
				for (const fn of listeners.get('click') || []) {
					fn({ target: el, stopPropagation() {}, preventDefault() {} });
				}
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

	const head = makeEl('head');
	const body = makeEl('body');
	const documentElement = makeEl('html');
	documentElement.setAttribute('lang', lang);
	const doc = {
		head,
		body,
		documentElement,
		defaultView: { innerWidth: 1200, innerHeight: 800, setTimeout },
		createElementNS(_ns, tag) { return makeEl(tag); },
		createElement(tag) { return makeEl(tag); },
		getElementById(id) { return byId.get(id) ?? null; },
		addEventListener() {},
		removeEventListener() {},
	};
	for (const node of [head, body, documentElement]) node.ownerDocument = doc;
	return doc;
}

function findButtonsByClass(root, cls) {
	const out = [];
	const walk = (n) => {
		if (!n) return;
		if (n.classList?.contains(cls)) out.push(n);
		for (const c of n.children || []) walk(c);
	};
	walk(root);
	return out;
}

test('1a. Word orphan row renders lookup button (including missing orphans) and triggers InspectorPort.openLookup', () => {
	const doc = makeMockDoc('zh-CN');
	const refs = createOrphanAccordionDom(doc);
	const model = buildOrphanBannerModel([
		{
			key: 'missing-1',
			kind: 'missing',
			ordinal: 3,
			shortText: '(Doe, 2022)',
			title: 'Deep Learning for Citations',
			authorYear: 'Doe, 2022',
			itemData: { DOI: '10.1000/xyz123' },
		},
		{
			key: 'missing-2',
			kind: 'missing',
			ordinal: 4,
			shortText: '(Roe, 2021)',
			title: 'Unrecoverable Citation',
			authorYear: 'Roe, 2021',
		},
	], true);

	assert.equal(model.rows[0].lookupQuery, '10.1000/xyz123');
	assert.equal(model.rows[1].recoverable, false);
	assert.equal(model.rows[1].lookupQuery, 'Unrecoverable Citation Roe, 2021');

	const queries = [];
	renderOrphanCardDom(doc, refs, model, false, {
		onToggleItem() {},
		onLookupOrphan(q) { queries.push(q); },
	});

	const lookupBtns = findButtonsByClass(refs.listEl, 'zbf-wc-orphan-lookup');
	assert.equal(lookupBtns.length, 2);
	lookupBtns[1].click();
	assert.deepEqual(queries, ['Unrecoverable Citation Roe, 2021']);
});

test('1b. Word panel receipt & citeCard wire WorkspacePort.focusOrOpenItem', async () => {
	const kernel = new PluginKernel();
	const opened = [];
	kernel.ports.register('workspace', {
		focusOrOpenItem: async (req) => { opened.push(req); return 'opened'; },
		groupOpenTabsByItemIDs: () => null,
		setCitationBadges: () => {},
		getGroupSummaries: () => [],
		getReaderNeighbors: () => null,
		registerSpotlightProvider: () => () => {},
	});

	const receipt = formatRecoverReceipt({
		restoredCount: 1,
		importedCount: 0,
		skippedCount: 0,
		recoveredItemIDs: [42],
		sessionID: 'doc-1',
	}, true);
	const openAct = receipt.actions?.find((a) => a.kind === 'open-recovered');
	assert.ok(openAct);

	const doc = makeMockDoc('zh-CN');
	const root = doc.createElement('div');
	root.ownerDocument = doc;
	const st = { root };
	handleWordCiteReceiptAction({
		kernel,
		services: { reminders: { setIgnored() { return ''; } } },
		reminderState: { expanded: false, filter: 'active', lastUndoKey: '' },
		hasPendingRequest: () => false,
		beginRequest: () => 'r1',
		finishRequest: () => {},
		setReceipt: () => {},
		renderAllBodies: () => {},
	}, openAct, st);
	assert.deepEqual(opened, [{ itemID: 42, preferExistingTab: true }]);

	openWordCiteItemInWorkspace(kernel, 77);
	assert.deepEqual(opened[1], { itemID: 77, preferExistingTab: true });

	// citeCard openWorkspaceBtn visibility
	const ac = new AbortController();
	const panelBody = doc.createElement('div');
	panelBody.ownerDocument = doc;
	const bodyState = createWordCiteBodyState(doc, panelBody, { onToggleAccordion() {}, onSelectFilter() {} }, ac.signal);
	bodyState.lastItemIDs = [77];
	const { vm } = assembleWordCiteViewModel({
		zh: true,
		snap: null,
		items: [{ id: 77, getField: () => 'Paper Title' }],
		itemIDs: [77],
		groups: [],
		getPref: () => true,
		sectionEnabled: true,
		pending: false,
		orphanState: new OrphanSelectionState(),
		reminderState: new ReminderUiState(),
		isReminderIgnored: () => false,
		receipt: { text: '', tone: 'none' },
	});
	const noopCb = {
		onToggleAccordion() {}, onToggleItem() {}, onToggleExpand() {},
		onReceiptAction() {}, onDismissReceipt() {},
		onLocateItem() {}, onIgnoreItem() {}, onRestoreItem() {},
	};
	renderWordCitePanel(bodyState, vm, noopCb, noopCb);
	assert.equal(bodyState.openWorkspaceBtn.hidden, false);
	assert.equal(bodyState.synergyEl.hidden, false);

	bodyState.lastItemIDs = [];
	const { vm: emptyVm } = assembleWordCiteViewModel({
		zh: true,
		snap: null,
		items: [],
		itemIDs: [],
		groups: [],
		getPref: () => true,
		sectionEnabled: true,
		pending: false,
		orphanState: new OrphanSelectionState(),
		reminderState: new ReminderUiState(),
		isReminderIgnored: () => false,
		receipt: { text: '', tone: 'none' },
	});
	renderWordCitePanel(bodyState, emptyVm, noopCb, noopCb);
	assert.equal(bodyState.openWorkspaceBtn.hidden, true);
});

test('1c. Reminder row renders Open button and invokes onOpenItem', () => {
	const doc = makeMockDoc('zh-CN');
	const ac = new AbortController();
	const refs = createReminderCardDom(doc, { onToggleAccordion() {}, onSelectFilter() {} }, ac.signal);
	const opened = [];
	renderReminderCardDom(doc, refs, {
		visible: true,
		expanded: true,
		filter: 'active',
		headerBadge: '1',
		headerBadgeTone: 'warn',
		headerTitle: '1 篇待补全',
		headerActionHint: '',
		activeTabLabel: '待处理 (1)',
		ignoredTabLabel: '已忽略 (0)',
		scopeHint: '',
		emptyText: '',
		ignoredCount: 0,
		checkedCount: 1,
		rows: [{
			itemID: 91,
			cacheKey: 'k91',
			ordinal: 1,
			title: 'Incomplete Paper',
			itemTypeLabel: 'Journal',
			creatorYear: 'Lee 2023',
			sourceLabel: 'Cited',
			fields: [{ text: 'DOI', kind: 'missing' }],
			ignored: false,
		}],
	}, true, {
		onLocateItem() {},
		onOpenItem(id) { opened.push(id); },
		onIgnoreItem() {},
		onRestoreItem() {},
	});
	const row = refs.listEl.children[0];
	const foot = row.children[2];
	const openBtn = foot.children[2];
	assert.equal(openBtn.textContent, '打开');
	openBtn.click();
	assert.deepEqual(opened, [91]);
});

test('2. PDF CitationPreviewCard unmatched state shows Find in Lookup Panel button and invokes onOpenLookup', () => {
	const doc = makeMockDoc('zh-CN');
	const lookupQueries = [];
	const copiedTexts = [];
	const card = new CitationPreviewCard(doc, {
		onOpenPdf() {},
		onLocateLibrary() {},
		onCopyCitation() {},
		onCopyText(t) { copiedTexts.push(t); },
		onOpenLookup(q) { lookupQueries.push(q); },
	});
	card.showResult({ left: 10, top: 10, right: 50, bottom: 30 }, 'Vaswani et al., 2017', []);
	const cardEl = doc.getElementById('zbf-cite-preview-card');
	assert.ok(cardEl);
	const btns = findButtonsByClass(cardEl, 'zbf-cp-btn');
	assert.equal(btns.length, 2);
	assert.equal(btns[0].textContent, '复制文本');
	assert.equal(btns[1].textContent, '在右侧反查面板中查找');

	btns[0].click();
	assert.deepEqual(copiedTexts, ['Vaswani et al., 2017']);

	btns[1].click();
	assert.deepEqual(lookupQueries, ['Vaswani et al., 2017']);
	assert.equal(card.isOpen(), false);
});

test('3. Gallery selection bar renders Copy CSL button and invokes clipboard.copyItems', async () => {
	const doc = makeMockDoc('zh-CN');
	const panel = doc.createElement('div');
	panel.ownerDocument = doc;
	const kernel = new PluginKernel();
	const copiedCalls = [];
	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = {
		Items: {
			get: (id) => ({ id, deleted: false, getField: () => `Title ${id}` }),
		},
	};
	try {
		syncGallerySelectionBar({
			doc,
			win: doc.defaultView,
			panel,
			selectedIDs: new Set([101, 102]),
			zh: true,
			kernel,
			clipboard: {
				copyItems: async (items, opts) => {
					copiedCalls.push({ ids: items.map((i) => i.id), source: opts.source });
					return true;
				},
			},
			onClear() {},
		});
		const bar = panel.querySelector('#zbf-gal-sel-bar');
		assert.ok(bar);
		const btns = findButtonsByClass(bar, 'zbf-gal-sel-btn');
		const copyBtn = btns.find((b) => b.textContent === '复制 CSL 引文');
		assert.ok(copyBtn);
		copyBtn.click();
		await new Promise((r) => setTimeout(r, 10));
		assert.deepEqual(copiedCalls, [{ ids: [101, 102], source: 'tab-menu' }]);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('4. Daily digest reads remarks & reading progress via SharedReadingNotesFacade and falls back to Extra', async () => {
	const day = new Date(2026, 11, 8);
	const items = [
		{
			id: 201,
			firstCreator: 'Alice',
			isRegularItem: () => true,
			getTags: () => [{ tag: '/精读' }],
			getField: (f) => (f === 'title' ? 'Paper A' : f === 'year' ? '2025' : ''),
		},
		{
			id: 202,
			firstCreator: 'Bob',
			getTags: () => [],
			getField: (f) => (f === 'title' ? 'Paper B' : f === 'year' ? '2024' : f === 'extra' ? encodeRemarkForExtra('Extra fallback note') : ''),
		},
	];
	const fakeCol = { id: 99, name: '2026-12-08', getChildItems: () => items, getChildCollections: () => [] };
	const fakeMonthCol = { id: 98, name: '2026-12', getChildCollections: () => [fakeCol] };
	const fakeYearCol = { id: 97, name: '2026', getChildCollections: () => [fakeMonthCol] };
	const fakeRootCol = { id: 96, name: 'Daily Folder', getChildCollections: () => [fakeYearCol] };
	const fakeWin = {
		ZoteroPane: { getSelectedLibraryID: () => 1 },
		Zotero: {
			Collections: { getByLibrary: () => [fakeRootCol] },
		},
	};
	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = fakeWin.Zotero;
	try {
		const res = await buildDailyReadingDigestMarkdown(
			fakeWin,
			day,
			{ rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-month-day' },
			{
				getRemark: (id) => (id === 201 ? 'Facade remark without Extra sync' : ''),
				getReadingProgress: (id) => (id === 201 ? { readSeconds: 180, lastPage: 12, totalPages: 30 } : undefined),
			},
		);
		assert.equal(res.count, 2);
		assert.match(res.markdown, /Paper A/);
		assert.match(res.markdown, /Status: 精读 · 3m · p\.12\/30/);
		assert.match(res.markdown, /Note: Facade remark without Extra sync/);
		assert.match(res.markdown, /Note: Extra fallback note/);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('5. focusOrOpenTrackedItem inherits virtual tab groupId when awakening virtual item', async () => {
	const kernel = new PluginKernel();
	const store = new WorkspaceStateStore(kernel.prefs);
	const grp = store.createGroup('Core Papers');
	store.assignToGroup('item:501', grp.id);
	store.saveVirtualMember({
		key: 'item:501',
		itemID: 501,
		parentItemID: 500,
		title: 'Virtual Paper',
		shortTitle: 'Virtual',
		filename: 'virtual.pdf',
		source: 'Nature',
		creatorYear: 'Smith 2024',
		collection: '',
		type: 'pdf',
	});

	const prevZotero = globalThis.Zotero;
	let openedAttachmentId = 0;
	globalThis.Zotero = {
		Items: {
			get: (id) => (id === 500
				? { id: 500, deleted: false, isRegularItem: () => true, getBestAttachment: async () => ({ id: 501, deleted: false, isFileAttachment: () => true, fileExists: async () => true }) }
				: { id: 501, deleted: false, isAttachment: () => true, isFileAttachment: () => true, fileExists: async () => true }),
		},
		Reader: {
			open: async (id) => { openedAttachmentId = id; },
		},
		logError() {},
	};
	try {
		const fakeWin = { Zotero_Tabs: { _tabs: [], selectedID: 'tab-other' } };
		const tracked = [
			{ tabID: 'virtual:item:501', itemID: 501, parentItemID: 500, groupId: grp.id, virtual: true },
		];
		const outcome = await focusOrOpenTrackedItem(
			fakeWin,
			store,
			tracked,
			{ itemID: 500 },
			() => {},
		);
		assert.equal(outcome, 'opened');
		assert.equal(openedAttachmentId, 501);
		assert.equal(store.state.groups.find((g) => g.id === grp.id)?.memberKeys.includes('item:501'), true);
		assert.equal(store.state.virtualMembers['item:501'], undefined);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});
