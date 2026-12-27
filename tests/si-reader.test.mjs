import test from 'node:test';
import assert from 'node:assert/strict';
import { openSiPage } from '../src/services/host/si-reader.ts';

function deferred() {
	let resolve;
	const promise = new Promise(r => { resolve = r; });
	return { resolve, promise };
}

function fixture(t) {
	const previous = globalThis.Zotero;
	t.after(() => { if (previous) globalThis.Zotero = previous; else delete globalThis.Zotero; });
	const selected = [], navigated = [], calls = [];
	const window = selectedID => ({
		closed: false, Zotero_Tabs: {
			selectedID,
			select(tab) { this.selectedID = tab; selected.push(tab); },
		},
	});
	const origin = window('main');
	const other = window('elsewhere');
	const makeReader = (win, tabID) => ({
		itemID: 2, tabID, _window: win, navigate(location) { navigated.push([tabID, location.pageIndex]); },
	});
	const old = makeReader(other, 'old');
	const target = makeReader(origin, 'target');
	const api = {
		_readers: [old, target],
		getByTabID(tab) { return this._readers.find(reader => reader.tabID === tab); },
		async open(...args) { calls.push(args); return target; },
	};
	globalThis.Zotero = { Reader: api, getMainWindows: () => [other, origin], getMainWindow: () => other };
	const controller = new AbortController();
	const state = { enabled: true };
	const run = (id = 2, index = 3) => openSiPage(origin, 'main', id, index, controller.signal, () => state.enabled);
	return { origin, other, old, target, api, controller, state, run, calls, selected, navigated };
}

test('SI navigation follows the exact returned reader rather than the first instance of that attachment', async t => {
	const x = fixture(t);
	const destination = await x.run();
	assert.equal(destination.reader, x.target);
	assert.equal(destination.win, x.origin);
	assert.equal(destination.tab, 'target');
	assert.deepEqual(x.calls, [[2, { pageIndex: 3 }, { window: x.origin, openInWindow: false, openInBackground: true }]]);
	assert.deepEqual(x.selected, ['target']);
	assert.deepEqual(x.navigated, [['target', 3]]);
	assert.equal(x.other.Zotero_Tabs.selectedID, 'elsewhere');
});

test('a host-selected target is accepted without selecting it again, including another window', async t => {
	const x = fixture(t);
	x.api.open = async () => { x.other.Zotero_Tabs.selectedID = 'old'; return x.old; };
	const result = await x.run();
	assert.equal(result.win, x.other);
	assert.equal(result.reader, x.old);
	assert.deepEqual(x.selected, []);
	assert.deepEqual(x.navigated, [['old', 3]]);
	x.api.open = async () => { x.origin.Zotero_Tabs.selectedID = 'target'; return x.target; };
	assert.equal((await x.run()).win, x.origin);
	assert.deepEqual(x.selected, []);
});

test('a previously unloaded tab resolves by the exact tab ID after the host load promise', async t => {
	const x = fixture(t);
	x.api._readers = [x.old];
	x.origin.Zotero_Tabs.getTabIDByItemID = () => 'target';
	x.origin.Zotero_Tabs.getLoadPromise = async tab => {
		assert.equal(tab, 'target');
		x.api._readers.push(x.target);
	};
	x.api.open = async () => { x.origin.Zotero_Tabs.selectedID = 'target'; };
	assert.equal((await x.run()).reader, x.target);
	assert.deepEqual(x.selected, []);
	assert.deepEqual(x.navigated, [['target', 3]]);
});

test('an unverified, empty, mismatched or failed open cannot fall back to an arbitrary tab or page', async t => {
	const x = fixture(t);
	for (const result of [false, null, undefined, {}, { ...x.target, itemID: 20 }, { ...x.target, _isTabClosed: true }]) {
		x.api.open = async () => result;
		assert.equal(await x.run(), null);
	}
	x.api.open = async (id, location) => { x.calls.push([id, location]); throw new Error('No location'); };
	assert.equal(await x.run(), null);
	assert.deepEqual(x.calls, [[2, { pageIndex: 3 }]]);
	assert.deepEqual(x.selected, []);
	assert.deepEqual(x.navigated, []);
});

test('a delayed reader open cannot retake focus after an unrelated tab switch, cancellation or disabling', async t => {
	for (const interrupt of [
		x => { x.origin.Zotero_Tabs.selectedID = 'user-chosen'; },
		x => x.controller.abort(),
		x => { x.state.enabled = false; },
		x => { x.origin.closed = true; },
	]) {
		const x = fixture(t);
		const pending = deferred();
		x.api.open = () => pending.promise;
		const job = x.run();
		interrupt(x);
		pending.resolve(x.target);
		assert.equal(await job, null);
		assert.deepEqual(x.selected, []);
		assert.deepEqual(x.navigated, []);
	}
});

test('aborting a stalled initialization settles immediately and ignores late readiness', { timeout: 1500 }, async t => {
	const x = fixture(t);
	const pending = deferred(), start = deferred();
	x.target._waitForReader = () => { start.resolve(); return pending.promise; };
	const job = x.run();
	await start.promise;
	x.controller.abort();
	assert.equal(await job, null);
	pending.resolve();
	await Promise.resolve();
	assert.deepEqual(x.selected, []);
	assert.deepEqual(x.navigated, []);
});

test('late initialization and selection check reader identity and the current user tab again', async t => {
	const x = fixture(t);
	x.target._waitForReader = async () => { x.api._readers[1] = { ...x.target }; };
	assert.equal(await x.run(), null);
	assert.deepEqual(x.selected, []);
	x.api._readers[1] = x.target;
	delete x.target._waitForReader;
	x.origin.Zotero_Tabs.select = async () => { x.origin.Zotero_Tabs.selectedID = 'different'; };
	assert.equal(await x.run(), null);
	assert.deepEqual(x.navigated, []);
});

test('a failed navigation must not create return history or retry without a page number', async t => {
	const x = fixture(t);
	x.target.navigate = async () => { throw new Error('Page no longer available'); };
	assert.equal(await x.run(), null);
	assert.equal(x.calls.length, 1);
	assert.equal(x.calls[0][1].pageIndex, 3);
});

test('returning manually to the source or closing the destination during initialization is respected', async t => {
	for (const close of [true, false]) {
		const x = fixture(t);
		x.api.open = async () => { x.origin.Zotero_Tabs.selectedID = 'target'; return x.target; };
		x.target._waitForReader = async () => {
			if (close) x.api._readers.pop();
			else x.origin.Zotero_Tabs.selectedID = 'main';
		};
		assert.equal(await x.run(), null);
		assert.deepEqual(x.selected, []);
		assert.deepEqual(x.navigated, []);
	}
});

test('invalid attachment IDs, page indices and stale commands never call the host', async t => {
	const x = fixture(t);
	for (const [id, index] of [[0, 0], [2, -1], [3.5, 1], [2, NaN], [2, 1.5]]) assert.equal(await x.run(id, index), null);
	x.origin.Zotero_Tabs.selectedID = 'unrelated';
	assert.equal(await x.run(), null);
	assert.equal(x.calls.length, 0);
});
