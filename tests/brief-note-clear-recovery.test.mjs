import test from 'node:test';
import assert from 'node:assert/strict';
import { BridgeFlowApp } from '../src/index.ts';

async function fixture(t) {
	const oldIO = globalThis.IOUtils, files = new Map(), changes = [];
	const root = '/mock-clear';
	const history = root + '/reading/research-data.json';
	const io = globalThis.IOUtils = {
		exists:async p => files.has(p),
		readUTF8:async p => files.get(p),
		writeUTF8:async (p,text) => { files.set(p,text); },
	};
	const open = () => new BridgeFlowApp({ prefAdapter: {
		get: k => k.endsWith('inspector.lookup.cacheDirectory') ? root : undefined, set() {},
	} });
	const app = open();
	const store = app.workspace.store;
	t.after(() => { store.notesCache.dispose(); globalThis.IOUtils = oldIO; });
	await store.initDiskCache();
	store.setItemRemark(1,'first');
	store.setRemarkMode('item:1','remark');
	store.setItemRemark(2,'second');
	store.research.value.revisions = {'1:A': [{at:1,text:'history'}]};
	assert.ok(await store.research.save());
	assert.ok(await store.persistBriefNotes());
	store.onChange(kind => changes.push(kind));
	const notes = store.notesCache.getFilePath();
	const state = () => JSON.parse(files.get(notes)).state;
	const revisions = () => JSON.parse(files.get(history)).revisions;
	return {app,io,store,files,changes,history,notes,state,revisions,open};
}

function interruptVerification(io, path, beforeFailure = () => {}) {
	const write = io.writeUTF8, read = io.readUTF8;
	let armed = false, failed = false;
	io.writeUTF8 = async (key, value) => {
		await write(key, value);
		if (key === path) armed = true;
	};
	io.readUTF8 = async key => {
		if (key === path && armed && !failed) {
			failed = true;
			beforeFailure();
			throw Error('transient read failure after atomic replacement');
		}
		return read(key);
	};
	return () => failed;
}

for (const target of ['notes', 'history']) {
	test('a single failed primary verification restores ' + target + ' on disk and permits later saves', async t => {
		const h = await fixture(t);
		const before = h.state(), revisions = h.revisions();
		const failed = interruptVerification(h.io, h[target]);
		assert.equal(await h.store.clearBriefNotes(), false);
		assert.equal(failed(), true);
		assert.deepEqual(h.changes, []);
		assert.deepEqual(h.state(), before);
		assert.deepEqual(h.revisions(), revisions);
		const reopened = h.open().workspace.store;
		t.after(() => reopened.notesCache.dispose());
		await reopened.initDiskCache();
		assert.equal(reopened.getItemRemark(1), 'first');
		assert.deepEqual(reopened.research.value.revisions, revisions);
		h.store.setItemRemark(1, 'after failure');
		assert.equal(await h.store.persistBriefNotes(), true);
		assert.equal(await h.store.research.save(), true);
		assert.equal(h.state().remarks['item:1'], 'after failure');
		assert.equal(await h.store.clearBriefNotes(), true);
	});

	test('a different primary arriving during failed verification survives compensation for ' + target, async t => {
		const h = await fixture(t);
		const path = h[target], original = JSON.parse(h.files.get(path));
		if (target === 'notes') original.state.remarks['item:1'] = 'external';
		else original.revisions['1:A'][0].text = 'external';
		const external = JSON.stringify(original);
		const failed = interruptVerification(h.io, path, () => h.files.set(path, external));
		assert.equal(await h.store.clearBriefNotes(), false);
		assert.equal(failed(), true);
		await h.store.notesCache.flushPending(h.store.state);
		assert.equal(h.files.get(path), external);
		assert.deepEqual(h.changes, []);
	});

	test('an externally replaced backup survives a failed clear of ' + target, async t => {
		const h = await fixture(t);
		const path = h[target].replace(/\.json$/, '.bak.json');
		const original = h.files.get(h[target]);
		const external = original + '\n';
		const failed = interruptVerification(h.io, path, () => h.files.set(path, external));
		assert.equal(await h.store.clearBriefNotes(), false);
		assert.equal(failed(), true);
		assert.equal(h.files.get(h[target]), original);
		assert.equal(h.files.get(path), external);
	});

	test('a backup changed between the two ' + target + ' writes blocks the second write', async t => {
		const h = await fixture(t);
		const path = h[target], backup = path.replace(/\.json$/, '.bak.json');
		const original = h.files.get(path), external = original + '\n';
		const write = h.io.writeUTF8;
		let changed = false;
		h.io.writeUTF8 = async (key, value) => {
			await write(key, value);
			if (key === path && !changed) {
				changed = true;
				h.files.set(backup, external);
			}
		};
		assert.equal(await h.store.clearBriefNotes(), false);
		assert.equal(changed, true);
		assert.equal(h.files.get(path), original);
		assert.equal(h.files.get(backup), external);
		assert.deepEqual(h.changes, []);
	});
}

