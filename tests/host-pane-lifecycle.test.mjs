import test from 'node:test';
import assert from 'node:assert/strict';
import { ItemPanePositionCoordinator } from '../src/services/pane-positioner.ts';
import { ItemPaneRegistryService } from '../src/services/item-pane-registry.ts';
import { NativeRuntime } from '../src/kernel/native-runtime.ts';
import { patchCollectionsViewHooks, refreshItemTreeRows } from '../src/services/host/tree-view-adapter.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));
const top = 'zotero-item-pane-header';
const bottom = 'zotero-editpane-related';

function timers(t) {
	const active = new Map();
	let created = 0;
	const original = { setTimeout, clearTimeout };
	t.after(() => Object.assign(globalThis, original));
	globalThis.setTimeout = (fn, delay) => {
		active.set(++created, { fn, delay });
		return created;
	};
	globalThis.clearTimeout = id => active.delete(id);
	return {
		get created() { return created; },
		get count() { return active.size; },
		async next(ms = 20) {
			const [id, task] = [...active].find(([, task]) => task.delay === ms) ?? [];
			assert.ok(task, 'expected a scheduled pass');
			active.delete(id);
			task.fn();
			await tick();
		},
	};
}

function fixture() {
	const win = new EventTarget();
	const order = ['info', 'word', 'tags'];
	const parent = { isConnected: true };
	let calls = 0, reads = 0, observed = 0, released = 0, mutation;
	win.MutationObserver = class {
		constructor(fn) { mutation = fn; }
		observe() { observed++; }
		disconnect() { released++; }
	};
	const owner = {
		isConnected: true, ownerDocument: { defaultView: win },
		getPanes() {
			reads++;
			return order.map(pane => ({ dataset: { pane }, parentNode: parent, contains: () => true }));
		},
		async changePaneOrder(id, index) {
			calls++;
			const from = order.indexOf(id);
			order.splice(from, 1);
			order.splice(index - Number(from < index), 0, id);
			mutation?.();
		},
	};
	const body = { closest: () => owner };
	return { win, order, owner, body, mutate: () => mutation?.(), stats: () => ({ calls, reads, observed, released }) };
}

function coordinator(t, getPosition = () => top) {
	const c = new ItemPanePositionCoordinator();
	c.setTarget('word', { sectionID: 'word', getPosition });
	t.after(() => c.dispose());
	return c;
}

test('old, duplicate and unsuccessful registrations cannot release a newer pane with the same ID', t => {
	const original = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = original; });
	const removed = [];
	let registerCalls = 0;
	const reg = new ItemPaneRegistryService();
	const spec = { paneID: 'word' };
	globalThis.Zotero = { ItemPaneManager: {
		registerSection: () => ++registerCalls === 1 ? false : 'same',
		unregisterSection: id => removed.push(id),
	} };
	const failed = reg.register(spec);
	const first = reg.register(spec), extra = reg.register(spec);
	assert.equal(registerCalls, 2);
	failed.dispose();
	first.dispose();
	first.dispose();
	assert.equal(reg.isRegistered('word'), true);
	reg.unregisterAll();
	assert.deepEqual(removed, ['same']);
	const newer = reg.register(spec);
	extra.dispose();
	assert.equal(reg.isRegistered('word'), true);
	globalThis.Zotero = {};
	newer.dispose();
	assert.deepEqual(removed, ['same','same']);
});

test('a change while awaiting the host cancels the stale plan and finishes at the latest position', async t => {
	const clock = timers(t);
	let preference = top, release;
	const c = coordinator(t, () => preference);
	const { owner, order, stats } = fixture();
	const move = owner.changePaneOrder;
	owner.changePaneOrder = async (...args) => {
		owner.changePaneOrder = move;
		await new Promise(resolve => { release = resolve; });
		await move(...args);
	};
	c.queue(owner);
	await clock.next();
	preference = bottom;
	for (let i = 0; i < 10; i++) c.queueAll();
	assert.equal(clock.count, 0);
	release();
	await tick();
	assert.equal(clock.count, 1);
	await clock.next();
	assert.deepEqual(order, ['info', 'tags', 'word']);
	assert.equal(stats().calls, 2);
	c.queue(owner);
	assert.equal(clock.count, 0);
});

test('rejected or ignored host moves are not cached as successful and do not loop', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const { owner, order } = fixture();
	const move = owner.changePaneOrder;
	owner.changePaneOrder = async () => { throw Error('host transitioning'); };
	c.queue(owner);
	await clock.next();
	assert.equal(clock.count, 0);
	owner.changePaneOrder = async () => {};
	c.queue(owner);
	await clock.next();
	assert.equal(clock.count, 0);
	owner.changePaneOrder = move;
	c.queue(owner);
	await clock.next();
	assert.equal(order[0], 'word');
	c.queue(owner);
	assert.equal(clock.count, 0);
});

