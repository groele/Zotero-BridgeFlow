import test from 'node:test';
import assert from 'node:assert/strict';
import { ResearchStore, parseResearch } from '../src/services/research-data-store.ts';
import { evidenceCapture } from '../src/domains/workspace/research/evidence-capture.ts';
import { csv, evidenceMarkdown } from '../src/domains/workspace/research/evidence-export.ts';
import { checkEvidenceSource, makeEvidence, searchPapers, sources } from '../src/domains/workspace/research/sources.ts';

const root = '/bridge-evidence';
const path = root + '/reading/research-data.json';
const recovery = root + '/reading/research-data.before-capture.json';
const tEn = (zh, en) => en;
const blank = { version: 1, rows: [], views: {}, revisions: {} };

function setup(t) {
	const old = { IOUtils: globalThis.IOUtils, Zotero: globalThis.Zotero };
	t.after(() => Object.assign(globalThis, old));
	const disk = new Map();
	let failPath = '';
	let stat = { size: 500, lastModified: 5 };
	globalThis.IOUtils = {
		exists: async key => disk.has(key),
		readUTF8: async key => disk.get(key),
		writeUTF8: async (key, value) => {
			if (key === failPath) throw new Error('Disk full');
			disk.set(key, value);
		},
		stat: async () => stat,
	};
	const items = [];
	for (const libraryID of [1, 2]) {
		const id = libraryID * 10;
		const paper = { id, key: 'P', libraryID, isRegularItem: () => true, getField: () => 'Paper', getAttachments: () => [id + 1] };
		const pdf = { id: id + 1, key: 'A', libraryID, parentItemID: id, isPDFAttachment: () => true,
			attachmentFilename: 'supplement.pdf', getFilePathAsync: async () => 'supplement.pdf', fileExists: async () => true };
		const ann = { id: id + 2, key: 'B', libraryID, parentItemID: id + 1, annotationType: 'underline',
			annotationText: '1550 meV · "unmodified"', annotationComment: 'private', annotationPageLabel: 'S4', annotationPosition: '{"pageIndex":5}' };
		pdf.getAnnotations = () => [ann];
		items.push(paper, pdf, ann);
	}
	const opened = [];
	globalThis.Zotero = {
		Items: { get: id => items.find(item => item.id === id), getByLibraryAndKey: (libraryID, key) => items.find(i => i.libraryID === libraryID && i.key === key) },
		Reader: { open: async (...args) => { opened.push(args); return true; } },
	};
	function window(...replies) {
		const prompts = [];
		const documentElement = { appendChild: node => { win.notice = node; } };
		const win = {
			AbortController, setTimeout: () => 1, clearTimeout: () => {}, addEventListener: () => {},
			prompt: text => { prompts.push(text); return replies.shift(); },
			prompts, confirm: () => true, notice: null,
			document: {
				documentElement,
				createElementNS: (_, tag) => ({
					tag, children: [], style: {}, dataset: {}, setAttribute() {},
					addEventListener(name, fn, { signal }) { if (name === 'click') this.click = () => !signal.aborted && fn(); },
					appendChild(node) { this.children.push(node); },
					remove() { if (win.notice === this) win.notice = null; },
				}),
			},
			action: name => win.notice?.children.find(btn => btn.dataset.action === name),
		};
		return win;
	}
	const research = new ResearchStore(root);
	const revealed = [];
	const disabled = new Set();
	const store = { research };
	const controller = evidenceCapture({ prefs: { get: key => !disabled.has(key) } }, store, (win, row) => revealed.push(row));
	t.after(() => controller.dispose());
	return { store, items, opened, window, research, disk, controller, revealed, disabled,
		fail: key => { failPath = key; }, replaceFile: () => { stat = { size: 900, lastModified: 6 }; } };
}

