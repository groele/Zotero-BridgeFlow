import test from 'node:test';
import assert from 'node:assert/strict';
import { CitationVersionStore } from '../src/domains/word-cite/word-panel/citation-version-store.ts';

const root = '/comparison';
const file = root + '/citations/word-versions.json';
const backup = root + '/citations/word-versions.bak.json';
const open = () => new CitationVersionStore(root);
const yes = () => true;
const row = { libraryID: 1, key: 'AB123456', title: '研究记录', doi: '10.0000/test', count: 2 };
const version = (savedAt, fields = {}) => ({
	session: 'current', document: 'Manuscript.docx', label: 'Revision', savedAt, entries: [{ ...row }], ...fields,
});
const encoded = (...versions) => JSON.stringify({ version: 1, versions });

function setup(t) {
	const prior = globalThis.IOUtils;
	t.after(() => { globalThis.IOUtils = prior; });
	const files = new Map();
	const calls = [];
	const io = globalThis.IOUtils = {
		async exists(path) { calls.push(['exists', path]); return files.has(path); },
		async readUTF8(path) { calls.push(['read', path]); return files.get(path); },
		async writeUTF8(path, text, options) {
			calls.push(['write', path]);
			assert.equal(options.tmpPath, path + '.tmp');
			files.set(path, text);
		},
	};
	return { files, calls, io };
}

test('citation versions are opt-in and scoped to the configured directory, even with an existing default file', async t => {
	const { files, calls } = setup(t);
	const store = open();
	files.set('bridgeflow-cache/citations/word-versions.json', encoded(version(20)));
	assert.equal(calls.length, 0);
	assert.deepEqual(await store.list(), []);
	await store.add(version(1), yes);
	assert.deepEqual(await store.list(), [version(1)]);
	assert.ok(calls.every(([, path]) => [file, backup].includes(path)));
	assert.equal(files.get('bridgeflow-cache/citations/word-versions.json'), encoded(version(20)));
});

test('concurrent instances preserve repeated labels, empty manuscripts and one atomic recovery copy', async t => {
	const { files } = setup(t);
	const a = open(), b = open();
	const first = version(1), second = version(2, { entries: [] });
	const write = a.add(first, yes);
	first.entries[0].title = 'changed after click';
	const read = b.list();
	await Promise.all([write, b.add(second, yes)]);
	assert.deepEqual(await read, [version(1)]);
	assert.deepEqual(await open().list(), [second, version(1)]);
	assert.deepEqual(JSON.parse(files.get(backup)).versions, [version(1)]);
	const listed = await b.list();
	listed[0].label = 'not persisted';
	assert.deepEqual(await b.list(), [second, version(1)]);
	await assert.rejects(a.add(version(2, { label: 'other' }), yes), /Duplicate/);
	await b.remove(second, yes);
	assert.deepEqual(await a.list(), [version(1)]);
	assert.deepEqual(JSON.parse(files.get(backup)).versions, [version(1), second]);
});

test('a conflicting or stale remove never deletes a newly saved version', async t => {
	const { files } = setup(t);
	const store = open();
	await store.add(version(7), yes);
	const start = files.get(file);
	for (const changed of [{ document: 'Other' }, { session: 'other' }, { label: 'different' },
		{ entries: [{ ...row, count: 3 }] }, { savedAt: 9 }]) {
		await assert.rejects(store.remove(version(7, changed), yes), /changed/);
	}
	assert.equal(files.get(file), start);
	await store.remove(version(7), yes);
	await assert.rejects(store.remove(version(7), yes), /changed/);
	assert.deepEqual(await store.list(), []);
});

test('unreadable and unsupported records cannot be replaced by older backups or auto-quarantined', async t => {
	const { files, calls, io } = setup(t);
	const store = open();
	files.set(backup, encoded(version(1)));
	for (const data of ['{', '{"version":2,"versions":[]}', '{"version":1,"versions":[],"extra":1}',
		encoded(version(2), version(2)), encoded(version(2, { entries: [row, row] }))]) {
		files.set(file, data);
		await assert.rejects(store.list());
		await assert.rejects(store.add(version(3), yes));
		await assert.rejects(store.remove(version(1), yes));
		assert.equal(files.get(file), data);
		assert.equal(files.get(backup), encoded(version(1)));
	}
	const read = io.readUTF8;
	io.readUTF8 = path => path === file ? Promise.reject(new Error('Denied')) : read(path);
	await assert.rejects(store.add(version(3), yes));
	io.readUTF8 = read;
	assert.equal(calls.some(([op]) => op === 'write'), false);
	files.set(file, encoded(version(2)));
	files.set(backup, '{"version":3,"versions":[]}');
	assert.deepEqual(await store.list(), [version(2)]);
	await assert.rejects(store.add(version(3), yes));
	assert.equal(files.get(backup), '{"version":3,"versions":[]}');
});

