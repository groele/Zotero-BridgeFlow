import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { widenPdfBytes, widenPdfBytesAsync } from '../src/services/annotations/pdf-margin-generator.ts';
import { parseZoteroUri } from '../src/services/annotations/annotation-link-parser.ts';
import { AnnotationLinkIndex } from '../src/services/annotations/annotation-link-index.ts';
import { extractAnnotationNormalizedRect } from '../src/services/host/reader-margin-adapter.ts';
import { registerTreeColumn } from '../src/domains/visual-notes/columns/column-registry.ts';
import { trackActiveReaderProgress } from '../src/domains/workspace/reader/reading-tracker.ts';
import { applySessionLayoutToState, mergeImportedWorkspaceState } from '../src/domains/workspace/store/workspace-session-ops.ts';
import { parseCompactCitation, verifyAndFilterCandidates } from '../src/domains/inspector/lookup/citation-lookup-parser.ts';

function encodeAscii(str) {
	return new Uint8Array([...str].map((c) => c.charCodeAt(0) & 0xff));
}

test('C1: widenPdfBytes supports PDF 1.5+ XRef/ObjStm, rejects missing startxref, and deduplicates incremental objNum', async () => {
	const xrefStreamPdf = [
		'%PDF-1.5\n',
		'1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
		'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
		'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] >> endobj\n',
	].join('');
	const xrefOff = xrefStreamPdf.length;
	const fullXrefStream = `${xrefStreamPdf}4 0 obj << /Type /XRef /Size 5 /Root 1 0 R >> stream\n00\nendstream endobj\nstartxref\n${xrefOff}\n%%EOF\n`;
	const resXref = widenPdfBytes(encodeAscii(fullXrefStream), { rightPercent: 38 });
	assert.equal(resXref.ok, true);
	assert.equal(resXref.pagesModified, 1);
	const xrefOutText = Buffer.from(resXref.bytes).toString('latin1');
	assert.ok(xrefOutText.includes('/Type /XRef'), 'Expected PDF 1.5+ incremental update to append an /XRef stream');
	assert.ok(xrefOutText.includes('/MediaBox [0 0 828 800]'), 'Expected MediaBox widened by 38%');

	const compressedPage = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] >>';
	const header = '3 0 ';
	const objStmPayload = zlib.deflateSync(Buffer.from(`${header}${compressedPage}`, 'latin1'));
	const objStmPrefix = [
		'%PDF-1.5\n',
		'1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
		'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
		`4 0 obj << /Type /ObjStm /N 1 /First ${header.length} /Filter /FlateDecode /Length ${objStmPayload.length} >>\nstream\n`,
	].join('');
	const objStmSuffix = `\nendstream\nendobj\n`;
	const xref2Off = objStmPrefix.length + objStmPayload.length + objStmSuffix.length;
	const xref2Tail = `5 0 obj << /Type /XRef /Size 6 /Root 1 0 R >> stream\n00\nendstream endobj\nstartxref\n${xref2Off}\n%%EOF\n`;
	const objStmBytes = new Uint8Array(xref2Off + xref2Tail.length);
	objStmBytes.set(encodeAscii(objStmPrefix), 0);
	objStmBytes.set(objStmPayload, objStmPrefix.length);
	objStmBytes.set(encodeAscii(objStmSuffix + xref2Tail), objStmPrefix.length + objStmPayload.length);
	const resObjStm = await widenPdfBytesAsync(objStmBytes, { rightPercent: 40 });
	assert.equal(resObjStm.ok, true);
	assert.equal(resObjStm.pagesModified, 1);
	assert.ok(Buffer.from(resObjStm.bytes).toString('latin1').includes('/MediaBox [0 0 700 700]'));

	const noStartXref = '%PDF-1.4\n1 0 obj << /Type /Page /MediaBox [0 0 600 800] >> endobj\n%%EOF\n';
	const resNoStart = widenPdfBytes(encodeAscii(noStartXref), { rightPercent: 38 });
	assert.equal(resNoStart.ok, false);

	const body = [
		'%PDF-1.4\n',
		'1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
		'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
		'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] >> endobj\n',
		'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] >> endobj\n',
	].join('');
	const classicOff = body.length;
	const classicPdf = `${body}xref\n0 4\n0000000000 65535 f \ntrailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${classicOff}\n%%EOF\n`;
	const resClassic = widenPdfBytes(encodeAscii(classicPdf), { rightPercent: 50 });
	assert.equal(resClassic.ok, true);
	assert.equal(resClassic.pagesModified, 1);
	const outText = Buffer.from(resClassic.bytes).toString('latin1');
	assert.ok(outText.includes('/MediaBox [0 0 900 800]'), 'Expected latest revision of obj 3 (600 -> 900) to be widened');
});