test('strict migration preserves original legacy bytes and never classifies a mixed comment as a quote', async t => {
	const { items, window, disk, controller, research } = setup(t);
	const legacy = { ...makeEvidence('Old', items[0]), excerpt: 'quote · private — never split', reviewer: 'confidential' };
	const raw = JSON.stringify({ ...blank, rows: [legacy], revisions: { '1:P': [{ at: 15, text: 'kept' }] }, views: { v: 'x' } });
	disk.set(path, raw);
	const win = window('New');
	assert.equal(await controller.captureAnnotation(win, 12), true);
	assert.equal(disk.get(recovery), raw);
	const restored = parseResearch(disk.get(path));
	assert.equal(restored.version, 2);
	assert.deepEqual(restored.rows[0], legacy);
	assert.deepEqual(restored.revisions, JSON.parse(raw).revisions);
	assert.deepEqual(restored.views, { v: 'x' });
	const entry = restored.rows[1];
	assert.equal(entry.excerpt, items[2].annotationText);
	assert.equal(entry.interpretation, 'private');
	assert.equal(entry.filename, 'supplement.pdf');
	assert.equal(entry.page, '6');
	assert.equal(entry.pageLabel, 'S4');
	assert.equal(entry.fileStamp, '500/5');
	assert.ok(Date.parse(entry.capturedAt));
	assert.throws(() => parseResearch(JSON.stringify({ ...restored, version: 1 })));
	for (const exported of [csv(restored.rows), evidenceMarkdown(restored.rows, false, tEn)]) {
		assert.doesNotMatch(exported, /private|confidential|never split/);
		assert.match(exported, /1550 meV/);
		assert.match(exported, /legacyMixedNotes|Legacy mixed excerpt/);
	}
	for (const exported of [csv(restored.rows, true), evidenceMarkdown(restored.rows, true, tEn)]) {
		assert.match(exported, /private/);
		assert.match(exported, /never split/);
		assert.match(exported, /interpretation/);
	}
	assert.deepEqual(restored, research.value);
});

test('unsupported or malformed files remain untouched even with an older valid backup', async t => {
	const { disk } = setup(t);
	for (const raw of ['{"version":9}', '{"version":1,"secret":42}', 'broken']) {
		disk.set(path, raw);
		disk.set(root + '/reading/research-data.bak.json', JSON.stringify(blank));
		const store = new ResearchStore(root);
		await store.ensureLoaded();
		assert.equal(store.isReadOnly(), true);
		assert.equal(await store.save(), false);
		assert.equal(await store.changeRows(() => []), false);
		assert.equal(disk.get(path), raw);
	}
});

test('concurrent windows deduplicate atomically, keep targets per library and re-prompt if invalidated', async t => {
	const { window, research, disk, controller, revealed } = setup(t);
	const a = window('First', 'Second', 'Other library', null);
	const b = window('First', 'Next');
	assert.deepEqual(await Promise.all([controller.captureAnnotation(a, 12), controller.captureAnnotation(b, 12)]), [true, true]);
	assert.equal(research.value.rows.length, 1);
	assert.equal(revealed.length, 1);
	assert.equal(revealed[0], research.value.rows[0]);
	assert.equal(await controller.captureAnnotation(a, 12, true), true);
	assert.equal(controller.getEvidenceProject(a, 1), 'Second');
	assert.equal(controller.getEvidenceProject(b, 1), 'First');
	assert.equal(controller.getEvidenceProject(a, 2), undefined);
	assert.equal(await controller.captureAnnotation(a, 22), true);
	assert.doesNotMatch(a.prompts.at(-1), /First|Second/);
	assert.equal(controller.getEvidenceProject(a, 2), 'Other library');
	assert.equal(parseResearch(disk.get(path)).rows.length, 3);
	assert.equal(await controller.captureAnnotation(a, 12, true), false);
	assert.equal(controller.getEvidenceProject(a, 1), 'Second');
	await research.changeRows(rows => rows.filter(r => r.project !== 'First'));
	assert.equal(controller.getEvidenceProject(b, 1), undefined);
	assert.equal(await controller.captureAnnotation(b, 12), true);
	assert.equal(controller.getEvidenceProject(b, 1), 'Next');
});

test('both snapshot and primary write failures keep the unsaved draft and provide retry; only unedited additions can be undone', async t => {
	const { window, disk, research, controller, fail, items } = setup(t);
	const win = window('Lab', 'Lab');
	fail(recovery);
	assert.equal(await controller.captureAnnotation(win, 12), false);
	assert.equal(research.value.rows.length, 0);
	assert.equal(disk.has(path), false);
	assert.ok(win.action('retry'));
	fail(path);
	await win.action('retry').click();
	assert.equal(research.value.rows.length, 0);
	items[2].annotationComment = 'subsequent change';
	fail('');
	await win.action('retry').click();
	assert.equal(research.value.rows[0].interpretation, 'private');
	fail(path);
	await win.action('undo').click();
	assert.equal(research.value.rows.length, 1);
	fail('');
	await win.action('undo').click();
	assert.deepEqual(parseResearch(disk.get(path)).rows, []);
	assert.equal(await controller.captureAnnotation(win, 12), true);
	await research.changeRows(rows => rows.map(r => ({ ...r, claim: 'in use' })));
	await win.action('undo').click();
	assert.equal(parseResearch(disk.get(path)).rows[0].claim, 'in use');
});