test('when a primary is missing the validated backup survives the next write, with no stale writer state', async t => {
	const { files } = setup(t);
	const store = open();
	await store.add(version(1), yes);
	await store.add(version(2), yes);
	files.delete(file);
	assert.deepEqual(await store.list(), [version(1)]);
	await store.add(version(3), yes);
	assert.deepEqual(await store.list(), [version(3), version(1)]);
	assert.deepEqual(JSON.parse(files.get(backup)).versions, [version(1)]);
});

test('disabled controls and write failures reject without poisoning subsequent transactions', async t => {
	const { files, io } = setup(t);
	const store = open();
	await store.add(version(1), yes);
	let attempts = 0;
	await assert.rejects(store.add(version(2), () => ++attempts === 1));
	assert.equal(attempts, 2);
	await assert.rejects(store.remove(version(1), () => false));
	const write = io.writeUTF8;
	for (const blocked of [file, backup]) {
		io.writeUTF8 = (path, ...args) => path === blocked ? Promise.reject(new Error('Disk full')) : write(path, ...args);
		await assert.rejects(store.add(version(2), yes));
		assert.deepEqual(await store.list(), [version(1)]);
	}
	io.writeUTF8 = async () => {};
	await assert.rejects(store.add(version(2), yes), /verify/);
	io.writeUTF8 = write;
	await Promise.all([assert.rejects(store.add(version(1), yes)), store.add(version(3), yes)]);
	assert.deepEqual(await store.list(), [version(3), version(1)]);
	const existing = files.get(file);
	delete io.readUTF8;
	await assert.rejects(store.add(version(4), yes));
	assert.equal(files.get(file), existing);
});

test('strict version and entry bounds reject invalid values without pruning earlier records', async t => {
	const { files } = setup(t);
	const store = open();
	const original = encoded(...Array.from({ length: 128 }, (_, i) => version(i + 1)));
	files.set(file, original);
	await assert.rejects(store.add(version(129), yes), /capacity/);
	assert.equal(files.get(file), original);
	files.set(file, encoded(version(1)));
	for (const fields of [{ session: ' ' }, { document: '' }, { label: 'x'.repeat(81) },
		{ entries: Array(10001).fill(row) }, { savedAt: Infinity }, { savedAt: 0 }, { extra: 'unrecognized' }]) {
		await assert.rejects(store.add(version(2, fields), yes));
	}
	for (const invalid of [{ key: '' }, { key: 'a:b' }, { count: -1 }, { count: 1.1 },
		{ libraryID: 0 }, { libraryID: '1' }, { title: 'x'.repeat(501) }, { doi: 'x'.repeat(513) }]) {
		await assert.rejects(store.add(version(2, { entries: [{ ...row, ...invalid }] }), yes));
	}
	await store.add(version(2, { entries: [row, { ...row, libraryID: 2 }] }), yes);
	assert.equal((await store.list()).length, 2);
});

test('bursts across four windows serialize in order while an unrelated directory stays independent', async t => {
	const { files, io } = setup(t);
	const windows = [open(), open(), open(), open()];
	const write = io.writeUTF8;
	let unblock;
	const paused = new Promise(resolve => { unblock = resolve; });
	let started;
	const ready = new Promise(resolve => { started = resolve; });
	io.writeUTF8 = async (path, ...rest) => {
		if (path === file && !files.has(file)) {
			started();
			await paused;
		}
		return write(path, ...rest);
	};
	const burst = Array.from({ length: 64 }, (_, i) => windows[i % 4].add(version(i + 1), yes));
	await ready;
	const other = new CitationVersionStore('/other');
	try {
		await other.add(version(1, { label: 'another profile' }), yes);
		assert.equal(files.has(file), false);
	} finally { unblock(); }
	await Promise.all(burst);
	assert.deepEqual((await open().list()).map(v => v.savedAt), Array.from({ length: 64 }, (_, i) => 64 - i));
	assert.equal((await other.list())[0].label, 'another profile');
	assert.equal(JSON.parse(files.get(backup)).versions.length, 63);
});

