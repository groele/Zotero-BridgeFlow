import test from 'node:test';
import assert from 'node:assert/strict';
import { DurableCacheFile } from '../src/services/durable-cache-file.ts';
import { readTextOutcome } from '../src/services/safe-io.ts';
import { serializeCacheOperation } from '../src/services/cache-transactions.ts';

function setup(t) {
	const saved = globalThis.IOUtils;
	t.after(() => { globalThis.IOUtils = saved; });
	const disk = new Map(), writes = [], reads = [];
	const io = globalThis.IOUtils = {
		exists: async path => disk.has(path),
		readUTF8: async path => { reads.push(path); return disk.get(path); },
		writeUTF8: async (path, text, options) => {
			assert.equal(options.tmpPath, path + '.tmp');
			assert.equal(options.flush, true);
			writes.push(path);
			disk.set(path, text);
		},
		copy: async (path, destination, options) => {
			assert.equal(options.noOverwrite, true);
			assert.equal(disk.has(destination), false);
			disk.set(destination, disk.get(path));
		},
	};
	const open = () => new DurableCacheFile('reading', 'brief-notes', '/private-root');
	return { disk, io, writes, reads, open, file: open() };
}
const first = '{"n":1}', second = '{"n":2}', third = '{"n":3}';

test('absent or incomplete IO is never a missing file and cannot authorize a write', async t => {
	const { io, disk, file, writes } = setup(t);
	disk.set(file.path, first);
	for (const broken of [undefined, { writeUTF8: io.writeUTF8 }, { ...io, exists: async () => undefined },
		{ ...io, readUTF8: async () => undefined }]) {
		globalThis.IOUtils = broken;
		assert.equal((await readTextOutcome(file.path)).status, 'error');
		assert.equal(await file.load(JSON.parse), null);
		assert.ok(file.lastError);
		globalThis.IOUtils = io;
		assert.equal(await file.write(() => second), false);
	}
	assert.equal(disk.get(file.path), first);
	assert.equal(writes.length, 0);
	assert.deepEqual(await file.load(JSON.parse), { n: 1 });
	assert.equal(await file.write(() => second), true);
});

test('first use can create a new cache, never mask an unloaded primary, backup or legacy file', async t => {
	const { disk, file, open, writes } = setup(t);
	for (const path of file.paths) {
		disk.set(path, first);
		assert.equal(await open().write(() => second), false);
		assert.equal(disk.get(path), first);
		disk.delete(path);
	}
	assert.equal(writes.length, 0);
	assert.equal(await file.write(() => second), true);
	assert.equal(disk.get(file.path), second);
});

test('separate instances serialize and reject stale writes even when the stale text is unchanged', async t => {
	const { open, file, disk } = setup(t);
	const peer = open();
	disk.set(file.path, first);
	await Promise.all([file.load(JSON.parse), peer.load(JSON.parse)]);
	assert.deepEqual(await Promise.all([file.write(() => second), peer.write(() => third)]), [true, false]);
	assert.equal(await peer.write(() => first), false);
	assert.equal(disk.get(file.path), second);
	assert.equal(disk.get(file.backup), first);
	assert.deepEqual(await peer.load(JSON.parse), { n: 2 });
	assert.equal(await peer.write(() => third), true);
	assert.equal(disk.get(file.backup), second);
});

test('Windows path aliases serialize, independent files remain available, and throws release the queue', async () => {
	const order = [];
	let resume;
	const gate = new Promise(resolve => { resume = resolve; });
	const one = serializeCacheOperation('C:\\Temp\\Cache\\..\\Work\\Notes.json', async () => {
		order.push('start'); await gate; order.push('stop'); throw Error('interrupted');
	});
	const two = serializeCacheOperation('c:/temp/./work/notes.json', async () => order.push('next'));
	await serializeCacheOperation('c:/temp/ratings.json', async () => order.push('ratings'));
	assert.deepEqual(order, ['start', 'ratings']);
	resume();
	await assert.rejects(one, /interrupted/);
	await two;
	assert.deepEqual(order, ['start', 'ratings', 'stop', 'next']);
});

