import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions } from '../src/domains/word-cite/word-panel/citation-version-model.ts';
import { checkRequiredPapers, projectRequirements } from '../src/domains/word-cite/word-panel/required-papers.ts';

const entry = (key, doi = '', count = 1, libraryID = 1) => ({ libraryID, key, title: key, doi, count });
const version = (savedAt, ...entries) => ({ session: 'S', document: 'Main.docx', label: 'R' + savedAt, savedAt, entries });
const base = version(1, entry('A', '', 3), entry('B', '10.1234/shared'), entry('C'), entry('D'), entry('X'));
const target = version(2, entry('A', '', 1, 2), entry('BB', 'DOI: 10.1234/SHARED'), entry('D', '', 2), entry('E'));
const { rows } = compareVersions(base, target);
const keys = new Set(['1:A','1:B','1:D','1:E','1:NEVER']);

test('prioritize only project requirements that disappeared, with DOI relinks separate', () => {
	const result = checkRequiredPapers(base, target, rows, keys);
	assert.deepEqual([...result.removed].map(row => row.before.key), ['A']);
	assert.deepEqual([...result.review].map(row => row.before.key), ['B']);
	assert.equal([...result.removed][0].before.count, 3);
	assert.equal([...result.review][0].after.key, 'BB');
	assert.deepEqual(compareVersions(base, target).rows, rows);
});

test('reverse order, empty target, ambiguous times, unrelated manuscripts and no project never flag a loss', () => {
	for (const to of [{ ...target, entries: [] }, { ...target, session: 'S2' }, { ...target, document: 'Other' },
		{ ...target, savedAt: 1 }, { ...target, savedAt: 0 }]) {
		const result = checkRequiredPapers(base, to, rows, keys);
		assert.equal(result.removed.size + result.review.size, 0);
	}
	for (const set of [undefined, new Set(), new Set(['2:A','1:BB','1:D','1:E'])]) {
		const r = checkRequiredPapers(base, target, rows, set);
		assert.equal(r.removed.size + r.review.size, 0);
	}
});

test('project names, library IDs and duplicates stay independent', () => {
	const targets = projectRequirements([
		{ project: '__proto__', item: '1:A' }, { project: 'P', item: '2:A' },
		{ project: 'P', item: '2:A' }, { project: ' P', item: '1:B' },
		{ project: '  ', item: '1:C' }, { project: 'Q', item: 'NOT_AN_ID' },
	]);
	assert.deepEqual([...targets.keys()], ['__proto__', 'P', ' P']);
	assert.deepEqual([...targets.get('P')], ['2:A']);
	assert.equal(checkRequiredPapers(base, target, rows, targets.get('P')).removed.size, 0);
	assert.equal(checkRequiredPapers(base, target, rows, targets.get('__proto__')).removed.size, 1);
});

test('same key with a different DOI and three-way collisions remain review-only', () => {
	const old = version(1, entry('A','10.1234/a'), entry('B','10.1234/b'), entry('C','10.1234/b'));
	const now = version(2, entry('A','10.1234/a2'), entry('D','10.1234/b'));
	const changes = compareVersions(old, now).rows;
	const r = checkRequiredPapers(old, now, changes, keys);
	assert.deepEqual([...r.review].map(row => row.before.key), ['A', 'B']);
	assert.equal(r.removed.size, 0);
});

test('ten thousand unique DOIs with one late relink and frequency changes do not mask a removed target', () => {
	const old = version(1, ...Array.from({length: 10000}, (_, i) => entry('L' + i,'10.1234/' + i)));
	const now = version(2, ...old.entries.slice(0,9998).map((row, i) => ({ ...row, count: i % 20 ? 1 : 2 })),
		entry('REPLACED','https://doi.org/10.1234/9998'));
	const changes = compareVersions(old, now).rows;
	assert.equal(changes.length, 502);
	const r = checkRequiredPapers(old, now, changes, new Set(['1:L9998','1:L9999']));
	assert.equal([...r.review][0].before.key, 'L9998');
	assert.equal([...r.removed][0].before.key, 'L9999');
});
