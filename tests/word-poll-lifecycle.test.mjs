import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { WordIntegrationPoller } from '../src/domains/word-cite/ipc/word-poller.ts';

const doc = (sessionID, ...ids) => ({
	sessionID, agent: 'WinWord', documentPath: sessionID + '.docx',
	citationsByIndex: ids.map(id => ({ citationItems: [{ id }] })),
	citationsByItemID: Object.fromEntries(ids.map(id => [id, []])),
});

function setup(t) {
	const previous = globalThis.Zotero;
	const integration = { sessions: {} };
	const reads = [], paints = [], errors = [];
	const kernel = { prefs: { get: key => key === 'wordCite.column.enable' ? true : 5000 },
		logger: { error: (...args) => errors.push(args) } };
	globalThis.Zotero = { Integration: integration, Items: { get(id) { reads.push(id); return { id }; } } };
	const tracker = new WordSessionTracker({ emit(_, snap) { paints.push(snap); } }, { probeForegroundWordTitle: () => '' });
	const poller = new WordIntegrationPoller(kernel, tracker);
	const ids = () => tracker.getAllSessions().flatMap(s => [...s.itemCitations.keys()]);
	t.after(() => { poller.stop(); globalThis.Zotero = previous; });
	return { integration, poller, tracker, reads, paints, errors, ids };
}

function blocked(name) {
	let start, resolve, count = 0;
	const started = new Promise(r => { start = r; });
	const wait = new Promise(r => { resolve = r; });
	const session = { sessionID: name, updateFromDocument() { count++; start(); return wait; } };
	return { session, started, calls: () => count, finish(id) { Object.assign(session, doc(name, id)); resolve(); } };
}

test('a replaced registry, a closed document and a changed order are re-read without publishing a mixed snapshot', async t => {
	const { integration, poller, ids, paints } = setup(t);
	const slow = blocked('slow');
	integration.sessions = new Map([['a', doc('a', 1)], ['slow', slow.session]]);
	const pending = poller.pollOnce();
	await slow.started;
	integration.sessions = { b: doc('b', 4), a: doc('a', 3) };
	slow.finish(2);
	assert.equal(await pending, true);
	assert.deepEqual(ids(), [4, 3]);
	assert.equal(paints.length, 1);
	assert.deepEqual(paints[0].sessions.map(s => s.sessionID), ['b', 'a']);
});

test('edits made in place while another document is repairing are reflected atomically', async t => {
	const { integration, poller, ids } = setup(t);
	const slow = blocked('slow');
	integration.sessions = { a: doc('a', 1), slow: slow.session };
	const pending = poller.pollOnce();
	await slow.started;
	Object.assign(integration.sessions.a, doc('a', 3));
	slow.finish(2);
	await pending;
	assert.deepEqual(ids(), [3, 2]);
});

test('a disappearing registry invalidates a live poll and preserves the last complete records', async t => {
	const { integration, poller, ids } = setup(t);
	integration.sessions = { a: doc('a', 1) };
	await poller.pollOnce();
	const slow = blocked('slow');
	integration.sessions = { a: doc('a', 3), slow: slow.session };
	poller.start();
	const pending = poller.activePoll;
	await slow.started;
	delete integration.sessions;
	slow.finish(2);
	assert.equal(await pending, false);
	assert.deepEqual(ids(), [1]);
});

test('empty confirmation cannot be supplied by missing, malformed, delayed or torn snapshots', async t => {
	const { integration, poller, ids, tracker } = setup(t);
	const reg = integration.sessions;
	reg.a = doc('a', 1, 2);
	await poller.pollOnce();
	const initial = tracker.getSession('a');
	for (const invalid of [
		null, { sessionID: 'a' }, { citationsByIndex: 'no' }, { citationsByIndex: { 0: {} } },
		{ ...doc('a'), data: { prefs: { delayCitationUpdates: true } } },
		{ ...doc('a'), citationsByItemID: { 12: [] } }, doc('a', 8, true),
		{ sessionID: 'a', citationsByIndex: {} },
		{ ...doc('a'), citationsByItemID: new Map([[12, []]]) },
		{ ...doc('a'), citationsByItemID: { 12: [{}] } },
		{ ...doc('a'), citationsByItemID: { 12: [{}] }, async updateFromDocument() {} },
		{ ...doc('a', 4), citationsByItemID: { 12: [{ citationItems: [{ id: 12 }] }] } },
		{ ...doc('a'), data: { prefs: { delayCitationUpdates: true } }, citationsByItemID: { 12: [{}] } },
		{ ...doc('a'), citationsByIndex: [{ citationItems: [{ id: 5 }] }, {}] },
	]) {
		reg.a = doc('a');
		await poller.pollOnce();
		reg.a = invalid;
		await poller.pollOnce();
		await poller.pollOnce();
		assert.equal(tracker.getSession('a'), initial);
	}
	reg.a = doc('a');
	await poller.pollOnce();
	assert.deepEqual(ids(), [1, 2]);
	await poller.pollOnce();
	assert.deepEqual(ids(), []);
});

