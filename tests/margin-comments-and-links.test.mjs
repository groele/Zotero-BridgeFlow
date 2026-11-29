import test from 'node:test';
import assert from 'node:assert/strict';

import {
	assignMarginSide,
	computeLeaderCurvePath,
	computeLeaderPolyline,
	layoutPageMarginAnnotations,
	leaderPointsToSvgPath,
} from '../src/services/annotations/margin-layout.ts';
import {
	appendLinkToComment,
	buildZoteroAnnotationUri,
	extractAnnotationLinks,
	formatAnnotationLinkMarkdown,
	parseZoteroUri,
	tokenizeAnnotationComment,
} from '../src/services/annotations/annotation-link-parser.ts';
import { AnnotationLinkIndex } from '../src/services/annotations/annotation-link-index.ts';
import {
	buildMarginPdfFilename,
	isWidenedMarginFilename,
	widenPdfBytes,
} from '../src/services/annotations/pdf-margin-generator.ts';

function makeAnn(id, x1, x2, y1, comment = 'Test comment') {
	return {
		id,
		key: `ANN${String(id).padStart(4, '0')}`,
		pageIndex: 0,
		pageLabel: '1',
		type: 'highlight',
		color: '#ffd400',
		colorLabel: 'Context',
		text: 'Sample quoted text',
		comment,
		tags: [],
		rect: { x1, y1, x2, y2: y1 + 0.04 },
	};
}

test('Margin layout splits left/right smartly, avoids collisions, and avoids right handwriting area on *.margin.pdf', () => {
	const items = [
		makeAnn(1, 0.1, 0.4, 0.2),
		makeAnn(2, 0.12, 0.42, 0.21), // very close to #1 on left
		makeAnn(3, 0.55, 0.88, 0.3),
	];
	const layout = layoutPageMarginAnnotations(items, { pageHeight: 900, gap: 10 });
	assert.equal(layout.left.cards.length, 2);
	assert.equal(layout.right.cards.length, 1);
	assert.ok(
		layout.left.cards[0].top + layout.left.cards[0].height + 10 <= layout.left.cards[1].top,
		'Left cards must not overlap vertically',
	);

	// Widened *.margin.pdf mode routes all cards to left margin
	const avoidRight = layoutPageMarginAnnotations(items, { pageHeight: 900, avoidRightMargin: true });
	assert.equal(avoidRight.left.cards.length, 3);
	assert.equal(avoidRight.right.cards.length, 0);
	assert.equal(assignMarginSide({ x1: 0.7, y1: 0.2, x2: 0.9, y2: 0.25 }, true), 'left');

	// Zoom < 0.8 collapses cards to compact height (44px)
	const zoomedOut = layoutPageMarginAnnotations(items, { pageHeight: 900, zoomScale: 0.72 });
	assert.equal(zoomedOut.left.cards[0].height, 44);

	// Leader polyline & organic cubic Bezier curve path generation
	const pts = computeLeaderPolyline(60, 180, -18, 190, 'left');
	assert.equal(pts.length, 4);
	assert.ok(leaderPointsToSvgPath(pts).startsWith('M 60 180 L '));
	const curve = computeLeaderCurvePath(540, 220, 640, 224, 'right');
	assert.match(curve, /^M 540 220 C [\d.-]+ [\d.-]+, [\d.-]+ [\d.-]+, 640 224$/);
});

test('Margin layout enables local overflow scroll when dense annotations exceed page height', () => {
	const dense = Array.from({ length: 12 }, (_, idx) => makeAnn(idx + 1, 0.6, 0.9, idx * 0.07));
	const layout = layoutPageMarginAnnotations(dense, { pageHeight: 600, gap: 8 });
	assert.equal(layout.right.cards.length, 12);
	assert.equal(layout.right.overflowScroll, true);
	assert.ok(layout.right.contentHeight > 600);
});

