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

test('openTextPromptModal deduplicates backdrops and closes on modal Escape', async () => {
	const { openTextPromptModal } = await import('../src/domains/workspace/tabs/popup-menu-helpers.ts');
	const makeEl = (tag) => {
		const listeners = new Map();
		const el = {
			tag,
			className: '',
			type: '',
			placeholder: '',
			value: '',
			textContent: '',
			style: {},
			children: [],
			parentNode: null,
			append(...nodes) {
				for (const n of nodes) {
					n.parentNode = el;
					el.children.push(n);
				}
			},
			appendChild(n) { n.parentNode = el; el.children.push(n); return n; },
			remove() {
				if (el.parentNode) {
					el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
					el.parentNode = null;
				}
			},
			addEventListener(t, fn) {
				if (!listeners.has(t)) listeners.set(t, []);
				listeners.get(t).push(fn);
			},
			dispatch(t, ev = {}) {
				for (const fn of listeners.get(t) || []) fn({ preventDefault() {}, stopPropagation() {}, ...ev });
			},
			focus() {},
			select() {},
		};
		return el;
	};
	const root = makeEl('window');
	const doc = {
		documentElement: root,
		activeElement: null,
		createElementNS: (_ns, tag) => makeEl(tag),
		querySelectorAll: (sel) => (sel === '.zbf-prompt-backdrop' ? [...root.children.filter((c) => c.className === 'zbf-prompt-backdrop')] : []),
	};
	const win = { document: doc, innerWidth: 1200, innerHeight: 800, setTimeout: (fn) => { fn(); return 1; } };

	openTextPromptModal(win, 'First', '', 'A', () => {});
	openTextPromptModal(win, 'Second', '', 'B', () => {});
	assert.equal(root.children.length, 1, 'Second prompt replaces prior backdrop instead of stacking');
	const modal = root.children[0].children[0];
	modal.dispatch('keydown', { key: 'Escape' });
	assert.equal(root.children.length, 0, 'Escape on modal container closes prompt');
});

test('loadAttachmentPreviewDoc includes item-details owner in zbf:pdf-attachment-selected detail', async () => {
	const { loadAttachmentPreviewDoc } = await import('../src/domains/inspector/pdf/pdf-viewport-manager.ts');
	const ownerNode = { tagName: 'ITEM-DETAILS' };
	const dispatched = [];
	const state = {
		win: { CustomEvent },
		doc: { dispatchEvent: (ev) => dispatched.push(ev) },
		body: { closest: (sel) => (sel === 'item-details' ? ownerNode : null) },
		root: {},
		customSection: null,
		collapsible: null,
		viewportEl: { textContent: '' },
		statusEl: { textContent: '', hidden: true, style: {}, setAttribute() {}, removeAttribute() {} },
		pageLabel: { textContent: '' },
		zoomLabel: { textContent: '' },
		prevBtn: { disabled: false },
		nextBtn: { disabled: false },
		openBtn: { disabled: false },
		attSelect: { textContent: '', style: {} },
		compareUI: {},
		compare: { mode: 'auto', tabType: 'library', currentAttachmentID: 0, pickedAttachmentID: 0 },
		ownerID: 100,
		attachment: null,
		attachments: [],
		slots: [],
		pageByAttachment: new Map(),
		pdfDoc: null,
		observer: null,
		loadTimer: null,
		generation: 0,
		loading: false,
		currentPage: 0,
		numPages: 0,
		zoom: 1,
		fitWidth: true,
	};
	await loadAttachmentPreviewDoc(state, { id: 42, getFilePathAsync: async () => '' }, () => {});
	assert.equal(dispatched.length, 1);
	assert.equal(dispatched[0].type, 'zbf:pdf-attachment-selected');
	assert.equal(dispatched[0].detail.owner, ownerNode);
	assert.equal(dispatched[0].detail.ownerID, 100);
	assert.equal(dispatched[0].detail.attachmentID, 42);
});

