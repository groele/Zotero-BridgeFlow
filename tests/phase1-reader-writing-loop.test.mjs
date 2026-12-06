import test from 'node:test';
import assert from 'node:assert/strict';

import {
	extractActiveWikiLinkQuery,
	filterLinkCandidates,
	replaceWikiLinkToken,
} from '../src/domains/visual-notes/reader/margin-link-query.ts';
import {
	appendPageToInTextCitation,
	buildQuoteWithCitation,
	copyQuoteWithCitation,
} from '../src/services/quote-citation.ts';
import {
	computeColorRank,
	computePageIndexFromRailClick,
	computeViewportThumb,
	findNextTickByColor,
} from '../src/domains/visual-notes/reader/reader-minimap-viewport.ts';
import { resolveHubScopeItems } from '../src/services/collection-notes.ts';
import { filterMatrixRowsByWordState } from '../src/domains/visual-notes/hub/annotation-matrix-cells.ts';
import { matchesEvidenceRelation } from '../src/domains/visual-notes/hub/collection-notes-inline.ts';
import { assembleWordCiteViewModel } from '../src/domains/inspector/word-panel/word-cite-panel-model.ts';
import { OrphanSelectionState } from '../src/domains/inspector/word-panel/word-cite-orphan-model.ts';
import { ReminderUiState } from '../src/domains/inspector/word-panel/word-cite-reminders-model.ts';

test('Phase 1.1: wiki-link query extraction, multi-token filtering, and cursor-safe replacement', () => {
	// Mid-text cursor extraction
	const text = 'See [[si method and compare later';
	const token = extractActiveWikiLinkQuery(text, 15);
	assert.deepEqual(token, { startIndex: 4, cursorPos: 15, query: 'si method' });

	// Rejects closed link or newline break
	assert.equal(extractActiveWikiLinkQuery('Done [[abc]] next', 17), null);
	assert.equal(extractActiveWikiLinkQuery('Line1 [[foo\nbar', 15), null);

	const pool = [
		{ tier: 'current', itemKey: 'A', annotationKey: 'SELF', page: 1, pageLabel: '1', colorLabel: 'Method', sourceLabel: '', snippet: 'Self note' },
		{ tier: 'sibling', itemKey: 'B', annotationKey: 'K2', page: 4, pageLabel: '4', colorLabel: 'Method', sourceLabel: 'SI_Data', snippet: 'Control group ablation' },
		{ tier: 'other', itemKey: 'C', annotationKey: 'K3', page: 7, pageLabel: '7', colorLabel: 'Result', sourceLabel: 'Smith2024', snippet: 'Accuracy 98%' },
	];
	const hits = filterLinkCandidates(pool, 'si ablation', 'SELF');
	assert.equal(hits.length, 1);
	assert.equal(hits[0].annotationKey, 'K2');

	const replaced = replaceWikiLinkToken('Compare [[si method with baseline.', 8, 19, '[Supports · SI P.4](zotero://open-pdf/library/items/B?page=4&annotation=K2)');
	assert.equal(replaced.nextValue, 'Compare [Supports · SI P.4](zotero://open-pdf/library/items/B?page=4&annotation=K2) with baseline.');
	assert.ok(replaced.nextCursor > 20 && replaced.nextCursor < replaced.nextValue.length);
});

test('Phase 1.2: quote-with-citation merges pages for author-year/numeric CSL and supports Markdown mode', async () => {
	assert.equal(appendPageToInTextCitation('(Smith et al., 2024)', '5'), '(Smith et al., 2024, p. 5)');
	assert.equal(appendPageToInTextCitation('[12]', 'p. 8'), '[12, p. 8]');
	assert.equal(appendPageToInTextCitation('(Smith, 2024, p. 3)', '3'), '(Smith, 2024, p. 3)');

	const rich = buildQuoteWithCitation({ quoteText: 'Key finding.', citationText: '(Smith, 2024)', pageLabel: '4' });
	assert.equal(rich.text, '“Key finding.” (Smith, 2024, p. 4)');
	assert.ok(rich.html.includes('<blockquote>Key finding.'));

	const md = buildQuoteWithCitation({ quoteText: 'Key finding.', commentText: 'Important', citationText: '[7]', pageLabel: '2', markdownMode: true });
	assert.equal(md.text, '> Key finding. [7, p. 2]\n> — Important');

	let copied = null;
	const item = { id: 10, isRegularItem: () => true, getField: (f) => (f === 'title' ? 'Demo' : '') };
	const res = await copyQuoteWithCitation({
		itemOrID: item,
		quoteText: 'Sample quote',
		pageLabel: '9',
		csl: { formatItems: async () => ({ text: '(Lee, 2025)', html: '(Lee, 2025)', styleID: 'apa' }) },
		clipboard: { writePayload: (html, text, plainOnly) => { copied = { html, text, plainOnly }; return true; } },
	});
	assert.equal(res.ok, true);
	assert.equal(copied.text, '“Sample quote” (Lee, 2025, p. 9)');
});

