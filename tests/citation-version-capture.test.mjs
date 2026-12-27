import test from 'node:test';
import assert from 'node:assert/strict';
import { rememberSource } from '../src/domains/word-cite/ipc/session-record.ts';
import { OverviewReadError } from '../src/domains/word-cite/ipc/overview-reader.ts';
import {
	prepareVersion, recordingIssue, sameCitationCounts, versionError,
} from '../src/domains/word-cite/word-panel/citation-version-capture.ts';

const zh = chinese => chinese;
const en = (_, english) => english;
function snapshot(pairs = [[1, 3], [2, 1]], sessionID = 'S', documentName = 'Draft.docx') {
	return {
		activeSessionID: sessionID, activeDocumentName: documentName, totalCitedCount: pairs.length,
		citedItemIDs: pairs.map(([id]) => id),
		byItemID: new Map(pairs.map(([itemID, occurrences], i) => [itemID, {
			sessionID, documentName, itemID, occurrences, ordinal: i + 1, shortText: '[' + (i + 1) + ']',
		}])),
	};
}

function library(t, load = ids => ids.map(id => ({
	id, libraryID: 1, key: 'ITEM' + id,
	getField: key => key === 'title' ? 'Title ' + id : '',
}))) {
	const old = globalThis.Zotero;
	t.after(() => { if (old) globalThis.Zotero = old; else delete globalThis.Zotero; });
	const getAsync = t.mock.fn(load);
	globalThis.Zotero = { Items: { getAsync } };
	return getAsync;
}

test('a local capture never invokes the Word reader, even for delayed or broken records', async t => {
	const get = library(t);
	const read = t.mock.fn(() => assert.fail('An unchecked option cannot contact Word'));
	const capture = snap => prepareVersion(snap, 'R1', false, new AbortController(), read);
	const saved = await capture(snapshot());
	assert.equal(saved.label, 'R1');
	assert.deepEqual(saved.entries.map(e => [e.key, e.count]), [['ITEM1', 3], ['ITEM2', 1]]);
	await assert.rejects(capture({ ...snapshot(), delayCitationUpdates: true }));
	await assert.rejects(capture({ ...snapshot(), orphans: [{ kind: 'missing' }] }));
	assert.equal(get.mock.callCount(), 1);
	assert.equal(read.mock.callCount(), 0);
});

test('both languages distinguish pending, missing, delayed, incomplete and ready manuscripts', () => {
	for (const [snap, pending, cn, english] of [
		[null, false, /同步稿件/, /sync a manuscript/i],
		[snapshot(), true, /正在同步/, /syncing/i],
		[{ ...snapshot(), isSyncing: true }, false, /正在同步/, /syncing/i],
		[{ ...snapshot(), delayCitationUpdates: true }, false, /延迟/, /delayed/i],
		[{ ...snapshot(), orphans: [{ kind: 'trashed' }] }, false, /断链/, /broken/i],
		[{ ...snapshot(), totalCitedCount: 5 }, false, /不完整/, /incomplete/i],
	]) {
		assert.match(recordingIssue(snap, pending, zh), cn);
		assert.match(recordingIssue(snap, pending, en), english);
	}
	assert.equal(recordingIssue(snapshot(), false, zh), '');
	assert.equal(recordingIssue(snapshot([]), false, en), '');
});

test('a verified capture ignores reordering and style changes, reads once and clears its timeout', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const get = library(t);
	const snap = snapshot();
	const fresh = snapshot([[2, 1], [1, 3]]);
	fresh.byItemID.get(2).shortText = '(Lee, 2026)';
	assert.equal(sameCitationCounts(snap, fresh), true);
	assert.equal(sameCitationCounts(snapshot([]), snapshot([])), true);
	const ctrl = new AbortController();
	const read = t.mock.fn(async (input, signal) => {
		assert.equal(input, snap);
		assert.equal(signal, ctrl.signal);
		assert.equal(get.mock.callCount(), 0);
		return fresh;
	});
	const saved = await prepareVersion(snap, 'R2', true, ctrl, read);
	assert.equal(read.mock.callCount(), 1);
	assert.equal(get.mock.callCount(), 1);
	assert.deepEqual(saved.entries.map(e => e.key), ['ITEM1', 'ITEM2']);
	t.mock.timers.tick(60_000);
	assert.equal(ctrl.signal.aborted, false);
});