test('FigurePinManager prunes disconnected pins on pin() and releases drag listeners on window blur', async () => {
	const { FigurePinManager } = await import('../src/domains/visual-notes/reader/figure-pin-window.ts');
	const winListeners = new Map();
	const win = {
		closed: false,
		innerWidth: 1200,
		innerHeight: 800,
		addEventListener(t, fn) {
			if (!winListeners.has(t)) winListeners.set(t, new Set());
			winListeners.get(t).add(fn);
		},
		removeEventListener(t, fn) {
			winListeners.get(t)?.delete(fn);
		},
		dispatch(t, ev = {}) {
			for (const fn of [...(winListeners.get(t) || [])]) fn(ev);
		},
	};
	const makeEl = (tag) => {
		const listeners = new Map();
		const el = {
			tag,
			className: '',
			textContent: '',
			isConnected: true,
			style: { setProperty() {} },
			children: [],
			setAttribute() {},
			removeAttribute() {},
			appendChild(c) { el.children.push(c); return c; },
			remove() { el.isConnected = false; },
			addEventListener(t, fn) {
				if (!listeners.has(t)) listeners.set(t, []);
				listeners.get(t).push(fn);
			},
			removeEventListener(t, fn) {
				listeners.set(t, (listeners.get(t) || []).filter((f) => f !== fn));
			},
			dispatch(t, ev = {}) {
				for (const fn of listeners.get(t) || []) fn({ stopPropagation() {}, ...ev });
			},
		};
		return el;
	};
	const docHead = makeEl('head');
	const body = makeEl('body');
	const doc = {
		defaultView: win,
		head: docHead,
		body,
		documentElement: { getAttribute: () => 'zh-CN', appendChild(c) { docHead.appendChild(c); return c; } },
		getElementById: () => null,
		createElementNS: (_ns, tag) => makeEl(tag),
	};

	const mgr = new FigurePinManager();
	const s1 = mgr.pin(doc, { id: 'p1', title: 'Fig 1' });
	assert.equal(mgr.getCount(), 1);
	const card = body.children.find((c) => c.className === 'zbf-fig-pin');
	const head = card.children[0];
	head.dispatch('mousedown', { button: 0, clientX: 100, clientY: 100, target: head });
	assert.equal(winListeners.get('mousemove')?.size, 1);
	assert.equal(winListeners.get('blur')?.size, 1);

	win.dispatch('blur');
	assert.equal(winListeners.get('mousemove')?.size, 0, 'blur removes mousemove listener');
	assert.equal(winListeners.get('mouseup')?.size, 0, 'blur removes mouseup listener');
	assert.equal(winListeners.get('blur')?.size, 0, 'blur removes blur listener');
	const beforeLeft = s1.left;
	win.dispatch('mousemove', { clientX: 500, clientY: 500 });
	assert.equal(s1.left, beforeLeft, 'Card no longer moves after blur');

	card.isConnected = false;
	const s2 = mgr.pin(doc, { id: 'p2', title: 'Fig 2' });
	assert.equal(mgr.getCount(), 1, 'Disconnected p1 was pruned before adding p2');
	assert.equal(s2.left, 48, 'Cascade offset resets cleanly after pruning disconnected pin');
	mgr.dispose();
});

