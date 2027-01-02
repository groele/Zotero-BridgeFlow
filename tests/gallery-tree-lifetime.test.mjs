import test from 'node:test';
import assert from 'node:assert/strict';
import { createZoteroPaneGalleryAdapter } from '../src/domains/visual-notes/gallery/gallery-pane-adapter.ts';

function fixture(t, mounted = false) {
	const calls = [], changes = [], errors = [];
	let current = [1];
	const view = {
		tree: mounted ? {} : null, rowProvider: {}, collectionTreeRows: [{ id: 'L1' }],
		selection: { clearSelection() { calls.push([]); if (view.tree) current = []; } },
		getSelectedItems(asIDs) {
			assert.equal(asIDs, true);
			return view.tree ? current : []; // Zotero's TreeSelectionStub
		},
		selectItems(ids, noRecurse, noScroll) {
			assert.ok(noRecurse && noScroll);
			calls.push(ids);
			if (view.tree) current = ids;
			return ids.length; // The stub also reports success without selecting.
		},
	};
	const pane = { itemsView: view, libraryView: { isConnected: true } };
	const win = { ZoteroPane: pane, document: { getElementById() {} } };
	const adapter = createZoteroPaneGalleryAdapter(win, e => errors.push(e));
	t.after(() => adapter.destroy());
	adapter.onSelection(() => changes.push(adapter.getSelectedIDs()));
	return { view, pane, win, adapter, calls, changes, errors };
}

test('selection during a React ref gap waits for the real tree and reads back actual IDs', async t => {
	const { view, adapter, calls } = fixture(t);
	const pending = adapter.select([2]);
	assert.deepEqual(calls, []);
	view.tree = {};
	assert.equal(await pending, true);
	assert.deepEqual(calls, [[2]]);
	assert.deepEqual(adapter.getSelectedIDs(), [2]);
});

test('opening during a ref gap restores the existing selection without writing', { timeout: 1500 }, async t => {
	const { view, adapter, calls, changes } = fixture(t);
	const ready = new Promise(resolve => adapter.onSelection(resolve));
	view.tree = {};
	await ready;
	assert.deepEqual(changes, [[1]]);
	assert.deepEqual(calls, []);
});

test('only the newest queued click wins and clear waits too', async t => {
	const { view, adapter, calls } = fixture(t);
	const first = adapter.select([3]);
	const last = adapter.select([2, 4]);
	view.tree = {};
	assert.deepEqual(await Promise.all([first, last]), [false, true]);
	assert.deepEqual(calls, [[2, 4]]);
	view.tree = null;
	const clear = adapter.select([]);
	assert.equal(calls.length, 1);
	view.tree = {};
	assert.equal(await clear, true);
	assert.deepEqual(calls, [[2, 4], []]);
});

test('ready trees select immediately and already-selected sets never scroll again', async t => {
	const { adapter, calls } = fixture(t, true);
	const pending = adapter.select([3, 4]);
	assert.deepEqual(calls, [[3, 4]]);
	assert.equal(await pending, true);
	assert.equal(await adapter.select([4, 3]), true);
	assert.equal(calls.length, 1);
});

test('closing the gallery or changing view, provider or collection cancels pending writes', async t => {
	for (const change of [
		f => f.adapter.destroy(), f => { f.win.closed = true; },
		f => { f.pane.libraryView.isConnected = false; },
		f => { f.pane.itemsView = { ...f.view, tree: {} }; },
		f => { f.view.rowProvider = {}; },
		f => { f.view.collectionTreeRows = [{ id: 'C2' }]; },
	]) {
		const f = fixture(t);
		const pending = f.adapter.select([3]);
		change(f);
		f.view.tree = {};
		assert.equal(await pending, false);
		assert.deepEqual(f.calls, []);
	}
});

test('a host refusal or exception restores the actual selection, without repeating the write', async t => {
	const { adapter, view, changes, errors } = fixture(t, true);
	view.selectItems = () => 1;
	assert.equal(await adapter.select([2]), false);
	view.selectItems = () => { throw new Error('host rejected'); };
	assert.equal(await adapter.select([3]), false);
	assert.deepEqual(changes, [[1], [1]]);
	assert.equal(errors[0].message, 'host rejected');
});

test('a permanently detached tree times out without writing to the stub', { timeout: 2000 }, async t => {
	const { adapter, calls } = fixture(t);
	assert.equal(await adapter.select([2]), false);
	assert.deepEqual(calls, []);
});

test('a reader tab taking focus cancels a deferred gallery write even when the library view is reused', async t => {
	const { win, adapter, view, calls } = fixture(t);
	win.Zotero_Tabs = { selectedID: 'library', selectedType: 'library' };
	const pending = adapter.select([2]);
	win.Zotero_Tabs.selectedID = 'reader-2';
	win.Zotero_Tabs.selectedType = 'reader';
	view.tree = {};
	assert.equal(await pending, false);
	assert.equal(await adapter.select([3]), false);
	assert.deepEqual(calls, []);
});

test('a redraw after dispatch delays readback without submitting the same selection twice', async t => {
	const { view, adapter, calls } = fixture(t, true);
	const write = view.selectItems;
	view.selectItems = (...args) => {
		const count = write(...args);
		view.tree = null;
		setTimeout(() => { view.tree = {}; }, 5);
		return count;
	};
	assert.equal(await adapter.select([4]), true);
	assert.deepEqual(calls, [[4]]);
	assert.deepEqual(adapter.getSelectedIDs(), [4]);
});
