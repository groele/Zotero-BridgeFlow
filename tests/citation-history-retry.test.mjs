import test from 'node:test';
import assert from 'node:assert/strict';
import { CitationHistoryStore } from '../src/services/citation-history-store.ts';

const copy = (store, itemID, text) => store.record({
	libraryID: 1, itemID, itemKey: 'K' + itemID, text, title: text, style: 'apa',
});

async function setup(t) {
	const original = Object.getOwnPropertyDescriptor(globalThis, 'IOUtils');
	const files = new Map();
	const io = globalThis.IOUtils = {
		exists: async path => files.has(path),
		readUTF8: async path => files.get(path),
		writeUTF8: async (path, text) => files.set(path, text),
	};
	const a = new CitationHistoryStore();
	const b = new CitationHistoryStore();
	t.after(async () => {
		a.dispose();
		b.dispose();
		await Promise.all([a.whenIdle(), b.whenIdle()]);
		if (original) Object.defineProperty(globalThis, 'IOUtils', original);
		else delete globalThis.IOUtils;
	});
	await a.init();
	copy(a, 1, 'initial');
	assert.equal(await a.retrySave(), true);
	await b.init();
	const main = a.getFilePath();
	const backup = a.getBackupFilePath();
	const rows = path => JSON.parse(files.get(path)).records.map(row => row.text);
	return { a, b, main, backup, io, files, rows };
}

test('retrying a refused stale clear cannot erase newer history or its backup', async t => {
	const { a, b, main, backup, files, rows } = await setup(t);
	copy(a, 2, 'newer');
	assert.equal(await a.retrySave(), true);
	const before = new Map(files);
	assert.equal(await b.clear(), false);
	assert.equal(await b.retrySave(), false);
	assert.equal(b.saveFailed, true);
	assert.deepEqual(files, before);
	assert.deepEqual(rows(main), ['initial', 'newer']);
	assert.deepEqual(rows(backup), ['initial']);
});

test('retrying a stale append after a peer clears history never resurrects old copies', async t => {
	const { a, b, main, backup, rows } = await setup(t);
	copy(b, 2, 'previously saved');
	assert.equal(await b.retrySave(), true);
	// Use the same writer to exercise pending-copy cleanup after a successful write.
	const peer = new CitationHistoryStore();
	await peer.init();
	assert.equal(await peer.clear(), true);
	peer.dispose();
	copy(b, 3, 'local');
	assert.equal(await b.retrySave(), false);
	assert.equal(await b.retrySave(), true);
	assert.deepEqual(rows(main), ['local']);
	assert.deepEqual(rows(backup), []);
	assert.equal(b.lookupExact('initial'), null);
	assert.equal(b.lookupExact('previously saved'), null);
	assert.equal(a.count, 1);
});

test('a completed clear does not suppress merging subsequent copies from another writer', async t => {
	const { a, b, main, rows } = await setup(t);
	assert.equal(await b.clear(), true);
	copy(a, 2, 'remote');
	assert.equal(await a.retrySave(), false);
	assert.equal(await a.retrySave(), true);
	copy(b, 3, 'local');
	assert.equal(await b.retrySave(), false);
	assert.equal(await b.retrySave(), true);
	assert.deepEqual(rows(main), ['remote', 'local']);
});

test('a clear arriving while a retry is reading cannot inherit the newer baseline', async t => {
	const { a, b, io, main, files } = await setup(t);
	copy(a, 2, 'remote');
	assert.equal(await a.retrySave(), true);
	copy(b, 3, 'local');
	assert.equal(await b.retrySave(), false);
	const before = new Map(files);
	const reading = Promise.withResolvers(), release = Promise.withResolvers();
	const read = io.readUTF8;
	io.readUTF8 = async path => {
		if (path === main) { reading.resolve(); await release.promise; }
		return read(path);
	};
	const retry = b.retrySave();
	await reading.promise;
	const clear = b.clear();
	release.resolve();
	assert.deepEqual(await Promise.all([retry, clear]), [false, false]);
	assert.deepEqual(files, before);
});

test('a temporary write failure still permits retry of a clear against an unchanged file', async t => {
	const { b, io, main, backup, rows } = await setup(t);
	const write = io.writeUTF8;
	io.writeUTF8 = async () => { throw Error('busy'); };
	assert.equal(await b.clear(), false);
	assert.deepEqual(rows(main), ['initial']);
	io.writeUTF8 = write;
	assert.equal(await b.retrySave(), true);
	assert.deepEqual(rows(main), []);
	assert.deepEqual(rows(backup), []);
});
