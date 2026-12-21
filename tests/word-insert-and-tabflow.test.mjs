import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { normalizeWordTitleForMatch, Win32BridgeService } from '../src/services/win32-bridge.ts';
import { insertItemsIntoWord, refreshActiveWordDocument } from '../src/domains/word-cite/ipc/word-inserter.ts';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { WordIntegrationPoller } from '../src/domains/word-cite/ipc/word-poller.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';
import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';

function createMemoryPrefs(initial = {}) {
	const store = new Map(Object.entries(initial));
	return {
		get(key) { return store.get(key); },
		set(key, val) { store.set(key, val); },
		registerObserver() { return 1; },
		unregisterObserver() {},
	};
}

test('WordCite: transactional native Word citation insertion, getActiveDocument fix & rollback guard', async () => {
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefs() });
	kernel.init({ id: 'bridgeflow@groele', version: '0.0.5', rootURI: 'chrome://test/' });
	const win32 = new Win32BridgeService();

	const committedIDs = [];
	const deletedFields = [];
	let activeDocArg = 'UNSET';
	let throwOnAddCitation = false;
	let returnWrongItems = false;
	let existingField = null;
	let skipCommand = false;
	let cancelCommand = false;
	let throwOnWrite = false;
	let throwOnSetDocumentData = false;
	let hostWrites = 0;
	let code = 'TEMP';
	let repeatCite = false;
	let prepare = () => {};
	let afterInsert = () => {};
	let refreshedCode;
	let rejectDelete = false;
	class Cancelled extends Error {}

	class MockSession {
		constructor() {
			this.citationsByItemID = {};
			this.data = { prefs: { delayCitationUpdates: false } };
			this.style = { opt: { sort_citations: true } };
		}
		async addField() {
			this.rawField = {
				async getCode() { return code; },
				async getNoteIndex() { return 0; },
				async equals(other) { return this === other; },
				async delete() {
					if (rejectDelete) {
						rejectDelete = false;
						refreshedCode = 'ADDIN USER_FIELD';
						throw Error('RPC_E_CALL_REJECTED');
					}
					deletedFields.push('deleted');
				},
			};
			return this.rawField;
		}
		async getFields(force) {
			if (force && refreshedCode) return [{
				...this.rawField, async equals(other) { return Boolean(other); },
				async getCode() { return refreshedCode; },
			}];
			return this.rawField ? [this.rawField] : [];
		}
		async updateFromDocument() {}
		async _insertCitingResult(fieldIndex, field, citation) {
			afterInsert();
			return [{ fieldIndex, field, citationItems: returnWrongItems ? [{ id: 999 }] : citation.citationItems }];
		}
		async addCitation(_idx, _note, citation) {
			if (throwOnAddCitation) throw new Error('Simulated COM failure');
			for (const ci of citation.citationItems) committedIDs.push(ci.id);
		}
		async cite() { return 'ORIG'; }
	}

	class MockInterface {
		constructor(app, doc, session) {
			this._app = app;
			this._doc = doc;
			this._session = session;
		}
		async addEditCitation() {
			if (cancelCommand) throw new Cancelled();
			await this._session.cite(existingField);
			if (repeatCite) await this._session.cite(existingField);
			if (throwOnWrite) throw new Error('Simulated document write failure');
			hostWrites++;
		}
		async refresh() { hostWrites++; }
	}

	const origCommand = MockInterface.prototype.addEditCitation;
	const origCite = MockSession.prototype.cite;
	const origGetActive = () => 'ORIG_ACTIVE';
	const appObj = {
		getActiveDocument: origGetActive,
		getDocument: (name) => { activeDocArg = name; return { doc: name }; },
	};

	globalThis.Zotero = {
		isMac: false,
		isWin: true,
		Integration: {
			Interface: MockInterface,
			Session: MockSession,
			CitationField: class { constructor(f) { this._field = f; } async getNoteIndex() { return 0; } async delete() { return this._field?.delete?.(); } },
			Citation: class { constructor(f) { this.field = f; this.citationItems = []; } async prepareForEditing() { prepare(); } },
			Field: { loadExisting: async (f) => f },
			getApplication: (agent) => (agent === 'WinWord' ? appObj : null),
			async execCommand(agent, cmd, docId) {
				if (skipCommand) return;
				let doc;
				const session = new MockSession();
				try {
					const app = this.getApplication(agent, cmd, docId);
					doc = await app.getActiveDocument();
					await new MockInterface(app, doc, session)[cmd]();
					if (throwOnSetDocumentData) throw new Error('Simulated document metadata failure');
				} catch (error) {
					if (!(error instanceof Cancelled)) await this._handleCommandError(doc, session, error);
				}
			},
			async _handleCommandError() { /* Zotero handles command errors without rejecting */ },
		},
		Exception: { Alert: Error, UserCancelled: Cancelled },
	};

	const makeRegularItem = (id) => ({
		id,
		deleted: false,
		isRegularItem: () => true,
		isTopLevelItem: () => true,
	});

	let onCommittedCalls = 0;
	const res = await insertItemsIntoWord(
		kernel,
		win32,
		[makeRegularItem(101), makeRegularItem(102), makeRegularItem(101)],
		{ verifyCursor: false, onCommitted: () => { assert.equal(hostWrites, 1); onCommittedCalls++; } },
	);

	assert.equal(res, 'inserted');
	assert.deepEqual(committedIDs, [101, 102]);
	assert.equal(activeDocArg, '');
	assert.equal(onCommittedCalls, 1);
	assert.equal(MockSession.prototype.cite, origCite);
	assert.equal(appObj.getActiveDocument, origGetActive);

	// Failure before commit deletes uncommitted field & restores hooks
	throwOnAddCitation = true;
	const failRes = await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)], { verifyCursor: false });
	assert.equal(failRes, 'unavailable');
	assert.equal(deletedFields.length, 1);
	existingField = { type: 0, async delete() { deletedFields.push('existing'); } };
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'field-conflict');
	assert.deepEqual(deletedFields, ['deleted'], 'rollback must preserve fields supplied by the document');
	existingField = null;
	assert.equal(MockSession.prototype.cite, origCite);
	assert.equal(appObj.getActiveDocument, origGetActive);

	assert.equal(MockInterface.prototype.addEditCitation, origCommand);
	assert.equal(kernel.runtime.pendingPatchCount, 0);

	throwOnAddCitation = false;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103), { ...makeRegularItem(104), deleted: true }]), 'invalid-selection');
	returnWrongItems = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'unavailable');
	assert.deepEqual(committedIDs, [101, 102]);
	returnWrongItems = false;
	throwOnWrite = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'uncertain-write');
	throwOnWrite = false;
	throwOnSetDocumentData = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'uncertain-write');
	throwOnSetDocumentData = false;
	cancelCommand = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'cancelled');
	cancelCommand = false;
	skipCommand = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'unavailable');
	assert.equal(await refreshActiveWordDocument(kernel), false);
	skipCommand = false;
	globalThis.Zotero.Integration.currentDoc = true;
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'busy');
	globalThis.Zotero.Integration.currentDoc = false;
	const refreshing = refreshActiveWordDocument(kernel);
	assert.equal(await insertItemsIntoWord(kernel, win32, [makeRegularItem(103)]), 'busy');
	assert.equal(await refreshing, true);
	const before = deletedFields.length;
	const selected = makeRegularItem(120);
	const insert = (options = {}) => insertItemsIntoWord(kernel, win32, [selected], options);
	code = 'ADDIN SOME_OTHER_FIELD';
	assert.equal(await insert(), 'field-conflict');
	assert.equal(deletedFields.length, before, 'never delete a field returned from another operation');
	code = 'TEMP';
	prepare = () => { selected.deleted = true; };
	assert.equal(await insert(), 'invalid-selection');
	assert.equal(deletedFields.length, before + 1);
	selected.deleted = false;
	prepare = () => { code = 'ADDIN ZOTERO_ITEM'; };
	assert.equal(await insert(), 'uncertain-write');
	assert.equal(deletedFields.length, before + 1, 'no deletion after the placeholder has changed');
	prepare = () => {};
	code = 'TEMP';
	let current = true;
	afterInsert = () => { current = false; };
	assert.equal(await insert({ isCurrent: () => current }), 'cancelled');
	assert.equal(deletedFields.length, before + 2);
	current = true;
	refreshedCode = 'ADDIN USER_FIELD';
	assert.equal(await insert({ isCurrent: () => current }), 'uncertain-write');
	assert.equal(deletedFields.length, before + 2, 'refresh must override a stale TEMP proxy');
	refreshedCode = undefined;
	afterInsert = () => {};
	let targetOK = true;
	win32.beginDropCommand = () => true;
	win32.verifyDroppedWordTarget = () => targetOK;
	afterInsert = () => { targetOK = false; };
	assert.equal(await insert({ verifyCursor: true }), 'non-word');
	assert.equal(deletedFields.length, before + 3);
	activeDocArg = 'unopened';
	assert.equal(await insert({ verifyCursor: true }), 'non-word');
	assert.equal(activeDocArg, 'unopened', 'target must be rechecked before selecting the active document');
	assert.equal(committedIDs.includes(120), false);
	afterInsert = () => {};
	repeatCite = true;
	assert.equal(await insert(), 'uncertain-write');
	assert.equal(committedIDs.filter(id => id === 120).length, 1);
	assert.equal(kernel.runtime.pendingPatchCount, 0);
	assert.equal(appObj.getActiveDocument, origGetActive);
	assert.equal(MockInterface.prototype.addEditCitation, origCommand);

	// Never retry a destructive operation on a proxy whose field code has changed.
	repeatCite = false;
	throwOnAddCitation = true;
	rejectDelete = true;
	const previousDeletes = deletedFields.length;
	assert.equal(await insert(), 'uncertain-write');
	assert.equal(deletedFields.length, previousDeletes);
	refreshedCode = undefined;
	throwOnAddCitation = false;

	// First-time doc-prefs dialog flow + delayCitationUpdates (fieldIndex === -1) + canInsertField guard
	repeatCite = false;
	targetOK = false;
	let dialogOptsSeen = '';
	let watchRaisedCount = 0;
	let progressHidden = false;
	win32.prepareDropCommand = async () => true;
	win32.verifyDroppedWordTarget = () => targetOK;
	win32.reactivateDroppedWordTarget = async () => { targetOK = true; return true; };
	win32.watchAndRaiseProcessDialog = () => { watchRaisedCount++; return () => {}; };
	globalThis.Zotero.Integration.displayDialog = async (_url, opts) => { dialogOptsSeen = opts; };

	let delayUpdates = true;
	let canInsert = true;
	const origExec = globalThis.Zotero.Integration.execCommand;
	const origProtoAddEdit = MockInterface.prototype.addEditCitation;
	MockInterface.prototype.addEditCitation = async function () {
		await this._session.setDocPrefs();
		await this._session.cite(null);
	};
	globalThis.Zotero.Integration.execCommand = async function (agent, cmd, docId) {
		const app = this.getApplication(agent, cmd, docId);
		targetOK = true;
		const doc = { ...(await app.getActiveDocument()), canInsertField: async () => canInsert };
		const session = new MockSession();
		session._doc = doc;
		session.citationsByItemID = { 101: [0] };
		session.data = { prefs: { delayCitationUpdates: delayUpdates, fieldType: 'Field' } };
		session.progressBar = { dontDisplay: false, hide: () => { progressHidden = true; } };

		try {
			await new MockInterface(app, doc, session)[cmd]();
		} catch (err) {
			if (!(err instanceof Cancelled)) await this._handleCommandError(doc, session, err);
		}
	};

	const integ = globalThis.Zotero.Integration;
	const integrationSessionProto = (i) => i.Session.prototype;
	integrationSessionProto(integ).setDocPrefs = async function () {
		targetOK = false;
		await integ.displayDialog('chrome://zotero/content/integration/integrationDocPrefs.xhtml', '', {}, 'documentPreferences');
	};
	const firstDropRes = await insertItemsIntoWord(kernel, win32, [makeRegularItem(130)], { verifyCursor: true });
	assert.equal(firstDropRes, 'inserted');
	assert.match(dialogOptsSeen, /\balwaysRaised\b/);
	assert.equal(watchRaisedCount, 1);
	assert.equal(progressHidden, true);
	assert.equal(committedIDs.includes(130), true);

	canInsert = false;
	const blockedLocRes = await insertItemsIntoWord(kernel, win32, [makeRegularItem(131)], { verifyCursor: true });
	assert.equal(blockedLocRes, 'field-conflict');
	assert.equal(committedIDs.includes(131), false);
	MockInterface.prototype.addEditCitation = origProtoAddEdit;
	globalThis.Zotero.Integration.execCommand = origExec;

	delete globalThis.Zotero;
});

