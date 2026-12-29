import test from 'node:test';
import assert from 'node:assert/strict';
import { fileItemsToDailyCollection } from '../src/domains/daily-folder/collection-tree.ts';

function fixture() {
	const libraries = new Map([4, 5].map(libraryID => [libraryID, { libraryID, name: 'Same group', editable: true, libraryType: 'group' }]));
	const rows = new Map();
	const host = {
		Libraries: { get: id => libraries.get(id) },
		Collections: {
			get: id => rows.get(id),
			getByLibrary: id => [...rows.values()].filter(row => row.libraryID === id),
			getByParent: id => [...rows.values()].filter(row => row.parentID === id),
		},
		Collection: class {
			async saveTx() {
				await Promise.resolve();
				this.id = rows.size + 10;
				this.key = 'FOLDER-' + this.id;
				rows.set(this.id, this);
			}
		},
	};
	const win = {Zotero: host};
	const item = (id, libraryID, save = async () => {}) => ({
		id, libraryID, key: 'SAMEKEY', collections: [], isRegularItem: () => true, saveTx: save,
		inCollection(id) { return this.collections.includes(id); },
		addToCollection(id) { this.collections.push(id); },
	});
	const file = (selected, libraryID) => fileItemsToDailyCollection(win, selected, new Date(2026,11,9), { rootName:'Daily', dateFormat:'YYYY-MM-DD' }, libraryID);
	return { item, rows, libraries, file };
}

test('groups sharing a name and item key keep separate date trees under simultaneous filing', async () => {
	const { item, rows, file } = fixture();
	const a = item(1, 4), b = item(2, 5);
	const results = await Promise.all([file([a], 4), file([b], 5), file([a], 4)]);
	assert.equal(results.reduce((sum, r) => sum + r.added, 0), 2);
	assert.equal(rows.size, 8);
	for (const row of [a, b]) {
		assert.equal(row.collections.length, 1);
		assert.equal(rows.get(row.collections[0]).libraryID, row.libraryID);
	}
});

test('a stale cross-group selection never creates an empty path in the selected group', async () => {
	const { item, rows, file } = fixture();
	const result = await file([item(1, 5)], 4);
	assert.equal(result.added, 0);
	assert.deepEqual(result.failed, [1]);
	assert.equal(rows.size, 0);
});

for (const change of ['revoke', 'replace', 'erase', 'rename']) {
	test('a second client changes the target before the next item: ' + change, async () => {
		const { item, rows, libraries, file } = fixture();
		const first = item(1, 4, async () => {
			const target = rows.get(first.collections[0]);
			if (change === 'revoke') libraries.get(4).editable = false;
			if (change === 'replace') rows.set(target.id, { ...target, libraryID:5, key:'OTHER' });
			if (change === 'erase') rows.delete(target.id);
			if (change === 'rename') target.name = 'Moved by editor';
		});
		const second = item(2, 4);
		const result = await file([first, second], 4);
		assert.equal(result.added, 1);
		assert.deepEqual(result.failed, [2]);
		assert.deepEqual(second.collections, []);
	});
}
