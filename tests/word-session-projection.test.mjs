import test from 'node:test';
import assert from 'node:assert/strict';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { buildWordCitationSnapshot } from '../src/domains/word-cite/word-cite-bus.ts';

const cite = (itemID, ordinal = itemID, occurrences = 1, shortText = '') => ({ itemID, ordinal, occurrences, shortText });
const doc = (sessionID, ...citations) => ({ sessionID, documentPath: sessionID + '.docx', citations });
function setup() {
	const events = [];
	const tracker = new WordSessionTracker({
		emit(type, snap) {
			assert.equal(type, 'citation:snapshot-updated');
			events.push(snap);
		},
	}, { probeForegroundWordTitle: () => '' });
	return { events, tracker };
}

test('switching or querying a document reuses only unchanged per-session maps', () => {
	const { events, tracker } = setup();
	const a = doc('A', cite(1), cite(2)), b = doc('B', cite(3));
	assert.equal(tracker.syncSessions([a, b]), true);
	const first = events[0];
	const other = first.sessions[1];
	assert.equal(tracker.setActiveSession('B'), true);
	assert.equal(events[1].byItemID, other.byItemID);
	assert.equal(buildWordCitationSnapshot(tracker).byItemID, other.byItemID);
	assert.equal(tracker.syncSessions([a, b], 'B'), false);
	assert.equal(tracker.syncSessions([a, b], 'A'), true);
	assert.equal(events[2].byItemID, first.byItemID);
	assert.deepEqual(events[2].citedItemIDs, [1, 2]);
	b.citations[0].occurrences = 7;
	assert.equal(tracker.syncSessions([a, b]), true);
	assert.equal(events[3].byItemID, first.byItemID);
	assert.notEqual(events[3].sessions[1].byItemID, other.byItemID);
	assert.equal(other.byItemID.get(3).occurrences, 1);
	assert.equal(events[3].sessions[1].byItemID.get(3).occurrences, 7);
	assert.equal(events.length, 4);
});

test('10,000 citations detect a late item swap, ordinal, short text and occurrence change without sorting', () => {
	const { events, tracker } = setup();
	const a = doc('A');
	a.citations = Array.from({ length: 10_000 }, (_, i) => cite(i + 1));
	tracker.syncSessions([a]);
	assert.equal(tracker.getUnionCitedItemIDs().has(10_000), true);
	const first = tracker.getActiveSession();
	a.citations.reverse();
	assert.equal(tracker.syncSessions([a]), false);
	assert.equal(tracker.getActiveSession(), first);
	a.citations.reverse();
	const last = a.citations.at(-1);
	for (const change of [{ itemID: 11_000 }, { ordinal: 1 }, { shortText: 'Lee' }, { occurrences: 5 }]) {
		Object.assign(last, change);
		assert.equal(tracker.syncSessions([a]), true);
		assert.equal(tracker.syncSessions([a]), false);
	}
	assert.equal(events.length, 5);
	assert.equal(events[0].byItemID.has(10_000), true);
	assert.equal(events[0].byItemID.has(11_000), false);
	assert.equal(tracker.getUnionCitedItemIDs().has(10_000), false);
	assert.equal(tracker.getUnionCitedItemIDs().has(11_000), true);
	assert.equal(tracker.getCitationDisplayForItem(11_000), '[1] Lee');
	assert.equal(events.at(-1).byItemID.get(11_000).occurrences, 5);
});

test('duplicate and invalid raw IDs retain first-hit semantics without masking a dropped record', () => {
	const { tracker, events } = setup();
	tracker.syncSessions([doc('A', cite(1), cite(2))]);
	assert.equal(tracker.syncSessions([doc('A', cite(-1), cite(2), cite(1), cite(1, 8))]), false);
	assert.equal(tracker.syncSessions([doc('A', cite(1), cite(1, 99))]), true);
	assert.equal(tracker.getCitationDisplayForItem(1), '[1]');
	assert.deepEqual(events.at(-1).citedItemIDs, [1]);
	assert.equal(tracker.syncSessions([doc('A', cite(1, 99), cite(1))]), true);
	assert.equal(tracker.getCitationDisplayForItem(1), '[99]');
});

test('orphan data is detached and in-place edits or delayed updates cannot reuse a stale summary', () => {
	const { tracker, events } = setup();
	const a = doc('A', cite(1));
	const orphan = { key: 'o', kind: 'missing', ordinal: 2, title: 'Test', shortText: '',
		uris: ['old'], itemData: { author: [{ family: 'Lin' }] } };
	a.orphans = [orphan];
	tracker.syncSessions([a]);
	orphan.itemData.author[0].family = 'Wang';
	assert.equal(tracker.syncSessions([a]), true);
	orphan.uris[0] = 'new';
	assert.equal(tracker.syncSessions([a]), true);
	orphan.kind = 'trashed';
	assert.equal(tracker.syncSessions([a]), true);
	a.delayCitationUpdates = true;
	assert.equal(tracker.syncSessions([a]), true);
	assert.equal(tracker.syncSessions([structuredClone(a)]), false);
	assert.equal(buildWordCitationSnapshot(tracker).delayCitationUpdates, true);
	assert.equal(events[0].orphans[0].itemData.author[0].family, 'Lin');
	assert.equal(events[1].orphans[0].uris[0], 'old');
	assert.equal(events[2].orphans[0].kind, 'missing');
	assert.equal(events[3].delayCitationUpdates, false);
	assert.equal(events[4].sessions[0].delayCitationUpdates, true);
});

test('document order, disambiguated names and closing sessions are reflected in all-documents column text', () => {
	const { tracker } = setup();
	const a = doc('A', cite(7, 3, 1, 'Lee')), b = doc('B', cite(7, 9));
	a.documentPath = 'D:/First/Paper.docx';
	b.documentPath = 'D:/Second/Paper.docx';
	tracker.syncSessions([a, b]);
	assert.equal(tracker.getCitationDisplayForItem(7, '*'), 'Paper.docx (First) [3] Lee · Paper.docx (Second) [9]');
	assert.equal(tracker.syncSessions([b, a]), true);
	assert.equal(tracker.getCitationDisplayForItem(7, '*'), 'Paper.docx (Second) [9] · Paper.docx (First) [3] Lee');
	assert.equal(tracker.getCitationDisplayForItem(7), '[3] Lee');
	tracker.syncSessions([b]);
	assert.equal(tracker.getCitationDisplayForItem(7, '*'), 'Paper.docx [9]');
	assert.equal(tracker.buildSnapshot().byItemID.get(7).documentName, 'Paper.docx');
	tracker.clear();
	assert.equal(tracker.getCitationDisplayForItem(7, '*'), '');
	assert.equal(tracker.buildSnapshot().activeSessionID, null);
	assert.equal(tracker.syncSessions([]), true);
	assert.equal(tracker.syncSessions([]), false);
});

test('a malformed later manuscript cannot partially replace an earlier published snapshot', () => {
	const { tracker, events } = setup();
	tracker.syncSessions([doc('A', cite(1)), doc('B', cite(2))]);
	const invalid = doc('B');
	Object.defineProperty(invalid, 'citations', { get() { throw new Error('torn input'); } });
	assert.throws(() => tracker.syncSessions([doc('A', cite(77)), invalid]), /torn input/);
	assert.equal(events.length, 1);
	assert.equal(tracker.getCitationDisplayForItem(1), '[1]');
	assert.equal(tracker.getCitationDisplayForItem(2, 'B'), '[2]');
	assert.equal(tracker.getCitationDisplayForItem(77), '');
});
