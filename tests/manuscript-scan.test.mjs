import test from 'node:test';
import assert from 'node:assert/strict';
import { ManuscriptScan } from '../src/domains/word-cite/word-panel/manuscript-review.ts';
import {
	buildMetadataRemindersModel, clearReminderFieldsCache, DEFAULT_REMINDER_RULE_CONFIG, ReminderUiState,
} from '../src/domains/word-cite/word-panel/word-cite-reminders-model.ts';

function manuscript(activeSessionID = 'A', count = 1200, start = 1) {
	const badges = Array.from({ length: count }, (_, i) => [start + i, { itemID: start + i, ordinal: i + 1 }]);
	return { activeSessionID, byItemID: new Map(badges.reverse()) };
}

function paper(id, fields = {}) {
	const data = { title: 'Article ' + id, publicationTitle: 'Journal', date: '2026',
		volume: '1', pages: '42', DOI: '10.1234/' + id, ...fields };
	return { id, libraryID: 1, key: 'P' + id, itemType: 'journalArticle', version: 1,
		getField: key => data[key] || '', getCreators: () => [{ lastName: 'Lin' }] };
}

// Deliver one queued timer at a time so cancellation, mid-scan state and late
// callbacks can be tested without racing a wall clock or waiting on the host.
function setup(t, load = id => paper(id)) {
	const old = globalThis.Zotero;
	clearReminderFieldsCache();
	const queue = new Map(), ids = [];
	let clock = 0, token = 0;
	t.mock.method(Date, 'now', () => clock);
	t.mock.method(globalThis, 'setTimeout', callback => { queue.set(++token, callback); return token; });
	t.mock.method(globalThis, 'clearTimeout', id => queue.delete(id));
	globalThis.Zotero = { Items: { get(id) { ids.push(id); return load(id); } } };
	const state = new ReminderUiState(), snap = manuscript(), notify = t.mock.fn();
	t.after(() => {
		state.reset();
		clearReminderFieldsCache();
		if (old) globalThis.Zotero = old; else delete globalThis.Zotero;
	});
	function step() {
		assert.ok(queue.size, 'expected one pending scan step');
		const [id, fn] = queue.entries().next().value;
		queue.delete(id);
		fn();
	}
	function finish() {
		let n = 0;
		while (queue.size) {
			assert.ok(++n < 200, 'scan did not settle');
			step();
		}
	}
	const view = (opts = {}, callback = notify) => buildMetadataRemindersModel({
		snap, zh: true, selectedItems: [], expanded: true, filter: 'active', ignoreRevision: 0,
		isIgnored: () => false, defer: { scan: state.scan, notify: callback }, ...opts,
		rules: { ...DEFAULT_REMINDER_RULE_CONFIG, ...opts.rules },
	});
	return { notify, snap, state, view, ids, queue, step, finish, advance: ms => { clock += ms; } };
}

function assertPending(view, checked) {
	assert.equal(view.working, true);
	assert.equal(view.checkedCount, checked);
	assert.equal(view.headerBadgeTone, 'neutral');
	assert.equal(view.headerBadge, '…');
	assert.match(view.headerTitle, new RegExp(checked + ' / 1200'));
	assert.doesNotMatch(view.emptyText, /通过|完整|passed|complete/i);
	assert.deepEqual(view.rows, []);
}

test('1,200 references start without any item reads and only a complete scan reports success', t => {
	const h = setup(t);
	assertPending(h.view(), 0);
	assert.equal(h.ids.length, 0);
	assert.equal(h.queue.size, 1);
	h.step();
	assert.ok(h.ids.length > 0 && h.ids.length <= 120);
	assertPending(h.view(), h.ids.length);
	assert.equal(h.queue.size, 1);
	h.advance(200);
	h.step();
	assert.equal(h.notify.mock.callCount(), 1);
	assertPending(h.view(), h.ids.length);
	h.finish();
	assert.equal(h.notify.mock.callCount(), 2);
	assert.equal(h.ids.length, 1200);
	assert.deepEqual(h.ids.slice(0, 3), [1, 2, 3]);
	assert.equal(h.ids.at(-1), 1200);
	const done = h.view();
	assert.ok(!done.working);
	assert.equal(done.checkedCount, 1200);
	assert.equal(done.headerBadgeTone, 'ok');
	for (let i = 0; i < 10; i++) {
		const cached = h.view({ snap: { ...h.snap }, selectedItems: [paper(i + 1), paper(2000 + i)] });
		assert.equal(cached.checkedCount, 1201);
		assert.equal(cached.rows, done.rows);
	}
	assert.equal(h.ids.length, 1200);
	assert.equal(h.queue.size, 0);
});