test('large records yield before committing and can be cancelled without modifying the primary or the backup', async t => {
	const { files, calls } = setup(t);
	const entries = Array.from({ length: 10_000 }, (_, i) => ({ ...row, key: 'K' + i }));
	const store = open();
	await store.add(version(1, { entries }), yes);
	await store.add(version(2, { entries }), yes);
	const original = new Map(files);
	const writes = calls.filter(([op]) => op === 'write').length;
	let allowed = true;
	const saving = store.add(version(3), () => allowed);
	setTimeout(() => { allowed = false; }, 0);
	await assert.rejects(saving);
	assert.deepEqual(files, original);
	assert.equal(calls.filter(([op]) => op === 'write').length, writes);
	const result = await open().list();
	assert.equal(result.length, 2);
	assert.equal(result[0].entries.length + result[1].entries.length, 20_000);
	await open().remove(result[1], yes);
	assert.equal((await open().list())[0].savedAt, 2);
	assert.equal(files.get(backup), original.get(file));
});

test('old JSON, escaped delimiters and differently ordered keys remain valid, malformed compact archives stay intact', async t => {
	const { files } = setup(t);
	const prior = version(38, { label: 'R1,\nR2', entries: [{ ...row, title: 'title },\n{ one\\two' }] });
	const pretty = JSON.stringify({ version: 1, versions: [prior] }, null, 2);
	files.set(file, pretty);
	const store = open();
	await store.add(version(39), yes);
	assert.equal(files.get(backup), pretty);
	const compact = files.get(file);
	assert.deepEqual(JSON.parse(compact).versions, [prior, version(39)]);
	assert.deepEqual(await open().list(), [version(39), prior]);
	for (const text of [
		compact.replace('},\n{', '},\n,\n{'),
		compact.replace('},\n{', '}\n{'),
		compact.replace('"version":1', '"version":2'),
		compact.replace('"count":2', '"count":2,"unexpected":false'),
		compact.slice(0, -5),
	]) {
		files.set(file, text);
		await assert.rejects(store.add(version(40), yes));
		assert.equal(files.get(file), text);
		assert.equal(files.get(backup), pretty);
	}
	files.set(file, compact);
	await store.remove({ ...prior, entries: [{ count: 2, ...prior.entries[0] }] }, yes);
	assert.deepEqual(await store.list(), [version(39)]);
});

test('cancellation during directory creation or backup rotation cannot commit an inactive manuscript', async t => {
	const { io, files } = setup(t);
	const store = open();
	let live = true;
	io.makeDirectory = async () => { live = false; };
	await assert.rejects(store.add(version(1), () => live));
	assert.equal(files.has(file), false);
	delete io.makeDirectory;
	await store.add(version(1), yes);
	const initial = files.get(file);
	const write = io.writeUTF8;
	live = true;
	io.writeUTF8 = async (path, ...args) => {
		await write(path, ...args);
		if (path === backup) live = false;
	};
	await assert.rejects(store.remove(version(1), () => live));
	assert.equal(files.get(file), initial);
});

test('a silent failure while rotating the backup leaves the verified primary in place', async t => {
	const { io, files } = setup(t);
	const store = open();
	await store.add(version(1), yes);
	await store.add(version(2), yes);
	const original = new Map(files);
	const write = io.writeUTF8;
	io.writeUTF8 = async (path, ...args) => {
		if (path !== backup) await write(path, ...args);
	};
	await assert.rejects(store.remove(version(2), yes), /verify/);
	assert.deepEqual(files, original);
});