test('TabFlow: virtual members lifecycle, sleep/wakeup, collectionToGroup & Spotlight >tabs', async () => {
	const prefs = {
		get(k) {
			const defaults = {
				'workspace.enableVirtualMembers': true,
				'workspace.enableTabSleep': true,
				'workspace.enableTabRemarks': true,
				'workspace.multiCollectionStrategy': 'first',
				'workspace.verticalTabTitleMode': 'title',
				'workspace.remarkDisplayMode': 'both',
				'workspace.staleSuggestDays': 7,
				'workspace.autoSleepMinutes': 15,
			};
			return defaults[k];
		},
		set() {},
	};

	const cols = new Map([[10, { id: 10, name: 'Deep Learning' }]]);
	const items = new Map([
		[201, {
			id: 201,
			firstCreator: 'He',
			isRegularItem: () => true,
			getField: (f) => (f === 'title' ? 'ResNet Paper' : f === 'year' ? '2016' : ''),
			getCollections: () => [10],
			getBestAttachment: async () => ({ id: 201, isAttachment: () => true, isFileAttachment: () => false }),
		}],
	]);
	const unloaded = [];
	const opened = [];
	const mockWin = {
		Zotero_Tabs: {
			selectedID: 'tab-2',
			_tabs: [
				{ id: 'zotero-pane', type: 'library', data: {} },
				{ id: 'tab-1', type: 'reader', data: { itemID: 201 }, title: 'ResNet Paper' },
				{ id: 'tab-2', type: 'reader', data: { itemID: 999 }, title: 'Active Tab' },
			],
			select(id) { this.selectedID = id; },
			unload(id) { unloaded.push(id); },
			close(ids) {
				const rm = new Set(Array.isArray(ids) ? ids : [ids]);
				this._tabs = this._tabs.filter((t) => !rm.has(t.id));
			},
		},
	};
	globalThis.Zotero = {
		Items: { get: (id) => items.get(id) },
		Collections: { get: (id) => cols.get(id) },
		Reader: { open: async (id) => { opened.push(id); } },
	};

	const store = new WorkspaceStateStore(prefs);
	const clipboard = { copyItems: async () => true };
	const tabs = new WorkspaceTabController(prefs, store, clipboard);
	const spotlight = new WorkspaceSpotlightEngine(prefs, store, tabs);

	// 1. collectionToGroup groups matching open tab
	assert.equal(tabs.collectionToGroup(mockWin, 'Deep Learning'), 1);
	const grp = store.state.groups.find((g) => g.name === 'Deep Learning');
	assert.ok(grp);

	// 2. sleepTab unloads non-selected tab & marks sleeping
	assert.equal(tabs.sleepTab(mockWin, 'tab-1'), true);
	assert.deepEqual(unloaded, ['tab-1']);
	assert.equal(tabs.buildTrackedTabs(mockWin).find((t) => t.tabID === 'tab-1')?.sleeping, true);

	// 3. closeTabs preserves virtual member inside group, openVirtualOrItem reopens & clears virtual
	await tabs.closeTabs(mockWin, ['tab-1'], { preserveVirtual: true });
	const virtualTab = tabs.buildTrackedTabs(mockWin).find((t) => t.itemID === 201);
	assert.equal(virtualTab?.virtual, true);
	await tabs.openVirtualOrItem(mockWin, 201, grp.id);
	assert.deepEqual(opened, [201]);
	assert.equal('item:201' in store.state.virtualMembers, false);

	// 4. Spotlight >tabs lists tabs sorted by lastViewedAt
	const cmdResults = spotlight.query('>tabs', mockWin);
	assert.ok(spotlight.query('>', mockWin).some((r) => r.id.startsWith('cmd:')));
	assert.ok(cmdResults.every(r => r.id.startsWith('tab:')));

	delete globalThis.Zotero;
});

