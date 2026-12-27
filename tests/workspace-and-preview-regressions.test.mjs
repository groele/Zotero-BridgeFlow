import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceDiskCache } from '../src/domains/workspace/store/workspace-disk-cache.ts';
import { CslFormattingEngine } from '../src/services/csl-engine.ts';
import { displayAttachmentName } from '../src/domains/pdf-reader/preview/pdf-folder-section.ts';

test('queued workspace writes preserve a fast revert and deduplicate adjacent identical states', async (t) => {
	const writes = [];
	const original = globalThis.IOUtils;
	t.after(() => { globalThis.IOUtils = original; });
	const disk = new Map();
	globalThis.IOUtils = {
		exists: async path => disk.has(path),
		readUTF8: async path => disk.get(path),
		async writeUTF8(path, raw) {
			disk.set(path, raw);
			if (!path.includes('.bak.')) writes.push(JSON.parse(raw).state.name);
		},
	};
	const cache = new WorkspaceDiskCache();
	await cache.flushNow({ name: 'A' });
	await Promise.all(['B', 'A', 'A'].map(name => cache.flushNow({ name })));
	assert.deepEqual(writes, ['A', 'B', 'A']);
});

test('CSL concurrent calls share initialization and locale changes invalidate the formatted result', async (t) => {
	const original = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = original; });
	let starts = 0, locale = 'en-US';
	globalThis.Zotero = { Styles: { async init() { starts++; } }, QuickCopy: {
		getFormatFromURL: () => '', unserializeSetting: () => ({ id: 'apa', mode: 'bibliography', locale }),
		getContentFromItems: (_items, fmt) => ({ text: fmt.locale, html: fmt.locale }),
	} };
	const engine = new CslFormattingEngine({ get: () => '' });
	const items = [{ id: 1 }];
	await Promise.all([engine.formatItems(items), engine.formatItems(items)]);
	locale = 'zh-CN';
	assert.equal((await engine.formatItems(items)).text, 'zh-CN');
	assert.equal(starts, 1);
});

test('filename labels decode valid sequences while retaining malformed escapes', () => {
	assert.equal(displayAttachmentName('Atomic%E2%80%90Scale%20A.pdf'), 'Atomic‐Scale A.pdf');
	assert.equal(displayAttachmentName('10% - %FF.pdf'), '10% - %FF.pdf');
});
import { bindPreviewSidenavClick, PreviewFocus } from '../src/domains/pdf-reader/preview/pdf-preview-ui.ts';

test('PDF icon opens collapsed section without hijacking sidebar in section mode, and honors full preference only on explicit open', () => {
	const handlers = new Map();
	const results = [];
	let preferFull = false;
	const section = { getAttribute: (k) => (k === 'data-pane' ? 'pdf' : null) };
	const collapsible = {
		open: false,
		empty: true,
		removeAttribute() { this.empty = false; },
		set openedState(v) { this.open = v; },
	};
	const body = {
		closest: (name) => (name === 'collapsible-section' ? collapsible : name === 'item-pane-custom-section' ? section : null),
	};
	const owner = { contains: (element) => element === body };
	const doc = { addEventListener(type, fn) { handlers.set(type, fn); } };
	bindPreviewSidenavClick(doc, new AbortController().signal, body, (active) => results.push(active), () => preferFull);

	function makeBtn(id, container, extra = {}) {
		const sidenav = { container, _contextMenuTarget: extra.menuTarget || '' };
		return {
			localName: extra.localName || 'div',
			classList: { contains: (cls) => cls === extra.cls },
			matches: () => true,
			hasAttribute: () => false,
			getAttribute: (k) => (k === 'data-pane' ? id : null),
			closest: (sel) => (sel === 'item-pane-sidenav' ? sidenav : null),
		};
	}

	// Unrelated container ignored
	handlers.get('click')({ button: 0, detail: 1, composedPath: () => [makeBtn('pdf', { contains: () => false })] });
	assert.deepEqual(results, []);

	// Default section mode: clicking PDF sidenav opens collapsible without entering exclusive full mode
	handlers.get('click')({ button: 0, detail: 1, composedPath: () => [makeBtn('pdf', owner)] });
	assert.equal(collapsible.empty, false);
	assert.equal(collapsible.open, true);
	assert.deepEqual(results, [false]);

	// Full preference mode: explicit click on PDF sidenav enters full mode
	results.length = 0;
	preferFull = true;
	handlers.get('click')({ button: 0, detail: 1, composedPath: () => [makeBtn('pdf', owner)] });
	assert.deepEqual(results, [true]);

	// Switching to another pane, non-data-pane action (locate/toggle-pane), double-click pin, keyboard, or context-menu pin exits immediately
	results.length = 0;
	handlers.get('mousedown')({ button: 0, composedPath: () => [makeBtn(null, owner)] });
	handlers.get('click')({ button: 0, detail: 2, composedPath: () => [makeBtn('word', owner)] });
	handlers.get('command')({ composedPath: () => [makeBtn(null, owner, { localName: 'menuitem', cls: 'zotero-menuitem-pin', menuTarget: 'info' })] });
	handlers.get('keydown')({ key: 'Enter', composedPath: () => [makeBtn('lookup', owner)] });
	assert.deepEqual(results, [false, false, false, false]);
});