test('switching off capture during file validation or after saving cancels pending work and closes notices', async t => {
	const { window, items, research, controller, disabled } = setup(t);
	const win = window('Lab', 'Lab');
	items[1].fileExists = async () => { disabled.add('workspace.research.capture'); return true; };
	assert.equal(await controller.captureAnnotation(win, 12), false);
	assert.equal(research.value.rows.length, 0);
	items[1].fileExists = async () => true;
	disabled.clear();
	assert.equal(await controller.captureAnnotation(win, 12), true);
	const undo = win.action('undo');
	controller.reset();
	assert.equal(win.notice, null);
	assert.equal(controller.getEvidenceProject(win, 1), undefined);
	await undo.click();
	assert.equal(research.value.rows.length, 1);
});

test('source checks reject substitution, ask before page fallback and never auto-open an alternative location', async t => {
	const { window, items, opened, controller, research, replaceFile } = setup(t);
	const win = window('Lab');
	await controller.captureAnnotation(win, 12);
	const row = research.value.rows[0];
	const api = sources(win);
	await api.jump(row);
	assert.deepEqual(opened[0], [11, { annotationID: 'B' }, { openInWindow: false }]);
	items[2].parentItemID = 999;
	await assert.rejects(api.jump(row));
	items[2].parentItemID = 11;
	items[2].annotationText = 'changed';
	assert.equal(await checkEvidenceSource(row, api), 'changed');
	win.confirm = () => false;
	await assert.rejects(api.jump(row));
	items[2].deleted = true;
	await assert.rejects(api.jump(row));
	assert.equal(opened.length, 1);
	win.confirm = () => true;
	await api.jump(row);
	assert.deepEqual(opened.at(-1)[1], { pageIndex: 5 });
	await api.jump(row, () => false);
	replaceFile();
	await assert.rejects(api.jump(row));
	assert.equal(opened.length, 2);
});

test('comment-only annotations are searchable in the desk, never silently saved as quotations', async t => {
	const { window, items, controller, research } = setup(t);
	const win = window('Lab');
	items[2].annotationText = '';
	assert.equal(await controller.captureAnnotation(win, 12), false);
	const result = await searchPapers([items[0]], sources(win), { getItemRemark: () => '' }, 'private', new AbortController().signal, () => {});
	assert.equal(result.out[0].excerpt, '');
	assert.equal(result.out[0].interpretation, 'private');
	assert.equal(research.value.rows.length, 0);
	assert.equal(win.prompts.length, 0);
});

import { buildVisualFigureItems } from '../src/domains/workspace/research/figure-gallery-model.ts';
import { saveVisualFigureEdit, removeVisualFigureItem } from '../src/domains/workspace/research/figure-gallery-detail-loader.ts';
import { buildFiguresMarkdownDigest } from '../src/domains/workspace/research/figure-gallery-export.ts';
import { exportFiguresMarkdown } from '../src/domains/workspace/research/figure-library.ts';

test('figure gallery stores interpretation separately, rejects stale edits and never deletes a captured quotation', async t => {
	const { window, items, research, controller, disk, fail } = setup(t);
	const win = window('Lab');
	await controller.captureAnnotation(win, 12);
	await research.changeRows(rows => rows.map(r => ({ ...r, figure: 'Fig. 3' })));
	const store = { research, figureBookmarks: { list: () => [] } };
	const [item] = buildVisualFigureItems(store);
	const [otherWindow] = buildVisualFigureItems(store);
	assert.equal(item.caption, items[2].annotationText);
	assert.equal(item.note, 'private');
	assert.equal(item.hasEvidenceFields, true);
	const patch = { figure: 'Fig. 3', category: 'Spectra', note: 'my conclusion' };
	let callbacks = 0;
	const notify = () => { callbacks++; };
	fail(path);
	assert.equal(await saveVisualFigureEdit(item, patch, store, notify), false);
	assert.equal(research.value.rows[0].interpretation, 'private');
	fail('');
	assert.equal(await saveVisualFigureEdit(item, patch, store, notify), true);
	assert.equal(await saveVisualFigureEdit(otherWindow, patch, store, notify), false);
	assert.equal(await saveVisualFigureEdit(item, { ...patch, note: 'confirmed' }, store, notify), true);
	assert.equal(await removeVisualFigureItem({ ...item, hasEvidenceFields: false }, store, notify), false);
	assert.equal(callbacks, 2);
	const [row] = parseResearch(disk.get(path)).rows;
	assert.equal(row.excerpt, items[2].annotationText);
	assert.equal(row.interpretation, 'confirmed');
	const legacy = { ...makeEvidence('Lab', items[0]), figure: 'Fig. 9', excerpt: 'old mixed' };
	await research.changeRows(rows => [...rows, legacy]);
	const views = buildVisualFigureItems(store);
	const optedIn = exportFiguresMarkdown(research.value.rows, sources(win), false, true);
	assert.match(optedIn, /My interpretation · confirmed/);
	assert.match(optedIn, /Legacy mixed excerpt and notes · old mixed/);
	for (const md of [buildFiguresMarkdownDigest(views), exportFiguresMarkdown(research.value.rows, sources(win), false)]) {
		assert.match(md, /1550 meV/);
		assert.doesNotMatch(md, /confirmed|old mixed/);
		assert.match(md, /Legacy mixed/);
	}
});

