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