test('PdfPreviewSectionController does not passively hijack sidebar on init or rebuild after exit when mode is full', () => {
	let registeredSpec = null;
	let prefMode = 'full';
	const prefListeners = [];
	const kernel = {
		info: { id: 'bridgeflow@groele', rootURI: 'chrome://zbf/' },
		logger: { error() {} },
		bus: { on: () => () => {}, emit() {} },
		prefs: {
			get: (k) => {
				if (k === 'inspector.pdfPreview.enable') return true;
				if (k === 'inspector.pdfPreview.mode') return prefMode;
				if (k === 'inspector.pdfPreview.defaultZoom') return 100;
				if (k === 'inspector.pdfPreview.showPageBadge') return true;
				if (k === 'inspector.pdfPreview.neighborCompareEnable') return false;
				if (k === 'inspector.pdfPreview.doubleClickOpen') return true;
				return 'zotero-editpane-related';
			},
			observeKeys: (_keys, cb) => { prefListeners.push(cb); return () => {}; },
		},
	};
	const services = {
		itemPanes: {
			register(spec) {
				registeredSpec = spec;
				return { sectionID: 'zbf-pdf-sec', dispose() {} };
			},
		},
		panePositions: { setTarget() {}, observeAndQueue() {} },
	};

	function makeFakeDom() {
		const listeners = new Map();
		const makeEl = (tag) => {
			const attrs = new Map();
			const children = [];
			const el = {
				localName: tag,
				tagName: tag.toUpperCase(),
				style: { setProperty() {} },
				className: '',
				textContent: '',
				parentElement: null,
				ownerDocument: null,
				isConnected: true,
				classList: { contains: (c) => String(el.className).split(/\s+/).includes(c) },
				setAttribute(k, v) { attrs.set(k, String(v)); },
				getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
				removeAttribute(k) { attrs.delete(k); },
				hasAttribute(k) { return attrs.has(k); },
				append(...nodes) {
					for (const n of nodes) {
						if (n && typeof n === 'object') n.parentElement = el;
						children.push(n);
					}
				},
				replaceChildren(...nodes) {
					children.length = 0;
					el.append(...nodes);
				},
				contains(target) {
					if (target === el) return true;
					return children.some((c) => c?.contains?.(target));
				},
				closest(sel) {
					let cur = el;
					while (cur) {
						if (cur.localName === sel) return cur;
						cur = cur.parentElement;
					}
					return null;
				},
				querySelector(sel) {
					if (sel === '.ztf-pdf-mode-btn') return findByClass(el, 'ztf-pdf-mode-btn');
					if (sel === '[data-ztf-pdf-full-section]') return findByAttr(el, 'data-ztf-pdf-full-section');
					return null;
				},
				addEventListener(type, fn) {
					if (!listeners.has(type)) listeners.set(type, []);
					listeners.get(type).push(fn);
				},
				_children: children,
				_listeners: listeners,
			};
			return el;
		};
		const findByClass = (node, cls) => {
			if (String(node.className || '').split(/\s+/).includes(cls)) return node;
			for (const c of node._children || []) {
				const hit = findByClass(c, cls);
				if (hit) return hit;
			}
			return null;
		};
		const findByAttr = (node, attr) => {
			if (node.hasAttribute?.(attr)) return node;
			for (const c of node._children || []) {
				const hit = findByAttr(c, attr);
				if (hit) return hit;
			}
			return null;
		};
		const docListeners = new Map();
		const doc = {
			head: makeEl('head'),
			documentElement: makeEl('html'),
			getElementById: () => null,
			createElementNS: (_ns, tag) => { const n = makeEl(tag); n.ownerDocument = doc; return n; },
			createDocumentFragment: () => makeEl('fragment'),
			addEventListener(type, fn) {
				if (!docListeners.has(type)) docListeners.set(type, []);
				docListeners.get(type).push(fn);
			},
			dispatchClick(btn) {
				for (const fn of [...(docListeners.get('click') || [])]) fn({ button: 0, detail: 1, composedPath: () => [btn] });
			},
		};
		doc.defaultView = { AbortController, setTimeout, clearTimeout };
		const itemDetails = makeEl('item-details');
		const stack = makeEl('div');
		itemDetails.append(stack);
		const mountBody = () => {
			const customSection = makeEl('item-pane-custom-section');
			customSection.setAttribute('data-pane', 'zbf-pdf-sec');
			const collapsible = makeEl('collapsible-section');
			collapsible.open = true;
			const body = makeEl('div');
			body.ownerDocument = doc;
			collapsible.append(body);
			customSection.append(collapsible);
			stack.replaceChildren(customSection);
			return { customSection, collapsible, body };
		};
		return { doc, itemDetails, stack, mountBody };
	}

	return import('../src/domains/pdf-reader/preview/pdf-preview-section.ts').then(({ PdfPreviewSectionController }) => {
		const ctrl = new PdfPreviewSectionController(kernel, services);
		ctrl.register();
		const { doc, itemDetails, stack, mountBody } = makeFakeDom();
		const first = mountBody();

		// 1. Passive init with mode='full' must NOT hijack the sidebar
		registeredSpec.onInit({ doc, body: first.body, item: null, tabType: 'reader' });
		assert.equal(first.customSection.getAttribute('data-ztf-pdf-full-section'), null);
		assert.equal(stack.getAttribute('data-ztf-pdf-full-stack'), null);

		// 2. Explicit click on PDF sidenav icon enters full mode when mode='full'
		const makeSidenavBtn = (pane) => ({
			localName: 'div',
			matches: () => true,
			hasAttribute: () => false,
			getAttribute: (k) => (k === 'data-pane' ? pane : null),
			closest: (sel) => (sel === 'item-pane-sidenav' ? { container: itemDetails } : null),
		});
		doc.dispatchClick(makeSidenavBtn('zbf-pdf-sec'));
		assert.equal(first.customSection.getAttribute('data-ztf-pdf-full-section'), 'true');
		assert.equal(stack.getAttribute('data-ztf-pdf-full-stack'), 'true');

		// 3. Clicking another sidenav icon immediately exits full mode
		doc.dispatchClick(makeSidenavBtn('bridgeflow-pdf-folder'));
		assert.equal(first.customSection.getAttribute('data-ztf-pdf-full-section'), null);
		assert.equal(stack.getAttribute('data-ztf-pdf-full-stack'), null);

		// 4. Rebuilding/reordering the custom section after exit must NOT re-enter full mode
		registeredSpec.onDestroy({ body: first.body });
		const rebuilt = mountBody();
		registeredSpec.onInit({ doc, body: rebuilt.body, item: null, tabType: 'reader' });
		assert.equal(rebuilt.customSection.getAttribute('data-ztf-pdf-full-section'), null);
		assert.equal(stack.getAttribute('data-ztf-pdf-full-stack'), null);

		// 5. Switching mode preference back to 'section' while active exits full mode
		doc.dispatchClick(makeSidenavBtn('zbf-pdf-sec'));
		assert.equal(rebuilt.customSection.getAttribute('data-ztf-pdf-full-section'), 'true');
		prefMode = 'section';
		for (const cb of prefListeners) cb('inspector.pdfPreview.mode');
		assert.equal(rebuilt.customSection.getAttribute('data-ztf-pdf-full-section'), null);
		assert.equal(stack.getAttribute('data-ztf-pdf-full-stack'), null);

		ctrl.unregister();
	});
});