test('a thousand updates coalesce per owner, and unload cancels only that window', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const a = fixture(), b = fixture();
	for (let i=0; i<1000; i++) {
		c.observeAndQueue(a.body);
		c.observeAndQueue(b.body);
	}
	await tick();
	assert.equal(clock.count, 2);
	assert.deepEqual(a.stats(), { reads: 1, calls: 0, observed: 1, released: 0 });
	a.win.dispatchEvent(new Event('unload'));
	a.mutate();
	c.observeAndQueue(a.body);
	c.queue(a.owner);
	await tick();
	assert.equal(a.stats().released, 1);
	assert.equal(clock.count, 1);
	await clock.next();
	assert.equal(b.order[0], 'word');
	assert.equal(a.order[0], 'info');
	for (let i=0; i<1000; i++) c.observeAndQueue(b.body);
	await tick();
	assert.equal(clock.count, 0);
	assert.equal(b.stats().calls, 1);
	assert.equal(clock.created, 2);
	c.dispose();
	assert.equal(b.stats().released, 1);
	b.mutate();
	c.observeAndQueue(b.body);
	await tick();
	assert.equal(clock.count, 0);
});

test('scroll retries are owned, coalesced and released on shutdown or removal of the last section', async t => {
	const clock = timers(t);
	for (const stop of [c => c.dispose(), c => c.setTarget('word', null)]) {
		const c = coordinator(t);
		const { owner, stats } = fixture();
		owner._disableScrollHandler = true;
		c.queue(owner);
		await clock.next();
		for (let i = 0; i < 100; i++) c.queueAll();
		assert.equal(clock.count, 1);
		await clock.next(120);
		stop(c);
		assert.equal(clock.count, 0);
		assert.equal(stats().calls, 0);
	}
});

test('a permanently suspended scroll handler stops polling and the next host render can recover', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const { owner, order } = fixture();
	owner._disableScrollHandler = true;
	c.queue(owner);
	await clock.next();
	for (let i = 0; i < 8; i++) await clock.next(120);
	assert.equal(clock.count, 0);
	owner._disableScrollHandler = false;
	c.queue(owner);
	await clock.next();
	assert.equal(order[0], 'word');
});

test('an in-flight reorder cannot resume after the owner unloads, even if it still looks connected', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const { owner, win, order } = fixture();
	order.push('pdf');
	c.setTarget('pdf', { sectionID: 'pdf', getPosition: () => top });
	let starts = 0, release;
	owner.changePaneOrder = () => {
		starts++;
		return new Promise(resolve => { release = resolve; });
	};
	c.queue(owner);
	await clock.next();
	win.dispatchEvent(new Event('unload'));
	release();
	await tick();
	assert.equal(starts, 1);
	assert.equal(clock.count, 0);
});

test('collections hooks roll back earlier patches when a later hook cannot be installed', () => {
	const runtime = new NativeRuntime();
	const view = { _getIcon: () => 'native', _expandRow() {} };
	const original = view._getIcon;
	assert.throws(() => patchCollectionsViewHooks(runtime, view, {
		getIcon: () => () => 'plugin',
		expandRow: () => { throw Error('host changed'); },
	}), /host changed/);
	assert.equal(view._getIcon, original);
	assert.equal(runtime.pendingPatchCount, 0);
});

test('a stale window cannot block invalidation of live tree views', t => {
	const original = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = original; });
	const rows = [], cache = [];
	const view = {
		getRowIndexByID: id => id - 1,
		invalidateRowCache: ids => cache.push(ids),
		tree: { invalidateRow: row => rows.push(row) },
	};
	globalThis.Zotero = { getMainWindows: () => [
		{ get ZoteroPane() { throw Error('closed window'); } },
		{ closed: true, ZoteroPane: { itemsView: view } },
		{ ZoteroPane: { itemsView: view } },
	] };
	assert.equal(refreshItemTreeRows([1,1,4]), true);
	assert.deepEqual(cache, [[1,4]]);
	assert.deepEqual(rows, [0,3]);
	globalThis.Zotero.getMainWindows = () => { throw Error('shutting down'); };
	assert.equal(refreshItemTreeRows([1]), false);
});

test('a host which emits childList but ignores the move cannot trigger endless retries', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const f = fixture();
	f.owner.changePaneOrder = async () => f.mutate();
	c.observeAndQueue(f.body);
	await tick();
	await clock.next();
	assert.equal(clock.count, 0);
	assert.equal(f.order[0], 'info');
	f.mutate();
	assert.equal(clock.count, 1, 'a later independent host change is eligible for a retry');
});

test('a concurrent native section insertion invalidates the old placement plan before its next move', async t => {
	const clock = timers(t);
	const c = coordinator(t);
	const { owner, body, order, stats } = fixture();
	order.push('pdf');
	c.setTarget('pdf', { sectionID: 'pdf', getPosition: () => top });
	const initial = owner.changePaneOrder;
	owner.changePaneOrder = async (...args) => {
		owner.changePaneOrder = initial;
		await initial(...args);
		order.unshift('new-first-native');
	};
	c.observeAndQueue(body);
	await tick();
	await clock.next();
	assert.equal(stats().calls, 1);
	assert.equal(clock.count, 1);
	await clock.next();
	assert.deepEqual(order, ['word', 'pdf', 'new-first-native', 'info', 'tags']);
	assert.equal(clock.count, 0);
});