test('a different session, renamed manuscript, swapped record or redistributed counts invalidates verification', async t => {
	const get = library(t);
	const snap = snapshot();
	for (const fresh of [
		snapshot(undefined, 'other'), snapshot(undefined, 'S', 'Another.docx'),
		snapshot([[1, 3], [3, 1]]), snapshot([[1, 1], [2, 3]]), snapshot([[1, 3]]), snapshot([]),
		{ ...snapshot(), isSyncing: true }, { ...snapshot(), delayCitationUpdates: true },
		{ ...snapshot(), orphans: [{ kind: 'missing' }] },
	]) {
		assert.equal(sameCitationCounts(snap, fresh), false);
		assert.equal(sameCitationCounts(fresh, snap), false);
		await assert.rejects(prepareVersion(snap, 'R2', true, new AbortController(), async () => fresh),
			e => e instanceof OverviewReadError && e.reason === 'changed');
	}
	assert.equal(get.mock.callCount(), 0);
});

test('inconsistent badge identities, repeated IDs and invalid counts fail comparison on either side', async t => {
	const get = library(t);
	const valid = snapshot();
	for (const mutate of [
		s => s.citedItemIDs = [1, 1], s => s.citedItemIDs = [1, 3], s => s.byItemID.get(1).itemID = 7,
		s => s.byItemID.get(2).sessionID = 'other', s => s.byItemID.get(2).documentName = 'Elsewhere.docx',
	]) {
		const malformed = snapshot();
		mutate(malformed);
		assert.equal(sameCitationCounts(valid, malformed), false);
		assert.equal(sameCitationCounts(malformed, valid), false);
		await assert.rejects(prepareVersion(valid, 'R2', true, new AbortController(), async () => malformed),
			e => e instanceof OverviewReadError && e.reason === 'changed');
	}
	for (const n of [0, -1, 0.5, undefined, '1']) {
		assert.equal(sameCitationCounts(snapshot([[1, n]]), snapshot([[1, n]])), false);
	}
	assert.equal(get.mock.callCount(), 0);
});

test('a stalled read times out and aborts the reader, with no capture after a late resolution', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const get = library(t);
	const ctrl = new AbortController();
	const deferred = Promise.withResolvers();
	const result = prepareVersion(snapshot(), 'R2', true, ctrl, () => deferred.promise);
	const failed = assert.rejects(result, e => {
		assert.ok(e instanceof OverviewReadError);
		assert.equal(e.reason, 'timeout');
		assert.match(versionError(e, zh), /超时/);
		assert.match(versionError(e, en), /timed out/i);
		return true;
	});
	t.mock.timers.tick(29_999);
	assert.equal(ctrl.signal.aborted, false);
	t.mock.timers.tick(1);
	await failed;
	assert.equal(ctrl.signal.aborted, true);
	deferred.resolve(snapshot());
	await Promise.resolve();
	assert.equal(get.mock.callCount(), 0);
});

test('cancellation before a read prevents access, and cancellation during a read discards the response', async t => {
	const get = library(t);
	const ctrl = new AbortController();
	ctrl.abort();
	const read = t.mock.fn(async () => snapshot());
	await assert.rejects(prepareVersion(snapshot(), 'R2', true, ctrl, read), { name: 'AbortError' });
	assert.equal(read.mock.callCount(), 0);
	const active = new AbortController();
	const deferred = Promise.withResolvers();
	const capture = prepareVersion(snapshot(), 'R2', true, active, () => deferred.promise);
	active.abort();
	deferred.resolve(snapshot());
	await assert.rejects(capture, { name: 'AbortError' });
	assert.equal(get.mock.callCount(), 0);
});

