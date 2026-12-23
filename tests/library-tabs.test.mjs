import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';
import { librarySelected, returnToLibrary } from '../src/services/host/library-tabs.ts';
import { resolveActiveSelectionForWord } from '../src/domains/word-cite/ipc/word-inserter.ts';

function fixture(query, unloaded = false) {
	const events = [];
	const record = { id: 'shared-id', type: unloaded ? 'library-unloaded' : 'library',
		title: 'Lab', data: { state: { quickSearch: query } } };
	const tabs = {
		selectedID: 'shared-id', _tabs: [{ id: 'pdf', type: 'reader', pinned: true }, record],
		isLibraryTab: id => id === record.id, select: id => events.push(id),
		setPinned: (id, state) => { events.push([id, state]); record.pinned = state; },
		selectLibraryTab: () => events.push('recent'),
	};
	const win = { document: {}, Zotero_Tabs: tabs, focus: () => events.push('focus'),
		ZoteroPane: { getLibraryView: () => unloaded ? null : { getElement: () => ({ value: query }) },
			getSelectedItems: () => [{ id: 7 }] } };
	return { win, tabs, record, events };
}

test('Spotlight finds active and unloaded native library tabs across windows without waking them', t => {
	const a = fixture('Raman after:2020'), b = fixture('MoS2', true);
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	globalThis.Zotero = { getMainWindows: () => [b.win, a.win, { closed: true }] };
	let enabled = true;
	const prefs = { get: key => key === 'workspace.libraryTabs' ? enabled : false };
	const engine = new WorkspaceSpotlightEngine(prefs, { state: {} }, {});
	const all = engine.query('/', a.win);
	assert.equal(all.length, 2);
	assert.notEqual(all[0].id, all[1].id);
	assert.equal(engine.query('/raman LAB', a.win).length, 1);
	const target = engine.query('/mos2', a.win)[0];
	assert.equal(target.title, 'MoS2');
	assert.match(target.subtitle, /Lab/);
	assert.deepEqual(b.events, []);
	target.action();
	assert.deepEqual(b.events, ['shared-id', 'focus']);
	assert.deepEqual(a.events, []);
	enabled = false;
	target.action();
	assert.equal(engine.libraryTabsEnabled(a.win), false);
	enabled = true;
	b.tabs._tabs.pop();
	target.action();
	assert.equal(b.events.length, 2);
	const command = engine.query('>pin current', a.win)[0];
	command.action();
	command.action();
	assert.deepEqual(a.events, [['shared-id', true]]);
	engine.query('>unpin', a.win)[0].action();
	assert.equal(a.record.pinned, false);
});

test('Word respects secondary libraries and a reader pinned in first position', t => {
	const { win, tabs, events } = fixture('ReS2');
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	globalThis.Zotero = { Reader: { getByTabID: () => ({ itemID: 99 }) }, Items: { get: id => ({ id }) } };
	assert.deepEqual(resolveActiveSelectionForWord(win), [{ id: 7 }]);
	tabs.selectedIndex = 0;
	tabs.selectedID = 'pdf';
	assert.deepEqual(resolveActiveSelectionForWord(win), [{ id: 99 }]);
	returnToLibrary(win);
	assert.deepEqual(events, ['recent']);
	assert.equal(librarySelected({ Zotero_Tabs: { selectedID: 'zotero-pane' } }), true);
});

test('selected figure jumps require one complete unambiguous number', async () => {
	const { selectedFigure } = await import('../src/domains/pdf-reader/si-selection.ts');
	for (const reference of ['Fig. S2', 'Figure 3b', '图 S3', 'Table S1']) {
		assert.equal(selectedFigure(reference), reference);
	}
	assert.equal(selectedFigure('(see Fig. S2)'), 'Fig. S2');
	for (const text of ['Fig. S1 and S2', 'Fig. 2a,b', 'Fig. S2-S5', 'Fig. S1 and Fig. 3', 'Fig. 2 shows', '']) {
		assert.equal(selectedFigure(text), undefined);
	}
});

test('smart locate ranks actual rows and never overwrites a multi-selection', async () => {
	const { chooseLibraryView } = await import('../src/services/host/library-locate.ts');
	const target = { id: 8, libraryID: 3 };
	const make = (ids, item = target) => ({
		isConnected: true, loaded: true,
		itemsView: {
			getRowIndexByID: () => 0, getRow: () => ({ ref: item }),
			getSelectedObjects: () => ids.map(id => ({ id })),
		},
	});
	const chosen = make([8]), active = make([2]), multi = make([8, 2]);
	assert.equal(chooseLibraryView([active, chosen], active, target), chosen);
	assert.equal(chooseLibraryView([active, multi], multi, target), active);
	assert.equal(chooseLibraryView([active, make([3])], undefined, target), undefined);
	assert.equal(chooseLibraryView([multi, make([8], { id: 8, libraryID: 1 })], multi, target), undefined);
	chosen.isConnected = false;
	assert.equal(chooseLibraryView([chosen], chosen, target), undefined);
});

test('page comparison uses library and key, excludes children, and preserves sorted order', async () => {
	const { comparePageItems, openPageSelection } = await import('../src/services/host/library-results.ts');
	const item = (id, key, libraryID = 1) => ({ id, key, libraryID, isRegularItem: () => true });
	const a = item(5, 'A'), b = item(3, 'B'), c = item(1, 'A', 2), d = item(7, 'D');
	const first = [a, b, { ...d, deleted: true }, b, { ...c, isRegularItem: () => false }];
	const second = [d, c, b];
	const groups = comparePageItems(first, second);
	assert.deepEqual(groups, [[a], [b], [d, c]]);
	assert.deepEqual(comparePageItems([], []), [[], [], []]);
	const opened = [];
	const win = { Zotero_Tabs: { addLibraryTab: args => opened.push(args) } };
	assert.equal(openPageSelection(win, []), false);
	assert.equal(openPageSelection(win, groups[2]), true);
	assert.deepEqual(opened, [{ state: { collections: ['L1','L2'], items: [7,1] } }]);
	assert.equal(first.length, 5);
});

test('comparison only reads results on demand and rejects a stale destination', t => {
	const a = fixture('Raman'), b = fixture('Exciton'), c = fixture('Closed', true);
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	globalThis.Zotero = { getMainWindows: () => [a.win, b.win, c.win] };
	let reads = 0;
	const view = b.win.ZoteroPane.getLibraryView();
	b.win.ZoteroPane.getLibraryView = () => ({ ...view, loaded: true, isConnected: true,
		itemsView: { getSortedItems() { reads++; return []; } } });
	const prefs = { get: key => key === 'workspace.comparePages' };
	const engine = new WorkspaceSpotlightEngine(prefs, { state: {} }, {});
	const results = engine.query('//', a.win);
	assert.deepEqual(results.map(r => r.title), ['Exciton']);
	assert.equal(reads, 0);
	a.tabs.selectedID = 'pdf';
	results[0].action();
	assert.equal(reads, 0);
	assert.equal(engine.canCompare(a.win), false);
});
