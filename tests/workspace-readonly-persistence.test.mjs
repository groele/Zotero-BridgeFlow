import assert from 'node:assert/strict';
import test from 'node:test';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';

const DOC = 'extensions.zotero.bridgeflow.workspace.document';

function memoryPrefs(initial = {}, onSet) {
	const map = new Map(Object.entries(initial));
	const adapter = {
		get(key) { return map.get(key); },
		set(key, value) {
			if (onSet) onSet(key, value);
			map.set(key, value);
		},
	};
	return { map, prefs: new UnifiedPrefService({ adapter }) };
}

test('unreadable workspace preference stays read-only and is not replaced by an empty layout', async () => {
	const corrupt = '{not-json';
	const { map, prefs } = memoryPrefs({ [DOC]: corrupt });
	const store = new WorkspaceStateStore(prefs);

	assert.equal(store.readOnlyGuard, true);
	assert.equal(store.persistenceStatus, 'read-only');
	assert.notEqual(store.lastError, '');

	store.createGroup('Kept in memory');
	assert.equal(store.state.groups.length, 1);
	assert.equal(store.persistenceStatus, 'read-only');
	assert.equal(map.get(DOC), corrupt);

	assert.equal(await store.initDiskCache(), false);
	assert.equal(store.readOnlyGuard, true);
	assert.equal(map.get(DOC), corrupt);

	assert.equal(await store.clearWorkspaceLayout(), false);
	assert.equal(store.readOnlyGuard, true);
	assert.equal(store.persistenceStatus, 'read-only');
	assert.equal(store.state.groups[0].name, 'Kept in memory');
	assert.equal(map.get(DOC), corrupt);
});

test('a readable disk layout still unlocks the read-only guard', async (t) => {
	const oldIO = globalThis.IOUtils;
	const oldZ = globalThis.Zotero;
	t.after(() => {
		globalThis.IOUtils = oldIO;
		globalThis.Zotero = oldZ;
	});
	const files = new Map();
	globalThis.Zotero = { DataDirectory: { dir: 'zdata' } };
	globalThis.IOUtils = {
		makeDirectory: async () => {},
		exists: async (path) => files.has(path),
		readUTF8: async (path) => files.get(path),
		writeUTF8: async (path, content) => { files.set(path, content); },
	};

	const { prefs } = memoryPrefs({ [DOC]: '{bad' });
	const store = new WorkspaceStateStore(prefs);
	assert.equal(store.persistenceStatus, 'read-only');
	files.set(store.diskCache.getFilePath(), JSON.stringify({
		format: 'zotero-bridgeflow-workspace',
		version: 2,
		state: {
			version: 2,
			groups: [{ id: 'g1', name: 'From disk', color: '#2563eb', memberKeys: [] }],
			collapsed: [], pinnedKeys: [], sleepingKeys: [],
			remarks: {}, remarkModes: {}, lastViewedAt: {}, readingProgress: {},
			virtualMembers: {}, sessions: [], rollingSessions: [],
		},
	}));

	assert.equal(await store.initDiskCache(), true);
	assert.equal(store.readOnlyGuard, false);
	assert.equal(store.persistenceStatus, 'ok');
	assert.equal(store.lastError, '');
	assert.equal(store.state.groups[0].name, 'From disk');
	assert.match(String(prefs.get('workspace.document')), /From disk/);
});

test('a throwing prefs.set keeps the in-memory layout and is not ok', () => {
	const { map, prefs } = memoryPrefs({}, (key) => {
		if (String(key).endsWith('workspace.document')) throw new Error('disk full');
	});
	const store = new WorkspaceStateStore(prefs);
	assert.equal(store.persistenceStatus, 'ok');

	store.createGroup('Kept');

	assert.equal(store.state.groups.length, 1);
	assert.equal(store.state.groups[0].name, 'Kept');
	assert.equal(store.persistenceStatus, 'disk-error');
	assert.match(store.lastError, /disk full/);
	assert.equal(map.has(DOC), false);
	assert.equal(prefs.get('workspace.document'), '');
});
