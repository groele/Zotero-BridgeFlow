import test from 'node:test';
import assert from 'node:assert/strict';
import { readOverviewSnapshot } from '../src/domains/word-cite/ipc/overview-reader.ts';
import { WordSessionTracker } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { buildWordCitationSnapshot } from '../src/domains/word-cite/word-cite-bus.ts';
import { prepareVersion } from '../src/domains/word-cite/word-panel/citation-version-capture.ts';

const field = item => 'ADDIN ZOTERO_ITEM CSL_CITATION ' + JSON.stringify({ citationItems: [item] });
const valid = field({ id: 11 });
const base = { activeSessionID: 'A', activeDocumentName: 'Draft.docx', byItemID: new Map() };
function fixture() {
	const doc = {
		documentName: 'Draft.docx',
		getDocumentData: () => 'metadata',
		getFields: () => [{ getCode: () => valid }],
		cleanup() {},
	};
	const host = { isMac: true, Integration: {
		DocumentData: class { sessionID = 'A'; prefs = { fieldType: 'Field' }; },
		getApplication: () => ({ getActiveDocument: () => doc }),
	} };
	const read = (snapshot = base, ctrl = new AbortController()) => readOverviewSnapshot(snapshot, ctrl.signal, host);
	return { read, host, doc };
}

function projection(path, other) {
	const tracker = new WordSessionTracker({ emit() {} }, { probeForegroundWordTitle: () => '' });
	const citations = [{ itemID: 11, ordinal: 1, occurrences: 1, shortText: 'Lee' }];
	tracker.syncSessions([
		{ sessionID: 'A', documentPath: path, citations },
		{ sessionID: 'B', documentPath: other, citations },
	], 'A');
	const snapshot = buildWordCitationSnapshot(tracker);
	assert.equal(snapshot.byItemID, snapshot.sessions[0].byItemID);
	return snapshot;
}

function replace(t, key, value) {
	const old = Object.getOwnPropertyDescriptor(globalThis, key);
	Object.defineProperty(globalThis, key, { value, configurable: true });
	t.after(() => {
		if (old) Object.defineProperty(globalThis, key, old);
		else delete globalThis[key];
	});
}

test('malformed item IDs cannot resolve to a different numeric item through coercion', async () => {
	const { doc, read } = fixture();
	for (const item of [
		{ id: true, itemData: { title: 'X' } }, { id: [11], uris: ['uri'] },
		{ id: '0xB' }, { id: '11e0' }, { id: '11.0' }, { id: -11 }, { id: '9007199254740992' },
		{ id: 11, uris: ['uri', null] }, { id: 11, uri: {} },
	]) {
		doc.getFields = () => [{ getCode: () => valid }, { getCode: () => field(item) }];
		await assert.rejects(read(), { reason: 'invalid' });
	}
	doc.getFields = () => [valid, field({ itemID: '11' }).replace('ZOTERO_', ''),
		field({ id: 'session/orphan', itemData: { title: 'Missing' } })].map(code => ({ getCode: () => code }));
	const snapshot = await read();
	assert.equal(snapshot.byItemID.get(11).occurrences, 2);
	assert.equal(snapshot.orphans.length, 1);
});

test('changed metadata or a switch to a same-name copy during a read is rejected', async () => {
	const { doc, read } = fixture();
	doc.fullName = '/one/Draft.docx';
	const original = doc.getFields;
	doc.getFields = () => { doc.fullName = '/two/Draft.docx'; return original(); };
	await assert.rejects(read(), { reason: 'different' });
	let n = 0;
	doc.getDocumentData = () => String(++n);
	await assert.rejects(read(), { reason: 'changed' });
	doc.getDocumentData = () => ' ';
	await assert.rejects(read(), { reason: 'invalid' });
});

