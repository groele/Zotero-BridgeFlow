import test from 'node:test';
import assert from 'node:assert/strict';
import { NativeRuntime } from '../src/kernel/native-runtime.ts';
import { DragCiteController } from '../src/domains/word-cite/ipc/drag-cite-controller.ts';
import { prepareLibraryDrag, isCurrentDrag } from '../src/domains/word-cite/ipc/drag-selection.ts';
import { findCitationFieldIndex } from '../src/domains/word-cite/ipc/word-inserter.ts';
import { executeWordInsertItems } from '../src/domains/word-cite/word-cite-bus.ts';

const item = id => ({ id, isRegularItem: () => true });
const makeEvent = (payload = '2,1') => {
	const data = new Map([['zotero/item', payload], ['text/plain', 'text'], ['text/html', '<b>text</b>']]);
	return {
		target: {}, isTrusted: true,
		dataTransfer: {
			get types() { return [...data.keys()]; },
			getData: type => data.get(type) ?? '',
			setData: (type, value) => data.set(type, value),
			clearData: type => data.delete(type),
		},
	};
};

test('Drag validates the native payload, preserves host ordering and rejects stale or cancelled sources', () => {
	const selection = [item(1), item(2)];
	const event = makeEvent();
	const drag = prepareLibraryDrag(event, selection);
	assert.deepEqual(drag.ids, [2, 1]);
	assert.equal(event.dataTransfer.getData('zotero/item'), '2,1');
	assert.equal(event.dataTransfer.getData('text/plain'), '');
	assert.equal(event.dataTransfer.getData('text/html'), '');
	event.dataTransfer.dropEffect = 'none';
	assert.equal(isCurrentDrag(event, drag), true);
	for (const change of [{ target: {} }, { isTrusted: false }, { defaultPrevented: true },
		{ dataTransfer: null }, { dataTransfer: { mozUserCancelled: true } }]) {
		assert.equal(isCurrentDrag({ ...event, ...change }, drag), false);
	}
	assert.equal(isCurrentDrag(event, { ...drag, startedAt: Date.now() - 60_001 }), false);
	selection[1].deleted = true;
	assert.equal(isCurrentDrag(event, drag), false);
});

test('Mismatched, noncanonical, file and untrusted transfers keep native data', () => {
	const cases = ['', '1', '1,1', '2,3', '2,01', '0x2,1', '1,2,3', '2,1 '].map(makeEvent);
	for (const type of ['Files', 'application/x-moz-file', 'application/x-moz-file-promise']) {
		const file = makeEvent();
		file.dataTransfer.setData(type, 'file');
		cases.push(file);
	}
	cases.push({ ...makeEvent(), isTrusted: false });
	for (const e of cases) {
		assert.equal(prepareLibraryDrag(e, [item(1), item(2)]), null);
		assert.equal(e.dataTransfer.getData('text/plain'), 'text');
		assert.equal(e.dataTransfer.getData('text/html'), '<b>text</b>');
	}
	const failed = makeEvent();
	const set = failed.dataTransfer.setData;
	failed.dataTransfer.setData = (key, value) => { if (!value) throw Error('read-only'); set(key, value); };
	assert.equal(prepareLibraryDrag(failed, [item(1), item(2)]), null);
	assert.equal(failed.dataTransfer.getData('text/html'), '<b>text</b>');
});

function fixture() {
	const options = { 'modules.wordCite.enable': true, 'wordCite.dragCite.enable': true };
	const kernel = { runtime: new NativeRuntime(), prefs: { get: key => options[key] }, logger: { error() {} } };
	const win32 = {
		supportsNativeWin32: () => true, clearLastDroppedWordTarget() {},
		probeCursorWordDropTarget: () => ({ status: 'non-word' }),
	};
	const ctrl = new DragCiteController(kernel, win32);
	const view = () => {
		const listeners = new Map();
		const document = { addEventListener(type, fn, { signal }) {
			listeners.set(type, fn);
			signal.addEventListener('abort', () => listeners.delete(type));
		} };
		const itemsView = { onDragStart() { return true; }, getSelectedItems: () => [item(1), item(2)] };
		const original = itemsView.onDragStart;
		const win = { document, ZoteroPane: { itemsView } };
		ctrl.attachWindow(win);
		return { win, original, itemsView, listeners };
	};
	return { ctrl, win32, kernel, options, view };
}