test('the frame budget yields after a slow batch even below the maximum item count', t => {
	const h = setup(t);
	const scan = new ManuscriptScan(), host = { get: id => paper(id) };
	const task = scan.get(h.snap, host, 'one', {}, batch => {
		assert.ok(batch.length <= 24);
		h.advance(6);
		return [];
	}, h.notify);
	h.step();
	assert.equal(task.checked, 24);
	assert.equal(task.done, false);
	scan.cancel();
	assert.equal(h.queue.size, 0);
	assert.equal(h.notify.mock.callCount(), 0);
});

test('replacing the manuscript or its ID map discards previously queued work and callbacks', t => {
	const h = setup(t);
	const newNotice = t.mock.fn(), finalNotice = t.mock.fn();
	h.view();
	h.step();
	const late = h.queue.values().next().value;
	const other = { ...h.snap, activeSessionID: 'B' };
	assertPending(h.view({ snap: other }, newNotice), 0);
	const count = h.ids.length;
	late();
	assert.equal(h.ids.length, count);
	h.step();
	const fresh = manuscript('B', 1200, 5001);
	assertPending(h.view({ snap: fresh }, finalNotice), 0);
	h.finish();
	assert.equal(h.notify.mock.callCount(), 0);
	assert.equal(newNotice.mock.callCount(), 0);
	assert.equal(finalNotice.mock.callCount(), 1);
	assert.equal(h.view({ snap: fresh }).session, 'B');
	assert.deepEqual(h.ids.slice(-1200), Array.from({ length: 1200 }, (_, i) => i + 5001));
});

test('cancel, UI reset, disabled reminders, selection-only scope and closed documents silence old scans', t => {
	const h = setup(t);
	for (const stop of [
		() => h.state.scan.cancel(), () => h.state.reset(),
		() => assert.equal(h.view({ rules: { enabled: false } }).visible, false),
		() => assert.equal(h.view({ rules: { scope: 'selectionOnly' }, selectedItems: [paper(3000)] }).checkedCount, 1),
		() => assert.equal(h.view({ snap: null }).checkedCount, 0),
	]) {
		assertPending(h.view(), 0);
		h.step();
		const late = h.queue.values().next().value;
		stop();
		const reads = h.ids.length;
		late();
		h.finish();
		assert.equal(h.ids.length, reads);
		assert.equal(h.notify.mock.callCount(), 0);
	}
});

test('switching the inspection scope from both to Word only cannot publish the old selection', t => {
	const h = setup(t);
	const fresh = t.mock.fn(), selectedItems = [paper(5000, { date: '' })];
	h.view({ selectedItems });
	h.step();
	const opts = { rules: { scope: 'wordOnly' }, selectedItems };
	h.view(opts, fresh);
	h.finish();
	assert.equal(h.notify.mock.callCount(), 0);
	assert.equal(fresh.mock.callCount(), 1);
	assert.equal(h.view(opts).checkedCount, 1200);
	assert.equal(h.view(opts).activeCount, 0);
});

test('unloaded and throwing items stay unverified until cache invalidation triggers a complete recheck', t => {
	let pending = true;
	const h = setup(t, id => {
		if (pending && id === 13) return null;
		if (pending && id === 15) throw new Error('Item not loaded');
		return paper(id);
	});
	h.view();
	h.finish();
	const partial = h.view();
	assert.equal(partial.checkedCount, 1198);
	assert.equal(partial.headerBadgeTone, 'neutral');
	assert.match(partial.emptyText, /待核实/);
	pending = false;
	clearReminderFieldsCache([13, 15]);
	assertPending(h.view(), 0);
	h.finish();
	assert.equal(h.view().checkedCount, 1200);
	assert.equal(h.view().headerBadgeTone, 'ok');
	assert.equal(h.ids.length, 2400);
});

