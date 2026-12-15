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
