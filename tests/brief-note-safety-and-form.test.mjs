import test from 'node:test';
import assert from 'node:assert/strict';

import { BridgeFlowApp } from '../src/index.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import {
	decodeRemarkFromExtra,
	encodeRemarkForExtra,
	formatBriefNoteInlineSummary,
	parseBriefNoteSegments,
} from '../src/services/brief-note-codec.ts';
import {
	backfillLocalRemarksToExtra,
	getSharedBriefNoteUndoBuffer,
	harvestAndCleanExtraRemarks,
	resetSharedBriefNoteUndoBuffer,
} from '../src/services/brief-note-migration.ts';
import { readRemarkFromExtra, upsertRemarkInExtra } from '../src/services/item-remark-sync.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';

function createMemoryPrefs(initial = {}) {
	const map = new Map(Object.entries(initial));
	const adapter = {
		get(key) { return map.get(key); },
		set(key, val) { map.set(key, val); },
		clear(key) { map.delete(key); },
		registerObserver() { return 'obs-1'; },
		unregisterObserver() {},
	};
	return { prefs: new UnifiedPrefService(adapter), adapter };
}

test('Multiline Extra codec preserves newlines, backslashes, LaTeX, Windows paths, literal ⏎, and neighboring Extra lines', () => {
	const complex = '[创新] 铁电 h-BN 异质结\n[方法] C:\\new\\note 与 \\nabla \\nu 公式\n\n[待办] 按 ⏎ 键测试 \\⏎ 边界';
	const encoded = encodeRemarkForExtra(complex);
	assert.equal(encoded.includes('\n'), false, 'Encoded Extra payload must stay on a single line');
	assert.equal(decodeRemarkFromExtra(encoded), complex);

	const prevExtra = 'PMID: 38912345\nCitation Key: zhang2026ferro';
	const nextExtra = upsertRemarkInExtra(prevExtra, complex);
	assert.equal(nextExtra.split('\n').length, 3);
	assert.match(nextExtra, /^PMID: 38912345\nCitation Key: zhang2026ferro\nBridgeFlow-Remark: /);
	assert.equal(readRemarkFromExtra(nextExtra), complex);

	const stripped = upsertRemarkInExtra(nextExtra, '');
	assert.equal(stripped, prevExtra);

	const summary = formatBriefNoteInlineSummary(complex);
	assert.equal(summary.lineCount, 3);
	assert.match(summary.summary, /\[创新\] 铁电 h-BN 异质结 · \[方法\]/);
});

test('parseBriefNoteSegments recognizes semantic tags and custom tags while ignoring numeric citations', () => {
	const segs = parseBriefNoteSegments('[创新] 优于文献 [1, 2] 的速度 [Fig3] 提升 40%');
	const tags = segs.filter((s) => s.kind === 'tag');
	assert.equal(tags.length, 2);
	assert.equal(tags[0].label, '创新');
	assert.equal(tags[0].category, 'idea');
	assert.equal(tags[1].label, 'Fig3');
	assert.equal(tags[1].category, 'custom');
	const joinedText = segs.map((s) => (s.kind === 'tag' ? s.raw : s.text)).join('');
	assert.equal(joinedText, '[创新] 优于文献 [1, 2] 的速度 [Fig3] 提升 40%');
});