test('a version written outside this queue while preparing a change survives the rejected stale transaction', async t => {
	const { io, files } = setup(t);
	const store = open();
	const external = encoded(version(12));
	for (const target of [file, backup]) {
		files.set(file, encoded(version(8)));
		files.set(backup, encoded(version(7)));
		io.makeDirectory = async () => { files.set(target, external); };
		const before = new Map(files);
		before.set(target, external);
		await assert.rejects(store.add(version(9), yes));
		assert.deepEqual(files, before);
	}
	delete io.makeDirectory;
	const write = io.writeUTF8;
	io.writeUTF8 = async (path, ...args) => {
		await write(path, ...args);
		if (path === backup) files.set(file, external);
	};
	await assert.rejects(store.add(version(9), yes));
	assert.equal(files.get(file), external);
});

test('a file exceeding the maximum possible UTF-8 size is rejected before allocating its text', async t => {
	const { files, calls, io } = setup(t);
	files.set(file, encoded(version(1)));
	io.stat = async () => ({ size: 3 * 16 * 1024 * 1024 + 1 });
	await assert.rejects(open().list(), /too large/);
	await assert.rejects(open().add(version(2), yes), /too large/);
	assert.equal(calls.some(([op]) => op === 'read' || op === 'write'), false);
});

test('equivalent Windows paths across panels share one pending queue', async t => {
	const { files, io } = setup(t);
	const primary = 'c:/papers/citations/word-versions.json';
	const normalize = path => path.replaceAll('\\', '/').toLowerCase().replace('/home/../', '/').replace('/./', '/').replace(/\/+/g, '/');
	io.exists = async path => files.has(normalize(path));
	io.readUTF8 = async path => files.get(normalize(path));
	io.writeUTF8 = async (path, value) => { files.set(normalize(path), value); };
	const stores = ['C:\\Papers', 'c:/papers/', 'C:\\home\\..\\PAPERS\\.', 'c:/papers/.'].map(root => new CitationVersionStore(root));
	await Promise.all(stores.map((store, i) => store.add(version(i + 1), yes)));
	assert.deepEqual(JSON.parse(files.get(primary)).versions.map(v => v.savedAt), [1, 2, 3, 4]);
});

test('uncertain existence of a primary or its backup cannot authorize an archive replacement', async t => {
	const { files, calls, io } = setup(t);
	files.set(file, encoded(version(1), version(2)));
	files.set(backup, encoded(version(1)));
	const before = new Map(files);
	for (const path of [file, backup]) {
		for (const unknown of [undefined, null, 0, 'false']) {
			io.exists = async p => p === path ? unknown : files.has(p);
			await assert.rejects(open().add(version(3), yes), /existence/);
			assert.deepEqual(files, before);
		}
	}
	assert.equal(calls.some(([op]) => op === 'write'), false);
});

test('unknown archive size stops before reading or replacing the file', async t => {
	const { files, calls, io } = setup(t);
	files.set(file, encoded(version(5)));
	for (const size of [undefined, NaN, -1, 2.5, '100']) {
		io.stat = async () => ({ size });
		await assert.rejects(open().list(), /size/);
		await assert.rejects(open().remove(version(5), yes), /size/);
	}
	assert.equal(calls.some(([op]) => op === 'read' || op === 'write'), false);
});

test('superseded version panels release the queue before any disk access', async t => {
	const { files, calls } = setup(t);
	files.set(file, encoded(version(1)));
	let current = true;
	const pending = Array.from({ length: 80 }, () => open().list(() => current));
	current = false;
	const results = await Promise.allSettled(pending);
	assert.equal(calls.length, 0);
	assert.ok(results.every(r => r.status === 'rejected' && /cancelled/.test(r.reason.message)));
	assert.deepEqual(await open().list(), [version(1)]);
});

test('a version panel closed during a lookup does not read the recovery file', async t => {
	const { files, calls, io } = setup(t);
	files.set(backup, encoded(version(1)));
	let current = true;
	const exists = io.exists;
	io.exists = async path => { current = false; return exists(path); };
	await assert.rejects(open().list(() => current), /cancelled/);
	assert.deepEqual(calls, [['exists', file]]);
});

test('long version validation stops at a cooperative yield after switching documents', async t => {
	const { files } = setup(t);
	const entries = Array.from({ length: 5_000 }, (_, i) => ({ ...row, key: 'K' + i }));
	files.set(file, encoded(version(1, { entries }), version(2)));
	let current = true;
	t.mock.method(globalThis, 'setTimeout', fn => { current = false; queueMicrotask(fn); });
	await assert.rejects(open().list(() => current), /cancelled/);
});
