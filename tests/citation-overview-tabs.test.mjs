import test from 'node:test';
import assert from 'node:assert/strict';
import { CitationOverviewTabs } from '../src/domains/word-cite/word-panel/citation-overview-tabs.ts';

function host() {
	const tabs = new Map(), selected = [], renamed = [];
	let serial = 0;
	const api = {
		add(options) {
			const id = 'tab-' + ++serial;
			tabs.set(id, options);
			return { id, container: { style: {}, isConnected: true } };
		},
		select(id) { selected.push(id); },
		rename(id, title) { renamed.push([id, title]); },
		close(id) { tabs.get(id)?.onClose(); tabs.delete(id); },
	};
	const win = Object.assign(new EventTarget(), { Zotero_Tabs: api, AbortController });
	const doc = { defaultView: win, getElementById: () => ({ textContent: '' }) };
	return { doc, api, tabs, selected, renamed };
}

const paper = (name, id) => ({ sessionID: name, documentName: name + '.docx',
	byItemID: new Map([[id, { ordinal: 1, occurrences: 2 }]]) });
const snapshot = (active, ...others) => ({
	activeSessionID: active.sessionID, activeDocumentName: active.documentName,
	byItemID: active.byItemID, sessions: [active, ...others],
});

test('a page belongs to one window and Word session, and survives switching to another manuscript', () => {
	const a = host(), b = host(), first = paper('A', 1), second = paper('B', 2);
	const views = [];
	const pages = new CitationOverviewTabs((_, ctx) => {
		const entry = { initial: ctx.snapshot, updates: [], disposed: 0 };
		views.push(entry);
		return { refresh: next => entry.updates.push(next.snapshot), dispose: () => entry.disposed++ };
	});
	const open = (win, session) => pages.open(win.doc, snapshot(session), true, () => true);
	assert.ok(open(a, first));
	assert.ok(open(a, first));
	assert.deepEqual(a.selected, ['tab-1']);
	assert.equal(views.length, 1);
	assert.ok(open(a, second));
	assert.ok(open(b, first));
	pages.sync(snapshot(second, first));
	assert.deepEqual(views.map(x => x.updates.length), [0, 0, 0]);
	pages.sync(snapshot(second, first), [1]);
	assert.deepEqual(views.map(x => x.updates.length), [1, 0, 1]);
	assert.equal(views[0].updates[0].activeSessionID, 'A');
	pages.sync(snapshot(second, { ...first, documentName: 'Revision.docx' }));
	assert.deepEqual(a.renamed, [['tab-1', '引文概览 · Revision.docx']]);
	a.api.close('tab-1');
	assert.equal(views[0].disposed, 1);
	assert.ok(open(a, first));
	pages.sync(snapshot(first));
	assert.equal(a.tabs.size, 1);
	assert.equal(views[1].disposed, 1);
	b.doc.defaultView.dispatchEvent(new Event('unload'));
	pages.closeAll();
	pages.closeAll();
	assert.deepEqual(views.map(x => x.disposed), [1, 1, 1, 1]);
	assert.equal(a.tabs.size, 0);
});

test('failed mounts are cleaned up, and missing tab support or session creates no page', () => {
	const a = host();
	const pages = new CitationOverviewTabs(() => { throw Error('mount failed'); });
	const data = snapshot(paper('X', 1));
	assert.equal(pages.open(a.doc, data, false, () => true), false);
	assert.equal(a.tabs.size, 0);
	assert.equal(pages.open(a.doc, {}, false, () => true), false);
	assert.equal(pages.open({ defaultView: null }, data, false, () => true), false);
});
