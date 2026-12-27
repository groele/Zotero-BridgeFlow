import test from 'node:test';
import assert from 'node:assert/strict';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { bindPreferenceActions } from '../src/prefs/helpers.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup(t) {
	const oldIO = globalThis.IOUtils, oldZotero = globalThis.Zotero;
	const files = new Map(), values = new Map(), writes = [];
	const prefs = new UnifiedPrefService({ adapter: {
		get: key => values.get(key),
		set: (key, value) => values.set(key, value),
	} });
	const io = globalThis.IOUtils = {
		exists: async p => files.has(p),
		readUTF8: async p => files.get(p),
		writeUTF8: async (p, s) => { writes.push(p); files.set(p, s); },
	};
	const store = new WorkspaceStateStore(prefs);
	t.after(() => {
		store.diskCache.dispose();
		store.readingCache.dispose();
		store.notesCache.dispose();
		prefs.dispose();
		globalThis.IOUtils = oldIO;
		globalThis.Zotero = oldZotero;
	});
	await store.initDiskCache();
	store.createGroup('Keep on failure');
	store.updateReadingProgress('item:1', 90, 2, 5);
	store.state.remarks['item:1'] = 'Keep notes';
	assert.equal(await store.flushLayoutToDisk(), true);
	assert.equal(await store.readingCache.flushNow(store.state), true);
	writes.length = 0;
	return { store, files, io, writes, prefs };
}

test('layout and reading clears make a single verified primary and backup write per cache', async t => {
	const { store, files, writes } = await setup(t);
	store.saveReadingProgress();
	assert.equal(await store.clearWorkspaceLayout(), true);
	assert.equal(await store.clearReadingProgress(), true);
	assert.equal(store.diskCache.flushTimer, null);
	assert.equal(store.readingCache.flushTimer, null);
	assert.deepEqual(writes, [store.diskCache, store.readingCache].flatMap(c => [c.getFilePath(), c.getBackupFilePath()]));
	for (const cache of [store.diskCache, store.readingCache]) {
		assert.equal(files.get(cache.getFilePath()), files.get(cache.getBackupFilePath()));
	}
	assert.equal(store.state.remarks['item:1'], 'Keep notes');
	assert.equal(store.persistenceStatus, 'ok');
});

test('a failed primary clear keeps layout, reading and preference data and reports failure', async t => {
	const { store, files, prefs, io } = await setup(t);
	const original = new Map(files);
	const layout = prefs.get('workspace.document');
	io.writeUTF8 = async () => { throw Error('disk full'); };
	assert.equal(await store.clearWorkspaceLayout(), false);
	assert.equal(store.persistenceStatus, 'disk-error');
	assert.match(store.lastError, /disk full/);
	assert.equal(store.state.groups[0].name, 'Keep on failure');
	assert.equal(prefs.get('workspace.document'), layout);
	assert.equal(await store.clearReadingProgress(), false);
	assert.equal(store.getReadingProgress(1).readSeconds, 90);
	assert.deepEqual(files, original);
});

test('failed backup verification does not report success or roll back a new group created during IO', async t => {
	const { store, io } = await setup(t);
	const entered = Promise.withResolvers(), release = Promise.withResolvers();
	const write = io.writeUTF8;
	io.writeUTF8 = async (p, s) => {
		if (p === store.diskCache.getBackupFilePath()) { entered.resolve(); await release.promise; return write(p, 'partial'); }
		return write(p, s);
	};
	const result = store.clearWorkspaceLayout();
	await entered.promise;
	store.createGroup('Added later');
	store.state.remarks['item:1'] = 'Edited later';
	release.resolve();
	assert.equal(await result, false);
	assert.deepEqual(store.state.groups.map(g => g.name), ['Added later']);
	assert.equal(store.state.remarks['item:1'], 'Edited later');
});

test('pending legacy migration blocks layout and reading clears without writing', async t => {
	const { store, writes } = await setup(t);
	store.legacyMigrationPending = true;
	assert.equal(await store.clearWorkspaceLayout(), false);
	assert.equal(await store.clearReadingProgress(), false);
	assert.equal(store.state.groups.length, 1);
	assert.equal(store.getReadingProgress(1).readSeconds, 90);
	assert.deepEqual(writes, []);
});

test('settings wait for both clear results and never show success on disk failure', async t => {
	const { store, prefs } = await setup(t);
	const ids = ['zbf-clear-workspace-state', 'zbf-clear-reading-notes', 'zbf-prefs-status', 'zbf-workspace-persist-status'];
	const elements = new Map(ids.map(id => [id, {
		addEventListener(event, fn) { this[event] = fn; },
		setAttribute(name, value) { this[name] = value; },
	}]));
	const doc = { getElementById: id => elements.get(id) || null, querySelectorAll: () => [] };
	const status = elements.get('zbf-prefs-status');
	let refreshes = 0;
	globalThis.Zotero = { zoterobridgeflow: { workspace: { store, refreshAllWindows: () => refreshes++ } } };
	bindPreferenceActions(doc, { confirm: () => true }, prefs, () => {});
	for (const [id, method, expected] of [
		[ids[0], 'clearWorkspaceLayout', 'zbf-prefs-status-ws-disk-error'],
		[ids[1], 'clearReadingProgress', 'zbf-prefs-write-failed'],
	]) {
		const result = Promise.withResolvers();
		store[method] = () => result.promise;
		status['data-l10n-id'] = 'pending';
		elements.get(id).click();
		await tick();
		assert.equal(status['data-l10n-id'], 'pending');
		result.resolve(false);
		await tick();
		assert.equal(status['data-l10n-id'], expected);
		assert.equal(refreshes, 0);
	}
});