test('WordCite: multi-window target verification, numeric index sorting & transient-empty snapshot guard', async () => {
	// 1. Window title normalization & mismatch guard across multiple Word windows
	assert.equal(normalizeWordTitleForMatch('PaperDraft.docx [兼容模式] - Microsoft Word'), 'PaperDraft.docx');
	assert.equal(normalizeWordTitleForMatch('Review.docx - 已保存 - Word'), 'Review.docx');

	const win32 = new Win32BridgeService();
	win32.setLastDroppedWordTargetForTest('PaperDraft.docx [自动保存] - Word');
	assert.equal(win32.verifyDroppedWordTarget('PaperDraft.docx - Microsoft Word'), true);
	assert.equal(win32.verifyDroppedWordTarget('WrongManuscript.docx - Word'), false);
	const probe = win32.probeWordWindowTitles;
	win32.probeWordWindowTitles = () => ({
		foregroundTitle: 'PaperDraft.docx - Word', visibleTitles: ['PaperDraft.docx - Word', 'PaperDraft.docx - Word'],
	});
	assert.equal(win32.verifyDroppedWordTarget(), false);
	win32.probeWordWindowTitles = probe;

	// 2. Numeric key sort ("0", "2", "10"), trashed exclusion, and 2-read empty confirmation
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefs() });
	kernel.init({ id: 'bridgeflow@groele', version: '0.0.5', rootURI: 'chrome://test/' });
	const tracker = new WordSessionTracker(kernel.bus, win32);
	const poller = new WordIntegrationPoller(kernel, tracker);

	const mockSession = {
		agent: 'WinWord',
		doc: { filePath: 'D:\\Manuscript\\PaperDraft.docx' },
		citationsByIndex: {
			10: { citationItems: [{ id: 505 }, { id: 502 }], properties: { plainCitation: '2, 5' } },
			0: { citationItems: [{ id: 501 }, { id: 502 }, { id: 503 }, { id: 504 }], properties: { plainCitation: '1–4' } },
			1: { citationItems: [{ id: 599 }], properties: { plainCitation: 'trashed' } }, // trashed item -> reserved ordinal 5, excluded from valid map
		},
		citationsByItemID: {},
	};

	globalThis.Zotero = {
		Items: {
			get: (id) => (id === 599 ? { id: 599, deleted: true } : { id, deleted: false }),
		},
		Integration: { sessions: { s1: mockSession } },
	};

	await poller.pollOnce();
	const ses = tracker.getActiveSession();
	assert.ok(ses);
	assert.deepEqual([...ses.itemCitations.keys()], [501, 502, 503, 504, 505]);
	assert.equal(tracker.getCitationDisplayForItem(501), '[1] 1–4');
	assert.equal(tracker.getCitationDisplayForItem(502), '[2] 1–4, 2, 5');
	assert.equal(tracker.getCitationDisplayForItem(503), '[3] 1–4');
	assert.equal(tracker.getCitationDisplayForItem(504), '[4] 1–4');
	assert.equal(tracker.getCitationDisplayForItem(505), '[6] 2, 5');

	// Single transient empty snapshot must preserve prior citations
	mockSession.citationsByIndex = {};
	await poller.pollOnce();
	assert.equal(tracker.getActiveSession()?.itemCitations.size, 5);

	// Second consecutive empty snapshot confirms citations were actually removed
	await poller.pollOnce();
	assert.equal(tracker.getActiveSession()?.itemCitations.size, 0);

	// 3. Collection tree reordering preserves subcollections, Feeds section, and selection indices without calling destructive cv.refresh()
	let refreshCalled = false;
	const cvRows = [
		{ id: 'L1', type: 'library', level: 0, isLibrary: () => true },
		{ id: 'C-cite', type: 'collection', level: 1, isCollection: () => true, ref: { key: 'K_WORD', name: '📝 PaperDraft.docx', _isBridgeFlowCollection: true } },
		{ id: 'C-parent', type: 'collection', level: 1, isCollection: () => true, ref: { key: 'K_PARENT', name: '5.2 02_First-Author' } },
		{ id: 'C-child', type: 'collection', level: 2, isCollection: () => true, ref: { key: 'K_CHILD', name: '5.2.2 PhD' } },
		{ id: 'V-pub', type: 'publications', level: 1, isPublications: () => true },
		{ id: 'V-trash', type: 'trash', level: 1, isTrash: () => true },
		{ id: 'L-feeds', type: 'group', level: 0, isLibrary: () => true },
		{ id: 'F-nature', type: 'feed', level: 1 },
	];
	const mockCv = {
		_rows: cvRows,
		_rowMap: {},
		selection: { focused: 3, pivot: 3, selected: new Set([3]) }, // C-child ('5.2.2 PhD') is currently selected at index 3
		refresh() { refreshCalled = true; },
		getRow(idx) { return this._rows[idx]; },
		getLevel(idx) { return this._rows[idx]?.level ?? 0; },
		isContainerOpen() { return true; },
		_refreshRowMap() {
			this._rowMap = {};
			this._rows.forEach((r, idx) => { this._rowMap[r.id] = idx; });
		},
		tree: { invalidate() {} },
	};
	mockCv._refreshRowMap();
	const { reorderViewCollections } = await import('../src/domains/word-cite/governance/collection-tree-order.ts');
	assert.equal(reorderViewCollections(mockCv, new Set(['K_WORD'])), true);
	assert.equal(refreshCalled, false);
	// Word collection moved right above V-pub, C-parent and its level-2 C-child stay intact, and Feeds stay at the bottom
	assert.deepEqual(
		mockCv._rows.map((r) => r.id),
		['L1', 'C-parent', 'C-child', 'C-cite', 'V-pub', 'V-trash', 'L-feeds', 'F-nature'],
	);
	// Selection of '5.2.2 PhD' (C-child) automatically updated from old index 3 to new index 2!
	assert.equal(mockCv.selection.focused, 2);
	assert.equal(mockCv.selection.selected.has(2), true);

	delete globalThis.Zotero;
});

