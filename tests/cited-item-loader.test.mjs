import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { CitedItemLoader } from '../src/domains/word-cite/word-panel/cited-item-loader.ts';

const range = n => Array.from({ length: n }, (_, i) => i + 1);

function fixture(t) {
	const old = globalThis.Zotero;
	t.after(() => {
		if (old === undefined) delete globalThis.Zotero;
		else globalThis.Zotero = old;
	});
	const ready = Promise.withResolvers();
	const state = {
		enabled: true, scope: 'both', refreshes: 0, ready: ready.promise,
		checked: [], batches: [], cached: () => false, fetch: async () => [],
	};
	const prefs = {
		get: key => ({
			'inspector.wordCite.showMetadataReminders': state.enabled,
			'inspector.wordCite.reminderScope': state.scope,
		})[key],
	};
	globalThis.Zotero = { Items: {
		get(id) { state.checked.push(id); return state.cached(id); },
		getAsync(ids) { state.batches.push(ids); return state.fetch(ids); },
	} };
	state.loader = new CitedItemLoader(prefs, () => { state.refreshes++; ready.resolve(); });
	t.after(() => state.loader.cancel());
	return state;
}

test('cited items are scanned in slices of 500 and fetched in batches of 100, deduplicated across slices',
	{ timeout: 4000 }, async t => {
		const s = fixture(t);
		const ids = Object.freeze([...range(500), 1, 500, 501, 502, 501, 0, -1, 2.3, NaN, Infinity, '503', 2 ** 53]);
		s.loader.load(ids);
		assert.equal(s.checked.length, 500);
		assert.deepEqual(s.batches, [range(100)]);
		await s.ready;
		await settle();
		assert.deepEqual(s.checked, range(502));
		assert.deepEqual(s.batches.map(batch => batch.length), [100, 100, 100, 100, 100, 2]);
		assert.deepEqual(s.batches.flat(), range(502));
		assert.equal(s.refreshes, 1);
	});

test('a synchronous host miss is fetched alongside uncached IDs while cached items cause no refresh', async t => {
	const s = fixture(t);
	s.cached = id => {
		if (id === 3) throw new Error('Data not loaded');
		return id % 2 === 0 ? { id } : null;
	};
	s.loader.load([2, 4, 6]);
	await settle();
	assert.deepEqual(s.batches, []);
	assert.equal(s.refreshes, 0);
	s.loader.load([2, 3, 4, 5, 3, 6]);
	await settle();
	assert.deepEqual(s.batches, [[3, 5]]);
	assert.equal(s.refreshes, 1);
});

test('failed async batches do not suppress later reads, and a fully failed load may be retried', async t => {
	const s = fixture(t);
	s.fetch = async () => { throw new Error('Read failed'); };
	const ids = range(201);
	s.loader.load(ids);
	await settle();
	assert.deepEqual(s.batches.flat(), ids);
	assert.equal(s.refreshes, 0);
	s.batches.length = 0;
	s.fetch = async batch => {
		if (batch[0] === 1) throw new Error('Still unavailable');
		return batch;
	};
	s.loader.load(ids);
	await settle();
	assert.deepEqual(s.batches.flat(), ids);
	assert.equal(s.refreshes, 1);
});

test('repeated renders for the same pending ID array do not start another host read', async t => {
	const s = fixture(t);
	const release = Promise.withResolvers();
	const ids = Object.freeze(range(130));
	s.fetch = () => release.promise;
	for (let i = 0; i < 50; i++) s.loader.load(ids);
	assert.deepEqual(s.checked, ids);
	assert.deepEqual(s.batches, [range(100)]);
	release.resolve([]);
	await settle();
	assert.deepEqual(s.batches.flat(), ids);
	assert.equal(s.refreshes, 1);
});

test('a prior manuscript cannot refresh or cancel the pending load of the new manuscript', async t => {
	const s = fixture(t);
	const old = Promise.withResolvers(), current = Promise.withResolvers();
	s.fetch = ids => ids[0] === 900 ? current.promise : old.promise;
	const ids = [900];
	s.loader.load(range(250));
	s.loader.load(ids);
	old.resolve([]);
	await settle();
	assert.equal(s.refreshes, 0);
	s.loader.load(ids);
	assert.deepEqual(s.batches, [range(100), ids]);
	current.resolve([]);
	await settle();
	assert.equal(s.refreshes, 1);
});

for (const action of ['cancel', 'disable', 'selectionOnly', 'empty manuscript']) {
	test('pending cited-item read stops without repaint after ' + action, async t => {
		const s = fixture(t);
		const release = Promise.withResolvers();
		s.fetch = () => release.promise;
		s.loader.load(range(501));
		if (action === 'cancel') s.loader.cancel();
		if (action === 'disable') s.enabled = false;
		if (action === 'selectionOnly') s.scope = 'selectionOnly';
		if (action === 'empty manuscript') s.loader.load([]);
		release.resolve([]);
		await settle();
		assert.deepEqual(s.checked, range(500));
		assert.deepEqual(s.batches, [range(100)]);
		assert.equal(s.refreshes, 0);
	});
}

test('selection-only or disabled reminders do not inspect the library, and off/on invalidates pending work', async t => {
	const s = fixture(t);
	const ids = [1];
	s.scope = 'selectionOnly';
	s.loader.load(ids);
	s.scope = 'both';
	s.enabled = false;
	s.loader.load(ids);
	assert.deepEqual(s.checked, []);
	assert.deepEqual(s.batches, []);
	s.enabled = true;
	const release = Promise.withResolvers();
	s.fetch = () => release.promise;
	s.loader.load(ids);
	s.enabled = false;
	s.loader.load(ids);
	s.enabled = true;
	release.resolve([]);
	await settle();
	assert.equal(s.refreshes, 0);
	s.loader.load(ids);
	await settle();
	assert.deepEqual(s.batches, [[1], [1]]);
	assert.equal(s.refreshes, 1);
});
