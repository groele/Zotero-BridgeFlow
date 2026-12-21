import test from 'node:test';
import assert from 'node:assert/strict';
import { CitationTagGovernance } from '../src/domains/word-cite/governance/tag-governance.ts';
import { WordCitationCollectionManager } from '../src/domains/word-cite/governance/citation-collections.ts';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { WordIntegrationPoller } from '../src/domains/word-cite/ipc/word-poller.ts';
import { executeWordInsertItems, executeWordRefresh } from '../src/domains/word-cite/word-cite-bus.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { DragCiteController } from '../src/domains/word-cite/ipc/drag-cite-controller.ts';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function setup(t) {
	const previous = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = previous; });
	const store = new Map();
	const items = [1, 2, 3].map(id => {
		const tags = new Set();
		return { id, libraryID: 1, tags, hasTag: tag => tags.has(tag), addTag: tag => tags.add(tag),
			removeTag: tag => tags.delete(tag), async saveTx() {}, async save() {} };
	});
	const host = globalThis.Zotero = {
		Prefs: { get: k => store.get(k), set: (k, v) => store.set(k, v) },
		Items: { get: id => items[id - 1] }, Libraries: { userLibraryID: 1 },
	};
	const prefs = { tag: 'old', get: k => k.endsWith('.text') ? prefs.tag : true };
	const kernel = { prefs, logger: { error() {} } };
	const tracker = new WordSessionTracker({ emit() {} }, { probeForegroundWordTitle: () => '' });
	return { host, items, prefs, kernel, tracker, tags: new CitationTagGovernance(prefs) };
}

test('renaming to an existing hand-applied tag never transfers ownership', async t => {
	const { tags, items: [a, b], prefs } = setup(t);
	await tags.syncCitedItems(new Set([1, 2]));
	a.tags.add('new');
	b.tags.add('new');
	prefs.tag = 'new';
	await tags.syncCitedItems(new Set([1]));
	await new CitationTagGovernance(prefs).stripAllManagedTags();
	assert.deepEqual([...a.tags], ['new']);
	assert.deepEqual([...b.tags], ['new']);
});

test('a read-only item cannot cause mixed old and new tags or lose cleanup after restart', async t => {
	const { tags, items: [a, b], prefs } = setup(t);
	await tags.syncCitedItems(new Set([1, 2]));
	b.editable = false;
	prefs.tag = 'new';
	await tags.syncCitedItems(new Set([1, 2]));
	assert.deepEqual([...a.tags], ['new']);
	assert.deepEqual([...b.tags], ['old']);
	b.editable = true;
	await new CitationTagGovernance(prefs).stripAllManagedTags();
	assert.equal(a.tags.size + b.tags.size, 0);
});

test('a temporarily unavailable managed item remains eligible for cleanup', async t => {
	const { tags, items: [a], prefs } = setup(t);
	await tags.syncCitedItems(new Set([1]));
	a.deleted = true;
	await tags.syncCitedItems(new Set());
	a.deleted = false;
	await new CitationTagGovernance(prefs).stripAllManagedTags();
	assert.equal(a.tags.size, 0);
});

test('transaction rejection restores in-memory tags and permits a clean retry', async t => {
	const { tags, items: [a, b], host } = setup(t);
	host.DB = { async executeTransaction(work) { await work(); throw Error('commit failed'); } };
	await assert.rejects(tags.syncCitedItems(new Set([1, 2])), /commit failed/);
	assert.equal(a.tags.size + b.tags.size, 0);
	assert.equal(tags.managedCount, 0);
	host.DB.executeTransaction = work => work();
	assert.equal((await tags.syncCitedItems(new Set([1, 2]))).added, 2);
});

test('independent saves retain ownership of successes when a later item fails', async t => {
	const { tags, items: [a, b], prefs } = setup(t);
	b.saveTx = async () => { throw Error('save failed'); };
	await assert.rejects(tags.syncCitedItems(new Set([1, 2])), /save failed/);
	assert.equal(b.tags.size, 0);
	await new CitationTagGovernance(prefs).stripAllManagedTags();
	assert.equal(a.tags.size, 0);
});

