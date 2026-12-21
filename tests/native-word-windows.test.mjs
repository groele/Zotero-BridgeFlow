import test from 'node:test';
import assert from 'node:assert/strict';
import { NativeWordWindows } from '../src/services/native-word-windows.ts';

test('Native probe fails closed, clears stale targets, and releases partially opened libraries', () => {
 const previousZotero = globalThis.Zotero;
 const previousChrome = globalThis.ChromeUtils;
 let closed = 0;
 try {
  globalThis.Zotero = { isWin: true };
  globalThis.ChromeUtils = { importESModule: () => ({ ctypes: {
   char16_t: {}, long: {}, StructType: class {},
   open(name) { if (name === 'kernel32.dll') throw Error('not available'); return { close() { closed++; } }; },
  } }) };
  const bridge = new NativeWordWindows();
  bridge.setLastDroppedWordTargetForTest('Document.docx - Word');
  assert.equal(bridge.probeCursorWordDropTarget().status, 'unknown');
  assert.equal(bridge.verifyDroppedWordTarget('Document.docx - Word'), false);
  assert.equal(closed, 1);
  bridge.dispose();
 } finally { globalThis.Zotero = previousZotero; globalThis.ChromeUtils = previousChrome; }
});

test('Failed native initialization is retried after cooldown and disposal resets it', () => {
 const beforeHost = globalThis.Zotero, beforeChrome = globalThis.ChromeUtils;
 let attempts = 0;
 try {
  globalThis.Zotero = { isWin: true };
  globalThis.ChromeUtils = { importESModule() { attempts++; throw Error('unavailable'); } };
  const bridge = new NativeWordWindows();
  assert.equal(bridge.probeForegroundWordTitle(), '');
  assert.equal(bridge.probeForegroundWordTitle(), '');
  assert.equal(attempts, 1);
  bridge.dispose();
  assert.equal(bridge.probeForegroundWordTitle(), '');
  assert.equal(attempts, 2);
 } finally { globalThis.Zotero = beforeHost; globalThis.ChromeUtils = beforeChrome; }
});

test('Incomplete window enumeration and truncated titles cannot establish uniqueness', () => {
 const previous = globalThis.Zotero;
 try {
  globalThis.Zotero = { isWin: true };
  const bridge = new NativeWordWindows();
  const pointer = { isNull: () => false };
  const buffer = { length: 1024, readString: () => 'Paper.docx - Word' };
  bridge.getApi = () => ({ findWindowEx: () => pointer, isWindowVisible: () => 1,
   getWindowText: () => 1023, titleBuffer: buffer });
  bridge.readForegroundWordTitle = () => 'Paper.docx - Word';
  bridge.isWinWordWindow = () => true;
  assert.deepEqual(bridge.probeWordWindowTitles().visibleTitles, []);
  assert.equal(bridge.readWindowTitle(bridge.getApi(), pointer), '');
  const api = bridge.getApi();
  api.getWindowText = () => 17;
  bridge.getApi = () => api;
  assert.deepEqual(bridge.probeWordWindowTitles().visibleTitles, [], 'enumeration never ended');
  bridge.setLastDroppedWordTargetForTest('Paper.docx - Word');
  assert.equal(bridge.verifyDroppedWordTarget(), false);
 } finally { globalThis.Zotero = previous; }
});

function windows() {
	const root = { key: '9007199254740992', pid: 42, name: 'OpusApp', title: 'Paper.docx - Word', isNull: () => false };
	const editor = { ...root, key: '123', name: '_WwG', parent: root };
	const second = { ...root, key: '9007199254740993', title: 'Notes.docx - Word' };
	const state = { opened: 0, closed: 0, root, editor, second, visible: [root, second], active: root, cursor: editor };
	const api = {
		ctypes: { cast: ptr => ({ value: ptr.key }), uint32_t: value => ({ value, address() { return this; } }) },
		POINT: () => ({ address() { return this; } }),
		getCursorPos: () => 1, windowFromPoint: () => state.cursor,
		getAncestor: (ptr, flag) => flag === 2 ? ptr.parent || ptr : ptr.parent,
		getForegroundWindow: () => state.active,
		getWindowThreadProcessId(ptr, pid) { pid.value = ptr.pid; return 1; },
		getWindowText(ptr, buf) { buf.value = ptr.title; return ptr.title.length; },
		getClassName(ptr, buf) { buf.value = ptr.name; return ptr.name.length; },
		isWindowVisible: () => 1,
		findWindowEx: (_parent, prev) => state.visible[state.visible.indexOf(prev) + 1],
		openProcess() { state.opened++; return root; }, closeHandle() { state.closed++; },
		queryFullProcessImageName: () => 1,
		pathBuffer: { length: 32768, readString: () => 'C:/Office/WINWORD.EXE' },
		titleBuffer: { length: 1024, readString() { return this.value; } },
	};
	const bridge = new NativeWordWindows();
	bridge.supportsNativeWin32 = () => true;
	bridge.getApi = () => api;
	return { state, bridge };
}