test('a locked backup cannot be overwritten by fallback data after its lock clears', async t => {
	const { io, disk, file } = setup(t);
	disk.set(file.backup, first);
	disk.set(file.paths[2], third);
	const read = io.readUTF8;
	io.readUTF8 = async p => { if (p === file.backup) throw Error('locked'); return read(p); };
	assert.deepEqual(await file.load(JSON.parse), { n: 3 });
	io.readUTF8 = read;
	assert.equal(await file.write(() => third), false);
	assert.equal(await file.write(() => second), false);
	assert.equal(disk.get(file.backup), first);
	assert.equal(disk.has(file.path), false);
	assert.deepEqual(await file.load(JSON.parse), { n: 1 });
	disk.set(file.backup, second);
	assert.equal(await file.write(() => first), false);
	assert.equal(disk.has(file.path), false);
	assert.deepEqual(await file.load(JSON.parse), { n: 2 });
	assert.equal(await file.write(() => second), true);
	assert.equal(disk.get(file.path), second);
});

test('an unrecognized schema is never promoted to a validated backup baseline', async t => {
	const { file, disk } = setup(t);
	disk.set(file.path, first);
	assert.equal(await file.load(() => null), null);
	assert.equal(await file.write(() => third), false);
	assert.equal(disk.get(file.path), first);
	assert.equal(disk.has(file.backup), false);
});

test('silent failures while preserving corrupt files or rotating backups block destructive commits', async t => {
	const { file, disk, io } = setup(t);
	disk.set(file.path, 'bad json');
	disk.set(file.backup, first);
	const copy = io.copy;
	io.copy = async () => {};
	assert.deepEqual(await file.load(JSON.parse), { n: 1 });
	assert.equal(await file.write(() => second), false);
	assert.equal(disk.get(file.path), 'bad json');
	io.copy = copy;
	await file.load(JSON.parse);
	assert.equal(await file.write(() => second), true);
	assert.ok([...disk.values()].includes('bad json'));
	assert.equal(disk.get(file.backup), first);
	const write = io.writeUTF8;
	io.writeUTF8 = async (...args) => { if (args[0] !== file.backup) await write(...args); };
	assert.equal(await file.write(() => third), false);
	assert.equal(disk.get(file.path), second);
	io.writeUTF8 = async (...args) => { if (args[0] !== file.path) await write(...args); };
	assert.equal(await file.write(() => third), false);
	assert.equal(disk.get(file.path), second);
	io.writeUTF8 = write;
	assert.equal(await file.write(() => third), true);
});

test('external replacement during backup cannot be clobbered by an older pending write', async t => {
	const { io, disk, file } = setup(t);
	disk.set(file.path, first);
	await file.load(JSON.parse);
	const write = io.writeUTF8;
	io.writeUTF8 = async (...args) => {
		await write(...args);
		if (args[0] === file.backup) disk.set(file.path, third);
	};
	assert.equal(await file.write(() => second), false);
	assert.equal(disk.get(file.path), third);
	assert.equal(disk.get(file.backup), first);
});

test('failed clear recovery copy remains pending on a normal retry without restoring old content', async t => {
	const { io, disk, file, writes, reads } = setup(t);
	disk.set(file.path, first);
	disk.set(file.backup, second);
	await file.load(JSON.parse);
	const write = io.writeUTF8;
	io.writeUTF8 = async (...args) => { if (args[0] !== file.backup) await write(...args); };
	assert.equal(await file.write(() => '{}', 0, true), false);
	assert.equal(disk.get(file.path), '{}');
	io.writeUTF8 = write;
	assert.equal(await file.write(() => '{}'), true);
	assert.equal(disk.get(file.backup), '{}');
	writes.length = reads.length = 0;
	assert.equal(await file.write(() => '{}'), true);
	assert.deepEqual(writes, []);
	assert.deepEqual(reads, [file.path]);
});

test('a recovery file staged after a clean startup is preserved during restore and cannot be silently cleared', async t => {
	const { file, disk } = setup(t);
	assert.equal(await file.load(JSON.parse), null);
	assert.equal(await file.write(() => undefined), false);
	disk.set(file.backup, first);
	assert.equal(await file.write(() => second, 0, true), false);
	assert.equal(disk.has(file.path), false);
	assert.equal(disk.get(file.backup), first);
	assert.equal(await file.write(() => second), true);
	assert.equal(disk.get(file.path), second);
	assert.equal(disk.get(file.backup), first);
});

test('a refused stale clear never erases the next valid recovery baseline', async t => {
	const { file, disk } = setup(t);
	disk.set(file.path, first);
	await file.load(JSON.parse);
	disk.set(file.path, second);
	assert.equal(await file.write(() => '{}', 0, true), false);
	await file.load(JSON.parse);
	assert.equal(await file.write(() => third), true);
	assert.equal(disk.get(file.backup), second);
	assert.equal(disk.get(file.path), third);
});