for (const part of ['brief-notes.json','brief-notes.bak.json','research-data.json','research-data.bak.json']) {
	test('a failed clear preserves notes and revisions, including on exit: ' + part, async t => {
		const {io,store,changes,state,revisions} = await fixture(t);
		const original = state(), before = revisions(), write = io.writeUTF8;
		io.writeUTF8 = async (key, value) => {
			if (key.endsWith('/' + part)) throw Error('full');
			await write(key, value);
		};
		assert.equal(await store.clearBriefNotes(), false);
		assert.deepEqual(changes, []);
		assert.equal(store.getItemRemark(1), 'first');
		assert.deepEqual(store.research.value.revisions, before);
		io.writeUTF8 = write;
		await store.notesCache.flushPending(store.state);
		assert.deepEqual(state(), original);
		assert.deepEqual(revisions(), before);
		assert.equal(await store.clearBriefNotes(), true);
		assert.deepEqual(state().remarks, {});
		assert.deepEqual(revisions(), {});
		assert.deepEqual(changes, ['notes-local-clear']);
	});
}

test('unreadable history blocks note clearing before any writes', async t => {
	const {store,files,history} = await fixture(t);
	files.set(history, '{"version":99}');
	await store.research.load();
	const before = new Map(files);
	assert.equal(await store.clearBriefNotes(), false);
	assert.equal(store.getItemRemark(1),'first');
	assert.deepEqual(files, before);
});

test('edits and explicit saves during a clear wait for both files and survive', async t => {
	const {io,store,changes,history,state,revisions} = await fixture(t);
	const entered = Promise.withResolvers(), finish = Promise.withResolvers(), write = io.writeUTF8;
	io.writeUTF8 = async (key, text) => {
		if (key === history) { entered.resolve(); await finish.promise; }
		await write(key,text);
	};
	const clearing = store.clearBriefNotes();
	assert.equal(store.clearBriefNotes(), clearing);
	await entered.promise;
	assert.equal(store.getItemRemark(1), 'first');
	assert.deepEqual(changes, []);
	store.setItemRemark(1, 'replacement');
	store.setItemRemark(3, 'new');
	const saving = store.persistBriefNotes();
	finish.resolve();
	assert.equal(await clearing,true);
	assert.equal(await saving,true);
	assert.deepEqual(state().remarks,{'item:1':'replacement','item:3':'new'});
	assert.equal(store.getItemRemark(2),'');
	assert.deepEqual(revisions(),{});
	assert.equal(changes.at(-1),'notes-local-clear');
});

test('application shutdown waits for note compensation after a failed history write', async t => {
	const {app, io, store, history, notes, state} = await fixture(t);
	const write = io.writeUTF8, read = io.readUTF8;
	const entered = Promise.withResolvers(), finish = Promise.withResolvers();
	let failed = false, closed = false;
	io.writeUTF8 = async (path, data) => {
		if (path === history) { failed = true; throw Error('read-only'); }
		await write(path,data);
	};
	io.readUTF8 = async path => {
		if (failed && path === notes) { entered.resolve(); await finish.promise; }
		return read(path);
	};
	const pending = store.clearBriefNotes();
	await entered.promise;
	const closing = app.shutdown().then(() => { closed = true; });
	await new Promise(resolve => setImmediate(resolve));
	try { assert.equal(closed, false); } finally { finish.resolve(); }
	assert.equal(await pending, false);
	await closing;
	assert.equal(state().remarks['item:1'], 'first');
});