test('TabFlow: per-tab remark modes, venue suggestions, hub session merge/replace & open-tab search', async () => {
	const prefs = {
		get(k) {
			const defaults = {
				'workspace.enableVirtualMembers': true,
				'workspace.enableTabSleep': true,
				'workspace.enableTabRemarks': true,
				'workspace.enableSessions': true,
				'workspace.multiCollectionStrategy': 'first',
				'workspace.verticalTabTitleMode': 'title',
				'workspace.remarkDisplayMode': 'both',
				'workspace.staleSuggestDays': 7,
			};
			return defaults[k];
		},
		set() {},
	};

	const opened = [];
	const mockWin = {
		Zotero_Tabs: {
			selectedID: 't1',
			_tabs: [
				{ id: 't1', type: 'reader', data: { itemID: 301 }, title: 'Paper One' },
				{ id: 't2', type: 'reader', data: { itemID: 302 }, title: 'Paper Two' },
				{ id: 't3', type: 'reader', data: { itemID: 303 }, title: 'Paper Three' },
			],
			_recentlyClosedTabs: [{ data: { itemID: 304 }, title: 'Closed Paper', closedAt: 1000 }],
			select(id) { this.selectedID = id; },
			close(ids) {
				const rm = new Set(Array.isArray(ids) ? ids : [ids]);
				this._tabs = this._tabs.filter((t) => !rm.has(t.id));
			},
		},
	};
	const makeArt = (id, title, pub) => ({
		id,
		firstCreator: 'Smith',
		deleted: false,
		isRegularItem: () => true,
		getField: (f) => (f === 'title' ? title : f === 'publicationTitle' ? pub : f === 'year' ? '2026' : ''),
		getCollections: () => [],
		getBestAttachment: async () => ({ id, isAttachment: () => true, isFileAttachment: () => false }),
	});
	const itemsMap = new Map([
		[301, makeArt(301, 'Paper One', 'Nature')],
		[302, makeArt(302, 'Paper Two', 'Nature')],
		[303, makeArt(303, 'Paper Three', 'Science')],
		[304, makeArt(304, 'Closed Paper', 'Cell')],
		[305, makeArt(305, 'Unopened Library Quantum Paper', 'PRL')],
	]);
	globalThis.Zotero = {
		Libraries: { userLibraryID: 1 },
		Items: {
			get: (id) => itemsMap.get(id),
			getAll: async () => [...itemsMap.keys()],
			getAsync: async ids => ids.map(id => itemsMap.get(id)),
		},
		Reader: { open: async (id) => { opened.push(id); } },
	};

	const store = new WorkspaceStateStore(prefs);
	const tabs = new WorkspaceTabController(prefs, store, { copyItems: async () => true });
	const spotlight = new WorkspaceSpotlightEngine(prefs, store, tabs);

	// 1. Per-tab remark display mode override
	store.setRemark('item:301', '核心基线');
	assert.equal(tabs.getDisplayTitle({ key: 'item:301', title: 'Paper One', remark: '核心基线' }), '核心基线 · Paper One');
	store.setRemarkMode('item:301', 'remark');
	assert.equal(tabs.getDisplayTitle({ key: 'item:301', title: 'Paper One', remark: '核心基线' }), '核心基线');

	// 2. Venue publication suggestions (>=2 tabs in Nature)
	const sugs = tabs.getPublicationSuggestions(mockWin);
	assert.equal(sugs.length, 1);
	assert.equal(sugs[0].venue, 'Nature');
	assert.deepEqual(sugs[0].keys, ['item:301', 'item:302']);

	// 3. Hub session save, update, rename, merge & replace (creates pre-replace rolling backup)
	const g1 = store.createGroup('Group A');
	store.assignToGroup('item:301', g1.id);
	const ses1 = store.saveSession('Draft Round 1');
	assert.equal(store.renameSession(ses1.id, 'Renamed Round 1'), true);
	store.assignToGroup('item:303', g1.id);
	assert.equal(store.updateSession(ses1.id), true);

	const g2 = store.createGroup('Group B');
	store.restoreSessionLayout({
		id: 'ext', name: 'External', createdAt: 1,
		groups: [{ id: 'g-ext', name: 'Ext', color: '#000', memberKeys: ['item:302'] }],
		pinnedKeys: ['item:302'], remarks: {}, collapsed: [], virtualMembers: {}, remarkModes: {}, openKeys: [],
	}, false);
	assert.equal(store.state.rollingSessions.some((r) => r.kind === 'pre-replace'), true);
	assert.equal(store.state.groups.some((g) => g.id === g2.id), false);

	// Quick search uses open native titles and never enumerates unopened library records.
	assert.ok(spotlight.query('', mockWin).some(h => h.id === 'tab:item:301'));
	assert.deepEqual(spotlight.query('@quantum', mockWin), []);

	delete globalThis.Zotero;
});