test('ReaderMinimapController skips annotation scans when hidden and refreshes when shown again', async () => {
	const { ReaderMinimapController } = await import('../src/domains/visual-notes/reader/reader-minimap.ts');
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefs().adapter });
	let annotationReads = 0;
	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = {
		Items: {
			get: (id) => (id === 77 ? {
				id: 77,
				parentItemID: 70,
				getAnnotations: () => { annotationReads++; return []; },
			} : null),
		},
	};
	try {
		const primaryDoc = {
			head: { appendChild() {} },
			body: { contains: () => false, appendChild() {} },
			documentElement: { getAttribute: () => 'zh-CN', appendChild() {} },
			getElementById: () => null,
			querySelector: () => null,
			querySelectorAll: () => [],
			createElementNS: () => ({ style: {}, setAttribute() {}, remove() {}, appendChild() {} }),
		};
		const reader = {
			itemID: 77,
			_internalReader: { _primaryView: { _iframeWindow: { document: primaryDoc } } },
		};
		const ctrl = new ReaderMinimapController(kernel, reader);
		ctrl.setVisible(false);
		ctrl.refreshFromReader();
		ctrl.refreshFromReader();
		assert.equal(annotationReads, 0, 'Hidden minimap skips getAnnotations scanning');

		ctrl.setVisible(true);
		assert.equal(annotationReads, 1, 'Re-showing dirty minimap performs one fresh scan');
		ctrl.dispose();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('ItemPanePositionCoordinator aborts async reorder when owner disconnects or coordinator disposes', async () => {
	const { ItemPanePositionCoordinator } = await import('../src/services/pane-positioner.ts');
	const coord = new ItemPanePositionCoordinator();
	coord.setTarget('a', { sectionID: 'sec-a', getPosition: () => 'zotero-editpane-item-box' });
	coord.setTarget('b', { sectionID: 'sec-b', getPosition: () => 'zotero-editpane-item-box' });

	let reorders = 0;
	let releaseFirst = null;
	const owner = {
		isConnected: true,
		skipRender: false,
		getPanes: () => [
			{ dataset: { pane: 'info' } },
			{ dataset: { pane: 'tags' } },
			{ dataset: { pane: 'sec-a' } },
			{ dataset: { pane: 'sec-b' } },
		],
		changePaneOrder: () => {
			reorders++;
			return new Promise((resolve) => { releaseFirst = resolve; });
		},
	};

	coord.queue(owner);
	await new Promise((r) => setTimeout(r, 35));
	assert.equal(reorders, 1);
	owner.isConnected = false;
	releaseFirst();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(reorders, 1, 'Second pane reorder is aborted once owner disconnects');
	coord.dispose();
});

test('ReaderAttachmentSwitcher clears warmedAttachmentIDs on disable/stop and uses FIFO eviction at 200 entries', async () => {
	const { ReaderAttachmentSwitcher } = await import('../src/domains/workspace/reader/reader-attachment-switcher.ts');
	const mem = createMemoryPrefs({ 'workspace.enableReaderAttachmentSwitcher': true });
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	const store = new WorkspaceStateStore(kernel.prefs);
	const switcher = new ReaderAttachmentSwitcher(kernel, store);
	switcher.start();

	const warmed = switcher.warmedAttachmentIDs;
	for (let id = 1; id <= 250; id++) switcher.warmAttachmentItem(id);
	assert.equal(warmed.size, 200, 'warmedAttachmentIDs stays capped at 200 via FIFO eviction instead of clearing');
	assert.equal(warmed.has(1), false, 'Oldest entry is evicted');
	assert.equal(warmed.has(250), true, 'Newest entry is retained');

	kernel.prefs.set('workspace.enableReaderAttachmentSwitcher', false);
	switcher.syncPref();
	assert.equal(warmed.size, 0, 'Disabling switcher clears warmedAttachmentIDs');

	switcher.warmAttachmentItem(99);
	assert.equal(warmed.size, 1);
	switcher.stop();
	assert.equal(warmed.size, 0, 'stop() clears warmedAttachmentIDs');
});

test('WordCiteSectionController debounces bursts of item notifier events and cancels timer on unregister', async () => {
	const { WordCiteSectionController } = await import('../src/domains/inspector/word-panel/word-cite-section.ts');
	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefs().adapter });
	const services = {
		itemPanes: { register: () => ({ sectionID: 'sec-word', dispose() {} }) },
		panePositions: { setTarget() {}, observeAndQueue() {} },
		clipboard: { writePayload: () => true },
		reminders: { isIgnored: () => false, setIgnored() {} },
	};
	const ctrl = new WordCiteSectionController(kernel, services);
	let renderCalls = 0;
	ctrl.renderAllBodies = () => { renderCalls++; };
	ctrl.register();
	renderCalls = 0;

	for (let i = 0; i < 6; i++) {
		kernel.bus.emit('notifier:event', { event: 'modify', type: 'item', ids: [] });
	}
	assert.equal(renderCalls, 0, 'Notifier bursts do not synchronously re-render');
	await new Promise((r) => setTimeout(r, 55));
	assert.equal(renderCalls, 1, 'Burst coalesces into a single debounced render');

	kernel.bus.emit('notifier:event', { event: 'modify', type: 'item', ids: [] });
	ctrl.unregister();
	await new Promise((r) => setTimeout(r, 55));
	assert.equal(renderCalls, 1, 'unregister cancels pending debounced render');
});

test('STATUS_RATING_CSS applies appearance: none on interactive popover controls', async () => {
	const { STATUS_RATING_CSS } = await import('../src/domains/visual-notes/columns/status-rating-popover.ts');
	for (const selector of ['.zbf-status-pop-item', '.zbf-status-pop-swatch', '.zbf-status-pop-input', '.zbf-status-pop-add']) {
		const line = STATUS_RATING_CSS.split('\n').find((l) => l.startsWith(`${selector} {`));
		assert.ok(line, `CSS rule exists for ${selector}`);
		assert.match(line, /appearance:\s*none;/, `${selector} declares appearance: none`);
		assert.match(line, /-moz-appearance:\s*none;/, `${selector} declares -moz-appearance: none`);
	}
});




