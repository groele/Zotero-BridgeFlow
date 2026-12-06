import test from 'node:test';
import assert from 'node:assert/strict';

import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';
import { extractSpotlightHighlightTokens } from '../src/domains/workspace/spotlight/spotlight-row-renderer.ts';
import { computeReaderNeighbors, neighborFingerprint } from '../src/domains/workspace/reader/reader-neighbors.ts';
import { FigurePinManager } from '../src/domains/visual-notes/reader/figure-pin-window.ts';
import {
	parseRecentCslStyles,
	pushRecentCslStyle,
	stepPreviewFontSize,
} from '../src/domains/inspector/csl-preview/csl-style-switcher.ts';

function makePrefs(seed = {}) {
	const map = new Map(Object.entries({
		'workspace.spotlightMaxResults': 40,
		'workspace.enableTabRemarks': true,
		'workspace.enableVirtualMembers': false,
		'workspace.enableSessions': false,
		'workspace.spotlightIncludeCommands': true,
		'workspace.enableAnnotationMatrix': true,
		'modules.wordCite.enable': true,
		'inspector.annotations.colorLabels': '',
		...seed,
	}));
	return { get: (k) => map.get(k), set: (k, v) => map.set(k, v) };
}

test('Phase 2.1: Spotlight 2.0 MRU ordering, @ annotation search, # tag filter, and secondary actions', () => {
	const ann = {
		key: 'ANN01',
		deleted: false,
		annotationColor: '#2ea8e5',
		annotationText: 'Ablation confirms +4.2% gain',
		annotationComment: 'Check baseline setup',
		annotationPageLabel: '6',
		annotationPosition: JSON.stringify({ pageIndex: 5 }),
	};
	const att1 = { id: 101, parentItemID: 10, deleted: false, getAnnotations: () => [ann] };
	const reg1 = { id: 10, deleted: false, getTags: () => [{ tag: '/精读' }, { tag: 'Transformer' }] };
	const att2 = { id: 102, parentItemID: 20, deleted: false, getAnnotations: () => [] };
	const reg2 = { id: 20, deleted: false, getTags: () => [{ tag: '/待读' }] };

	let navigated = null;
	globalThis.Zotero = {
		Items: { get: (id) => ({ 101: att1, 10: reg1, 102: att2, 20: reg2 }[id] ?? null) },
		Reader: { _readers: [{ tabID: 'tab-1', itemID: 101, navigate: (loc) => { navigated = loc; } }] },
	};
	try {
		const win = {
			document: { documentElement: { getAttribute: () => 'en-US' } },
			Zotero_Tabs: {
				selectedID: 'tab-2',
				_tabs: [
					{ id: 'zotero-pane', type: 'library', title: 'Library' },
					{ id: 'tab-1', type: 'reader', title: 'Paper One', data: { itemID: 101 } },
					{ id: 'tab-2', type: 'reader', title: 'Paper Two', data: { itemID: 102 } },
				],
				select() {},
			},
		};
		const store = {
			state: {
				lastViewedAt: { 'item:101': 2000, 'item:102': 3000 },
				remarks: {},
				groups: [],
				sessions: [],
				virtualMembers: {},
			},
			getItemRemark: (id) => (id === 101 ? 'Core baseline paper' : ''),
		};
		const cited = [];
		const tabs = {
			selectTab() {},
			getRecentlyClosed: () => [],
			copyTabCitation: async () => true,
			citeItemsInWord: (_w, ids) => { cited.push(...ids); },
		};
		const engine = new WorkspaceSpotlightEngine(makePrefs(), store, tabs);

		// Empty query puts previous MRU tab (tab-1) ahead of currently active tab (tab-2)
		const mru = engine.query('', win);
		assert.equal(mru[0].id, 'tab:item:101');
		assert.equal(mru[1].id, 'tab:item:102');
		assert.equal(mru[1].badge, 'Active');
		mru[0].secondaryActions?.citeWord?.();
		assert.deepEqual(cited, [101]);

		// @ prefix searches annotations across open tabs and navigates to exact page + annotation
		const annHits = engine.query('@ablation', win);
		assert.equal(annHits.length, 1);
		assert.ok(annHits[0].subtitle.includes('p.6'));
		annHits[0].action();
		assert.deepEqual(navigated, { pageIndex: 5, annotationID: 'ANN01' });

		// # prefix filters open tabs by tag / color semantic
		const tagHits = engine.query('#transformer', win);
		assert.equal(tagHits.length, 1);
		assert.equal(tagHits[0].title, 'Paper One');

		assert.deepEqual(extractSpotlightHighlightTokens('@ablation setup'), ['ablation', 'setup']);
	} finally {
		delete globalThis.Zotero;
	}
});

test('Phase 2.2: computeReaderNeighbors exposes openReaders list for arbitrary tab comparison', () => {
	const win = { Zotero_Tabs: { selectedID: 'r2' } };
	const tracked = [
		{ tabID: 'r1', itemID: 1, parentItemID: 11, title: 'Alpha', shortTitle: 'Alpha', filename: '', type: 'reader', virtual: false },
		{ tabID: 'r2', itemID: 2, parentItemID: 22, title: 'Beta', shortTitle: 'Beta', filename: '', type: 'reader', virtual: false },
		{ tabID: 'r3', itemID: 3, parentItemID: 33, title: 'Gamma', shortTitle: 'Gamma', filename: '', type: 'reader', virtual: false },
	];
	const payload = computeReaderNeighbors(win, tracked);
	assert.equal(payload.left?.tabID, 'r1');
	assert.equal(payload.right?.tabID, 'r3');
	assert.equal(payload.openReaders?.length, 3);
	assert.ok(neighborFingerprint(payload).includes('r3:3'));
});

test('Phase 2.3 & 2.4: FigurePin zoom/cross-tab state and CSL style switcher pure helpers', () => {
	const makeDoc = (name) => ({
		name,
		body: null,
		documentElement: null,
		defaultView: { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {} },
		getElementById: () => null,
	});
	const readerDoc = makeDoc('reader');
	const mainDoc = makeDoc('main');
	globalThis.Zotero = { getMainWindow: () => ({ document: mainDoc }) };
	try {
		const mgr = new FigurePinManager();
		const st = mgr.pin(readerDoc, { id: 'p1', title: 'Fig 3', quoteText: 'Curve' });
		assert.equal(st?.zoom, 1);
		assert.equal(st?.crossTab, false);
		assert.equal(mgr.setZoom('p1', 3.4), 2.5);
		assert.equal(mgr.setZoom('p1', 0.2), 0.5);
		assert.equal(mgr.toggleCrossTab('p1'), true);
		assert.equal(mgr.toggleCrossTab('p1'), false);
		mgr.dispose();
		assert.equal(mgr.getCount(), 0);
	} finally {
		delete globalThis.Zotero;
	}

	let raw = pushRecentCslStyle('', 'http://www.zotero.org/styles/ieee');
	raw = pushRecentCslStyle(raw, 'http://www.zotero.org/styles/apa');
	raw = pushRecentCslStyle(raw, 'http://www.zotero.org/styles/ieee');
	assert.deepEqual(parseRecentCslStyles(raw), [
		'http://www.zotero.org/styles/ieee',
		'http://www.zotero.org/styles/apa',
	]);
	assert.equal(stepPreviewFontSize('1', 0.05), '1.05');
	assert.equal(stepPreviewFontSize('0.75', -0.2), '0.75');
	assert.equal(stepPreviewFontSize('1.6', 0.2), '1.6');
});
