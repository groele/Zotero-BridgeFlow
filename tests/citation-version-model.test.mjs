import assert from 'node:assert/strict';
import test from 'node:test';
import { captureVersion, compareVersions, versionBlock } from '../src/domains/word-cite/word-panel/citation-version-model.ts';

const session = 'draft';
const document = 'Main.docx';
const version = (...entries) => ({ session, document, label: 'R1', savedAt: 1, entries });
const entry = (key, count = 1, doi = '', libraryID = 1) => ({ key, count, doi, libraryID, title: 'Same title' });
const snapshot = (...ids) => ({
	activeSessionID: session, activeDocumentName: document, totalCitedCount: ids.length, citedItemIDs: ids,
	byItemID: new Map(ids.map((id, i) => [id, {
		itemID: id, sessionID: session, documentName: document, occurrences: 1, shortText: 'author, year', ordinal: i + 1,
	}])),
});
const item = (id, other = {}) => ({
	id, key: 'K' + id, libraryID: 1, getField: name => name === 'DOI' ? '' : 'Same title', ...other,
});
const capture = (snap, label = 'R1', signal = new AbortController().signal) => captureVersion(snap, label, signal);

function install(t, getAsync) {
	const old = globalThis.Zotero;
	t.after(() => { if (old) globalThis.Zotero = old; else delete globalThis.Zotero; });
	globalThis.Zotero = { Items: { getAsync } };
}

test('a capture joins out-of-order batches by numeric ID, preserving only stable keys and bounded metadata', async t => {
	const batches = [];
	install(t, async ids => {
		batches.push(ids.length);
		if (ids.length === 1) return item(ids[0]);
		return ids.toReversed().map(id => item(id, {
			getField: key => key === 'title' ? 'A\u0000B ' + 'x'.repeat(800) : ' https://dx.doi.org/10.1234/AbC ',
		}));
	});
	const snap = snapshot(...Array.from({ length: 201 }, (_, i) => i + 1));
	snap.byItemID.get(2).occurrences = 4;
	const record = await capture(snap, '  revision 1  ');
	assert.deepEqual(batches, [100, 100, 1]);
	assert.deepEqual(record.entries[1], { ...entry('K2', 4, '10.1234/abc'), title: 'A B ' + 'x'.repeat(496) });
	assert.deepEqual(record.entries.at(-1), entry('K201'));
	assert.deepEqual([record.session, record.document, record.label], [session, document, 'revision 1']);
	assert.ok(record.savedAt > 0);
});

test('the active document gates capturing, including delayed updates on the session summary only', async t => {
	install(t, () => assert.fail('No library reads while unavailable'));
	const sessionSummary = { sessionID: session, documentName: document, totalCitedCount: 1, delayCitationUpdates: true };
	assert.equal(versionBlock(null), 'inactive');
	for (const [partial, reason] of [
		[{ activeSessionID: null }, 'inactive'], [{ isSyncing: true }, 'busy'],
		[{ delayCitationUpdates: true }, 'delayed'], [{ sessions: [sessionSummary] }, 'delayed'],
		[{ orphans: [{ kind: 'missing' }] }, 'broken'],
		[{ sessions: [{ ...sessionSummary, delayCitationUpdates: false, orphans: [{ kind: 'trashed' }] }] }, 'broken'],
		[{ activeDocumentName: 'Word 文档（名称待识别） · 1' }, 'invalid'],
		[{ activeDocumentName: 'Word document (name pending)' }, 'invalid'],
		[{ activeDocumentName: '' }, 'invalid'], [{ totalCitedCount: 0 }, 'invalid'],
		[{ citedItemIDs: [] }, 'invalid'],
	]) {
		const snap = { ...snapshot(1), ...partial };
		assert.equal(versionBlock(snap), reason);
		await assert.rejects(capture(snap), { message: reason });
	}
	assert.equal(versionBlock({ ...snapshot(1), sessions: [{ ...sessionSummary, sessionID: 'other' }] }), null);
});

test('invalid frequencies, missing badges and fields from other sessions reject the whole snapshot', async t => {
	install(t, () => assert.fail('Invalid citation data should fail before reading items'));
	for (const occurrences of [0, -1, Number.NaN, Infinity, undefined, 1.5, '2', Number.MAX_SAFE_INTEGER + 1]) {
		const snap = snapshot(1);
		snap.byItemID.get(1).occurrences = occurrences;
		await assert.rejects(capture(snap), /invalid/);
	}
	for (const badge of [{ sessionID: 'other' }, { itemID: 7 }, { documentName: 'Other.docx' }]) {
		const snap = snapshot(1);
		Object.assign(snap.byItemID.get(1), badge);
		await assert.rejects(capture(snap), /invalid/);
	}
	await assert.rejects(capture({ ...snapshot(1, 2), citedItemIDs: [1, 1] }), /invalid/);
	await assert.rejects(capture({ ...snapshot(1, 2), citedItemIDs: [1, 3] }), /invalid/);
	await assert.rejects(capture(snapshot(1), '  '), /invalid/);
});

