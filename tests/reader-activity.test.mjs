import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';
import { WorkspaceDomainModule } from '../src/domains/workspace/module.ts';
import { ReaderNeighborPublisher } from '../src/domains/workspace/reader/reader-neighbors.ts';
import { flushWorkspaceReadingProgress } from '../src/domains/workspace/workspace-maintenance.ts';
import { WorkspaceWindowUI } from '../src/domains/workspace/workspace-ui.ts';

function fixture(t) {
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	const kernel = new PluginKernel();
	const store = new WorkspaceStateStore(kernel.prefs);
	const tabs = new WorkspaceTabController(kernel.prefs, store, {});
	const win = { AbortController, Zotero_Tabs: {
		selectedID: 'a', _tabs: [{ id: 'a', type: 'reader', data: { itemID: 51 } }],
	} };
	globalThis.Zotero = { Reader: { getByTabID: () => ({
		_iframeWindow: { PDFViewerApplication: { page: 8, pagesCount: 19 } },
	}) } };
	return { win, tabs, kernel, store };
}

test('reading ticks use native identity without loading unrelated metadata', t => {
	const { win, tabs, store } = fixture(t);
	tabs.buildTrackedTabs = () => assert.fail('unexpected full projection');
	assert.equal(tabs.trackReadingProgress(win, 15), true);
	assert.equal(store.state.readingProgress['item:51'].lastPage, 8);
	assert.deepEqual(tabs.resolveActiveReaderSnapshot(win), { tabID: 'a', key: 'item:51', page: 8, total: 19 });
	win.Zotero_Tabs._tabs[0].data.itemID = 52;
	assert.equal(tabs.resolveActiveReaderSnapshot(win).key, 'item:52');
	win.Zotero_Tabs._tabs[0].type = 'note';
	assert.equal(tabs.trackReadingProgress(win, 15), false);
	win.Zotero_Tabs._tabs = [];
	assert.equal(tabs.resolveActiveReaderSnapshot(win), null);
	assert.equal(tabs.trackReadingProgress(win, 5, { overrideKey: 'item:51', overrideLastPage: 9 }), true);
});

test('switching from the library does not credit library time to the newly opened PDF', t => {
	const { win, tabs, store } = fixture(t);
	const now = Date.now();
	const lastReaderByWin = new WeakMap();
	const ctx = { tabs, store, kernel: { prefs: { get: () => true } }, windows: [win], lastReaderByWin,
		lastReadingTickAt: now - 9000, lastActivityAt: now, readingDirty: false };
	store.saveReadingProgress = () => {};
	flushWorkspaceReadingProgress(ctx, 2, true);
	assert.equal(store.state.readingProgress['item:51'], undefined);
	assert.equal(lastReaderByWin.get(win).key, 'item:51');
	win.Zotero_Tabs.selectedID = 'zotero-pane';
	flushWorkspaceReadingProgress(ctx, 2, true);
	assert.equal(store.state.readingProgress['item:51'].lastPage, 8);
});

test('tab selection updates sleeping and collapsed state without preparing a second full layout', t => {
	const { win, kernel } = fixture(t);
	const workspace = new WorkspaceDomainModule(kernel, { clipboard: {} });
	const calls = [];
	workspace.windows.set(win, {});
	workspace.tabs.buildTrackedTabs = () => assert.fail('unexpected full projection');
	workspace.refreshAllWindows = () => calls.push('refresh');
	workspace.store = { state: { collapsed: ['g'] }, groupOfKey: () => 'g', isSleeping: () => true,
		touchViewed: k => calls.push(k), removeVirtualMember: () => {},
		setSleeping: (key,v) => calls.push([key,v]), setCollapsed: (key,v) => calls.push([key,v]) };
	workspace.handleTabEvent('select', ['a']);
	assert.deepEqual(calls, ['item:51', ['item:51', false], ['g', false], 'refresh']);
});

test('reader comparison updates renamed titles and parent changes without duplicate events', () => {
	const events = [];
	const publisher = new ReaderNeighborPublisher({ emit: (_, item) => events.push(item) });
	const win = { Zotero_Tabs: { selectedID: 'a' } };
	const rows = ['a','b'].map((tabID, i) => ({ tabID, itemID: i+1, type:'reader', title: tabID, parentItemID: 4 }));
	publisher.publish(win, rows);
	rows[1].title = 'Updated | title';
	publisher.publish(win, rows);
	rows[1].parentItemID = 7;
	publisher.publish(win, rows);
	publisher.publish(win, rows);
	assert.equal(events.length, 3);
	assert.equal(events[1].right.title, 'Updated | title');
	assert.equal(events[2].right.parentItemID, 7);
});

test('replaced, sleeping and closed readers immediately lose their activity listeners', t => {
	const { win } = fixture(t);
	const ui = new WorkspaceWindowUI(win);
	ui.lifetime = new AbortController();
	let doc = new EventTarget();
	let events = 0;
	ui.onInputActivity = () => events++;
	globalThis.Zotero.Reader.getByTabID = () => ({ _internalReader: { _primaryView: { _iframeWindow: { document: doc } } } });
	const wheel = target => target.dispatchEvent(new Event('wheel'));
	ui.bindOpenReaderDocs();
	ui.bindOpenReaderDocs();
	wheel(doc);
	const old = doc;
	doc = new EventTarget();
	ui.bindOpenReaderDocs();
	wheel(old);
	wheel(doc);
	assert.equal(events, 2);
	win.Zotero_Tabs._tabs[0].type = 'reader-unloaded';
	ui.bindOpenReaderDocs();
	wheel(doc);
	assert.equal(events, 2);
	win.Zotero_Tabs._tabs[0].type = 'reader';
	ui.bindOpenReaderDocs();
	wheel(doc);
	win.Zotero_Tabs._tabs = [];
	ui.bindOpenReaderDocs();
	wheel(doc);
	assert.equal(events, 3);
	ui.destroy();
});
