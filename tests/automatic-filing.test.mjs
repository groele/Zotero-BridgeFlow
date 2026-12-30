import test from 'node:test';
import assert from 'node:assert/strict';
import { fileMembers, waitForFiling } from '../src/domains/daily-folder/filing.ts';
import { fileItemsToDailyCollection } from '../src/domains/daily-folder/collection-tree.ts';

const drain = () => new Promise(resolve => setImmediate(resolve));
function setup(t) {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const controller = new AbortController();
	const status = { writes: 0, checks: 0, enabled: true, writable: true, dirty: true, tx: false, prompts: 0 };
	const saved = new Set(), folders = new Set();
	const item = {
		id: 900, libraryID: 1, isRegularItem: () => true, isEditable: () => status.writable,
		hasChanged() { status.checks++; return status.dirty; },
		inCollection: id => folders.has(id),
		addToCollection: id => folders.add(id),
		removeFromCollection: id => folders.delete(id),
		async save() {
			assert.ok(status.tx);
			assert.equal(status.dirty, false);
			status.writes++;
			if (status.fail) throw new Error('disk');
			for (const folder of folders) saved.add(folder);
		},
		async saveTx() { throw new Error('nested transaction'); },
	};
	const db = { async executeTransaction(fn) {
		assert.equal(status.tx, false);
		status.tx = true;
		try {
			status.onEnter?.();
			return await fn();
		} finally { status.tx = false; }
	} };
	const auto = { signal: controller.signal, active: () => status.enabled };
	const file = () => fileMembers([item], 88, 1, () => status.writable, db, auto);
	const rows = [];
	const win = {
		confirm() { status.prompts++; return false; },
		alert() { status.prompts++; },
		Zotero: {
			DB: db, Libraries: { get: id => ({ libraryID: id, editable: true, libraryType: 'group' }) },
			Collections: { get: id => rows.find(r => r.id === id), getByLibrary: () => rows, getByParent: () => [] },
			Collection: class {
				async saveTx() {
					if (status.folderError) throw Error('folder unavailable');
					this.id = rows.length + 1;
					rows.push(this);
					if (status.cancelOnFolder) controller.abort();
				}
			},
		},
	};
	const route = automatic => fileItemsToDailyCollection(win, [item], new Date(2026, 11, 29),
		{ rootName: 'Daily', dateFormat: 'YYYY-MM-DD' }, 1, automatic ? auto : undefined);
	return { item, status, controller, folders, saved, rows, file, route };
}

test('automatic filing yields outside the transaction and waits for the original write to become durable', async t => {
	const { status, folders, saved, file } = setup(t);
	status.dirty = false;
	status.onEnter = () => { status.dirty = true; delete status.onEnter; };
	const first = file(), second = file();
	const observed = waitForFiling(1, 900);
	await drain();
	assert.equal(status.tx, false);
	assert.equal(folders.size, 0);
	status.dirty = false;
	t.mock.timers.tick(60);
	assert.deepEqual(await first, { added: 1, failed: [] });
	assert.deepEqual(await second, { added: 0, failed: [] });
	assert.equal(await observed, true);
	assert.deepEqual([...saved], [88]);
	assert.equal(status.writes, 1);
});

test('a persistent manual edit is never saved or discarded and the retry budget is finite', async t => {
	const { status, folders, saved, file } = setup(t);
	const result = file(), observed = waitForFiling(1, 900);
	await drain();
	for (const ms of [60, 180, 450, 900, 1800, 3000]) {
		t.mock.timers.tick(ms);
		await drain();
	}
	assert.deepEqual(await result, { added: 0, failed: [900] });
	assert.equal(await observed, false);
	assert.equal(status.checks, 7);
	assert.equal(status.dirty, true);
	assert.equal(status.writes, 0);
	assert.equal(folders.size + saved.size, 0);
	assert.equal(await waitForFiling(1, 900), true);
});

for (const reason of ['shutdown', 'disabled', 'deleted', 'permissions', 'trash', 'library']) {
	test('pending background filing stops before another edit probe on ' + reason, async t => {
		const { status, controller, item, folders, file } = setup(t);
		const result = file();
		await drain();
		if (reason === 'shutdown') controller.abort();
		if (reason === 'disabled') status.enabled = false;
		if (reason === 'deleted') item.deleted = true;
		if (reason === 'permissions') status.writable = false;
		if (reason === 'trash') item.inTrash = true;
		if (reason === 'library') item.libraryID = 2;
		status.dirty = false;
		if (reason !== 'shutdown') t.mock.timers.tick(60);
		assert.deepEqual((await result).failed, [900]);
		assert.equal(status.checks, 1);
		assert.equal(status.writes, 0);
		assert.equal(folders.size, 0);
	});
}

for (const problem of ['folderError', 'fail']) {
	test('no background dialog or write retry for ' + problem + ', manual filing keeps the prompt', async t => {
		const { status, route, folders } = setup(t);
		status.dirty = false;
		status[problem] = true;
		assert.deepEqual((await route(true)).failed, [900]);
		assert.equal(status.prompts, 0);
		assert.equal(status.writes, problem === 'fail' ? 1 : 0);
		assert.equal(folders.size, 0);
		assert.deepEqual((await route(false)).failed, [900]);
		assert.equal(status.prompts, 1);
	});
}

test('automatic shutdown during folder creation prevents creation of remaining levels', async t => {
	const { status, route, rows } = setup(t);
	status.cancelOnFolder = true;
	await route(true);
	assert.equal(rows.length, 1);
	assert.equal(status.writes + status.prompts, 0);
});
