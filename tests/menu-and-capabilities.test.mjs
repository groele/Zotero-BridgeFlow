import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openZoteroItemContextMenu } from '../src/domains/visual-notes/gallery/gallery-pane-adapter.ts';
import { Win32BridgeService } from '../src/services/win32-bridge.ts';

test('gallery menus require a verifiable current selection', async () => {
	let opened = 0;
	const pane = { onItemsContextMenuOpen: () => opened++ };
	await openZoteroItemContextMenu({ ZoteroPane: pane }, {}, new Set([4]));
	assert.equal(opened, 0);
});

test('a menu built asynchronously never opens for another tab or selection', async () => {
	for (const reason of ['selection', 'tab', 'tree', 'closed', 'card']) {
		let opened = 0;
		const card = { isConnected: true };
		const win = { document: { getElementById: () => ({ openPopupAtScreen: () => opened++ }) },
			Zotero_Tabs: { selectedID: 'A', selectedType: 'library' }, ZoteroPane: {
				itemsView: {}, getSelectedItems: () => [4], async buildItemContextMenu() {
					if (reason === 'selection') this.getSelectedItems = () => [7];
					if (reason === 'tab') win.Zotero_Tabs.selectedID = 'B';
					if (reason === 'tree') this.itemsView = {};
					if (reason === 'closed') win.closed = true;
					if (reason === 'card') card.isConnected = false;
				},
			} };
		await openZoteroItemContextMenu(win, { target: card }, new Set([4]));
		assert.equal(opened, 0, reason);
	}
});

test('Standard bundle includes native integration and excludes direct clipboard reads', () => {
	assert.match(readFileSync('zoterobridgeflow.js', 'utf8'), /ctypes\.sys\.mjs/);
	for (const name of ['zoterobridgeflow.js', 'zoterobridgeflow_prefs.js']) {
		assert.doesNotMatch(readFileSync(name, 'utf8'), /getClipboardText|clipboard\.getData|clipboard\.readText/i);
	}
	const bridge = new Win32BridgeService();
	assert.equal(bridge.supportsNativeWin32(), false);
	assert.equal(bridge.probeCursorWordDropTarget().status, 'unknown');
	assert.equal(bridge.verifyDroppedWordTarget(), false);
});

test('Gallery forwards the original event once only for the matching host selection', async () => {
	const events = [];
	const win = { ZoteroPane: {
		getSelectedItems: ids => ids ? [3, 2] : [],
		onItemsContextMenuOpen: event => events.push(event),
	} };
	const event = {};
	await openZoteroItemContextMenu(win, event, new Set([2, 4]));
	assert.equal(events.length, 0);
	await openZoteroItemContextMenu(win, event, new Set([2, 3]));
	assert.equal(events.length, 1);
	assert.equal(events[0], event);
});
