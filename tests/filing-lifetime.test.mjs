import test from 'node:test';
import assert from 'node:assert/strict';
import { fileMembers, waitForFiling } from '../src/domains/daily-folder/filing.ts';
import { isDailyLibraryWritable } from '../src/domains/daily-folder/collection-tree.ts';

function item(id, overrides = {}) {
	const folders = new Set();
	return {
		id, libraryID: 1, folders,
		inCollection: target => folders.has(target),
		addToCollection: target => folders.add(target),
		removeFromCollection: target => folders.delete(target),
		saveTx: async () => {},
		...overrides,
	};
}

test('filing checks access after each save and rejects removed libraries and trashed items', async () => {
	const win = { Zotero: { Libraries: { get: () => undefined } } };
	assert.equal(isDailyLibraryWritable(win, 1), false);
	let writable = true;
	const rows = [item(1, { saveTx: async () => { writable = false; } }), item(2)];
	assert.deepEqual(await fileMembers(rows, 8, 1, () => writable), { added: 1, failed: [2] });
	assert.equal(rows[1].folders.size, 0);
	const denied = [item(3, { deleted: true }), item(4, { inTrash: true }), item(5, { isEditable: () => false }), item(6, { libraryID: 2 })];
	assert.deepEqual(await fileMembers(denied, 8, 1), { added: 0, failed: [3, 4, 5, 6] });
	assert.ok(denied.every(row => !row.folders.size));
});

test('same-item filing waits for rollback, independent items still run', async () => {
	const started = Promise.withResolvers(), stop = Promise.withResolvers();
	let saves = 0;
	const row = item(30, { saveTx: async () => {
		if (++saves === 1) {
			started.resolve();
			await stop.promise;
			throw Error('disk');
		}
	} });
	const first = fileMembers([row], 8, 1);
	await started.promise;
	const retry = fileMembers([row], 8, 1);
	assert.equal((await fileMembers([item(31)], 8, 1)).added, 1);
	stop.resolve();
	assert.deepEqual(await first, { added: 0, failed: [30] });
	assert.deepEqual(await retry, { added: 1, failed: [] });
	assert.equal(row.inCollection(8), true);
	assert.equal(saves, 2);
});

test('filing wait observes the existing queue tail, never other rows or later submissions', async () => {
	const gates = [Promise.withResolvers(), Promise.withResolvers(), Promise.withResolvers()];
	const started = gates.map(() => Promise.withResolvers());
	let count = 0;
	const row = item(55, { saveTx: async () => {
		const index = count++;
		started[index].resolve();
		await gates[index].promise;
	} });
	const a = fileMembers([row], 7, 1);
	await started[0].promise;
	const b = fileMembers([row], 8, 1);
	let done = false;
	const both = waitForFiling(1, 55).then(ok => { done = true; return ok; });
	assert.equal(await waitForFiling(1, 56), true);
	assert.equal(await waitForFiling(2, 55), true);
	assert.equal(await waitForFiling(1, NaN), false);
	assert.equal(done, false);
	gates[0].resolve();
	await a;
	await started[1].promise;
	assert.equal(done, false);
	const c = fileMembers([row], 9, 1);
	gates[1].resolve();
	assert.equal(await both, true);
	await b;
	await started[2].promise;
	const third = waitForFiling(1, 55);
	gates[2].reject(new Error('disk'));
	assert.equal(await third, false);
	assert.deepEqual((await c).failed, [55]);
	assert.deepEqual([...row.folders], [7, 8]);
	assert.equal(await waitForFiling(1, 55), true);
	const duplicate = fileMembers([row], 8, 1);
	assert.equal(await waitForFiling(1, 55), true);
	assert.equal((await duplicate).added, 0);
});

test('native filing exposes membership only inside the transaction and waits for commit before edits', async () => {
	const acquire = Promise.withResolvers(), saving = Promise.withResolvers(), commit = Promise.withResolvers();
	let transactions = 0, saved = 0;
	const db = { async executeTransaction(fn) {
		transactions++;
		await acquire.promise;
		const result = await fn();
		await commit.promise;
		return result;
	} };
	const row = item(56, {
		saveTx: async () => assert.fail('nested transaction'),
		async save(options) {
			assert.deepEqual(options, { skipDateModifiedUpdate: true });
			assert.equal(this.inCollection(8), true);
			saved++;
			saving.resolve();
		},
	});
	const submit = () => fileMembers([row], 8, 1, () => true, db);
	const result = submit();
	await Promise.resolve();
	assert.equal(row.inCollection(8), false);
	acquire.resolve();
	await saving.promise;
	let edited = false;
	const next = waitForFiling(1, 56).then(ok => { assert.equal(ok, true); edited = true; });
	await Promise.resolve();
	assert.equal(edited, false);
	commit.resolve();
	await next;
	assert.equal(edited, true);
	assert.equal((await result).added, 1);
	assert.equal((await submit()).added, 0);
	assert.equal(transactions, 1);
	assert.equal(saved, 1);
});

for (const change of ['dirty', 'revoked', 'trashed', 'commit-failed']) {
	test('native filing protects edits and rechecks access inside the transaction: ' + change, async () => {
		let allowed = true, dirty = false, saves = 0;
		const row = item(57, {
			async save() { saves++; },
			hasChanged: () => dirty,
		});
		const db = { async executeTransaction(fn) {
			if (change === 'dirty') dirty = true;
			if (change === 'revoked') allowed = false;
			if (change === 'trashed') row.deleted = true;
			const result = await fn();
			if (change === 'commit-failed') throw new Error('commit failed');
			return result;
		} };
		const write = fileMembers([row], 8, 1, () => allowed, db);
		assert.equal(await waitForFiling(1, 57), false);
		assert.deepEqual(await write, { added: 0, failed: [57] });
		assert.equal(row.folders.size, 0);
		assert.equal(dirty, change === 'dirty');
		assert.equal(saves, change === 'commit-failed' ? 1 : 0);
	});
}