test('read failures never fall back to stale records, and library failure never produces a partial snapshot', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const dbError = new Error('Item loading failed');
	const get = library(t, () => { throw dbError; });
	const ctrl = new AbortController();
	for (const reason of ['different', 'busy', 'unavailable', 'invalid']) {
		const error = new OverviewReadError(reason);
		await assert.rejects(prepareVersion(snapshot(), 'R2', true, ctrl, async () => { throw error; }), e => e === error);
		assert.ok(versionError(error, zh) && versionError(error, en));
	}
	assert.equal(get.mock.callCount(), 0);
	await assert.rejects(prepareVersion(snapshot(), 'R2', true, ctrl, async () => snapshot()), e => e === dbError);
	assert.equal(get.mock.callCount(), 1);
	assert.match(versionError(dbError, zh), /未确认/);
	t.mock.timers.tick(60_000);
	assert.equal(ctrl.signal.aborted, false);
});

test('verified captures bind to the original counts even when the shared snapshot changes in place', async t => {
	const get = library(t);
	const baseline = snapshot();
	await assert.rejects(prepareVersion(baseline, 'R2', true, new AbortController(), async () => {
		baseline.byItemID.get(1).occurrences = 9;
		return snapshot([[1, 9], [2, 1]]);
	}), e => e instanceof OverviewReadError && e.reason === 'changed');
	assert.equal(get.mock.callCount(), 0);
});

test('mutations during final metadata extraction cannot become an apparently complete snapshot', async t => {
	const baseline = snapshot();
	library(t, ids => ids.map(id => ({
		id, libraryID: 1, key: 'K' + id,
		getField() { baseline.byItemID.get(1).occurrences = 7; return ''; },
	})));
	await assert.rejects(prepareVersion(baseline, 'R2', false, new AbortController()),
		e => e instanceof OverviewReadError && e.reason === 'changed');
});

test('aborting an unresponsive host read releases callers without waiting for the full timeout', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const get = library(t);
	for (const verify of [true, false]) {
		const ctrl = new AbortController();
		const pending = Promise.withResolvers();
		if (!verify) globalThis.Zotero.Items.getAsync = () => pending.promise;
		const attempt = prepareVersion(snapshot(), 'R2', verify, ctrl, () => pending.promise);
		ctrl.abort();
		const deadline = new Promise(resolve => setTimeout(() => resolve('late'), 5));
		const result = Promise.race([attempt.catch(e => e.name), deadline]);
		await new Promise(resolve => setImmediate(resolve));
		t.mock.timers.tick(5);
		assert.equal(await result, 'AbortError');
		pending.resolve(verify ? snapshot() : []);
	}
	assert.equal(get.mock.callCount(), 0);
});

test('a stalled Zotero lookup times out independently of Word and an eventual failure is observed', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const pending = Promise.withResolvers();
	const get = library(t, () => pending.promise);
	const ctrl = new AbortController();
	const attempt = prepareVersion(snapshot(), 'R1', false, ctrl);
	const failure = assert.rejects(attempt, e => {
		assert.match(versionError(e, zh), /Zotero.*超时/);
		assert.match(versionError(e, en), /Zotero.*timed out/);
		return true;
	});
	t.mock.timers.tick(30_000);
	await failure;
	assert.equal(ctrl.signal.aborted, true);
	pending.reject(new Error('late item read'));
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(get.mock.callCount(), 1);
});

test('a known source prevents matching same-named copies, but paths never enter saved snapshots', async t => {
	const get = library(t);
	const baseline = snapshot();
	const copy = snapshot();
	const same = snapshot();
	rememberSource(baseline.byItemID, 'C:\\Drafts\\Draft.docx');
	rememberSource(copy.byItemID, 'C:\\Copies\\Draft.docx');
	rememberSource(same.byItemID, 'c:/drafts/Draft.docx');
	assert.equal(sameCitationCounts(baseline, copy), false);
	assert.equal(sameCitationCounts(baseline, same), true);
	assert.equal(sameCitationCounts(baseline, snapshot()), true);
	await assert.rejects(prepareVersion(baseline, 'R2', true, new AbortController(), async () => copy),
		e => e instanceof OverviewReadError && e.reason === 'changed');
	assert.equal(get.mock.callCount(), 0);
	const saved = await prepareVersion(baseline, 'R2', true, new AbortController(), async () => same);
	assert.doesNotMatch(JSON.stringify(saved), /drafts|copies|source/i);
});