test('no missing, deleted or ambiguous item may silently lower the captured total', async t => {
	let batch;
	install(t, async () => batch);
	for (batch of [
		[item(1)], [item(1), null], [item(1), item(1)], [item(1), item(3)],
		...[{ deleted: true }, { isTrashed: () => true }, { key: '' }, { key: 'K1' }, { key: 'A/B' }, { libraryID: 0 },
			{ isRegularItem: () => false }].map(fields => [item(1), item(2, fields)]),
	]) await assert.rejects(capture(snapshot(1, 2)), /invalid/);
	batch = [item(1), item(2, { libraryID: 2, key: 'K1' })];
	assert.equal((await capture(snapshot(1, 2))).entries.length, 2);
});

test('cancelling before and during a batch prevents a partial version or further fetches', async t => {
	const ctrl = new AbortController();
	let calls = 0;
	install(t, async ids => {
		calls++;
		ctrl.abort();
		return ids.map(id => item(id));
	});
	const snap = snapshot(...Array.from({ length: 130 }, (_, i) => i + 1));
	await assert.rejects(capture(snap, 'R1', ctrl.signal), { name: 'AbortError' });
	await assert.rejects(capture(snap, 'R2', ctrl.signal), { name: 'AbortError' });
	assert.equal(calls, 1);
});

test('an in-flight change in the source session or its counts invalidates the capture', async t => {
	let mutate;
	install(t, async () => { mutate(); return [item(1)]; });
	for (const edit of [s => s.activeSessionID = 'other', s => s.byItemID.get(1).occurrences++, s => s.isSyncing = true]) {
		const snap = snapshot(1);
		mutate = () => edit(snap);
		await assert.rejects(capture(snap), /invalid/);
	}
});

test('a verified empty document can be compared in either direction', async () => {
	const empty = await capture(snapshot());
	const full = version(entry('A'));
	assert.deepEqual(empty.entries, []);
	assert.deepEqual(compareVersions(empty, full).rows, [{ kind: 'added', after: entry('A') }]);
	assert.deepEqual(compareVersions(full, empty).rows, [{ kind: 'removed', before: entry('A') }]);
});

test('same filename with a different session or a different filename with the same session blocks all results', () => {
	const base = version(entry('A'));
	for (const key of ['session', 'document']) {
		assert.deepEqual(compareVersions(base, { ...version(), [key]: 'other' }), { blocked: key, rows: [] });
	}
});

test('style, citation order, short text and local numeric IDs are irrelevant to a stable library record', async t => {
	install(t, async ids => ids.map(id => item(id, { key: id % 2 ? 'A' : 'B' })));
	const old = await capture(snapshot(1, 2));
	const snap = snapshot(102, 101);
	snap.byItemID.get(101).shortText = '[2]';
	const next = await capture(snap);
	assert.deepEqual(compareVersions(old, next), { blocked: null, rows: [] });
});

test('constant paper and occurrence totals can hide one swap and two opposite frequency changes', () => {
	const base = version(entry('A'), entry('B', 3), entry('C', 1), entry('D'));
	const current = version(entry('E'), entry('B', 1), entry('C', 3), entry('D'));
	assert.deepEqual(compareVersions(base, current), { blocked: null, rows: [
		{ kind: 'added', after: entry('E') },
		{ kind: 'frequency', before: entry('B', 3), after: entry('B', 1) },
		{ kind: 'frequency', before: entry('C', 1), after: entry('C', 3) },
		{ kind: 'removed', before: entry('A') },
	] });
});

test('a stable key from a different library does not match without evidence', () => {
	const changes = compareVersions(version(entry('A')), version(entry('A', 1, '', 2)));
	assert.deepEqual(changes.rows.map(x => x.kind), ['added', 'removed']);
});

test('a DOI shared across keys suggests a relink, not proven insertion or deletion', () => {
	const before = entry('A', 1, 'doi: 10.1002/a');
	const after = entry('A', 3, 'https://doi.org/10.1002/A', 2);
	assert.deepEqual(compareVersions(version(before), version(after)).rows,
		[{ kind: 'review', reason: 'doi', before, after }]);
	const wrong = { ...before, doi: '10.1002/different' };
	assert.deepEqual(compareVersions(version(before), version(wrong)).rows,
		[{ kind: 'review', reason: 'identity', before, after: wrong }]);
	assert.deepEqual(compareVersions(version(before), version({ ...before, doi: '10.1002/A' })).rows, []);
});

test('multiple changed records sharing one DOI require separate checks, never arbitrary pairing', () => {
	const doi = '10.1234/xyz';
	const a = entry('A', 1, doi), b = entry('B', 1, doi), c = entry('C', 1, doi);
	const { rows } = compareVersions(version(a, b), version(c));
	assert.equal(rows.length, 3);
	assert.ok(rows.every(row => row.kind === 'review' && row.reason === 'doi' && !(row.before && row.after)));
	assert.deepEqual(compareVersions(version(a, b), version(b, a)).rows, []);
	const changed = compareVersions(version(a, b), version(a, { ...b, count: 2 }));
	assert.equal(changed.rows[0].kind, 'review');
});
