import test from 'node:test';
import assert from 'node:assert/strict';

import { InfoBriefNoteController } from '../src/domains/visual-notes/reader/info-brief-note.ts';
import { RemarkColumnController } from '../src/domains/visual-notes/columns/library-columns.ts';
import { bindLiveBriefNoteInput } from '../src/domains/visual-notes/hub/collection-notes-inline.ts';
import {
	reconcileRemarkFromExtra,
	resetObservedExtraRemarks,
	clearItemRemarkLocalSuppression,
} from '../src/services/item-remark-sync.ts';
import { clearExtraRemarkCache } from '../src/domains/visual-notes/data-source.ts';

function wait(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeFakeDoc() {
	const listeners = new Map();
	return {
		addEventListener(type, fn, capture) {
			const key = `${type}:${Boolean(capture)}`;
			if (!listeners.has(key)) listeners.set(key, new Set());
			listeners.get(key).add(fn);
		},
		removeEventListener(type, fn, capture) {
			const key = `${type}:${Boolean(capture)}`;
			listeners.get(key)?.delete(fn);
		},
		dispatch(type, ev, capture = true) {
			const key = `${type}:${Boolean(capture)}`;
			for (const fn of listeners.get(key) || []) fn(ev);
		},
		listenerCount() {
			let n = 0;
			for (const set of listeners.values()) n += set.size;
			return n;
		},
	};
}

test('InfoBriefNoteController syncs live typing to memory & row redraw without blur or premature Extra saveTx', async () => {
	const prevZotero = globalThis.Zotero;
	const doc = makeFakeDoc();
	const win = { document: doc };
	let refreshRowCalls = 0;
	let registeredOpts = null;

	let extraVal = '';
	let saveCalls = 0;
	const item = {
		id: 7101,
		deleted: false,
		isRegularItem: () => true,
		isAttachment: () => false,
		getField: (f) => (f === 'extra' ? extraVal : ''),
		setField: (f, v) => { if (f === 'extra') extraVal = String(v); },
		saveTx: async () => { saveCalls += 1; },
	};

	const remarks = new Map();
	const dataSource = {
		getReadingProgress: () => undefined,
		getRemark: (id) => remarks.get(id) || '',
		setRemark: (id, val) => { if (val) remarks.set(id, val); else remarks.delete(id); },
	};

	globalThis.Zotero = {
		getMainWindows: () => [win],
		Items: { get: (id) => (id === 7101 ? item : null) },
		ItemPaneManager: {
			registerInfoRow: (opts) => { registeredOpts = opts; return opts.rowID; },
			unregisterInfoRow: () => {},
			refreshInfoRow: () => { refreshRowCalls += 1; },
		},
	};

	try {
		clearExtraRemarkCache();
		clearItemRemarkLocalSuppression();
		resetObservedExtraRemarks();

		const updates = [];
		const prefs = { get: (k) => (k === 'workspace.syncRemarkToExtra' ? true : false) };
		const ctrl = new InfoBriefNoteController({ prefs, info: { id: 'bridgeflow@test' } }, (ids, live) => {
			updates.push({ ids, live });
		});
		ctrl.setDataSource(dataSource);
		assert.equal(ctrl.register(), true);

		const infoBox = { item };
		const row = {
			closest: (sel) => (sel === 'info-box' ? infoBox : sel.includes('bridgeflow-brief-note') ? row : null),
			contains: () => false,
		};
		const textarea = {
			value: 'h',
			closest: (sel) => (sel.includes('bridgeflow-brief-note') ? row : null),
		};

		doc.dispatch('focusin', { target: textarea });
		assert.equal(ctrl.isEditingItem(7101), true);

		// IME composition frame must be ignored until compositionend
		doc.dispatch('compositionstart', { target: textarea });
		textarea.value = 'niha';
		doc.dispatch('input', { target: textarea, isComposing: true });
		await wait(110);
		assert.equal(remarks.get(7101) || '', '');
		assert.equal(updates.length, 0);

		// compositionend commits live in-memory update within 80ms, without calling saveTx or refreshInfoRow
		textarea.value = '你好世界';
		doc.dispatch('compositionend', { target: textarea });
		await wait(120);
		assert.equal(remarks.get(7101), '你好世界');
		assert.equal(updates.length, 1);
		assert.deepEqual(updates[0], { ids: [7101], live: true });
		assert.equal(saveCalls, 0, 'Live typing must not hammer Zotero SQLite saveTx on every keystroke');

		// refresh([7101]) while actively editing must not clobber focused editor
		ctrl.refresh([7101]);
		assert.equal(refreshRowCalls, 0);

		// Blur / focusout flushes Extra immediately
		doc.dispatch('focusout', { target: textarea, relatedTarget: null });
		await wait(30);
		assert.equal(ctrl.isEditingItem(7101), false);
		assert.equal(saveCalls, 1);
		assert.match(extraVal, /BridgeFlow-Remark: 你好世界/);

		// onSetData also works cleanly and refreshes info row
		registeredOpts.onSetData({ item, value: '最终简记' });
		await wait(30);
		assert.equal(remarks.get(7101), '最终简记');
		assert.ok(refreshRowCalls >= 1);

		ctrl.unregister();
		assert.equal(doc.listenerCount(), 0);
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('RemarkColumnController.refresh invalidates targeted itemTree row cache without full column rebuild', () => {
	const prevZotero = globalThis.Zotero;
	const invalidatedCache = [];
	const invalidatedRows = [];
	let refreshColumnsCalls = 0;

	globalThis.Zotero = {
		getMainWindows: () => [{
			ZoteroPane: {
				itemsView: {
					invalidateRowCache: (ids) => { invalidatedCache.push(ids); },
					getRowIndexByID: (id) => (id === 42 ? 7 : -1),
					tree: {
						invalidateRow: (row) => { invalidatedRows.push(row); },
						invalidate: () => {},
					},
				},
			},
		}],
		ItemTreeManager: {
			registerColumn: (desc) => `bridgeflow-${desc.dataKey}`,
			unregisterColumn: () => {},
			refreshColumns: () => { refreshColumnsCalls += 1; },
		},
	};

	try {
		const col = new RemarkColumnController({ prefs: { get: () => true }, info: { id: 'bridgeflow@test' } });
		col.register();
		col.refresh([42]);
		assert.deepEqual(invalidatedCache, [[42]]);
		assert.deepEqual(invalidatedRows, [7]);
		assert.equal(refreshColumnsCalls, 0, 'Targeted row redraw must avoid heavy ItemTreeManager.refreshColumns()');
		col.unregister();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('reconcileRemarkFromExtra syncs manual Extra edits without clobbering local remarks on unrelated item edits', () => {
	resetObservedExtraRemarks();
	clearItemRemarkLocalSuppression();

	const local = new Map([[88, '本地简记']]);
	let extra = '';
	const item = {
		id: 88,
		deleted: false,
		isRegularItem: () => true,
		getField: () => extra,
	};

	// Unrelated modify (e.g. title/tags changed) when Extra has no BridgeFlow-Remark must NOT wipe local brief note
	assert.equal(
		reconcileRemarkFromExtra(item, (id) => local.get(id) || '', (id, val) => { local.set(id, val); }),
		false,
	);
	assert.equal(local.get(88), '本地简记');

	// User manually edits Extra to add BridgeFlow-Remark -> reconciles into local cache
	extra = 'BridgeFlow-Remark: 来自其他栏';
	assert.equal(
		reconcileRemarkFromExtra(item, (id) => local.get(id) || '', (id, val) => { local.set(id, val); }),
		true,
	);
	assert.equal(local.get(88), '来自其他栏');

	// User manually removes BridgeFlow-Remark line from Extra -> reconciles clear
	extra = '';
	assert.equal(
		reconcileRemarkFromExtra(item, (id) => local.get(id) || '', (id, val) => { local.set(id, val); }),
		true,
	);
	assert.equal(local.get(88), '');
});

test('bindLiveBriefNoteInput updates live on input and persists on blur in Notes Hub', async () => {
	const handlers = new Map();
	const input = {
		value: '初始',
		addEventListener(type, fn) { handlers.set(type, fn); },
		blur() { handlers.get('blur')?.(); },
	};
	const liveWrites = [];
	const finalWrites = [];
	const statuses = [];
	let current = '初始';

	bindLiveBriefNoteInput({
		input,
		initialValue: '初始',
		readCurrent: () => current,
		writeLive: (v) => { current = v; liveWrites.push(v); },
		writeFinal: (v) => { current = v; finalWrites.push(v); },
		persistDisk: async () => true,
		onStatus: (s) => statuses.push(s),
		zh: true,
	});

	input.value = '实时更新';
	handlers.get('input')({ isComposing: false });
	await wait(140);
	assert.deepEqual(liveWrites, ['实时更新']);
	assert.deepEqual(finalWrites, []);

	input.value = '实时更新完成';
	handlers.get('blur')();
	await wait(20);
	assert.deepEqual(finalWrites, ['实时更新完成']);
	assert.equal(statuses.length, 1);
	assert.match(statuses[0], /已保存/);

	// Escape reverts live writes cleanly back to sessionOriginal
	handlers.get('focus')?.();
	input.value = '误输入';
	handlers.get('input')({ isComposing: false });
	await wait(130);
	assert.equal(current, '误输入');
	handlers.get('keydown')({ key: 'Escape', isComposing: false, preventDefault() {} });
	await wait(20);
	assert.equal(input.value, '实时更新完成');
	assert.equal(current, '实时更新完成');
});

test('InfoBriefNoteController Escape-cancel reverts live state, avoids saveTx while focused, flushes on item switch & shutdown, and falls back to Extra without dataSource', async () => {
	const prevZotero = globalThis.Zotero;
	const doc = makeFakeDoc();
	const win = { document: doc };

	const extraById = new Map([[7201, ''], [7202, ''], [7203, '']]);
	const saveCountById = new Map([[7201, 0], [7202, 0], [7203, 0]]);
	const makeItem = (id) => ({
		id,
		deleted: false,
		isRegularItem: () => true,
		isAttachment: () => false,
		getField: (f) => (f === 'extra' ? (extraById.get(id) || '') : ''),
		setField: (f, v) => { if (f === 'extra') extraById.set(id, String(v)); },
		saveTx: async () => { saveCountById.set(id, (saveCountById.get(id) || 0) + 1); },
	});
	const itemA = makeItem(7201);
	const itemB = makeItem(7202);
	const itemC = makeItem(7203);
	const items = new Map([[7201, itemA], [7202, itemB], [7203, itemC]]);

	let persistCalls = 0;
	const remarks = new Map([[7201, '原始简记']]);
	const dataSource = {
		getReadingProgress: () => undefined,
		getRemark: (id) => remarks.get(id) || '',
		setRemark: (id, val) => { if (val) remarks.set(id, val); else remarks.delete(id); },
		persistRemarks: async () => { persistCalls += 1; return true; },
	};

	let registeredOpts = null;
	globalThis.Zotero = {
		getMainWindows: () => [win],
		Items: { get: (id) => items.get(id) || null },
		ItemPaneManager: {
			registerInfoRow: (opts) => { registeredOpts = opts; return opts.rowID; },
			unregisterInfoRow: () => {},
			refreshInfoRow: () => {},
		},
	};

	try {
		clearExtraRemarkCache();
		clearItemRemarkLocalSuppression();
		resetObservedExtraRemarks();

		const prefs = { get: (k) => (k === 'workspace.syncRemarkToExtra' ? true : false) };
		const ctrl = new InfoBriefNoteController({ prefs, info: { id: 'bridgeflow@test' } }, () => {});
		ctrl.setDataSource(dataSource);
		ctrl.register();

		const makeDomFor = (item) => {
			const infoBox = { item };
			const row = {
				closest: (sel) => (sel === 'info-box' ? infoBox : sel.includes('bridgeflow-brief-note') ? row : null),
				contains: () => false,
				querySelector: () => null,
			};
			const ta = {
				value: '',
				closest: (sel) => (sel.includes('bridgeflow-brief-note') ? row : null),
			};
			return { row, ta };
		};

		// 1. Escape cancels live edit and reverts memory back to '原始简记' without saving Extra
		const domA = makeDomFor(itemA);
		doc.dispatch('focusin', { target: domA.ta });
		domA.ta.value = '误改文本';
		doc.dispatch('input', { target: domA.ta, isComposing: false });
		await wait(120);
		assert.equal(remarks.get(7201), '误改文本');
		assert.equal(saveCountById.get(7201), 0);

		doc.dispatch('keydown', { key: 'Escape', isComposing: false, target: domA.ta });
		doc.dispatch('focusout', { target: domA.ta, relatedTarget: null });
		await wait(30);
		assert.equal(remarks.get(7201), '原始简记', 'Escape must revert live memory write');
		assert.equal(saveCountById.get(7201), 0, 'Escape must never write cancelled draft to Extra');

		// 2. Switching to Item B while Item A has pending live edit flushes Item A cleanly,
		//    and staying focused on Item B does not trigger saveTx mid-focus
		doc.dispatch('focusin', { target: domA.ta });
		domA.ta.value = '保留A';
		doc.dispatch('input', { target: domA.ta, isComposing: false });
		const domB = makeDomFor(itemB);
		doc.dispatch('focusin', { target: domB.ta });
		domB.ta.value = '正在输入B';
		doc.dispatch('input', { target: domB.ta, isComposing: false });
		await wait(160);
		assert.equal(remarks.get(7201), '保留A');
		assert.equal(saveCountById.get(7201), 1, 'Previous item must flush Extra when focus moves to another item');
		assert.equal(remarks.get(7202), '正在输入B');
		assert.equal(saveCountById.get(7202), 0, 'Active focused item must NOT run saveTx mid-typing');

		// 3. unregister() flushes pending Item B AND persists brief-notes.json
		ctrl.unregister();
		await wait(30);
		assert.equal(saveCountById.get(7202), 1);
		assert.equal(persistCalls, 1);

		// 4. Standalone mode (no dataSource & syncRemarkToExtra=false) still saves to Extra instead of dropping edits
		const prefsOff = { get: () => false };
		const standalone = new InfoBriefNoteController({ prefs: prefsOff, info: { id: 'bridgeflow@test' } }, () => {});
		standalone.register();
		registeredOpts.onSetData({ item: itemC, value: '独立保存' });
		await wait(30);
		assert.equal(saveCountById.get(7203), 1);
		assert.match(extraById.get(7203) || '', /BridgeFlow-Remark: 独立保存/);
		standalone.unregister();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});
