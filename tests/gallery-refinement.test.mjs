import test from 'node:test';
import assert from 'node:assert/strict';
import { clearGalleryCardCache, extractGalleryCards, filterAndSortGalleryCards } from '../src/domains/visual-notes/gallery/gallery-board-helpers.ts';

function fixture(size) {
	const calls = { notes: 0, titles: 0 };
	const rows = Array.from({ length: size }, (_, i) => ({
		id: i + 1, libraryID: 1, key: 'KEY' + i, version: 1, dateModified: 't1', itemType: 'book',
		title: i % 100 ? 'Unrelated ' + i : 'Graphene ' + i,
		note: i % 100 === 1 ? 'Graphite' : '',
		isRegularItem: () => true, getTags: () => [{ tag: 'optics' }],
		getField(field) { if (field === 'title') calls.titles++; return field === 'title' ? this.title : ''; },
	}));
	const view = { get rowCount() { return rows.length; }, getRow: i => ({ ref: rows[i] }) };
	const win = { ZoteroPane: { itemsView: view } };
	const search = (query, session, scope = [view], sort = 'dateModified') => {
		const { cards } = extractGalleryCards(win, {
			zh: false, excludedStatusTag: '/Citations', ratingStorage: 'tag',
			getBriefNote: item => { calls.notes++; return item.note; }, getReadProgress: () => undefined,
		});
		return filterAndSortGalleryCards(cards, query, sort, session, scope).map(c => c.itemID);
	};
	return { calls, rows, search };
}

test('gallery narrows beyond the static cache capacity without rereading rejected rows', () => {
	clearGalleryCardCache();
	const { search, calls } = fixture(5200);
	const cursor = {};
	assert.equal(search('gra', cursor).length, 104);
	calls.notes = calls.titles = 0;
	assert.equal(search('graphe', cursor).length, 52);
	console.log('refinement reads', JSON.stringify(calls));
	assert.ok(calls.titles <= 104 && calls.notes <= 52);
});

test('metadata hits skip notes, while a phrase can still cross into the brief note', () => {
	clearGalleryCardCache();
	const { search, calls } = fixture(5200);
	assert.equal(search('optics', {}).length, 5200);
	console.log('tag-only reads', JSON.stringify(calls));
	assert.equal(calls.notes, 0);
	assert.equal(search('optics graphite', {}).length, 52);
});

test('large scans keep visible cards cached and preserve status labels in multi-word searches', () => {
	clearGalleryCardCache();
	const { search, rows, calls } = fixture(10000);
	rows[0].getTags = () => [{tag: '/Done'}, {tag: 'optics'}];
	const visible = fixture(1);
	visible.rows[0].id = 99999;
	assert.equal(visible.search('graphene').length, 1);
	assert.deepEqual(search('done /done optics', {}), [1]);
	assert.equal(calls.titles, 10000);
	assert.equal(visible.search('graphene').length, 1);
	assert.equal(visible.calls.titles, 1);
});

test('narrowing reuses misses and checks live keys, while wider searches start over', () => {
	clearGalleryCardCache();
	const { rows, search } = fixture(10000);
	const session = {};
	search('gra', session);
	const misses = session.last.misses;
	const saved = misses.get(rows[99]);
	assert.ok(saved);
	rows[80].key = 'NEWBOOK';
	rows[80].title = 'Graphene New';
	assert.ok(search('graphene', session).includes(81));
	assert.equal(session.last.misses, misses);
	assert.equal(misses.get(rows[99]), saved);
	assert.deepEqual(search('gr', session), search('gr'));
	assert.notEqual(session.last.misses, misses);
});

test('an interrupted refinement cannot poison a different query with partial misses', () => {
	const session = {};
	const item = { id:1, version:1 };
	const a = {item, matchesQuery: q=>'abc'.includes(q)};
	const b = {item:{id:2,version:1}, matchesQuery: q=>{if(q==='az')throw Error('closed');return true}};
	const search = q=>filterAndSortGalleryCards([a,b],q,'dateModified',session);
	a.dateModified = b.dateModified = '';
	assert.equal(search('a').length, 2);
	assert.throws(()=>search('az'), /closed/);
	assert.equal(search('ab').length, 2);
});

test('unrelated queries, deletion, backspace and clearing are equivalent to fresh results', () => {
	clearGalleryCardCache();
	const { rows, search } = fixture(35);
	const cursor = {};
	for (const query of ['GRa ', 'graph', 'graphi', 'gr', 'optics', '', 'no match', 'graphene']) {
		rows.reverse();
		for (const sort of ['title', 'dateModified']) assert.deepEqual(search(query, cursor, undefined, sort), search(query, undefined, undefined, sort));
	}
	rows[0].deleted = true;
	rows.splice(5, 2);
	rows.unshift({ ...rows[1], libraryID: 2, id: 100, title: 'Graphene 123' });
	assert.deepEqual(search('graphene 1', cursor), search('graphene 1'));
});

test('edits at unchanged sync version, note notifications and collection changes recheck misses', () => {
	clearGalleryCardCache();
	const { rows, search } = fixture(6);
	const cursor = {};
	assert.deepEqual(search('nov', cursor), []);
	rows[0].title = 'Novel'; rows[0].dateModified = 't2';
	assert.deepEqual(search('nove', cursor), [1]);
	rows[1].note = 'Novel'; clearGalleryCardCache([2]);
	assert.deepEqual(search('novel', cursor), [1, 2]);
	const other = {};
	rows[2].note = 'Novelty';
	assert.deepEqual(search('novelty', cursor, [other]), [3]);
	rows[3] = { ...rows[3], libraryID: 2, key: rows[0].key, title: 'Novelty in shared library' };
	assert.deepEqual(search('novelty in', cursor, [other]), [4]);
});
