import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { UnifiedClipboardService } from '../src/services/clipboard-service.ts';
import { CslFormattingEngine } from '../src/services/csl-engine.ts';
import { ReadingColumnsController } from '../src/domains/visual-notes/columns/library-columns.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';

function createMemoryPrefs(seed = {}) {
	const store = new Map(Object.entries(seed).map(([k, v]) => [`extensions.zotero.bridgeflow.${k}`, v]));
	let setCount = 0;
	return {
		get setCount() { return setCount; },
		resetSetCount() { setCount = 0; },
		adapter: {
			get: (k) => store.get(k),
			set: (k, v) => { setCount++; store.set(k, v); },
			clear: (k) => store.delete(k),
		},
	};
}

test('ReadingColumnsController uses O(1) LRU eviction at 5000 entries instead of clearing the entire cache', () => {
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefs().adapter });
	let lookups = 0;
	const dataSource = {
		getReadingRevision: () => 1,
		getReadingProgress: (id) => {
			lookups++;
			return { readSeconds: id * 10, lastPage: 1, totalPages: 10 };
		},
		getRemark: () => '',
		setRemark: () => {},
		getRemarkMode: () => '',
		setRemarkMode: () => {},
	};
	const ctrl = new ReadingColumnsController(kernel, dataSource);

	for (let id = 1; id <= 5000; id++) {
		ctrl.getReadProgressForItem({ id });
	}
	assert.equal(lookups, 5000);

	// Touch id=1 so it becomes the most recently used entry
	const hit1 = ctrl.getReadProgressForItem({ id: 1 });
	assert.equal(hit1?.readSeconds, 10);
	assert.equal(lookups, 5000);

	// Insert id=5001: should evict id=2 (oldest), keeping id=1 and id=5000 warm
	ctrl.getReadProgressForItem({ id: 5001 });
	assert.equal(lookups, 5001);

	ctrl.getReadProgressForItem({ id: 1 });
	ctrl.getReadProgressForItem({ id: 5000 });
	assert.equal(lookups, 5001, 'Hot entries id=1 and id=5000 remain cached');

	// id=2 was evicted so it triggers a fresh lookup
	ctrl.getReadProgressForItem({ id: 2 });
	assert.equal(lookups, 5002);
});

test('WorkspaceTabController.sleepInactiveTabs and collectionToGroup batch store saves into a single write', () => {
	const mem = createMemoryPrefs({ 'workspace.enableTabSleep': true });
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	const store = new WorkspaceStateStore(kernel.prefs);
	const clipboard = new UnifiedClipboardService(new CslFormattingEngine(kernel.prefs), kernel.bus);
	const tabs = new WorkspaceTabController(kernel.prefs, store, clipboard, kernel.bus);

	const unloaded = [];
	const mockTabs = [
		{ id: 'zotero-pane', type: 'library', title: 'My Library', data: {} },
		{ id: 'tab-1', type: 'reader', title: 'Paper 1', data: { itemID: 101 } },
		{ id: 'tab-2', type: 'reader', title: 'Paper 2', data: { itemID: 102 } },
		{ id: 'tab-3', type: 'reader', title: 'Paper 3', data: { itemID: 103 } },
		{ id: 'tab-4', type: 'reader', title: 'Paper 4', data: { itemID: 104 } },
	];
	const win = {
		Zotero_Tabs: {
			_tabs: mockTabs,
			selectedID: 'tab-1',
			canUnload: () => true,
			unload: (id) => { unloaded.push(id); return true; },
		},
		ZoteroPane: { getSelectedItems: () => [] },
	};

	let changeEvents = 0;
	store.onChange(() => { changeEvents++; });
	mem.resetSetCount();

	const trackedBefore = tabs.buildTrackedTabs(win).filter((t) => t.tabID !== 'tab-1');
	const slept = tabs.sleepInactiveTabs(win);
	assert.equal(slept, 3);
	assert.deepEqual(unloaded, ['tab-2', 'tab-3', 'tab-4']);
	assert.equal(changeEvents, 1, 'Batch sleep emits only one store change');
	assert.equal(mem.setCount, 1, 'Batch sleep writes preferences only once');
	for (const t of trackedBefore) {
		assert.equal(store.isSleeping(t.key), true);
	}

	changeEvents = 0;
	mem.resetSetCount();
	store.createGroup('未分类');
	changeEvents = 0;
	mem.resetSetCount();
	const grouped = tabs.collectionToGroup(win, '未分类');
	assert.equal(grouped, 4);
	assert.equal(changeEvents, 1, 'collectionToGroup emits only one store change');
	assert.equal(mem.setCount, 1, 'collectionToGroup writes preferences only once');
});