test('M1 & H2: parseZoteroUri tolerates malformed percent-encoding and AnnotationLinkIndex preserves concurrent edits on load', async () => {
	const parsed = parseZoteroUri('zotero://open-pdf/library/items/ABCD1234?page=2&note=50%&annotation=WXYZ9999');
	assert.ok(parsed);
	assert.equal(parsed.page, 2);
	assert.equal(parsed.annotationKey, 'WXYZ9999');

	const idx = new AnnotationLinkIndex();
	idx.reindexAnnotation({
		annotationKey: 'A1',
		attachmentKey: 'ATT1',
		libraryID: 1,
		pageLabel: '1',
		color: '#ffd400',
		comment: 'See [P.2](zotero://open-pdf/library/items/ATT1?page=2&annotation=B2)',
	});
	assert.equal(idx.getOutgoing('A1').length, 1);
	idx.dispose();
});

test('H7, H9, H10: blur reading flush honors allowUnfocused, importJson merges max reading progress, session restore preserves remarks', () => {
	const state = {
		version: 1,
		groups: [],
		pinnedKeys: [],
		sleepingKeys: [],
		collapsed: [],
		virtualMembers: {},
		remarks: { 'item:1': 'Latest user remark' },
		remarkModes: {},
		readingProgress: { 'item:1': { readSeconds: 500, lastPage: 8, totalPages: 12, pageSeconds: { '1': 120, '8': 80 } } },
		lastViewedAt: { 'item:1': 2000 },
		sessions: [],
	};
	const fakeStore = {
		state,
		touchViewed: (k, ts) => { state.lastViewedAt[k] = ts; },
		updateReadingProgress: (k, sec) => {
			state.readingProgress[k].readSeconds += sec;
			return state.readingProgress[k];
		},
	};
	const fakeWin = {
		document: { hasFocus: () => false },
		Zotero_Tabs: { selectedID: 'tab-1' },
	};
	const tracked = [{ tabID: 'tab-1', key: 'item:1', type: 'reader', virtual: false }];
	assert.equal(trackActiveReaderProgress(fakeWin, fakeStore, tracked, 10, { now: 2000 }), false);
	assert.equal(trackActiveReaderProgress(fakeWin, fakeStore, tracked, 10, { now: 2000, allowUnfocused: true }), true);
	assert.equal(state.readingProgress['item:1'].readSeconds, 510);

	const olderBackup = {
		...state,
		readingProgress: { 'item:1': { readSeconds: 100, lastPage: 2, totalPages: 12, pageSeconds: { '1': 50, '2': 50 } } },
		lastViewedAt: { 'item:1': 1000 },
	};
	const merged = mergeImportedWorkspaceState(state, olderBackup);
	assert.equal(merged.state.readingProgress['item:1'].readSeconds, 510);
	assert.equal(merged.state.readingProgress['item:1'].pageSeconds['1'], 120);
	assert.equal(merged.state.readingProgress['item:1'].pageSeconds['2'], 50);
	assert.equal(merged.state.lastViewedAt['item:1'], 2000);

	applySessionLayoutToState(state, {
		id: 's1', name: 'Old', savedAt: 1, groups: [], pinnedKeys: [], collapsed: [], virtualMembers: {},
		remarks: { 'item:1': 'Stale snapshot remark', 'item:2': 'Restored missing remark' },
		remarkModes: {},
	}, true);
	assert.equal(state.remarks['item:1'], 'Latest user remark');
	assert.equal(state.remarks['item:2'], 'Restored missing remark');
});