test('a failed inspection batch or incomplete Word synchronization never yields an all-clear', t => {
	const h = setup(t);
	let fail = true;
	const opts = { retire() { if (fail) { fail = false; throw new Error('Inspection failed'); } } };
	h.view(opts);
	h.finish();
	assert.equal(fail, false);
	assert.equal(h.ids.length, 1200);
	assert.equal(h.view(opts).headerBadgeTone, 'neutral');
	assert.match(h.view(opts).emptyText, /待核实/);
	clearReminderFieldsCache();
	h.view();
	h.finish();
	assert.equal(h.view().headerBadgeTone, 'ok');
	for (const flag of [{ isSyncing: true }, { delayCitationUpdates: true }, { orphans: [{ key: 'missing' }] }]) {
		const blocked = h.view({ snap: { ...h.snap, ...flag } });
		assert.equal(blocked.headerBadgeTone, 'neutral');
		assert.doesNotMatch(blocked.emptyText, /通过检查|核心著录字段均完整/);
	}
});

test('ignore revisions supersede running scans, preserve field order and refresh the ignored filter', t => {
	const h = setup(t, id => paper(id, [2, 1199].includes(id) ? { date: '' } : {}));
	h.view();
	h.step();
	const muted = { ignoreRevision: 1, isIgnored: item => item.id === 2 };
	const updated = t.mock.fn();
	assertPending(h.view(muted, updated), 0);
	h.finish();
	assert.equal(h.notify.mock.callCount(), 0);
	assert.equal(updated.mock.callCount(), 1);
	const done = h.view(muted);
	assert.deepEqual([done.activeCount, done.ignoredCount], [1, 1]);
	assert.deepEqual(done.rows.map(row => row.itemID), [1199]);
	assert.deepEqual(h.view({ ...muted, filter: 'ignored' }).rows.map(row => row.itemID), [2]);
	assert.equal(h.queue.size, 0);
	assertPending(h.view({ ignoreRevision: 2 }), 0);
	h.finish();
	const restored = h.view({ ignoreRevision: 2 });
	assert.deepEqual([restored.activeCount, restored.ignoredCount], [2, 0]);
	assert.deepEqual(restored.rows.map(row => row.itemID), [2, 1199]);
});

test('unrelated library changes neither restart a manuscript scan nor invalidate its completed result', t => {
	const h = setup(t);
	assertPending(h.view(), 0);
	h.step();
	const firstBatch = h.ids.length;
	clearReminderFieldsCache([9001, 9002], h.snap.byItemID);
	assertPending(h.view(), firstBatch);
	h.finish();
	assert.equal(h.ids.length, 1200);
	for (let i = 0; i < 100; i++) {
		clearReminderFieldsCache([5000 + i], h.snap.byItemID);
		assert.equal(h.view().headerBadgeTone, 'ok');
	}
	assert.equal(h.queue.size, 0);
	assert.equal(h.ids.length, 1200);
	clearReminderFieldsCache([9001, 17], h.snap.byItemID);
	assertPending(h.view(), 0);
	h.finish();
	assert.equal(h.ids.length, 2400);
});

test('an inactive short manuscript is rechecked on return, without rescanning the unaffected current one', t => {
	const h = setup(t);
	const a = manuscript('A', 10), b = manuscript('B', 15, 3000);
	h.view({ snap: a });
	h.view({ snap: b });
	assert.equal(h.ids.length, 25);
	clearReminderFieldsCache([3], b.byItemID);
	h.view({ snap: b });
	assert.equal(h.ids.length, 25);
	h.view({ snap: a });
	assert.equal(h.ids.length, 35);
	clearReminderFieldsCache(undefined, a.byItemID);
	h.view({ snap: a });
	assert.equal(h.ids.length, 45);
});

test('an attachment’s resolved parent invalidates an in-progress review even outside the citation map', t => {
	const h = setup(t, id => id === 3 ? { id, itemType: 'attachment', parentItem: paper(8000) } : paper(id));
	assertPending(h.view(), 0);
	h.step();
	clearReminderFieldsCache([8000], h.snap.byItemID);
	assertPending(h.view(), 0);
	h.finish();
	assert.equal(h.view().headerBadgeTone, 'ok');
});
