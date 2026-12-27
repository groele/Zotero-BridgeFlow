import test from 'node:test';
import assert from 'node:assert/strict';
import { ResearchStore, parseResearch } from '../src/services/research-data-store.ts';
import { backupCenter, decodeBundle, encodeBundle } from '../src/domains/workspace/store/backup-center.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';

const root = '/research-restore';
const path = root + '/reading/research-data.json';
const rollback = root + '/reading/research-data.before-capture.json';
const base = { version: 1, rows: [], views: {}, revisions: {} };
const old = {
	project: 'P', item: '1:A', title: 'Paper', attachment: '1:B', page: '1', annotation: '1:C',
	field: '', value: '', unit: '', source: '', excerpt: 'Original · private comment', figure: '',
	claim: '', relation: '', reviewer: '', section: '', document: '',
};
const fresh = {
	...old, excerpt: 'Quote', interpretation: 'My private notes', filename: 'Main.pdf',
	capturedAt: '2026-12-26T09:30:00Z', pageLabel: '1',
};
const input = (rows = [fresh]) => ({ ...base, version: 2, rows });

function setup(t, initial = base) {
	const previous = { IOUtils: globalThis.IOUtils, ChromeUtils: globalThis.ChromeUtils, Zotero: globalThis.Zotero };
	t.after(() => Object.assign(globalThis, previous));
	const disk = new Map([[path, JSON.stringify(initial)]]);
	const control = { beforeWrite: async () => {} };
	globalThis.IOUtils = {
		exists: async key => disk.has(key),
		readUTF8: async key => disk.get(key),
		writeUTF8: async (key, value, options) => {
			if (options.noOverwrite && disk.has(key)) throw new Error('already exists');
			await control.beforeWrite(key);
			disk.set(key, value);
		},
	};
	const research = new ResearchStore(root);
	return { disk, research, control };
}

function blockNextWrite(control) {
	let release, start;
	const gate = new Promise(resolve => { release = resolve; });
	const wait = new Promise(resolve => { start = resolve; });
	control.beforeWrite = async key => {
		if (key !== path) return;
		control.beforeWrite = async () => {};
		start();
		await gate;
	};
	return { wait, release };
}

test('backup and restore share the capture queue and keep current row identities', async t => {
	const { research, control, disk } = setup(t);
	await research.ensureLoaded();
	const shared = research.value;
	const gate = blockNextWrite(control);
	const capture = research.changeRows(rows => [...rows, fresh]);
	await gate.wait;
	const snapshot = research.backupSnapshot();
	const added = { ...fresh, annotation: '1:NEW' };
	const restore = research.mergeBackup(input([{ ...fresh, interpretation: 'Stale' }, added]));
	gate.release();
	assert.ok(await capture);
	assert.deepEqual(parseResearch(await snapshot).rows, [fresh]);
	const report = await restore;
	assert.equal(report.added, 1);
	assert.equal(report.conflicts, 1);
	assert.equal(research.value, shared);
	assert.equal(research.value.rows[0], fresh);
	assert.deepEqual(parseResearch(disk.get(path)).rows, [fresh, added]);
	const retry = await research.mergeBackup(input([fresh, added]));
	assert.equal(retry.duplicates, 2);
	assert.equal(retry.added, 0);
});

test('conflicting imported snapshots cannot elect a winner by order and distinct projects or libraries survive', async t => {
	const { research, disk } = setup(t, { ...base, rows: [old] });
	const other = { ...fresh, annotation: '1:X' };
	const project = { ...fresh, project: 'Q' };
	const library = { ...fresh, item: '2:A', attachment: '2:B', annotation: '2:C' };
	const manual = { ...old, annotation: '' };
	const report = await research.mergeBackup(input([
		fresh, other, { ...other, excerpt: 'Modified' }, project, manual, library,
		Object.fromEntries(Object.entries(manual).reverse()),
	]));
	assert.equal(report.added, 3);
	assert.equal(report.conflicts, 3);
	assert.equal(report.duplicates, 1);
	assert.deepEqual(parseResearch(disk.get(path)).rows, [old, project, manual, library]);
	const original = JSON.stringify({ ...base, rows: [old] });
	assert.equal(disk.get(rollback), original);
	assert.equal(parseResearch(disk.get(path)).version, 2);
});