test('similar but unrelated manuscript titles must not switch the active document', t => {
	const { tracker } = setup(t);
	tracker.syncSessions(['review.docx', 'draft.docx'].map(documentPath => ({ sessionID: documentPath, documentPath, citations: [] })));
	assert.equal(tracker.syncForegroundActiveSession('draft-revised.docx - Word'), false);
	assert.equal(tracker.syncForegroundActiveSession('draft.docx - Word'), true);
});

test('closed proxy properties cannot prevent polling the remaining documents', async t => {
	const { host, tracker, kernel } = setup(t);
	const poller = new WordIntegrationPoller(kernel, tracker);
	const live = id => ({ citationsByIndex: [{ citationItems: [{ id }] }] });
	host.Integration = { sessions: { a: live(1), b: live(2) } };
	await poller.pollOnce();
	host.Integration.sessions = { a: { get agent() { throw Error('closed'); } }, b: live(3) };
	await poller.pollOnce();
	assert.equal(tracker.getCitationDisplayForItem(1, 'a'), '[1]');
	assert.equal(tracker.getCitationDisplayForItem(3, 'b'), '[1]');
});

test('a failed temporary collection creation does not starve other manuscripts', async t => {
	const { host, kernel } = setup(t);
	host.Collection = class { async saveTx() { if (this.name === 'bad') throw Error('save'); this.id = 8; } };
	const manager = new WordCitationCollectionManager(kernel);
	manager.sync(['bad', 'good'].map(id => ({ sessionID: id, displayName: id, itemCitations: new Map() })));
	await manager.syncQueue;
	assert.equal(manager.getSessionCollection('good')?.id, 8);
});

test('refresh without explicit ID cannot drift from the displayed manuscript to another Word window', async t => {
	const { host, tracker } = setup(t);
	tracker.syncSessions([{ sessionID: 'expected', documentPath: 'expected.docx', citations: [] }]);
	let calls = 0;
	class Interface { async refresh() { calls++; } }
	host.Integration = { Interface, getApplication: () => ({}), async execCommand(...args) {
		const iface = new Interface();
		iface._app = this.getApplication(...args);
		iface._session = { sessionID: 'different' };
		await iface.refresh();
	} };
	const result = await executeWordRefresh({ kernel: new PluginKernel(), tracker, isActive: () => true,
		poller: { async notifyCommittedSession() {} } });
	assert.equal(calls, 0);
	assert.equal(result.ok, false);
});

test('a sidebar window closed during item loading cannot proceed into Word', async t => {
	const { host, tracker, kernel } = setup(t);
	const win = { closed: false };
	host.Items.getAsync = async () => { win.closed = true; return [host.Items.get(1)]; };
	const result = await executeWordInsertItems({ kernel, tracker, isActive: () => true,
		dragCite: new DragCiteController(kernel, {}) }, [1], 'request', win);
	assert.equal(result.status, 'cancelled');
});

test('bootstrap returns shutdown work to Zotero before the database is closed', async () => {
	let finish;
	const task = new Promise(resolve => { finish = resolve; });
	const app = { shutdown: () => task };
	const context = { Zotero: { zoterobridgeflow: app }, APP_SHUTDOWN: 2 };
	runInNewContext(readFileSync(new URL('../bootstrap.js', import.meta.url), 'utf8'), context);
	const result = context.shutdown({}, 2);
	assert.equal(context.Zotero.zoterobridgeflow, app);
	finish();
	await result;
	assert.equal(context.Zotero.zoterobridgeflow, undefined);
});

test('Word shutdown waits for both pending tag writes and temporary collection deletion', async t => {
	const { kernel, tags, items: [item] } = setup(t);
	const manager = new WordCitationCollectionManager(kernel);
	let releaseTag, releaseCollection;
	item.saveTx = () => new Promise(resolve => { releaseTag = resolve; });
	manager.sessionCollections.set('doc', { _isBridgeFlowCollection: true, hasChildCollections: () => false,
		eraseTx: () => new Promise(resolve => { releaseCollection = resolve; }) });
	const writing = tags.syncCitedItems(new Set([1]));
	const clearing = manager.clearAll();
	let done = false;
	const pending = Promise.all([tags.whenIdle(), manager.whenIdle()]).then(() => { done = true; });
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(done, false);
	releaseCollection();
	await clearing;
	assert.equal(done, false);
	releaseTag();
	await Promise.all([writing, pending]);
	assert.equal(done, true);
});