test('Alt, Escape, internal drop, disabling and window disposal never resume a stale drag', () => {
	const { ctrl, view, options, kernel } = fixture();
	const a = view(), b = view();
	const alt = { ...makeEvent(), altKey: true };
	assert.equal(a.itemsView.onDragStart(alt), true);
	assert.equal(alt.dataTransfer.getData('text/plain'), 'text');
	assert.equal(ctrl.activeDrags.size, 0);
	options['wordCite.dragCite.enable'] = false;
	const untouched = makeEvent();
	a.itemsView.onDragStart(untouched);
	assert.equal(untouched.dataTransfer.getData('text/plain'), 'text');
	options['wordCite.dragCite.enable'] = true;
	const calls = [];
	ctrl.runInsert = items => { calls.push(items.map(i => i.id)); };
	const other = makeEvent();
	b.itemsView.onDragStart(other);
	for (const cancel of ['drop', 'keydown', 'dragstart']) {
		const event = makeEvent();
		a.itemsView.onDragStart(event);
		a.listeners.get(cancel)({ key: 'Escape' });
		a.listeners.get('dragend')(event);
	}
	assert.deepEqual(calls, []);
	b.listeners.get('dragend')(other);
	b.listeners.get('dragend')(other);
	assert.deepEqual(calls, [[2, 1]]);
	a.itemsView.onDragStart(other);
	ctrl.cancelDrags();
	a.listeners.get('dragend')(other);
	assert.equal(calls.length, 1);
	ctrl.detachWindow(a.win);
	assert.equal(a.itemsView.onDragStart, a.original);
	assert.equal(a.listeners.size, 0);
	assert.ok(b.listeners.size > 0);
	ctrl.disposeAll();
	assert.equal(b.listeners.size, 0);
	assert.equal(kernel.runtime.pendingPatchCount, 0);
});

test('Reserving before async lookup prevents queued writes and disposal cancels the request', async t => {
	const { ctrl, kernel } = fixture();
	const host = { dragCite: ctrl, kernel, isActive: () => true };
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; ctrl.disposeAll(); });
	const { promise, resolve } = Promise.withResolvers();
	let reads = 0;
	globalThis.Zotero = { Items: { getAsync: () => { reads++; return promise; } } };
	assert.equal((await executeWordInsertItems(host, [1, -2])).status, 'invalid-selection');
	const pending = executeWordInsertItems(host, [1, 2, 2]);
	assert.equal((await executeWordInsertItems(host, [2])).status, 'busy');
	assert.equal(await ctrl.handleDropEnd([item(1)]), 'busy');
	assert.equal(reads, 1);
	ctrl.disposeAll();
	resolve([item(2), item(1)]);
	assert.equal((await pending).status, 'cancelled');
	assert.equal((await executeWordInsertItems(host, [1, 3])).status, 'invalid-selection');
	assert.equal(reads, 2, 'lock is released');
});

test('Cached and appended fields skip linear equality calls, fallback still checks exact identity', async () => {
	let calls = 0;
	const fields = Array.from({ length: 5000 }, (_, i) => ({ i, equals(f) { calls++; return this.i === f.i; } }));
	assert.equal(await findCitationFieldIndex(fields, fields[4123], false), 4123);
	assert.equal(calls, 0);
	assert.equal(await findCitationFieldIndex(fields, { i: 4999 }, true), 4999);
	assert.equal(calls, 1);
	assert.equal(await findCitationFieldIndex(fields, { i: 17 }, true), 17);
	calls = 0;
	assert.equal(await findCitationFieldIndex(fields, { i: 7000 }, true), -1);
	assert.equal(calls, 5000);
});
