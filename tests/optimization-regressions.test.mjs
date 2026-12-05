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

test('Created groups auto-backup in workspace sessions and closeGroup closes both group and member tabs', async () => {
	const mem = createMemoryPrefs({ 'workspace.enableSessions': true });
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	const store = new WorkspaceStateStore(kernel.prefs);
	const clipboard = new UnifiedClipboardService(new CslFormattingEngine(kernel.prefs), kernel.bus);
	const tabs = new WorkspaceTabController(kernel.prefs, store, clipboard, kernel.bus);

	const grp = store.createGroup('Optics');
	assert.equal(store.state.sessions.length, 1);
	assert.equal(store.state.sessions[0].scopedGroupId, grp.id);
	assert.equal(store.state.sessions[0].name, 'Optics');

	store.renameGroup(grp.id, 'Nonlinear Optics');
	assert.equal(store.state.sessions.length, 1, 'Renaming updates existing workspace backup in-place');
	assert.equal(store.state.sessions[0].name, 'Nonlinear Optics');

	const mockTabs = [
		{ id: 'zotero-pane', type: 'library', title: 'My Library', data: {} },
		{ id: 'tab-1', type: 'reader', title: 'SHG Paper', data: { itemID: 201 } },
		{ id: 'tab-2', type: 'reader', title: 'SFG Paper', data: { itemID: 202 } },
	];
	const closedIds = [];
	const win = {
		Zotero_Tabs: {
			_tabs: mockTabs,
			selectedID: 'tab-1',
			close: async (id) => {
				const list = Array.isArray(id) ? id : [id];
				closedIds.push(...list);
				win.Zotero_Tabs._tabs = win.Zotero_Tabs._tabs.filter((t) => !list.includes(t.id));
			},
		},
		ZoteroPane: { getSelectedItems: () => [] },
	};
	const tracked = tabs.buildTrackedTabs(win).filter((t) => t.tabID !== 'zotero-pane');
	store.assignToGroupBatch(tracked.map((t) => t.key), grp.id);
	assert.equal(store.state.sessions.length, 1);
	assert.deepEqual(store.state.sessions[0].openKeys, tracked.map((t) => t.key));

	const closedCount = await tabs.closeGroup(win, grp.id);
	assert.equal(closedCount, 2);
	assert.deepEqual(closedIds.sort(), ['tab-1', 'tab-2']);
	assert.equal(store.state.groups.length, 0, 'Group is removed from active bar after closing');
	assert.equal(store.state.sessions.length, 1, 'Group remains backed up in workspace sessions');
	assert.equal(store.state.sessions[0].name, 'Nonlinear Optics');
	assert.deepEqual(store.state.sessions[0].openKeys, tracked.map((t) => t.key));
});

test('Group color picker menu renders color dot icons and human-readable color names', async () => {
	const { openContextMenu } = await import('../src/domains/workspace/tabs/xul-menu-helpers.ts');
	const makeNode = (tag) => {
		const attrs = new Map();
		const children = [];
		return {
			tag,
			className: '',
			children,
			setAttribute(k, v) { attrs.set(k, String(v)); },
			getAttribute(k) { return attrs.get(k) ?? null; },
			append(...nodes) { children.push(...nodes); },
			addEventListener() {},
			remove() {},
			openPopup() {},
		};
	};
	const popupset = makeNode('popupset');
	const doc = {
		documentElement: { getAttribute: () => 'zh-CN' },
		createXULElement: (tag) => makeNode(tag),
		getElementById: (id) => (id === 'mainPopupSet' ? popupset : null),
		querySelector: () => null,
	};
	const win = { document: doc };
	openContextMenu(win, makeNode('button'), undefined, 220, (menu) => {
		menu.addSubmenu('分组颜色', 'palette', (sub) => {
			sub.addColorPicker('#0d9488', () => {}, () => {});
		}, '#0d9488');
	});
	const groupPopup = popupset.children[0];
	const submenu = groupPopup.children[0];
	assert.equal(submenu.className, 'menu-iconic');
	assert.match(submenu.getAttribute('image') || '', /^data:image\/svg\+xml,/);
	const items = submenu.children[0].children;
	assert.equal(items[0].getAttribute('label'), '蓝色');
	assert.match(items[0].getAttribute('image') || '', /^data:image\/svg\+xml,/);
	assert.equal(items[1].getAttribute('label'), '青绿 ✓');
	assert.equal(items[8].tag, 'menuseparator');
	assert.equal(items[9].getAttribute('label'), '自定义颜色…');

	// Custom hex color not in presets displays its own swatch entry
	openContextMenu(win, makeNode('button'), undefined, 220, (menu) => {
		menu.addSubmenu('分组颜色', 'palette', (sub) => {
			sub.addColorPicker('#123456', () => {}, () => {});
		}, '#123456');
	});
	const customItems = popupset.children[1].children[0].children[0].children;
	assert.equal(customItems[8].getAttribute('label'), '自定义 (#123456) ✓');
	assert.match(customItems[8].getAttribute('image') || '', /^data:image\/svg\+xml,/);
	assert.equal(customItems[9].tag, 'menuseparator');
	assert.equal(customItems[10].getAttribute('label'), '自定义颜色…');
});


