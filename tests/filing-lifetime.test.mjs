import test from 'node:test';
import assert from 'node:assert/strict';
import { fileMembers } from '../src/domains/daily-folder/filing.ts';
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