test('Portable multi-anchor backup prevents cross-machine itemID collision and self-heals by itemKey, DOI, Title+Year, and dc:replaces merge', () => {
	const prevZotero = globalThis.Zotero;

	const machineAItems = new Map([
		[101, {
			id: 101, libraryID: 1, key: 'KEYPAPR1', deleted: false,
			isRegularItem: () => true, isAttachment: () => false,
			getField: (f) => (f === 'DOI' ? 'https://doi.org/10.1038/s41586-026-0001-x' : f === 'title' ? 'Paper One Title' : f === 'date' ? '2026' : ''),
		}],
		[102, {
			id: 102, libraryID: 1, key: 'KEYPAPR2', deleted: false,
			isRegularItem: () => true, isAttachment: () => false,
			getField: (f) => (f === 'title' ? 'Unique Ferroelectric Van Der Waals Memory Architecture' : f === 'date' ? '2025-05' : ''),
		}],
		[103, {
			id: 103, libraryID: 1, key: 'OLDMERG3', deleted: false,
			isRegularItem: () => true, isAttachment: () => false,
			getField: (f) => (f === 'title' ? 'Duplicate Paper Before Merge' : f === 'date' ? '2024' : ''),
		}],
	]);

	try {
		globalThis.Zotero = {
			Items: {
				get: (id) => machineAItems.get(id) || null,
				getByLibraryAndKey: (_lib, key) => [...machineAItems.values()].find((it) => it.key === key) || null,
			},
		};
		const storeA = new WorkspaceStateStore(createMemoryPrefs().prefs);
		storeA.setItemRemark(101, '[创新] 第一行\n[局限] 第二行');
		storeA.setItemRemark(102, '[方法] 标题年份回退锚点');
		storeA.setItemRemark(103, '[对比] 合并前副条目简记');
		const backupJson = storeA.exportBriefNotesJson();

		// Machine B has COMPLETELY shuffled SQLite itemIDs:
		// - id=101 on Machine B is an unrelated paper ('WRONGKEY') -> MUST NOT receive Paper 1's remark!
		// - Paper 1 is at id=905 ('KEYPAPR1') -> matched by itemKey
		// - Paper 2 was re-imported via BibTeX with a brand-new key at id=906 -> matched by unique Title+Year
		// - Paper 3 was merged into survivor id=907 ('SURVIV03') carrying dc:replaces ->OLDMERG3
		const machineBItems = new Map([
			[101, {
				id: 101, libraryID: 1, key: 'WRONGKEY', deleted: false,
				isRegularItem: () => true, isAttachment: () => false,
				getField: (f) => (f === 'title' ? 'Unrelated Biology Paper' : f === 'date' ? '2020' : ''),
			}],
			[905, {
				id: 905, libraryID: 1, key: 'KEYPAPR1', deleted: false,
				isRegularItem: () => true, isAttachment: () => false,
				getField: (f) => (f === 'DOI' ? '10.1038/s41586-026-0001-x' : f === 'title' ? 'Paper One Title' : f === 'date' ? '2026' : ''),
			}],
			[906, {
				id: 906, libraryID: 1, key: 'NEWBIB02', deleted: false,
				isRegularItem: () => true, isAttachment: () => false,
				getField: (f) => (f === 'title' ? 'Unique Ferroelectric Van Der Waals Memory Architecture' : f === 'date' ? '2025' : ''),
			}],
			[907, {
				id: 907, libraryID: 1, key: 'SURVIV03', deleted: false,
				isRegularItem: () => true, isAttachment: () => false,
				getField: (f) => (f === 'title' ? 'Duplicate Paper After Merge' : f === 'date' ? '2024' : ''),
				getRelations: () => ({ 'dc:replaces': ['http://zotero.org/users/999/items/OLDMERG3'] }),
			}],
		]);

		globalThis.Zotero = {
			Items: {
				get: (id) => machineBItems.get(id) || null,
				getByLibraryAndKey: (_lib, key) => [...machineBItems.values()].find((it) => it.key === key) || null,
			},
		};
		const storeB = new WorkspaceStateStore(createMemoryPrefs().prefs);
		assert.equal(storeB.importBriefNotesJson(backupJson, [...machineBItems.values()]), true);

		assert.equal(storeB.getItemRemark(101), '', 'Must never cross-contaminate local itemID 101 belonging to a different Zotero itemKey');
		assert.equal(storeB.getItemRemark(905), '[创新] 第一行\n[局限] 第二行');
		assert.equal(storeB.getItemRemark(906), '[方法] 标题年份回退锚点');
		assert.equal(storeB.getItemRemark(907), '[对比] 合并前副条目简记');
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('Undo buffer, Last-Write-Wins timestamp merge, and 60s .bak rotation protection', async () => {
	const prevIO = globalThis.IOUtils;
	const prevZotero = globalThis.Zotero;
	resetSharedBriefNoteUndoBuffer();

	const files = new Map();
	globalThis.IOUtils = {
		makeDirectory: async () => {},
		exists: async (p) => files.has(p),
		readUTF8: async (p) => files.get(p),
		writeUTF8: async (p, txt) => { files.set(p, txt); },
	};
	globalThis.Zotero = {
		DataDirectory: { dir: '/test-safety-bak' },
		Items: {
			get: (id) => ({
				id, libraryID: 1, key: `KEY00${id}`, deleted: false,
				isRegularItem: () => true, isAttachment: () => false,
				getField: () => '',
			}),
		},
	};

	try {
		const store = new WorkspaceStateStore(createMemoryPrefs().prefs);
		store.setItemRemark(501, '初始重要简记');
		await store.notesCache.flushNow(store.state);

		// Overwrite -> undo buffer records '初始重要简记'
		store.setItemRemark(501, '第 1 次改写');
		await store.notesCache.flushNow(store.state);
		const baselineBak = files.get(store.notesCache.getBackupFilePath());
		assert.match(baselineBak, /初始重要简记/);

		// Rapid auto-debounced save within 60s must NOT clobber baseline .bak.json!
		await new Promise((r) => setTimeout(r, 1600));
		store.setItemRemark(501, '第 2 次快速连打');
		store.notesCache.scheduleSave(store.state, false);
		await new Promise((r) => setTimeout(r, 320));
		assert.equal(files.get(store.notesCache.getBackupFilePath()), baselineBak, '60s throttle must preserve clean .bak baseline during rapid edits');
		assert.match(files.get(store.notesCache.getFilePath()), /第 2 次快速连打/);

		// Undo buffer pops most recent overwrite for item 501
		const popped = getSharedBriefNoteUndoBuffer().popForItem(501);
		assert.equal(popped?.previousText, '第 1 次改写');

		// Last-Write-Wins: older backup must not overwrite newer entry, newer backup must win
		const newerStore = new WorkspaceStateStore(createMemoryPrefs().prefs);
		newerStore.setItemRemark(501, '新设备更新版本');
		const newerJson = newerStore.exportBriefNotesJson();
		assert.equal(store.importBriefNotesJson(newerJson), true);
		assert.equal(store.getItemRemark(501), '新设备更新版本');
	} finally {
		globalThis.IOUtils = prevIO;
		globalThis.Zotero = prevZotero;
	}
});

test('Disabling Workspace module still preserves full local brief-note read/write in VisualNotes, and Extra harvest/backfill tools work cleanly', async () => {
	const prevZotero = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const files = new Map();
	let itemExtra = 'PMID: 998877\nBridgeFlow-Remark: 来自Extra的历史简记';

	const item = {
		id: 301, libraryID: 1, key: 'STANDALONE1', deleted: false,
		isRegularItem: () => true, isAttachment: () => false,
		getField: (f) => (f === 'extra' ? itemExtra : ''),
		setField: (f, v) => { if (f === 'extra') itemExtra = String(v); },
		saveTx: async () => {},
	};

	globalThis.IOUtils = {
		makeDirectory: async () => {},
		exists: async (p) => files.has(p),
		readUTF8: async (p) => files.get(p),
		writeUTF8: async (p, txt) => { files.set(p, txt); },
	};
	globalThis.Zotero = {
		DataDirectory: { dir: '/test-standalone-vn' },
		Libraries: { userLibraryID: 1, getAll: () => [{ libraryID: 1 }] },
		Items: {
			get: (id) => (id === 301 ? item : null),
			getAll: async () => [item],
		},
		getMainWindows: () => [],
	};

	const mem = createMemoryPrefs();
	const app = new BridgeFlowApp({ prefAdapter: mem.adapter });
	app.kernel.prefs.set('modules.workspace.enable', false);
	app.kernel.prefs.set('modules.visualNotes.enable', true);
	app.kernel.prefs.set('modules.inspector.enable', false);
	app.kernel.prefs.set('modules.wordCite.enable', false);
	app.kernel.prefs.set('workspace.syncRemarkToExtra', true);
	try {
		await app.start();
		assert.equal(app.workspace.isActive?.() ?? false, false);
		assert.equal(app.visualNotes.isActive(), true);

		// Harvest & clean Extra into pure local cache
		const harvest = await harvestAndCleanExtraRemarks(app.workspace.store);
		assert.equal(harvest.migrated, 1);
		assert.equal(harvest.cleanedExtra, 1);
		assert.equal(itemExtra, 'PMID: 998877', 'BridgeFlow-Remark must be cleanly stripped while preserving PMID');

		// VisualNotes still reads & writes brief-notes.json even with Workspace module disabled!
		assert.equal(app.visualNotes.remarkColumn.getDisplayForItem(item), '来自Extra的历史简记');
		app.workspace.store.setItemRemark(301, '[创新] 纯本地独立简记');
		assert.equal(app.visualNotes.remarkColumn.getDisplayForItem(item), '[创新] 纯本地独立简记');

		// Backfill pushes local brief note back to Extra on demand
		const backfill = await backfillLocalRemarksToExtra(app.workspace.store.getAllRemarkItemEntries());
		assert.equal(backfill.synced, 1);
		assert.match(itemExtra, /BridgeFlow-Remark: \[创新\] 纯本地独立简记/);
	} finally {
		app.shutdown();
		globalThis.Zotero = prevZotero;
		globalThis.IOUtils = prevIO;
	}
});