test('deleting a standalone figure in parallel with a capture keeps the new quote without reviving the deleted row', async t => {
	const { window, items, research, controller, disk } = setup(t);
	await research.ensureLoaded();
	const legacy = { ...makeEvidence('Lab', items[0]), figure: 'Fig. 1', excerpt: 'Old' };
	await research.changeRows(() => [legacy]);
	const store = { research, figureBookmarks: { list: () => [] } };
	const [item] = buildVisualFigureItems(store);
	const [captured, removed] = await Promise.all([
		controller.captureAnnotation(window('Lab'), 12),
		removeVisualFigureItem(item, store, () => {}),
	]);
	assert.equal(captured, true);
	assert.equal(removed, true);
	assert.equal(research.value.rows.length, 1);
	assert.equal(research.value.rows[0].annotation, '1:B');
	assert.deepEqual(parseResearch(disk.get(path)), research.value);
});

test('read-only and migration transitions block in-flight captures and undo until storage is writable', async t => {
	const { store, items, disk, controller, window } = setup(t);
	const win = window('A');
	items[1].fileExists = async () => { store.readOnlyGuard = true; return true; };
	assert.equal(await controller.captureAnnotation(win, 12), false);
	assert.equal(disk.has(path), false);
	store.readOnlyGuard = false;
	items[1].fileExists = async () => true;
	await win.action('retry').click();
	assert.equal(parseResearch(disk.get(path)).rows.length, 1);
	store.legacyMigrationPending = true;
	await win.action('undo').click();
	assert.equal(parseResearch(disk.get(path)).rows.length, 1);
	store.legacyMigrationPending = false;
	await win.action('undo').click();
	assert.equal(parseResearch(disk.get(path)).rows.length, 0);
});

test('out-of-order capture completion never changes a newer project selection', async t => {
	const { items, research, controller, window } = setup(t);
	const win = window('A', 'B');
	const started = Promise.withResolvers(), gate = Promise.withResolvers();
	items[1].fileExists = async () => { started.resolve(); await gate.promise; return true; };
	const pending = controller.captureAnnotation(win, 12);
	await started.promise;
	items[1].fileExists = async () => true;
	assert.equal(await controller.captureAnnotation(win, 12, true), true);
	const undo = win.action('undo');
	gate.resolve();
	assert.equal(await pending, true);
	assert.equal(controller.getEvidenceProject(win, 1), 'B');
	assert.deepEqual(research.value.rows.map(r => r.project), ['B', 'A']);
	assert.equal(win.action('undo'), undo);
});

test('failed captures stay retryable across unrelated feedback and project changes without switching back', async t => {
	const { controller, window, fail, items, research } = setup(t);
	const win = window('A', 'B');
	fail(path);
	assert.equal(await controller.captureAnnotation(win, 12), false);
	fail('');
	assert.equal(await controller.captureAnnotation(win, 999), false);
	assert.ok(win.action('retry'));
	items[2].annotationComment = 'revised';
	assert.equal(await controller.captureAnnotation(win, 12, true), true);
	await win.action('retry').click();
	assert.deepEqual(research.value.rows.map(r => r.interpretation), ['revised', 'private']);
	assert.equal(controller.getEvidenceProject(win, 1), 'B');
	assert.equal(win.action('retry'), undefined);
});
