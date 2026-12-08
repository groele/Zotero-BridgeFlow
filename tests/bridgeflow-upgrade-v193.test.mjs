import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { DailyFolderDomainModule } from '../src/domains/daily-folder/module.ts';
import { DailyFolderPopupController } from '../src/domains/daily-folder/calendar-popup.ts';
import { SpotlightFusionBridge } from '../src/bridges/spotlight-fusion-bridge.ts';
import { openCitationLookupInWindow } from '../src/domains/inspector/lookup/citation-lookup-ui.ts';
import { setRawStatusFeedback, setStatusFeedback } from '../src/prefs/dependencies.ts';
import { WorkspaceWindowUI } from '../src/domains/workspace/workspace-ui.ts';
import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeDomMock() {
	const docListeners = new Map();
	const winListeners = new Map();
	const byId = new Map();
	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const el = {
			tagName: tag.toUpperCase(),
			localName: tag.toLowerCase(),
			id: '',
			className: '',
			textContent: '',
			value: '',
			title: '',
			hidden: false,
			disabled: false,
			isConnected: true,
			children,
			parentElement: null,
			style: {},
			classList: {
				add() {},
				remove() {},
				toggle() {},
			},
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') { el.id = String(v); byId.set(el.id, el); }
			},
			getAttribute(k) { return attrs.get(k) ?? null; },
			removeAttribute(k) { attrs.delete(k); },
			hasAttribute(k) { return attrs.has(k); },
			append(...nodes) { for (const n of nodes) el.appendChild(n); },
			appendChild(n) {
				if (n) {
					n.parentElement = el;
					children.push(n);
					if (n.id) byId.set(n.id, n);
				}
				return n;
			},
			remove() { el.isConnected = false; if (el.id) byId.delete(el.id); },
			contains(node) {
				if (!node) return false;
				if (node === el) return true;
				return children.some((c) => typeof c?.contains === 'function' && c.contains(node));
			},
			querySelector(sel) {
				if (sel.startsWith('#')) return byId.get(sel.slice(1)) ?? null;
				const cls = sel.startsWith('.') ? sel.slice(1) : '';
				const attrMatch = sel.match(/^\[([^=\]]+)\*="([^"]+)"\]$/);
				const walk = (node) => {
					for (const ch of node.children || []) {
						if (cls && String(ch.className || '').split(/\s+/).includes(cls)) return ch;
						if (attrMatch && String(ch.getAttribute?.(attrMatch[1]) || '').includes(attrMatch[2])) return ch;
						const nested = walk(ch);
						if (nested) return nested;
					}
					return null;
				};
				return walk(el);
			},
			querySelectorAll(sel) {
				const out = [];
				const walk = (node) => {
					for (const ch of node.children || []) {
						if (sel.startsWith('[data-df-action]') || sel === `[data-df-action="${sel}"]`) out.push(ch);
						walk(ch);
					}
				};
				walk(el);
				return out;
			},
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				const list = listeners.get(type) || [];
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			dispatch(type, ev = {}) {
				for (const fn of listeners.get(type) || []) fn(ev);
			},
			click() {
				el.dispatch('click', { target: el });
			},
			focus() {},
		};
		return el;
	};
	const root = makeEl('div');
	const doc = {
		documentElement: root,
		head: root,
		body: root,
		l10n: { resolvedAttributes: true },
		createElementNS(_ns, tag) { return makeEl(tag); },
		createElement(tag) { return makeEl(tag); },
		getElementById(id) { return byId.get(id) ?? null; },
		querySelector(sel) { return root.querySelector(sel); },
		querySelectorAll() { return []; },
		addEventListener(type, fn) {
			if (!docListeners.has(type)) docListeners.set(type, []);
			docListeners.get(type).push(fn);
		},
		removeEventListener(type, fn) {
			const list = docListeners.get(type) || [];
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		dispatchDoc(type, ev) {
			for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
		},
	};
	const win = {
		document: doc,
		innerWidth: 1280,
		innerHeight: 800,
		AbortController,
		setTimeout,
		clearTimeout,
		addEventListener(type, fn) {
			if (!winListeners.has(type)) winListeners.set(type, []);
			winListeners.get(type).push(fn);
		},
		removeEventListener(type, fn) {
			const list = winListeners.get(type) || [];
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		dispatchWin(type, ev = {}) {
			for (const fn of [...(winListeners.get(type) || [])]) fn(ev);
		},
	};
	doc.defaultView = win;
	return { win, doc, makeEl };
}

test('prefs.xhtml binds data-zbf-pref on Daily Folder rootCollectionName and dateFormat inputs', () => {
	const xhtml = fs.readFileSync(path.join(ROOT_DIR, 'prefs.xhtml'), 'utf8');
	assert.match(xhtml, /id="zbf-inp-df-root"[^>]*data-zbf-pref="dailyFolder\.rootCollectionName"/);
	assert.match(xhtml, /id="zbf-inp-df-fmt"[^>]*data-zbf-pref="dailyFolder\.dateFormat"/);
});

test('setRawStatusFeedback removes stale data-l10n-id before setting custom status text', () => {
	const { doc, makeEl } = makeDomMock();
	const status = makeEl('div');
	status.setAttribute('id', 'zbf-prefs-status');
	doc.documentElement.appendChild(status);

	setStatusFeedback(doc, 'zbf-prefs-status-saved', 'Saved');
	assert.equal(status.getAttribute('data-l10n-id'), 'zbf-prefs-status-saved');

	setRawStatusFeedback(doc, '✓ Backfilled 7d: scanned 5, filed 2');
	assert.equal(status.getAttribute('data-l10n-id'), null);
	assert.equal(status.textContent, '✓ Backfilled 7d: scanned 5, filed 2');
});

test('DailyFolderPopupController keeps popup open when clicking child SVG inside anchor and renders bridge actions', () => {
	const { win, doc, makeEl } = makeDomMock();
	const kernel = new PluginKernel();
	kernel.ports.register('workspace', {
		focusOrOpenItem: async () => 'opened',
		groupOpenTabsByItemIDs: () => true,
		getGroupSummaries: () => [],
		registerSpotlightProvider: () => () => {},
		refreshViews: () => {},
	});
	kernel.ports.register('visual-notes', {
		openMatrix: () => {},
		openHub: () => {},
		toggleGallery: () => {},
		refreshLibraryViews: () => {},
	});

	const anchor = makeEl('button');
	const childSvg = makeEl('svg');
	const childPath = makeEl('path');
	childSvg.appendChild(childPath);
	anchor.appendChild(childSvg);

	const popup = new DailyFolderPopupController(
		win,
		() => ({ rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', createOnDateClick: false }),
		kernel,
	);
	popup.open(anchor);
	assert.equal(popup.isOpen(), true);

	doc.dispatchDoc('mousedown', { target: childPath });
	assert.equal(popup.isOpen(), true, 'clicking child path inside anchor should not close popup before click');

	const popupEl = doc.getElementById('zbf-daily-folder-popup');
	assert.ok(popupEl);
	const wsBtn = popupEl.querySelector('.zbf-df-bridge-btn');
	assert.ok(wsBtn, 'bridge quick-action buttons should be rendered in popup footer');

	doc.dispatchDoc('mousedown', { target: makeEl('div') });
	assert.equal(popup.isOpen(), false, 'clicking outside popup and anchor should close popup');
});

test('DailyFolderDomainModule registers bridge Spotlight commands and prefers active ZoteroPane window on item:add', async () => {
	const kernel = new PluginKernel();
	kernel.prefs.set('modules.dailyFolder.enable', true);
	kernel.prefs.set('dailyFolder.autoFileNewItems', true);
	kernel.ports.register('workspace', {
		focusOrOpenItem: async () => 'opened',
		groupOpenTabsByItemIDs: () => true,
		getGroupSummaries: () => [],
		registerSpotlightProvider: () => () => {},
		refreshViews: () => {},
	});
	kernel.ports.register('visual-notes', {
		openMatrix: () => {},
		openHub: () => {},
		toggleGallery: () => {},
		refreshLibraryViews: () => {},
	});

	const { win: win1 } = makeDomMock();
	const { win: win2 } = makeDomMock();
	let win1Calls = 0;
	let win2Calls = 0;
	win1.Zotero = { Items: { get: (id) => { win1Calls++; return { id, isRegularItem: () => false }; } } };
	win2.Zotero = { Items: { get: (id) => { win2Calls++; return { id, isRegularItem: () => false }; } } };

	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = { getActiveZoteroPane: () => ({ window: win2 }) };
	try {
		const mod = new DailyFolderDomainModule(kernel);
		mod.start();
		mod.onMainWindowLoad(win1);
		mod.onMainWindowLoad(win2);

		const cmds = kernel.commands.query('today', win1);
		assert.ok(cmds.some((c) => c.id === 'cmd:open-today-in-workspace'));
		assert.ok(cmds.some((c) => c.id === 'cmd:open-today-in-matrix'));

		kernel.notifier.dispatch({ event: 'add', type: 'item', ids: [101] });
		await new Promise((r) => setTimeout(r, 10));
		assert.equal(win2Calls, 1);
		assert.equal(win1Calls, 0);
		mod.stop();
	} finally {
		globalThis.Zotero = prevZotero;
	}
});

test('WorkspaceWindowUI throttles rapid blur callbacks', () => {
	const { win } = makeDomMock();
	const kernel = new PluginKernel();
	const store = new WorkspaceStateStore(kernel.prefs, kernel.logger);
	const tabs = new WorkspaceTabController(kernel.prefs, store, kernel.bus, kernel.logger);
	const engine = new WorkspaceSpotlightEngine(kernel.prefs, store, tabs, kernel.commands);
	let blurCount = 0;
	const ui = new WorkspaceWindowUI(win, kernel.prefs, store, tabs, engine, undefined, () => { blurCount++; });
	win.dispatchWin('blur');
	win.dispatchWin('blur');
	win.dispatchWin('blur');
	assert.equal(blurCount, 1);
	ui.destroy();
});

test('SpotlightFusionBridge offers direct citation-lookup action even without Word snapshot and openCitationLookupInWindow runs search', () => {
	const { win, doc, makeEl } = makeDomMock();
	const navBtn = makeEl('button');
	navBtn.setAttribute('data-pane', 'section-bridgeflow-citation-lookup');
	let navClicked = false;
	navBtn.addEventListener('click', () => { navClicked = true; });
	const input = makeEl('input');
	input.className = 'viewflow-lookup-input';
	const clearBtn = makeEl('button');
	clearBtn.className = 'viewflow-lookup-clear';
	clearBtn.hidden = true;
	const wrap = makeEl('div');
	wrap.append(input, clearBtn);
	const searchBtn = makeEl('button');
	searchBtn.className = 'viewflow-lookup-search';
	let searchedQuery = '';
	searchBtn.addEventListener('click', () => { searchedQuery = input.value; });
	doc.documentElement.append(navBtn, wrap, searchBtn);

	const kernel = new PluginKernel();
	kernel.prefs.set('fusion.spotlightCrossDomain', true);
	kernel.prefs.set('inspector.lookup.enable', true);

	let registeredProvider = null;
	const wsPort = {
		registerSpotlightProvider(p) { registeredProvider = p; return () => {}; },
		focusOrOpenItem: async () => 'opened',
		groupOpenTabsByItemIDs: () => true,
	};
	kernel.ports.register('inspector', {
		clearCache: () => {},
		openLookup: (q, w) => openCitationLookupInWindow(w?.document, q),
	});

	const bridge = new SpotlightFusionBridge(kernel, wsPort);
	bridge.start();
	assert.ok(registeredProvider);
	const hits = registeredProvider.query('10.1038/nature12373', win);
	const lookupHit = hits.find((h) => h.id === 'cmd:spotlight-lookup-query');
	assert.ok(lookupHit, 'Spotlight should surface direct lookup action when no Word snapshot is present');
	lookupHit.action();
	assert.equal(navClicked, true);
	assert.equal(searchedQuery, '10.1038/nature12373');
	assert.equal(clearBtn.hidden, false);
	bridge.stop();
});
