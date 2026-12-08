import test from 'node:test';
import assert from 'node:assert/strict';

import { TypedEventBus } from '../src/kernel/event-bus.ts';
import { Win32BridgeService } from '../src/services/win32-bridge.ts';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { assembleWordCiteViewModel } from '../src/domains/inspector/word-panel/word-cite-panel-model.ts';
import { OrphanSelectionState } from '../src/domains/inspector/word-panel/word-cite-orphan-model.ts';
import { ReminderUiState } from '../src/domains/inspector/word-panel/word-cite-reminders-model.ts';
import { resolveItemAddedDate } from '../src/domains/daily-folder/daily-helpers.ts';
import { renderCalendarDaysGrid } from '../src/domains/daily-folder/calendar-grid.ts';
import { formatIsoDateKey } from '../src/domains/daily-folder/collection-tree.ts';
import { CitationLookupEngine, extractSearchKeywords } from '../src/domains/inspector/lookup/citation-lookup-engine.ts';
import { renderLookupEmptyGuide, renderLookupNotFoundGuide } from '../src/domains/inspector/lookup/citation-lookup-empty.ts';
import { CitationHistoryStore } from '../src/services/citation-history-store.ts';

function createMockElement(tag, doc) {
	const attrs = new Map();
	const children = [];
	const listeners = new Map();
	const el = {
		tagName: tag.toUpperCase(),
		localName: tag.toLowerCase(),
		ownerDocument: doc,
		children,
		childNodes: children,
		className: '',
		id: '',
		title: '',
		hidden: false,
		disabled: false,
		value: '',
		type: '',
		style: {},
		isConnected: true,
		setAttribute(k, v) { attrs.set(String(k), String(v)); },
		getAttribute(k) { return attrs.get(String(k)) ?? null; },
		removeAttribute(k) { attrs.delete(String(k)); },
		append(...nodes) { children.push(...nodes); },
		appendChild(node) { children.push(node); return node; },
		addEventListener(ev, fn) {
			if (!listeners.has(ev)) listeners.set(ev, []);
			listeners.get(ev).push(fn);
		},
		click() {
			if (typeof el.onclick === 'function') el.onclick();
			for (const fn of listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
		},
		querySelectorAll(sel) {
			const out = [];
			const walk = (n) => {
				for (const c of n.children || []) {
					if (sel.startsWith('.') ? String(c.className || '').split(/\s+/).includes(sel.slice(1)) : String(c.tagName || '').toUpperCase() === sel.toUpperCase()) {
						out.push(c);
					}
					walk(c);
				}
			};
			walk(el);
			return out;
		},
		set textContent(v) {
			el._text = String(v ?? '');
			children.length = 0;
		},
		get textContent() { return el._text || ''; },
		set innerHTML(v) {
			el._text = String(v ?? '');
			children.length = 0;
		},
	};
	return el;
}

function createMockDocument(locale = 'zh-CN') {
	const doc = {
		documentElement: { getAttribute: (k) => (k === 'lang' ? locale : null), append() {}, appendChild(n) { return n; } },
		body: { append() {}, appendChild(n) { return n; } },
		createElementNS(_ns, tag) { return createMockElement(tag, doc); },
		createElement(tag) { return createMockElement(tag, doc); },
		createTextNode(txt) { return { nodeType: 3, textContent: String(txt) }; },
		getElementById() { return null; },
	};
	return doc;
}

test('Daily Folder: resolveItemAddedDate handles SQLite UTC, ISO date, and fallback', () => {
	const fallback = new Date(2026, 0, 15, 10, 0, 0);
	const fromSqlite = resolveItemAddedDate({ getField: () => '2026-12-08 02:30:00' }, fallback);
	assert.equal(fromSqlite.getUTCFullYear(), 2026);
	assert.equal(fromSqlite.getUTCMonth(), 11);
	assert.equal(fromSqlite.getUTCDate(), 8);

	const fromIso = resolveItemAddedDate({ dateAdded: '2026-11-20' }, fallback);
	assert.equal(formatIsoDateKey(fromIso), '2026-11-20');

	const fromInvalid = resolveItemAddedDate({ dateAdded: 'not-a-date' }, fallback);
	assert.equal(fromInvalid, fallback);
});

test('Daily Folder: calendar grid renders weekend headers, today highlight, and count badges', () => {
	const doc = createMockDocument('zh-CN');
	const grid = createMockElement('div', doc);
	const statsEl = createMockElement('div', doc);
	const titleBtn = createMockElement('button', doc);
	const resetBtn = createMockElement('button', doc);
	const today = new Date();
	const todayKey = formatIsoDateKey(today);
	const existingMap = new Map([[todayKey, 120]]);

	renderCalendarDaysGrid({
		win: { document: doc },
		doc,
		grid,
		statsEl,
		titleBtn,
		resetBtn,
		current: new Date(today.getFullYear(), today.getMonth(), 1),
		existingMap,
		cfg: { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', createOnDateClick: true },
		onOpenCtxMenu: () => {},
		onCloseCtxMenu: () => {},
		onClosePopup: () => {},
		onHint: () => {},
	});

	const weekHeaders = grid.querySelectorAll('.zbf-df-wk');
	assert.equal(weekHeaders.length, 7);
	assert.equal(weekHeaders[5].getAttribute('data-weekend'), 'true');
	assert.equal(weekHeaders[6].getAttribute('data-weekend'), 'true');
	assert.equal(weekHeaders[0].getAttribute('data-weekend'), null);

	const badges = grid.querySelectorAll('.zbf-df-badge');
	assert.equal(badges.length, 1);
	assert.equal(badges[0].textContent, '99+');

	const cells = grid.querySelectorAll('.zbf-df-cell');
	const todayCell = cells.find((c) => c.getAttribute('data-today') === 'true');
	assert.ok(todayCell, 'Today cell should be highlighted with data-today="true"');
});

test('Word Cite: tracker propagates delayCitationUpdates and panel model renders clear status', () => {
	const bus = new TypedEventBus();
	const win32 = new Win32BridgeService();
	const snapshots = [];
	bus.on('citation:snapshot-updated', (p) => snapshots.push(p));

	const tracker = new WordSessionTracker(bus, win32);
	tracker.syncSessions([{
		sessionID: 's1',
		documentPath: 'C:\\Papers\\Manuscript.docx',
		citations: [{ itemID: 101, ordinal: 1, shortText: '[1]' }],
		delayCitationUpdates: true,
	}]);

	assert.equal(snapshots.length, 1);
	assert.equal(snapshots[0].delayCitationUpdates, true);

	const getPref = (k) => {
		if (k === 'inspector.wordCite.showDocSwitcher') return true;
		if (k === 'inspector.wordCite.showSummaryCounts') return true;
		return false;
	};
	const { vm: delayedVm } = assembleWordCiteViewModel({
		zh: true,
		snap: snapshots[0],
		items: [],
		itemIDs: [],
		groups: [],
		getPref,
		sectionEnabled: true,
		pending: false,
		orphanState: new OrphanSelectionState(),
		reminderState: new ReminderUiState(),
		isReminderIgnored: () => false,
		receipt: { tone: 'ok', text: '' },
	});
	assert.equal(delayedVm.isDelayedUpdates, true);
	assert.match(delayedVm.docStatusText, /延迟更新模式/);

	const { vm: waitingVm } = assembleWordCiteViewModel({
		zh: false,
		snap: null,
		items: [],
		itemIDs: [],
		groups: [],
		getPref,
		sectionEnabled: true,
		pending: false,
		orphanState: new OrphanSelectionState(),
		reminderState: new ReminderUiState(),
		isReminderIgnored: () => false,
		receipt: { tone: 'ok', text: '' },
	});
	assert.equal(waitingVm.isDelayedUpdates, false);
	assert.match(waitingVm.docStatusText, /Waiting for active Word document/);
});

test('Citation Lookup: extractSearchKeywords & Zotero.Search prefilter avoid full getAll scan', async () => {
	const kws = extractSearchKeywords('Smith, Nature 2021, Vol. 596, pp. 583-589');
	assert.ok(kws.includes('nature'));
	assert.ok(kws.includes('smith'));
	assert.ok(!kws.includes('2021'));

	const prevZotero = globalThis.Zotero;
	let getAllCalled = 0;
	let searchCalled = 0;
	const candidateItem = {
		id: 42,
		libraryID: 1,
		firstCreator: 'Smith, J.',
		isRegularItem: () => true,
		getField(field) {
			if (field === 'title') return 'Deep Learning for Molecules';
			if (field === 'publicationTitle') return 'Nature';
			if (field === 'year') return '2021';
			if (field === 'pages') return '583-589';
			return '';
		},
	};
	globalThis.Zotero = {
		Libraries: { userLibraryID: 1 },
		Search: class {
			constructor() { this.conds = []; }
			addCondition(a, b, c) { this.conds.push([a, b, c]); }
			async search() { searchCalled++; return [42]; }
		},
		Items: {
			async getAsync(ids) { return ids.includes(42) ? [candidateItem] : []; },
			getAll() { getAllCalled++; return [candidateItem]; },
		},
	};
	try {
		const engine = new CitationLookupEngine(new CitationHistoryStore());
		const outcome = await engine.resolveRich('Smith Nature 2021, 596, 583', { libraryID: 1, useHistory: false });
		assert.ok(searchCalled >= 1);
		assert.equal(getAllCalled, 0);
		assert.equal(outcome.candidates.length, 1);
		assert.equal(outcome.candidates[0].itemID, 42);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('Citation Lookup: empty & not-found guides render quick action callbacks', () => {
	const doc = createMockDocument('zh-CN');
	const statusDiv = createMockElement('div', doc);
	let pasted = 0;
	let sampled = '';
	renderLookupEmptyGuide(doc, statusDiv, {
		onPasteAndSearch: () => { pasted++; },
		onTrySample: (s) => { sampled = s; },
		onClear: () => {},
	});
	const btns = statusDiv.querySelectorAll('button');
	assert.equal(btns.length, 2);
	btns[0].click();
	btns[1].click();
	assert.equal(pasted, 1);
	assert.equal(sampled, 'Nature 2021, 596, 583');

	let cleared = 0;
	renderLookupNotFoundGuide({
		doc,
		statusDiv,
		parsed: null,
		recognized: false,
		onClear: () => { cleared++; },
		onPasteAndSearch: () => { pasted++; },
	});
	const nfBtns = statusDiv.querySelectorAll('button');
	assert.equal(nfBtns.length, 2);
	nfBtns[0].click();
	nfBtns[1].click();
	assert.equal(pasted, 2);
	assert.equal(cleared, 1);
});
