import test from 'node:test';
import assert from 'node:assert/strict';

import {
	buildExternalIdentifierLink,
	splitBatchLookupLines,
} from '../src/domains/inspector/lookup/citation-batch-lookup.ts';
import { buildKanbanColumns } from '../src/domains/visual-notes/gallery/gallery-board-helpers.ts';
import { WorkspaceTabContextMenu } from '../src/domains/workspace/tabs/tab-context-menu.ts';

test('Phase 3.1: batch multi-line lookup splitting and safe external DOI/arXiv links', () => {
	assert.deepEqual(splitBatchLookupLines('Single line citation 2024'), []);
	const block = '[1] Smith et al. Nature 2024.\n\nshort\n[2] Lee et al. Science 2025. 10.1126/science.abc123\n[3] Chen et al. arXiv:2501.01234';
	const lines = splitBatchLookupLines(block);
	assert.equal(lines.length, 3);
	assert.ok(lines[0].includes('Smith'));

	const doiLink = buildExternalIdentifierLink({ doi: '10.1038/s41586-024-00001-1' });
	assert.equal(doiLink?.kind, 'doi');
	assert.equal(doiLink?.url, 'https://doi.org/10.1038/s41586-024-00001-1');

	const arxivLink = buildExternalIdentifierLink({ arxiv: 'arXiv:2501.01234v2' });
	assert.equal(arxivLink?.kind, 'arxiv');
	assert.equal(arxivLink?.url, 'https://arxiv.org/abs/2501.01234v2');

	assert.equal(buildExternalIdentifierLink({}), null);
});

test('Phase 3.2: Gallery Kanban wordCited grouping sorts cited papers by ordinal and separates uncited items', () => {
	const cards = [
		{ itemID: 1, title: 'Uncited Paper', wordOrdinal: undefined },
		{ itemID: 2, title: 'Second Cited', wordOrdinal: 5 },
		{ itemID: 3, title: 'First Cited', wordOrdinal: 2 },
	];
	const cols = buildKanbanColumns(cards, [], 'wordCited', false, '/Citations');
	assert.equal(cols.length, 2);
	assert.equal(cols[0].key, 'word-cited');
	assert.deepEqual(cols[0].cards.map((c) => c.itemID), [3, 2]);
	assert.equal(cols[1].key, 'word-uncited');
	assert.deepEqual(cols[1].cards.map((c) => c.itemID), [1]);
});

test('Phase 3.3: WorkspaceTabContextMenu renders native English labels under en-US locale', () => {
	const makeEl = (tag) => {
		const attrs = new Map();
		const el = {
			tagName: tag.toUpperCase(),
			children: [],
			setAttribute: (k, v) => attrs.set(k, String(v)),
			getAttribute: (k) => attrs.get(k) ?? null,
			appendChild: (c) => { el.children.push(c); return c; },
			append: (...nodes) => el.children.push(...nodes),
			addEventListener() {},
			remove() {},
			openPopupAtScreen() {},
		};
		return el;
	};
	const popupSet = makeEl('popupset');
	const doc = {
		documentElement: { getAttribute: () => 'en-US' },
		getElementById: (id) => (id === 'mainPopupSet' ? popupSet : null),
		createXULElement: (tag) => makeEl(tag),
	};
	const win = { Zotero: { locale: 'en-US' }, document: doc };
	const prefs = {
		get: (k) => ({
			'workspace.enablePinnedTabs': true,
			'workspace.enableTabRemarks': true,
			'workspace.enableTabSleep': true,
			'workspace.enableCopyReference': true,
			'workspace.enableShowInFilesystem': true,
			'workspace.enableVirtualMembers': true,
			'modules.wordCite.enable': true,
			'wordCite.tabContextMenu.enable': true,
		}[k]),
	};
	const store = { state: { groups: [], remarkModes: {}, collapsed: [] } };
	const tabs = { buildTrackedTabs: () => [], getRecentlyClosed: () => [] };
	const menu = new WorkspaceTabContextMenu(win, prefs, store, tabs, () => {});
	menu.openTabMenu(makeEl('button'), {
		key: '1:A', tabID: 't1', itemID: 1, parentItemID: 10, title: 'Paper', shortTitle: 'Paper',
		filename: 'p.pdf', groupId: null, pinned: false, sleeping: false, virtual: false, remark: '',
		lastViewedAt: 0, creatorYear: '', source: '', collection: '',
	});
	const labels = popupSet.children[0].children.map((c) => c.getAttribute('label')).filter(Boolean);
	assert.ok(labels.includes('Pin Tab'));
	assert.ok(labels.includes('Copy Citation'));
	assert.ok(labels.includes('Insert Citation in Word'));
	assert.ok(labels.every((l) => !/[\u4e00-\u9fff]/.test(l)), `Expected zero CJK labels in en-US menu, got: ${labels.join(', ')}`);
});