test('restore failure publishes neither rows nor metadata and a re-upgrade preserves both original v1 files', async t => {
	const before = { ...base, rows: [old], views: { one: 'original' } };
	const { research, disk, control } = setup(t, before);
	const earlier = JSON.stringify(base);
	disk.set(rollback, earlier);
	const incoming = { ...input([{ ...fresh, annotation: '1:X' }]),
		views: { one: 'new', imported: 'x' }, manuscriptTargets: [{ project: 'P', item: '1:A' }] };
	control.beforeWrite = async key => { if (key === path) throw new Error('disk full'); };
	assert.equal(await research.mergeBackup(incoming), null);
	assert.deepEqual(research.value, before);
	assert.equal(disk.get(path), JSON.stringify(before));
	assert.equal(disk.get(rollback), earlier);
	assert.ok([...disk].some(([key, raw]) => /before-capture\.\d+\.json$/.test(key) && raw === JSON.stringify(before)));
});

test('restoring a full revision list preserves local notes and reports conflicts', async t => {
	const entries = Array.from({ length: 30 }, (_, i) => ({ at: i, text: String(i) }));
	const { research, disk } = setup(t, { ...base, revisions: { '1:A': entries }, views: { test: 'current' } });
	const report = await research.mergeBackup({ ...base, revisions: { '1:A': [{ at: 50, text: 'incoming' }] },
		views: { test: 'different', new: 'imported' } });
	assert.equal(report.skippedRevisions, 1);
	assert.equal(report.viewConflicts, 1);
	assert.deepEqual(parseResearch(disk.get(path)).revisions['1:A'], entries);
	assert.deepEqual(research.value.views, { test: 'current', new: 'imported' });
});

test('a note history edit while restoring is preserved by the following queued save', async t => {
	const { research, control, disk } = setup(t);
	globalThis.Zotero = { Items: { get: () => ({ libraryID: 1, key: 'A' }) } };
	const gate = blockNextWrite(control);
	const restore = research.mergeBackup({ ...base, revisions: { '1:A': [{ at: 1, text: 'old' }] } });
	await gate.wait;
	research.remember(1, 'new');
	gate.release();
	assert.ok(await restore);
	await research.backupSnapshot();
	assert.deepEqual(parseResearch(disk.get(path)).revisions['1:A'].map(r => r.text), ['new', 'old']);
});

test('unknown local schema cannot become a verified empty backup or a restore target', async t => {
	const { research, disk } = setup(t, { version: 8, newerRecords: ['keep'] });
	const previous = disk.get(path);
	assert.equal(await research.backupSnapshot(), undefined);
	assert.equal(await research.mergeBackup(input()), null);
	assert.equal(disk.get(path), previous);
});

test('backup center reports skipped snapshots, retains incoming bytes and verifies the recovery copy', async t => {
	const { research, disk } = setup(t, { ...base, rows: [old] });
	const workspace = new WorkspaceStateStore({ get: () => '' }, { research });
	const names = ['export.json', 'import.json', 'recovery.json'];
	class Picker {
		returnOK = 0; modeOpen = 0; modeSave = 1; init() {}
		async show() { this.file = names.shift(); return 0; }
	}
	globalThis.ChromeUtils = { importESModule: () => ({ FilePicker: Picker }) };
	globalThis.Zotero = { File: { getContentsAsync: async key => disk.get(key), putContentsAsync: async (key, data) => disk.set(key, data) } };
	const notices = [];
	const win = { crypto: globalThis.crypto, TextEncoder, prompt: () => '5', alert: message => notices.push(message) };
	await backupCenter(win, workspace, false);
	const incoming = await decodeBundle(disk.get('export.json'), win);
	incoming.research = JSON.stringify(input([fresh, { ...fresh, annotation: '1:X' }]));
	const bytes = await encodeBundle(incoming, win);
	disk.set('import.json', bytes);
	await backupCenter(win, workspace, true);
	assert.equal(disk.get('import.json'), bytes);
	assert.deepEqual(parseResearch((await decodeBundle(disk.get('recovery.json'), win)).research).rows, [old]);
	assert.match(notices.at(-1), /Skipped 1 conflicting annotation snapshots/);
	assert.equal(parseResearch(disk.get(path)).rows.length, 2);
});