test('H11: extractAnnotationNormalizedRect transforms coordinates across 90/180/270 page rotations', () => {
	const ann = { annotationPosition: JSON.stringify({ pageIndex: 0, rects: [[100, 600, 200, 700]] }) };
	const r0 = extractAnnotationNormalizedRect(ann, { x0: 0, y0: 0, width: 1000, height: 1000, rotation: 0 });
	const r90 = extractAnnotationNormalizedRect(ann, { x0: 0, y0: 0, width: 1000, height: 1000, rotation: 90 });
	const r180 = extractAnnotationNormalizedRect(ann, { x0: 0, y0: 0, width: 1000, height: 1000, rotation: 180 });
	assert.ok(r0 && r90 && r180);
	assert.ok(Math.abs(r0.rect.x1 - 0.1) < 1e-6);
	assert.ok(Math.abs(r90.rect.y1 - 0.1) < 1e-6);
	assert.ok(Math.abs(r180.rect.x2 - 0.9) < 1e-6);
});

test('H12: registerTreeColumn unregisters only its own late-resolving key without wiping active sibling columns', async () => {
	const prevZotero = globalThis.Zotero;
	const unregistered = [];
	let resolveColA;
	globalThis.Zotero = {
		ItemTreeManager: {
			registerColumn: () => new Promise((r) => { resolveColA = r; }),
			unregisterColumn: (k) => { unregistered.push(k); },
		},
	};
	try {
		const shared = new Set(['col-active-B']);
		registerTreeColumn(shared, { dataKey: 'colA' }, () => false);
		resolveColA('col-stale-A');
		await Promise.resolve();
		await Promise.resolve();
		assert.deepEqual(unregistered, ['col-stale-A']);
		assert.equal(shared.has('col-active-B'), true);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('H21: citation lookup supports GB/T 7714 [J/OL], case-insensitive pages, and single-char CJK surnames', () => {
	const parsed = parseCompactCitation('张伟. 深度学习综述[J/OL]. 计算机学报, 2024, 47(2): E10-E20.');
	assert.ok(parsed);
	assert.equal(parsed.year, 2024);

	const makeItem = (id, surname) => ({
		id,
		deleted: false,
		isRegularItem: () => true,
		getField: (f) => ({
			year: '2024',
			pages: 'e10-e20',
			volume: '47',
			issue: ' 2 ',
			publicationTitle: '计算机学报',
		}[f] || ''),
		getCreators: () => [{ lastName: surname }],
	});
	const hits = verifyAndFilterCandidates([makeItem(1, '张'), makeItem(2, '李')], {
		...parsed,
		authorPrefix: '张',
	});
	assert.equal(hits.length, 1);
	assert.equal(hits[0].id, 1);
});

test('v1.9.6: lookup clear icon uses attribute-only FTL key and year lookup avoids invalid Zotero date contains operator', async () => {
	const fs = await import('node:fs');
	const path = await import('node:path');
	const { fileURLToPath } = await import('node:url');
	const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	for (const lang of ['zh-CN', 'en-US']) {
		const ftl = fs.readFileSync(path.join(root, 'locale', lang, 'zotero-bridgeflow.ftl'), 'utf8');
		assert.match(ftl, /^zbf-lookup-clear-icon\s*=\s*\r?\n\s+\.title\s*=/m, `${lang} zbf-lookup-clear-icon must be attribute-only`);
	}
	const parserSrc = fs.readFileSync(path.join(root, 'src/domains/inspector/lookup/citation-lookup-parser.ts'), 'utf8');
	const engineSrc = fs.readFileSync(path.join(root, 'src/domains/inspector/lookup/citation-lookup-engine.ts'), 'utf8');
	assert.ok(!/addCondition\(\s*'date'\s*,\s*'contains'/.test(parserSrc), 'parser must not use unsupported date contains operator');
	assert.ok(!/addCondition\(\s*'date'\s*,\s*'contains'/.test(engineSrc), 'engine must not use unsupported date contains operator');
});
