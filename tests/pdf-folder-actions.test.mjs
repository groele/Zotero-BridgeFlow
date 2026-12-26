import test from 'node:test';
import assert from 'node:assert/strict';
import { PdfFolderSectionController } from '../src/domains/pdf-reader/preview/pdf-folder-section.ts';

function fixture(attachment, success = true) {
  const writes = [];
  const controller = new PdfFolderSectionController({ prefs: { get: () => true } }, {
    clipboard: { copyFileToClipboard(path) { writes.push(path); return success; } },
  });
  const st = {
    selection: 1, selectedAttachment: attachment, controller: new AbortController(),
    copy: { disabled: false },
    status: { setAttribute(_, key) { this.key = key; }, removeAttribute() { delete this.key; } },
  };
  return { st, writes, copy: () => controller.copySelected(st) };
}

test('folder button copies the selected file without a second picker and prevents duplicate writes', async () => {
  const f = fixture({ getFilePathAsync: async () => 'D:/PDF/补充资料 2.pdf', fileExists: async () => true });
  await Promise.all([f.copy(), f.copy()]);
  assert.deepEqual(f.writes, ['D:/PDF/补充资料 2.pdf']);
  assert.equal(f.st.status.key, 'zbf-pdf-folder-copied');
  assert.equal(f.st.copy.disabled, false);
});

test('missing files, trashed attachments and clipboard failure never claim success', async () => {
  for (const att of [{}, { deleted: true }, { fileExists: async () => false }]) {
    const f = fixture(att.fileExists || att.deleted ? { ...att, getFilePath: () => 'x' } : att);
    await f.copy();
    assert.equal(f.st.status.key, 'zbf-pdf-folder-missing');
    assert.deepEqual(f.writes, []);
  }
  const f = fixture({ getFilePath: () => 'D:/a.pdf' }, false);
  await f.copy();
  assert.equal(f.st.status.key, 'zbf-pdf-folder-failed');
  assert.equal(f.st.copy.disabled, false);
});

test('switching files or destroying the pane cancels pending clipboard writes', async () => {
  for (const change of [st => st.selection++, st => st.controller.abort()]) {
    const f = fixture({ getFilePathAsync: async () => 'previous.pdf' });
    const pending = f.copy();
    change(f.st);
    await pending;
    assert.deepEqual(f.writes, []);
    assert.equal(f.st.status.key, undefined);
  }
});

import { resolveAllPdfAttachments } from '../src/domains/pdf-reader/preview/pdf-renderer.ts';
import { copyAttachment } from '../src/domains/pdf-reader/preview/pdf-file-actions.ts';

test('name and path use exact text, including literal percent escapes, without copying a file', async () => {
  const filename = '数据 %20 SI.pdf';
  const path = 'D:/paper files/' + filename;
  const { st } = fixture({ attachmentFilename: filename, getFilePathAsync: async () => path });
  const payloads = [];
  const clipboard = { writePayload(...args) { payloads.push(args); return true; } };
  for (const kind of ['name', 'path']) await copyAttachment(st, clipboard, () => true, kind);
  assert.deepEqual(payloads, [['', filename, true], ['', path, true]]);
  assert.equal(st.status.key, 'zbf-pdf-folder-path-copied');
});

test('disabling an action or trashing the attachment during lookup cancels the pending write', async () => {
  for (const mode of ['trash', 'disable']) {
    let enabled = true;
    const att = { getFilePath: () => 'x.pdf', fileExists: async () => {
      if (mode === 'trash') att.inTrash = true;
      else enabled = false;
      return true;
    } };
    const { st } = fixture(att);
    const calls = [];
    await copyAttachment(st, { writePayload: (...args) => calls.push(args) }, () => enabled, 'path');
    assert.deepEqual(calls, []);
    assert.equal(st.copy.disabled, false);
  }
});

test('overlapping attachment reads share one lookup, isolate results and refresh on the next call', async () => {
  let calls = 0;
  const att = { id: 123, attachmentFilename: 'main.pdf', isPDFAttachment: () => true };
  const item = { getBestAttachment: async () => { calls++; return att; } };
  const [a,b] = await Promise.all([resolveAllPdfAttachments(item), resolveAllPdfAttachments(item)]);
  assert.equal(calls, 1);
  assert.equal(a[0].id, 123);
  a[0].title = 'local edit';
  assert.notEqual(b[0].title, 'local edit');
  att.deleted = true;
  assert.deepEqual(await resolveAllPdfAttachments(item), []);
  assert.equal(calls, 2);
});

test('a failed attachment lookup is evicted before retry', async () => {
  let calls = 0;
  const item = { getAttachments() { if (!calls++) throw Error('transient'); return []; } };
  await assert.rejects(resolveAllPdfAttachments(item), /transient/);
  assert.deepEqual(await resolveAllPdfAttachments(item), []);
  assert.equal(calls, 2);
});

test('preview choice arriving during a slow list lookup wins over the old selection', async () => {
  const original = globalThis.Zotero;
  const pdf = id => ({ id, attachmentFilename: id + '.pdf', isPDFAttachment: () => true });
  const main = pdf(10), supplement = pdf(11);
  const pending = Promise.withResolvers();
  const item = { id: 1, getBestAttachment: () => pending.promise, getAttachments: () => [10,11] };
  const element = () => ({ setAttribute() {}, removeAttribute() {}, append() {} });
  const body = { ownerDocument: { createElementNS: element } };
  const controller = new PdfFolderSectionController({ prefs: { get: () => true } }, {});
  const st = { body, item, selection: 0, refreshRevision: 0, selectedAttachment: main,
    controller: new AbortController(), entries: [], actions: element(), btn: element(), copy: element(),
    meta: element(), status: element(), selectEl: element(), picker: element(), count: element(),
    extra: element(), more: element(), name: element(), path: element(), read: element() };
  controller.states.set(body, st);
  try {
    globalThis.Zotero = { Items: { getAsync: async () => [main, supplement] } };
    controller.updateState(body, item);
    await Promise.resolve();
    assert.equal(st.refreshPending, true);
    assert.equal(st.copy.disabled, true);
    st.pendingID = 11;
    controller.updateState(body, item);
    assert.equal(st.refreshRevision, 1);
    pending.resolve(main);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(st.selectedAttachment, supplement);
    assert.equal(st.meta.textContent, '11.pdf');
    assert.equal(st.copy.disabled, false);
  } finally {
    globalThis.Zotero = original;
  }
});
