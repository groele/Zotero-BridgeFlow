import test from 'node:test';
import assert from 'node:assert/strict';

import { AnnotationLinkIndex } from '../src/services/annotations/annotation-link-index.ts';
import {
	buildBacklinkNavigationTarget,
	formatCompactEvidenceBadgeText,
	formatEvidenceBadgeText,
	summarizeAnnotationEvidence,
} from '../src/services/annotations/evidence-chain-summary.ts';
import { collectItemAnnotations, parseColorSemantics } from '../src/services/annotation-utils.ts';

test('summarizeAnnotationEvidence merges outgoing links and backlinks with relation counts', () => {
	const index = new AnnotationLinkIndex();
	index.reindexAnnotation({
		annotationKey: 'SRC0001',
		attachmentKey: 'ATT0001',
		libraryID: 1,
		pageLabel: '3',
		color: '#2ea8e5',
		comment: '印证 [Supports · Main Fig 2](zotero://open-pdf/library/items/ATT0002?page=5&annotation=TGT0001)',
	});
	index.reindexAnnotation({
		annotationKey: 'SRC0002',
		attachmentKey: 'ATT0003',
		libraryID: 1,
		pageLabel: '8',
		color: '#ff6666',
		comment: '冲突 [Contradicts · Control](zotero://open-pdf/library/items/ATT0002?page=5&annotation=TGT0001)',
	});

	const targetComment = [
		'参见 [Supports · SI Table S1](zotero://open-pdf/library/items/ATT0009?page=2&annotation=OUT0001)',
		'以及 [Explains · Method](zotero://open-pdf/library/items/ATT0009?page=4&annotation=OUT0002)',
	].join('\n');

	const summary = summarizeAnnotationEvidence(targetComment, 'tgt0001', index);
	assert.equal(summary.hasLinks, true);
	assert.equal(summary.outgoingCount, 2);
	assert.equal(summary.backlinkCount, 2);
	assert.equal(summary.supportsCount, 2);
	assert.equal(summary.contradictsCount, 1);
	assert.equal(summary.explainsCount, 1);
	assert.equal(summary.outgoingLinks.length, 2);
	assert.equal(summary.backlinks.length, 2);

	const nav = buildBacklinkNavigationTarget(summary.backlinks[0]);
	assert.equal(nav.itemKey, 'ATT0001');
	assert.equal(nav.annotationKey, 'SRC0001');
	assert.equal(nav.page, 3);
	assert.equal(nav.kind, 'open-pdf');
});

test('summarizeAnnotationEvidence handles empty comments and missing index safely', () => {
	const empty = summarizeAnnotationEvidence('普通批注，没有链接');
	assert.equal(empty.hasLinks, false);
	assert.equal(empty.outgoingCount, 0);
	assert.equal(empty.backlinkCount, 0);
	assert.equal(empty.supportsCount, 0);
	assert.equal(empty.contradictsCount, 0);
	assert.equal(empty.explainsCount, 0);
	assert.equal(formatEvidenceBadgeText(empty, true), '');
	assert.equal(formatCompactEvidenceBadgeText(empty), '');
});

test('formatEvidenceBadgeText formats zh/en semantic badges and related-only fallback', () => {
	const index = new AnnotationLinkIndex();
	index.reindexAnnotation({
		annotationKey: 'SRC1001',
		attachmentKey: 'ATT1001',
		libraryID: 1,
		pageLabel: '1',
		color: '#ffd400',
		comment: '见 [Supports · Result](zotero://open-pdf/library/items/ATT2002?page=6&annotation=TGT2002)',
	});

	const summary = summarizeAnnotationEvidence(
		'包含 [Supports · Exp A](zotero://open-pdf/library/items/ATT3003?page=1&annotation=OUT1) 和 [Contradicts · Exp B](zotero://open-pdf/library/items/ATT3003?page=2&annotation=OUT2)',
		'TGT2002',
		index,
	);
	assert.equal(formatEvidenceBadgeText(summary, true), '✓ 2 支持 · ⚡ 1 反驳 · ↩ 1 反链');
	assert.equal(formatEvidenceBadgeText(summary, false), '✓ 2 supports · ⚡ 1 contradicts · ↩ 1 backlink');
	assert.equal(formatCompactEvidenceBadgeText(summary), '✓ 2 · ⚡ 1 · ↩ 1');

	const relatedOnly = summarizeAnnotationEvidence('参考 zotero://open-pdf/library/items/ATT9999?page=7');
	assert.equal(relatedOnly.hasLinks, true);
	assert.equal(formatEvidenceBadgeText(relatedOnly, true), '🔗 1 关联');
	assert.equal(formatEvidenceBadgeText(relatedOnly, false), '🔗 1 linked');
	assert.equal(formatCompactEvidenceBadgeText(relatedOnly), '🔗 1');
});

test('AnnotationLinkIndex.removeAnnotation purges both outgoing and orphan target edges', () => {
	const index = new AnnotationLinkIndex();
	index.reindexAnnotation({
		annotationKey: 'SRCA0001',
		attachmentKey: 'ATTA0001',
		libraryID: 1,
		pageLabel: '1',
		color: '#2ea8e5',
		comment: 'see [Supports · B](zotero://open-pdf/library/items/ATTB0001?page=2&annotation=TGTB0001)',
	});
	index.reindexAnnotation({
		annotationKey: 'SRCC0001',
		attachmentKey: 'ATTC0001',
		libraryID: 1,
		pageLabel: '3',
		color: '#ff6666',
		comment: 'also [Related · A](zotero://open-pdf/library/items/ATTA0001?page=1&annotation=SRCA0001)',
	});

	assert.equal(index.getOutgoing('SRCA0001').length, 1);
	assert.equal(index.getBacklinks('TGTB0001').length, 1);
	assert.equal(index.getBacklinks('SRCA0001').length, 1);

	assert.equal(index.removeAnnotation('SRCA0001'), true);
	assert.equal(index.getOutgoing('SRCA0001').length, 0);
	assert.equal(index.getBacklinks('SRCA0001').length, 0);
	assert.equal(index.getOutgoing('SRCC0001').length, 0);
	assert.equal(index.getBacklinks('TGTB0001').length, 0);
	assert.equal(index.removeAnnotation('missing'), false);
});

test('collectItemAnnotations populates normalized uppercase annotationKey', () => {
	const fakeAttachment = {
		id: 501,
		deleted: false,
		isFileAttachment: () => true,
		getField: () => 'Test Paper',
		firstCreator: 'Alice',
		getAnnotations: () => [
			{
				id: 9001,
				key: 'ab12cd34',
				deleted: false,
				annotationColor: '#2ea8e5',
				annotationText: 'Key finding text',
				annotationComment: 'My comment',
				annotationPageLabel: '4',
				getTags: () => [{ tag: 'evidence' }],
			},
			{
				id: 9002,
				deleted: false,
				annotationColor: '#ffd400',
				annotationText: 'Annotation without key',
				annotationComment: '',
				annotationPageLabel: '5',
				getTags: () => [],
			},
		],
	};

	const semantics = parseColorSemantics();
	const collected = collectItemAnnotations([fakeAttachment], semantics);
	assert.equal(collected.length, 2);
	assert.equal(collected[0].annotationID, 9001);
	assert.equal(collected[0].annotationKey, 'AB12CD34');
	assert.equal(collected[1].annotationID, 9002);
	assert.equal(collected[1].annotationKey, '');
});
