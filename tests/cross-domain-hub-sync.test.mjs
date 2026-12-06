import test from 'node:test';
import assert from 'node:assert/strict';

import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { SpotlightFusionBridge } from '../src/bridges/spotlight-fusion-bridge.ts';
import { collectHubNotes } from '../src/services/collection-notes.ts';
import { bindHubExternalSync } from '../src/domains/visual-notes/hub/collection-notes-actions.ts';

test('collectHubNotes deduplicates identical child notes on the same item and records duplicateCount', () => {
	const noteA = { deleted: false, getNote: () => '<p>MindFlow 导图大纲: Fe3GaTe2</p><p>Core result</p>', dateModified: '2026-12-06T10:00:00Z' };
	const noteB = { deleted: false, getNote: () => '<p>MindFlow 导图大纲: Fe3GaTe2</p><p>Core result</p>', dateModified: '2026-12-06T11:00:00Z' };
	const noteC = { deleted: false, getNote: () => '<p>Another Note</p><p>Different body</p>', dateModified: '2026-12-06T12:00:00Z' };
	const origZotero = globalThis.Zotero;
	globalThis.Zotero = {
		Items: {
			get: (id) => ({ 101: noteA, 102: noteB, 103: noteC }[id] || null),
		},
	};
	try {
		const res = collectHubNotes(
			[{
				id: 10,
				deleted: false,
				firstCreator: 'Zhu',
				getField: (f) => (f === 'title' ? 'Fe3GaTe2 Study' : f === 'year' ? '2026' : ''),
				getNotes: () => [101, 102, 103],
			}],
			() => '',
		);
		assert.equal(res.entries.length, 1);
		assert.equal(res.entries[0].childNotes.length, 2);
		assert.equal(res.entries[0].childNotes[0].duplicateCount, 2);
		assert.equal(res.entries[0].childNotes[1].duplicateCount, undefined);
	} finally {
		globalThis.Zotero = origZotero;
	}
});

test('SpotlightFusionBridge provides citeWord/copyCitation secondaryActions and Word-scoped Hub command', async () => {
	const kernel = new PluginKernel();
	kernel.init({ id: 'bridgeflow@groele', version: '1.6.3', rootURI: 'chrome://bridgeflow/' });
	let registeredProvider = null;
	let openedHubArgs = null;
	let insertedIDs = null;
	let copiedItems = null;

	kernel.ports.register('workspace', {
		focusOrOpenItem: async () => 'focused',
		groupOpenTabsByItemIDs: () => null,
		setCitationBadges: () => {},
		getGroupSummaries: () => [],
		getReaderNeighbors: () => null,
		registerSpotlightProvider: (p) => { registeredProvider = p; return () => {}; },
	});
	kernel.ports.register('visual-notes', {
		openMatrix: () => {},
		openHub: (win, tab, scope) => { openedHubArgs = { win, tab, scope }; },
		toggleGallery: () => {},
		refreshLibraryViews: () => {},
	});
	const snapshot = {
		activeSessionID: 'doc-1',
		activeDocumentName: 'Paper.docx',
		byItemID: new Map([[42, { itemID: 42, ordinal: 1, shortText: '[1]', documentName: 'Paper.docx', sessionID: 'doc-1' }]]),
		citedItemIDs: [42],
		totalCitedCount: 1,
		sessions: [],
	};
	kernel.ports.register('word-cite', {
		getSnapshot: () => snapshot,
		citeCurrentSelection: async () => {},
		insertItems: async (ids) => { insertedIDs = ids; return { status: 'inserted', documentName: 'Paper.docx', itemCount: ids.length }; },
		refreshActiveDocument: async () => ({ ok: true, documentName: 'Paper.docx' }),
		switchSession: () => {},
		selectCollection: () => {},
		recoverOrphans: async () => ({ restoredCount: 0, importedCount: 0, skippedCount: 0 }),
	});

	const bridge = new SpotlightFusionBridge(
		kernel,
		undefined,
		undefined,
		{ copyItems: async (items) => { copiedItems = items; return true; } },
	);
	bridge.start();

	const origZotero = globalThis.Zotero;
	globalThis.Zotero = { Items: { get: (id) => (id === 42 ? { id: 42, getField: () => 'Test Paper' } : null) } };
	try {
		assert.ok(registeredProvider);
		const fakeWin = { document: { documentElement: { lang: 'zh-CN' } } };
		const citeHits = registeredProvider.query('#1', fakeWin);
		assert.equal(citeHits.length, 1);
		assert.equal(citeHits[0].itemID, 42);
		await citeHits[0].secondaryActions.citeWord();
		assert.deepEqual(insertedIDs, [42]);
		await citeHits[0].secondaryActions.copyCitation();
		assert.equal(copiedItems.length, 1);

		const cmdHits = registeredProvider.query('> 笔记', fakeWin, 'commands');
		const hubCmd = cmdHits.find((h) => h.id === 'cmd:hub-word:doc-1');
		assert.ok(hubCmd);
		hubCmd.action();
		assert.deepEqual(openedHubArgs, { win: fakeWin, tab: 'annotations', scope: 'word' });
	} finally {
		globalThis.Zotero = origZotero;
		bridge.stop();
		kernel.shutdown();
	}
});

test('bindHubExternalSync defers refresh while editing brief-note textarea and flushes on focusout', async () => {
	const kernel = new PluginKernel();
	let renderCount = 0;
	let invalidateCount = 0;
	const listeners = new Map();
	const textarea = { classList: { contains: (c) => c === 'zbf-notebook-brief-input' } };
	const dialog = {
		isConnected: true,
		contains: (el) => el === textarea,
		addEventListener: (ev, fn) => listeners.set(ev, fn),
		removeEventListener: (ev) => listeners.delete(ev),
	};
	const doc = { activeElement: textarea };
	const unbind = bindHubExternalSync({
		doc,
		dialog,
		bus: kernel.bus,
		onInvalidate: () => { invalidateCount += 1; },
		onRender: () => { renderCount += 1; },
	});

	kernel.bus.emit('workspace:groups-updated', { groups: [] });
	assert.equal(invalidateCount, 1);
	assert.equal(renderCount, 0);

	doc.activeElement = null;
	listeners.get('focusout')?.();
	await new Promise((r) => setTimeout(r, 70));
	assert.equal(renderCount, 1);
	unbind();
});
