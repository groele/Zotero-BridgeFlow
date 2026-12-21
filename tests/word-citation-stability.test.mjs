import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { WordIntegrationPoller } from '../src/domains/word-cite/ipc/word-poller.ts';
import { runWordCommand } from '../src/domains/word-cite/ipc/word-command.ts';
import { CitationColumnController } from '../src/domains/word-cite/governance/citation-column.ts';

function setup(t) {
	const original = globalThis.Zotero;
	const integration = { sessions: {} };
	globalThis.Zotero = { Integration: integration };
	const kernel = new PluginKernel();
	kernel.logger.error = () => {};
	const tracker = new WordSessionTracker({ emit() {} }, { probeForegroundWordTitle: () => '' });
	const poller = new WordIntegrationPoller(kernel, tracker, {
		probeWordWindowTitles() { return { foregroundTitle: 'wrong.docx', visibleTitles: [] }; },
	});
	t.after(() => { poller.stop(); globalThis.Zotero = original; });
	return { kernel, integration, tracker, poller };
}
const doc = (sessionID, id) => ({ sessionID, citationsByIndex: [{ citationItems: [{ id }] }] });

test('multiple documents retain stable order and the confirmed destination wins without title inference', async t => {
	const { integration, tracker, poller } = setup(t);
	integration.sessions = { a: doc('a', 1), b: doc('b', 2) };
	await poller.pollOnce();
	poller.running = true;
	await poller.notifyCommittedSession(doc('b', 3));
	assert.equal(tracker.getActiveSession().sessionID, 'b');
	assert.deepEqual(tracker.getAllSessions().map(s => s.documentPath), ['a', 'b']);
	assert.equal(tracker.getCitationDisplayForItem(3), '[1]');
	assert.equal(tracker.getCitationDisplayForItem(1, 'a'), '[1]');
});

test('restart accepts new polls while an old document is stalled', async t => {
	const { integration, tracker, poller } = setup(t);
	let finish;
	integration.sessions.old = { updateFromDocument: () => new Promise(resolve => { finish = resolve; }) };
	const old = poller.pollOnce();
	await Promise.resolve();
	poller.stop();
	integration.sessions = { fresh: doc('fresh', 9) };
	poller.start();
	const fresh = poller.activePoll;
	finish();
	assert.equal(await fresh, true);
	assert.equal(await old, false);
	assert.equal(tracker.getActiveSession().sessionID, 'fresh');
});

test('a failing session proxy does not block healthy documents', async t => {
	const { integration, tracker, poller } = setup(t);
	integration.sessions = { broken: { get updateFromDocument() { throw Error('closed'); } }, ok: doc('ok', 5) };
	await poller.pollOnce();
	assert.equal(tracker.getCitationDisplayForItem(5), '[1]');
});

test('orphan recovery payload changes propagate even with identical title and key', t => {
	const { tracker } = setup(t);
	const sync = id => tracker.syncSessions([{ sessionID: 'a', documentPath: 'doc', citations: [],
		orphans: [{ key: 'k', kind: 'missing', ordinal: 1, title: 'title', shortText: '', itemData: { id } }] }]);
	assert.equal(sync(1), true);
	assert.equal(sync(2), true);
	assert.equal(sync(2), false);
	assert.equal(tracker.getActiveSession().orphans[0].itemData.id, 2);
});

test('throwing cleanup cannot lock Word or strand other patches', async t => {
	const { integration, kernel } = setup(t);
	class Interface { async refresh() {} }
	const original = Interface.prototype.refresh;
	Object.assign(integration, { Interface, getApplication: () => ({}), async execCommand(...args) {
		const iface = new Interface();
		iface._app = this.getApplication(...args);
		await iface.refresh();
	} });
	for (let i = 0; i < 2; i++) {
		assert.equal(await runWordCommand(kernel, 'refresh', async invoke => invoke(), undefined,
			() => () => { throw Error('cleanup'); }), 'completed');
		assert.equal(Interface.prototype.refresh, original);
	}
});

test('rapid column switch does not register twice or leave a late registration behind', async t => {
	const { kernel, tracker } = setup(t);
	let count = 0, finish;
	const removed = [];
	globalThis.Zotero.ItemTreeManager = {
		registerColumn() { count++; return new Promise(resolve => { finish = resolve; }); },
		unregisterColumn(key) { removed.push(key); },
	};
	const column = new CitationColumnController(kernel, tracker);
	column.register();
	column.unregister();
	column.register();
	assert.equal(count, 1);
	column.unregister();
	finish('citation');
	await Promise.resolve();
	assert.deepEqual(removed, ['citation']);
});