test('new text snapshots require consistent library references and a physical page, without restricting manual or image notes', async t => {
	const { research, disk } = setup(t);
	for (const patch of [{ item: '' }, { attachment: '' }, { annotation: '' }, { annotation: '2:C' },
		{ page: '-3' }, { page: '1.5' }, { page: '999999999999999999' }, { item: '1:C' }, { project: ' ' }]) {
		const malformed = input([{ ...fresh, ...patch }]);
		assert.throws(() => parseResearch(JSON.stringify(malformed)));
		assert.equal(await research.mergeBackup(malformed), null);
		assert.equal(await research.changeRows(() => malformed.rows), false);
	}
	assert.deepEqual(JSON.parse(disk.get(path)), base);
	const manual = { ...old, item: '', attachment: '', annotation: '', page: '' };
	const images = [{ ...manual, figureNote: 'figure', figure: 'Fig. 1' }, { ...fresh, excerpt: '' }];
	assert.deepEqual(parseResearch(JSON.stringify({ ...base, rows: [manual] })).rows, [manual]);
	assert.deepEqual(parseResearch(JSON.stringify(input(images))).rows, images);
});

test('read-only fallback and failed clears retain the visible revision history', async t => {
	const history = { '1:A': [{ at: 1, text: 'keep' }] };
	const { research, disk, control } = setup(t, { ...base, revisions: history });
	disk.set(root + '/reading/research-data.bak.json', disk.get(path));
	const read = globalThis.IOUtils.readUTF8;
	globalThis.IOUtils.readUTF8 = async key => { if (key === path) throw Error('read failed'); return read(key); };
	await research.ensureLoaded();
	assert.equal(research.isReadOnly(), true);
	assert.equal(await research.clearRevisions(), false);
	globalThis.Zotero = { Items: { get: () => ({ libraryID: 1, key: 'A' }) } };
	research.remember(1, 'no write');
	assert.deepEqual(research.value.revisions, history);
	globalThis.IOUtils.readUTF8 = read;
	await research.load();
	control.beforeWrite = async () => { throw Error('disk full'); };
	assert.equal(await research.clearRevisions(), false);
	assert.deepEqual(research.value.revisions, history);
	control.beforeWrite = async () => {};
	const gate = blockNextWrite(control);
	const clear = research.clearRevisions();
	await gate.wait;
	research.remember(1, 'newer');
	gate.release();
	assert.equal(await clear, true);
	await research.backupSnapshot();
	assert.deepEqual(parseResearch(disk.get(path)).revisions['1:A'].map(e => e.text), ['newer']);
});

test('only committed manuscript requirements reach the revision panel, including after failed writes or restore', async t => {
	const first = [{ project: 'P', item: '1:A' }];
	const incoming = [{ project: 'Q', item: '1:B' }];
	const { control, research } = setup(t, { ...base, manuscriptTargets: first });
	assert.equal(research.savedTargets(), undefined);
	await research.ensureLoaded();
	const published = research.savedTargets();
	assert.deepEqual(published, first);
	assert.throws(() => { published[0].item = '2:OTHER'; });
	const events = [];
	const stop = research.onTargetsChanged(() => events.push(research.savedTargets()));
	research.value.manuscriptTargets = [];
	const gate = blockNextWrite(control);
	const saving = research.save();
	await gate.wait;
	assert.equal(research.savedTargets(), published);
	gate.release();
	assert.equal(await saving, true);
	assert.deepEqual(events, [[]]);
	assert.ok(await research.mergeBackup({ ...base, manuscriptTargets: incoming }));
	assert.deepEqual(research.savedTargets(), incoming);
	assert.equal(events.length, 2);
	control.beforeWrite = async key => { if (key === path) throw Error('Disk unavailable'); };
	research.value.manuscriptTargets = first;
	assert.equal(await research.save(), false);
	assert.deepEqual(research.savedTargets(), incoming);
	assert.equal(events.length, 2);
	stop();
	control.beforeWrite = async () => {};
	assert.equal(await research.save(), true);
	assert.equal(events.length, 2);
	assert.deepEqual(research.savedTargets(), first);
});