test('Only editing areas qualify and each process handle is closed once per snapshot', () => {
	const { state, bridge } = windows();
	state.cursor = { ...state.editor, name: 'Ribbon' };
	assert.equal(bridge.probeCursorWordDropTarget().status, 'outside-editor');
	state.cursor = state.editor;
	assert.equal(bridge.probeCursorWordDropTarget().status, 'word-confirmed');
	const before = state.opened;
	assert.equal(bridge.beginDropCommand(), true);
	assert.equal(state.opened - before, 1);
	assert.equal(bridge.beginDropCommand(), false, 'cannot reuse the same drop');
	assert.equal(bridge.verifyDroppedWordTarget(), true);
	assert.equal(state.opened - before, 2, 'process cache must not outlive one scan');
	assert.equal(state.closed, state.opened);
	bridge.clearLastDroppedWordTarget();
	assert.equal(bridge.verifyDroppedWordTarget(), false);
});

test('Window replacement, duplicate titles, second processes and missing targets all stop writes', () => {
	const { state, bridge } = windows();
	assert.equal(bridge.probeCursorWordDropTarget().status, 'word-confirmed');
	assert.equal(bridge.beginDropCommand(), true);
	state.second.title = 'PAPER.DOCX - Word';
	assert.equal(bridge.verifyDroppedWordTarget(), false);
	state.visible = [state.second];
	assert.equal(bridge.verifyDroppedWordTarget(), false);
	state.active = state.second;
	assert.equal(bridge.verifyDroppedWordTarget(), false, 'same title and process, different 64-bit handle');
	state.visible = [state.root, state.second];
	state.active = state.root;
	state.second.title = 'Notes.docx - Word';
	state.second.pid++;
	assert.equal(bridge.verifyDroppedWordTarget(), false);
	state.visible = [state.root];
	state.root.pid++;
	assert.equal(bridge.verifyDroppedWordTarget(), false);
	assert.equal(state.closed, state.opened);
});

test('Only a confirmed command may outlive the initial 15 second drop window', () => {
	const { bridge } = windows();
	bridge.probeCursorWordDropTarget();
	bridge.lastDroppedWordWindow.at -= 20000;
	assert.equal(bridge.beginDropCommand(), false);
	bridge.probeCursorWordDropTarget();
	assert.equal(bridge.beginDropCommand(), true);
	bridge.lastDroppedWordWindow.at -= 20000;
	assert.equal(bridge.verifyDroppedWordTarget(), true);
	bridge.lastDroppedWordWindow.at -= 41000;
	assert.equal(bridge.verifyDroppedWordTarget(), false);
});

function sourceForeground() {
	const { state, bridge } = windows();
	const api = bridge.getApi();
	const source = { ...state.root, pid: 777, key: '9', name: 'MozillaWindowClass', title: 'Zotero' };
	state.active = source;
	state.requests = [];
	api.getCurrentProcessId = () => 777;
	api.openProcess = (_flags, _inherit, pid) => pid === 777 ? source : state.root;
	api.queryFullProcessImageName = handle => handle === source ? 0 : 1;
	api.setForegroundWindow = target => { state.requests.push(target); state.active = target; return 1; };
	assert.equal(bridge.probeCursorWordDropTarget().status, 'word-confirmed');
	return { state, bridge, api };
}

test('A delayed handoff from Zotero activates only the captured editor even with a second same-process window', async () => {
	const { state, bridge } = sourceForeground();
	assert.equal(bridge.beginDropCommand(), false);
	assert.equal(bridge.dropFailure, 'focus');
	state.cursor = state.second;
	assert.equal(await bridge.prepareDropCommand(() => true), true);
	assert.deepEqual(state.requests, [state.root]);
	assert.equal(await bridge.prepareDropCommand(() => true), false);
});

test('A denied focus request never grants permission to write or loops activation', async () => {
	const { state, bridge, api } = sourceForeground();
	api.setForegroundWindow = target => { state.requests.push(target); return 0; };
	assert.equal(await bridge.prepareDropCommand(() => true), false);
	assert.equal(bridge.dropFailure, 'focus');
	assert.deepEqual(state.requests, [state.root]);
});