test('Annotation link parser handles bare zotero:// URIs, semantic Markdown links, and relation inference', () => {
	const uri = buildZoteroAnnotationUri({ itemKey: 'abcd1234', page: 4, annotationKey: 'ann9999' });
	assert.equal(uri, 'zotero://open-pdf/library/items/ABCD1234?page=4&annotation=ANN9999');

	const mdSupport = formatAnnotationLinkMarkdown({
		itemKey: 'ABCD1234',
		annotationKey: 'ANN9999',
		page: 4,
		label: 'SI Table S2',
		relation: 'supports',
	});
	assert.equal(mdSupport, '[Supports · SI Table S2](zotero://open-pdf/library/items/ABCD1234?page=4&annotation=ANN9999)');

	const comment = `见 ${mdSupport}，以及 [Contradicts · Smith 2024](zotero://open-pdf/groups/42/items/XYZ11111?page=9&annotation=ANN7777) 与裸链 zotero://select/library/items/ITEM0001`;
	const segments = tokenizeAnnotationComment(comment);
	const links = extractAnnotationLinks(comment);
	assert.equal(links.length, 3);
	assert.equal(links[0].relation, 'supports');
	assert.equal(links[0].annotationKey, 'ANN9999');
	assert.equal(links[1].relation, 'contradicts');
	assert.equal(links[1].libraryScope, 'group');
	assert.equal(links[1].groupID, 42);
	assert.equal(links[2].kind, 'select');
	assert.equal(links[2].itemKey, 'ITEM0001');
	assert.ok(segments.some((s) => s.kind === 'text') && segments.some((s) => s.kind === 'link'));

	const parsed = parseZoteroUri('zotero://open-pdf/library/items/ABCD1234?page=2&annotation=KEY8888');
	assert.equal(parsed?.page, 2);
	assert.equal(parsed?.annotationKey, 'KEY8888');

	const appended = appendLinkToComment('Initial note', mdSupport);
	assert.equal(appendLinkToComment(appended, mdSupport), appended);
});

test('AnnotationLinkIndex maintains bidirectional backlinks on reindex and removal', () => {
	const index = new AnnotationLinkIndex();
	const changed = index.reindexAnnotation({
		annotationKey: 'SRC0001',
		attachmentKey: 'MAIN0001',
		libraryID: 1,
		pageLabel: '4',
		color: '#2ea8e5',
		comment: 'Verified by [Supports · SI S2](zotero://open-pdf/library/items/SI000001?page=2&annotation=DST0001)',
	});
	assert.equal(changed, true);
	assert.equal(index.getOutgoing('SRC0001').length, 1);
	assert.equal(index.getBacklinks('DST0001').length, 1);
	assert.equal(index.getBacklinks('DST0001')[0].fromKey, 'SRC0001');
	assert.equal(index.getBacklinks('DST0001')[0].relation, 'supports');

	// Reindexing with empty comment removes stale backlink
	index.reindexAnnotation({
		annotationKey: 'SRC0001',
		attachmentKey: 'MAIN0001',
		libraryID: 1,
		pageLabel: '4',
		color: '#2ea8e5',
		comment: 'No links anymore',
	});
	assert.equal(index.getBacklinks('DST0001').length, 0);
	assert.equal(index.getOutgoing('SRC0001').length, 0);
});

test('widenPdfBytes produces lossless incremental update expanding MediaBox and preserves original bytes', () => {
	assert.equal(buildMarginPdfFilename('paper.pdf'), 'paper.margin.pdf');
	assert.equal(buildMarginPdfFilename('paper.margin.pdf'), 'paper.margin.pdf');
	assert.equal(isWidenedMarginFilename('paper.margin.pdf'), true);
	assert.equal(isWidenedMarginFilename('paper.pdf'), false);

	const minimalPdf = [
		'%PDF-1.4',
		'1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
		'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
		'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] >> endobj',
		'xref',
		'0 4',
		'0000000000 65535 f ',
		'trailer << /Size 4 /Root 1 0 R >>',
		'startxref',
		'190',
		'%%EOF',
	].join('\n');
	const origBytes = new TextEncoder().encode(minimalPdf);
	const res = widenPdfBytes(origBytes, { rightPercent: 40 });
	assert.equal(res.ok, true);
	assert.equal(res.pagesModified, 1);
	assert.ok(res.bytes && res.bytes.length > origBytes.length);

	// Original bytes are untouched at the start (lossless incremental update)
	assert.deepEqual(res.bytes.subarray(0, origBytes.length), origBytes);
	const tailText = new TextDecoder().decode(res.bytes.subarray(origBytes.length));
	assert.ok(tailText.includes('/MediaBox [0 0 840 800]'), `Expected widened MediaBox [0 0 840 800], got: ${tailText}`);
	assert.ok(tailText.includes('/Prev 190'));
	assert.ok(tailText.includes('%%EOF'));
});