test('Mac full paths disambiguate identical names through the bus, subsequent reads, and verified capture', async t => {
	const { host, doc, read } = fixture();
	const first = '/private-location/one/Draft.docx', second = '/private-location/two/Draft.docx';
	const snapshot = projection(first, second);
	assert.equal(snapshot.activeDocumentName, 'Draft.docx (one)');
	doc.fullName = second;
	await assert.rejects(read(snapshot), { reason: 'different' });
	doc.fullName = first;
	const next = await read(snapshot);
	assert.equal(next.activeDocumentName, snapshot.activeDocumentName);
	assert.doesNotMatch(JSON.stringify([snapshot, next]), /private-location/);
	assert.equal((await read(next)).totalCitedCount, 1);
	replace(t, 'Zotero', { ...host, Items: {
		getAsync: async () => [{ id: 11, libraryID: 1, key: 'TEST', getField: () => '' }],
	} });
	const capture = () => prepareVersion(snapshot, 'R1', true, new AbortController());
	assert.doesNotMatch(JSON.stringify(await capture()), /private-location/);
	doc.fullName = second;
	await assert.rejects(capture(), { reason: 'different' });
	await assert.rejects(read(next), { reason: 'different' });
});

test('an unsaved document or a title-only projection keeps the session and name checks without fabricating a path', async () => {
	const { doc, read } = fixture();
	for (const path of ['Document1', 'window-title:Document1 - Word']) {
		const snap = projection(path, 'Other.docx');
		assert.equal(snap.activeDocumentName, 'Document1');
		doc.fullName = doc.documentName = 'Document1';
		assert.equal((await read(snap)).totalCitedCount, 1);
		doc.fullName = doc.documentName = 'Document2';
		await assert.rejects(read(snap), { reason: 'different' });
	}
	// A qualified name is not proof on its own when no path is exposed.
	const ambiguous = projection('/one/Draft.docx', '/two/Draft.docx');
	delete doc.fullName;
	doc.documentName = 'Draft.docx';
	await assert.rejects(read(ambiguous), { reason: 'different' });
});

test('Windows source travels only as encoded pipe data and is rechecked after enumeration', async t => {
	const { host, read } = fixture();
	host.isMac = false;
	host.isWin = true;
	const first = 'C:\\private-location\\稿 %23\\Draft.docx';
	const snapshot = projection(first, 'C:\\private-location\\other\\Draft.docx');
	const sent = [];
	const metadata = { data: 'metadata', name: 'Draft.docx' };
	const responses = [metadata, [valid], metadata, { changed: true }];
	const proc = {
		stdin: { write: async line => sent.push(line), close: async () => {} },
		stdout: { readUint32: async () => 123, readJSON: async () => responses.shift() },
		kill: async () => {},
	};
	replace(t, 'Services', { env: { get: () => 'C:\\Windows' } });
	replace(t, 'ChromeUtils', { importESModule: () => ({ Subprocess: { call: async options => {
		assert.doesNotMatch(JSON.stringify(options), /private-location/);
		assert.match(options.arguments.at(-1), /UnescapeDataString/);
		assert.match(options.arguments.at(-1), /\$seenStories -ne \$storyCount/);
		assert.match(options.arguments.at(-1), /\$entry.fields.Count -ne \$entry.count/);
		return proc;
	} } }) });
	const next = await read(snapshot);
	await assert.rejects(read(next), { reason: 'different' });
	const check = 'metadata:' + encodeURIComponent(first) + '\n';
	assert.deepEqual(sent, [check, 'fields\n', check, check]);
});

test('a timer cancellation interrupts a large synchronous batch before it can publish partial data', async () => {
	const { doc, read } = fixture();
	const ctrl = new AbortController();
	let processed = 0, cleanup = 0;
	const size = 12_000;
	doc.getFields = () => {
		setTimeout(() => ctrl.abort(), 0);
		return Array(size).fill({ getCode() { processed++; return valid; } });
	};
	doc.cleanup = () => cleanup++;
	await assert.rejects(read(base, ctrl), { reason: 'changed' });
	assert.ok(processed > 0 && processed < size);
	assert.equal(cleanup, 1);
});

test('cancellation or a host command during cleanup prevents publication and leaves the lock free', async () => {
	const { doc, host, read } = fixture();
	const ctrl = new AbortController();
	let closed = 0;
	doc.cleanup = async () => { closed++; ctrl.abort(); };
	await assert.rejects(read(base, ctrl), { reason: 'changed' });
	doc.cleanup = async () => { closed++; host.Integration.currentDoc = doc; };
	await assert.rejects(read(), { reason: 'busy' });
	delete host.Integration.currentDoc;
	doc.cleanup = () => closed++;
	assert.equal((await read()).totalCitedCount, 1);
	assert.equal(closed, 3);
});