test('Focus recovery respects cancellation and target identity changes during the wait', async () => {
	for (const change of ['cancel', 'clear', 'switch', 'rename', 'duplicate', 'processes', 'otherApp']) {
		const { state, bridge, api } = sourceForeground();
		let current = true;
		const pending = bridge.prepareDropCommand(() => current);
		if (change === 'cancel') current = false;
		if (change === 'clear') bridge.clearLastDroppedWordTarget();
		if (change === 'switch') state.active = state.second;
		if (change === 'rename') state.root.title = 'Other.docx - Word';
		if (change === 'duplicate') state.second.title = state.root.title;
		if (change === 'processes') state.second.pid++;
		if (change === 'otherApp') api.getCurrentProcessId = () => 778;
		assert.equal(await pending, false, change);
		assert.deepEqual(state.requests, [], change);
		if (['duplicate', 'processes'].includes(change)) assert.equal(bridge.dropFailure, change);
	}
});

test('reactivateDroppedWordTarget refreshes expired drop timestamp and restores Word foreground after doc-prefs dialog', async () => {
	const { state, bridge } = sourceForeground();
	assert.equal(await bridge.prepareDropCommand(() => true), true);
	assert.equal(state.active, state.root);
	// Simulate Zotero doc-prefs dialog stealing focus and taking longer than 60s
	const source = { ...state.root, pid: 777, key: '9', name: 'MozillaWindowClass', title: 'Zotero' };
	state.active = source;
	bridge.lastDroppedWordWindow.at = Date.now() - 90_000;
	state.requests = [];
	assert.equal(await bridge.reactivateDroppedWordTarget(() => true), true);
	assert.deepEqual(state.requests, [state.root]);
	assert.equal(state.active, state.root);
	assert.equal(bridge.verifyDroppedWordTarget(), true);
});

test('watchAndRaiseProcessDialog elevates newly opened Zotero doc-prefs dialog to HWND_TOPMOST and reactivate retries transient Zotero focus reclaim', async () => {
	const { state, bridge, api } = sourceForeground();
	const zoteroMain = state.active;
	state.visible = [zoteroMain, state.root, state.second];
	const raised = [];
	api.setWindowPos = (hwnd, after, _x, _y, _cx, _cy, flags) => { raised.push({ hwnd, after, flags }); return 1; };
	api.bringWindowToTop = () => 1;
	api.hwndNoTopmost = -2;

	const stopWatch = bridge.watchAndRaiseProcessDialog();
	const docPrefsDialog = { ...zoteroMain, key: '999', title: 'Document Preferences' };
	// Simulate Gecko rendering integrationDocPrefs.xhtml >350ms after openWindow
	await new Promise(r => setTimeout(r, 360));
	state.visible = [docPrefsDialog, zoteroMain, state.root, state.second];
	api.setForegroundWindow = target => { state.active = target; return 1; };
	await new Promise(r => setTimeout(r, 55));
	stopWatch();

	assert.equal(raised.length, 3);
	assert.equal(raised[2].after, -2);
	assert.equal(raised[2].flags, 0x0013);
	assert.equal(raised[0].hwnd, docPrefsDialog);
	assert.equal(raised[0].after, -1);
	assert.equal(raised[0].flags, 0x0003);
	assert.equal(raised[1].flags, 0x0043);

	// Prepare drop (OpusApp windows only in mock findWindowEx), then simulate closing dialog reclaiming Zotero focus once
	state.visible = [state.root, state.second];
	state.active = zoteroMain;
	state.requests = [];
	assert.equal(await bridge.prepareDropCommand(() => true), true);
	state.active = zoteroMain;
	let attempts = 0;
	api.setForegroundWindow = target => {
		attempts++;
		state.requests.push(target);
		// Simulate dialog DestroyWindow reclaiming focus to Zotero on attempt 1, succeeding on attempt 2
		state.active = attempts === 1 ? zoteroMain : target;
		return 1;
	};
	assert.equal(await bridge.reactivateDroppedWordTarget(() => true), true);
	assert.equal(attempts, 2);
	assert.equal(state.active, state.root);
});

test('reactivateDroppedWordTarget recovers when no window owns the foreground after the dialog closes', async () => {
	const { state, bridge } = sourceForeground();
	assert.equal(await bridge.prepareDropCommand(() => true), true);
	state.active = null;
	state.requests = [];
	assert.equal(await bridge.reactivateDroppedWordTarget(() => true), true);
	assert.deepEqual(state.requests, [state.root]);
	assert.equal(state.active, state.root);
});
