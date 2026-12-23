import test from 'node:test';
import assert from 'node:assert/strict';
import { readOverviewSnapshot } from '../src/domains/word-cite/ipc/overview-reader.ts';
import { loadCitationRows } from '../src/domains/word-cite/word-panel/citation-overview.ts';
import { openWordFieldReader } from '../src/domains/word-cite/ipc/word-field-reader.ts';

const base = { activeSessionID: 'A', activeDocumentName: 'A.docx', byItemID: new Map([[3, {ordinal: 1}]]) };
const field = (...ids) => 'ITEM CSL_CITATION ' + JSON.stringify({ citationItems: ids.map(id => ({ id })) });

test('Windows transport uses fixed operations, bounds input, and terminates on cancellation', async () => {
	const sent = [];
	let size = 100, killed = 0;
	const ac = new AbortController();
	const proc = {
		stdin: { write: async text => sent.push(text), close: async () => {} },
		stdout: { readUint32: async () => size, readJSON: async () => sent.at(-1) === 'metadata\n' ? 'session' : [field(4)] },
		kill: async () => { killed++; },
	};
	const runtime = {
		Services: {env: {get: () => 'C:\\Windows'}},
		ChromeUtils: { importESModule: () => ({ Subprocess: { call: async opts => {
			assert.match(opts.command, /WindowsPowerShell.*powershell\.exe$/);
			assert.doesNotMatch(opts.arguments.at(-1), /\.Saved\s*=|\.Save\(|\.ShowRevisions\s*=|\.Update\(/);
			return proc;
		} } }) },
	};
	const reader = await openWordFieldReader(ac.signal, runtime);
	assert.equal(await reader.getDocumentData(), 'session');
	assert.equal((await reader.getFields('Field'))[0].getCode(), field(4));
	await assert.rejects(reader.getFields('Bookmark'));
	assert.deepEqual(sent, ['metadata\n', 'fields\n']);
	size = 100000000;
	await assert.rejects(reader.getDocumentData(), /Invalid Word response/);
	ac.abort();
	assert.equal(killed, 1);
	await reader.cleanup();
});
function fixture(codes = [field(7, 9), field(7), 'BIBL {} CSL_BIBLIOGRAPHY']) {
	const calls = [];
	const doc = {
		getDocumentData: () => 'A',
		getFields(type) { calls.push(type); return codes.map(code => ({ getCode: () => code })); },
		cleanup() { calls.push('cleanup'); },
		complete() { calls.push('complete'); },
	};
	const host = { isMac: true, Integration: {
		DocumentData: class { constructor(id) { this.sessionID = id; this.prefs = { fieldType: 'Field' }; } },
		getApplication(agent) { calls.push(agent); return { getDocument(path) { calls.push(path); return doc; } }; },
	} };
	const ac = new AbortController();
	return { doc, calls, host, ac, read: () => readOverviewSnapshot(base, ac.signal, host) };
}

test('manual overview reads field occurrences, never calls Word refresh and releases the document', async () => {
	const { read, calls } = fixture();
	const next = await read();
	assert.deepEqual(next.citedItemIDs, [7, 9]);
	assert.equal(next.byItemID.get(7).occurrences, 2);
	assert.equal(next.byItemID.get(9).occurrences, 1);
	assert.deepEqual(calls, ['MacWord16', '/Applications/Microsoft Word.app/', 'Field', 'cleanup', 'complete']);
	assert.deepEqual([...base.byItemID.keys()], [3]);
});

test('different document, concurrent commands and malformed fields cannot publish partial data', async () => {
	const wrong = fixture();
	wrong.doc.getDocumentData = () => 'B';
	await assert.rejects(wrong.read(), {reason:'different'});
	assert.deepEqual(wrong.calls, ['MacWord16', '/Applications/Microsoft Word.app/', 'cleanup', 'complete']);
	const busy = fixture();
	busy.host.Integration.currentDoc = true;
	await assert.rejects(busy.read(), {reason:'busy'});
	assert.deepEqual(busy.calls, []);
	const bad = fixture([field(3), 'ITEM CSL_CITATION {broken']);
	await assert.rejects(bad.read(), {reason:'invalid'});
	assert.deepEqual(bad.calls.slice(-2), ['cleanup', 'complete']);
	const changed = fixture();
	let n = 0;
	changed.doc.getDocumentData = () => n++ ? 'B' : 'A';
	await assert.rejects(changed.read(), {reason:'different'});
});

test('overlap, tab cancellation and failed cleanup release the shared command lock', async () => {
	const f = fixture();
	const pending = f.read();
	await assert.rejects(f.read(), {reason:'busy'});
	f.ac.abort();
	await assert.rejects(pending, {reason:'changed'});
	assert.deepEqual(f.calls.slice(-2), ['cleanup', 'complete']);
	const g = fixture();
	g.doc.cleanup = () => { throw Error('adapter'); };
	await assert.rejects(g.read(), /adapter/);
	assert.equal(g.calls.at(-1), 'complete');
	g.doc.cleanup = () => {};
	assert.equal((await g.read()).byItemID.size, 2);
});

test('empty reads are confirmed, and strict metadata errors propagate to the refresh control', async () => {
	const f = fixture([]);
	assert.equal((await f.read()).byItemID.size, 0);
	assert.equal(f.calls.filter(x => x === 'Field').length, 2);
	const previous = globalThis.Zotero;
	try {
		globalThis.Zotero = { Items: { get: () => null, getAsync: async () => { throw Error('read failed'); } } };
		await assert.rejects(loadCitationRows(base, true, f.ac.signal, true), /read failed/);
	} finally { globalThis.Zotero = previous; }
});