test('Phase 1.3: minimap viewport thumb, rail click-to-page, and same-color tick cycling', () => {
	assert.equal(computeViewportThumb(0, 500, 600), null);
	const thumb = computeViewportThumb(500, 2000, 1000);
	assert.ok(thumb && Math.abs(thumb.heightPct - 50) < 0.01 && Math.abs(thumb.topPct - 25) < 0.01);

	assert.equal(computePageIndexFromRailClick(150, 100, 200, 10), 2);
	assert.equal(computePageIndexFromRailClick(350, 100, 200, 10), 9);

	const ticks = [
		{ annotationKey: 'A1', pageIndex: 0, pageLabel: '1', ratioY: 0.1, color: '#ffd400', colorLabel: 'Key', preview: '' },
		{ annotationKey: 'A2', pageIndex: 2, pageLabel: '3', ratioY: 0.3, color: '#2ea8e5', colorLabel: 'Method', preview: '' },
		{ annotationKey: 'A3', pageIndex: 5, pageLabel: '6', ratioY: 0.6, color: '#ffd400', colorLabel: 'Key', preview: '' },
	];
	assert.equal(findNextTickByColor(ticks, 'A1', '#ffd400', 1)?.annotationKey, 'A3');
	assert.equal(findNextTickByColor(ticks, 'A3', '#ffd400', 1)?.annotationKey, 'A1');
	assert.equal(findNextTickByColor(ticks, 'A2', '#2ea8e5', 1), null);
	assert.deepEqual(computeColorRank(ticks, ticks[2]), { index: 2, total: 2 });
});

test('Phase 1.4 & 1.5: Hub Word/Group scopes, Matrix Word filter, relation filter, and Word uncited-group button', () => {
	const itemsById = new Map([
		[1, { id: 1, isRegularItem: () => true, libraryID: 1, getField: () => 'Paper A' }],
		[2, { id: 2, isRegularItem: () => true, libraryID: 1, getField: () => 'Paper B' }],
	]);
	globalThis.Zotero = { Items: { get: (id) => itemsById.get(id) } };
	try {
		const wordScope = resolveHubScopeItems({}, 'word', true, { wordCitedIDs: [1], wordDocName: 'Draft.docx' });
		assert.equal(wordScope.items.length, 1);
		assert.ok(wordScope.scopeTitle.includes('Draft.docx'));

		const groupScope = resolveHubScopeItems({}, 'group', false, { activeGroup: { groupName: 'Ablations', itemIDs: [1, 2] } });
		assert.equal(groupScope.items.length, 2);
		assert.ok(groupScope.scopeTitle.includes('Ablations'));
	} finally {
		delete globalThis.Zotero;
	}

	const badges = new Map([[1, { itemID: 1, ordinal: 3, shortText: '[3]', documentName: 'Draft.docx', sessionID: 's1' }]]);
	const rows = [{ itemID: 1 }, { itemID: 2 }];
	assert.deepEqual(filterMatrixRowsByWordState(rows, 'cited', badges).map((r) => r.itemID), [1]);
	assert.deepEqual(filterMatrixRowsByWordState(rows, 'uncited', badges).map((r) => r.itemID), [2]);

	assert.equal(matchesEvidenceRelation({ hasLinks: true, outgoingLinks: [{ relation: 'contradicts' }], backlinks: [] }, 'contradicts'), true);
	assert.equal(matchesEvidenceRelation({ hasLinks: true, outgoingLinks: [{ relation: 'supports' }], backlinks: [] }, 'contradicts'), false);

	const { vm } = assembleWordCiteViewModel({
		zh: true,
		snap: { activeSessionID: 's1', activeDocumentName: 'Draft.docx', byItemID: badges, citedItemIDs: [1], totalCitedCount: 1 },
		items: [{ id: 1, getField: () => 'Paper A', getCreators: () => [] }],
		itemIDs: [1],
		groups: [{ groupId: 'g1', groupName: '综述组', itemIDs: [1, 2] }],
		getPref: (k) => (k === 'inspector.wordCite.showGroupSynergy' || k === 'modules.visualNotes.enable' || k === 'workspace.enableAnnotationMatrix' ? true : false),
		sectionEnabled: true,
		pending: false,
		orphanState: new OrphanSelectionState(),
		reminderState: new ReminderUiState(),
		isReminderIgnored: () => false,
		receipt: { text: '', tone: 'none' },
	});
	assert.deepEqual(vm.uncitedGroupItemIDs, [2]);
	assert.ok(vm.uncitedGroupButtonText.includes('1'));
	assert.equal(vm.showGroupMatrixButton, true);
});