test('PDF focus survives section replacement within the same item pane', () => {
	const focus = new PreviewFocus();
	const owner = {}, replacement = { closest: () => owner };
	const body = { closest: name => name === 'item-details' ? owner : null };
	const state = { body, root: { setAttribute() {} }, customSection: null, fullActive: false };
	focus.set(state, true);
	assert.equal(focus.isActive(replacement), true);
	assert.equal(focus.isActive({ closest: () => ({}) }), false);
	focus.set(state, false);
	assert.equal(focus.isActive(replacement), false);
});
import { ItemPanePositionCoordinator } from '../src/services/pane-positioner.ts';
import { patchCollectionsViewForWindow } from '../src/domains/word-cite/governance/collection-tree-order.ts';
import { NativeRuntime } from '../src/kernel/native-runtime.ts';

test('Word panel moves beside each native anchor without shifting other plugin panels', async () => {
	const positioner = new ItemPanePositionCoordinator();
	const panes = ['info', 'abstract', 'attachments', 'notes', 'tags', 'related', 'word', 'pdf'];
	const moves = [];
	const owner = {
		getPanes: () => panes.map(pane => ({ dataset: { pane } })),
		async changePaneOrder(id, index) {
			moves.push(id);
			const current = panes.indexOf(id);
			panes.splice(current, 1);
			panes.splice(index - Number(current < index), 0, id);
		},
	};
	let position = 'zotero-editpane-related';
	positioner.setTarget('pdf', { sectionID: 'pdf', getPosition: () => 'zotero-editpane-related' });
	positioner.setTarget('word', { sectionID: 'word', getPosition: () => position });
	for (const [value, previous] of [
		['zotero-editpane-related', 'pdf'], ['zotero-item-pane-header', undefined],
		['zotero-editpane-item-box', 'info'], ['zotero-editpane-abstract', 'abstract'],
		['zotero-editpane-attachments', 'attachments'], ['zotero-editpane-notes', 'notes'],
		['zotero-editpane-related', 'pdf'],
	]) {
		position = value;
		await positioner.applyAll(owner);
		assert.equal(panes[panes.indexOf('word') - 1], previous);
		assert.deepEqual(panes.filter(id => id !== 'word'), ['info', 'abstract', 'attachments', 'notes', 'tags', 'related', 'pdf']);
	}
	moves.length = 0;
	await positioner.applyAll(owner);
	assert.deepEqual(moves, []);
});

test('a mounted collection row renderer picks up the Word icon and restores the folder on disposal', () => {
	const rows = [
		{ type: 'collection', ref: { key: 'WORD', name: 'de.docx' } },
		{ type: 'collection', ref: { key: 'OTHER', name: 'Literature' } },
	];
	const cv = {
		getRow: index => rows[index],
		_getIcon: () => ({ type: 'folder' }),
		renderItem: index => cv._getIcon(index),
	};
	const renderMountedRow = cv.renderItem;
	const win = { ZoteroPane: { collectionsView: cv }, document: { createElementNS: (_ns, type) => ({ type }) } };
	const dispose = patchCollectionsViewForWindow(win, new NativeRuntime(), () => new Set(['WORD']), 'assets/word.svg');
	assert.equal(renderMountedRow(0).src, 'assets/word.svg');
	assert.equal(renderMountedRow(1).type, 'folder');
	dispose();
	assert.equal(renderMountedRow(0).type, 'folder');
});