test('reverse-only deferred inserts are visible without forcing a Word repair; populated forward-only sessions still work', async t => {
	const { integration, poller, tracker } = setup(t);
	let repairs = 0;
	integration.sessions.a = { ...doc('a'), data: { prefs: { delayCitationUpdates: true } },
		citationsByItemID: { 12: [{ citationItems: [{ id: 12 }], properties: { plainCitation: 'Twelve' } }] },
		async updateFromDocument() { repairs++; } };
	integration.sessions.b = { sessionID: 'b', citationsByIndex: [{ citationItems: [{ id: 9 }] }] };
	await poller.pollOnce();
	assert.equal(repairs, 0);
	assert.equal(tracker.getSession('a').delayCitationUpdates, true);
	assert.equal(tracker.getSession('a').itemCitations.get(12).shortText, 'Twelve');
	assert.deepEqual([...tracker.getSession('b').itemCitations.keys()], [9]);
});

test('80 simultaneous refreshes share one read, late requests get exactly one trailing scan', async t => {
	const { integration, poller, reads, ids } = setup(t);
	const reg = integration.sessions;
	reg.a = doc('a', 1);
	const burst = () => Promise.all(Array.from({ length: 80 }, () => poller.notifyCommittedSession()));
	assert.ok((await burst()).every(Boolean));
	assert.deepEqual(reads, [1]);
	const slow = blocked('slow');
	reg.slow = slow.session;
	const pending = poller.notifyCommittedSession();
	await slow.started;
	const trailing = burst();
	slow.finish(2);
	await pending;
	await trailing;
	assert.equal(slow.calls(), 1);
	assert.deepEqual(reads, [1, 1, 2, 1, 2]);
	assert.deepEqual(ids(), [1, 2]);
});

test('stop releases a stalled read immediately and a late callback cannot restart the old poller', async t => {
	const { integration, poller, ids } = setup(t);
	const old = blocked('old');
	integration.sessions.old = old.session;
	poller.start();
	const pending = poller.activePoll;
	await old.started;
	const queued = poller.notifyCommittedSession();
	poller.stop();
	const deadline = AbortSignal.timeout(500);
	const cancelled = new Promise((_, reject) => deadline.addEventListener('abort', () => reject(Error('read retained after stop')), { once: true }));
	assert.deepEqual(await Promise.race([Promise.all([pending, queued]), cancelled]), [false, false]);
	assert.equal(await poller.notifyCommittedSession(doc('stale', 7)), false);
	integration.sessions = { fresh: doc('fresh', 5) };
	poller.start();
	await poller.activePoll;
	old.finish(1);
	await Promise.resolve();
	assert.deepEqual(ids(), [5]);
});

test('a direct confirmed insert interrupts an unrelated stall and keeps untouched records by reference', async t => {
	const { integration, poller, tracker, ids } = setup(t);
	integration.sessions = { a: doc('a', 1), b: doc('b', 2) };
	await poller.pollOnce();
	const same = tracker.getSession('b');
	const slow = blocked('slow');
	integration.sessions.slow = slow.session;
	poller.start();
	const pending = poller.activePoll;
	await slow.started;
	const commit = poller.notifyCommittedSession(doc('a', 9));
	assert.deepEqual(ids(), [9, 2]);
	assert.equal(await commit, true);
	assert.equal(await pending, false);
	assert.equal(tracker.getSession('b'), same);
	slow.finish(3);
});

test('a slow committed read cannot reopen a document closed during repair', async t => {
	const { integration, poller, tracker, ids } = setup(t);
	integration.sessions.a = doc('a', 1);
	poller.start();
	await poller.activePoll;
	const slow = blocked('a');
	integration.sessions.a = slow.session;
	const pending = poller.notifyCommittedSession(slow.session);
	await slow.started;
	integration.sessions = { b: doc('b', 9) };
	slow.finish(7);
	assert.equal(await pending, true);
	assert.deepEqual(ids(), [9]);
	assert.equal(tracker.getActiveSession().sessionID, 'b');
});

test('a queued read will not mark a replacement session with the same ID as the committed destination', async t => {
	const { integration, poller, tracker, ids } = setup(t);
	const old = blocked('a');
	const wait = blocked('wait');
	integration.sessions = { b: doc('b', 1), wait: wait.session, a: old.session };
	poller.start();
	await wait.started;
	const queued = poller.notifyCommittedSession(old.session);
	integration.sessions = { b: doc('b', 2), a: doc('a', 9) };
	wait.finish(4);
	old.finish(7);
	await queued;
	assert.deepEqual(ids(), [2, 9]);
	assert.equal(tracker.getActiveSession().sessionID, 'b');
});

test('foreign-compartment Map registries retain their entries', async t => {
	const { integration, poller, ids } = setup(t);
	integration.sessions = runInNewContext("new Map([['a', session]])", { session: doc('a', 1) });
	await poller.pollOnce();
	assert.deepEqual(ids(), [1]);
});

test('simultaneous stalled sessions share a four-second deadline while healthy citations still publish', async t => {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 5000 });
	const { integration, poller, ids } = setup(t);
	const a = blocked('a'), b = blocked('b');
	integration.sessions = { a: a.session, b: b.session, c: doc('c', 3) };
	const pending = poller.pollOnce();
	await a.started;
	t.mock.timers.tick(4000);
	assert.equal(await pending, true);
	assert.equal(b.calls(), 0);
	assert.deepEqual(ids(), [3]);
	a.finish(1);
});
