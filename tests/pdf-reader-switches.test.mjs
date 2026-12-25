import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { ColorStudioDomainModule, COLOR_STUDIO_PALETTE_BTN_ID } from '../src/domains/color-studio/module.ts';
import { ReaderMarginController } from '../src/domains/pdf-reader/margin-controller.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';

function createMemoryPrefAdapter(initial = {}) {
	const map = new Map(Object.entries(initial));
	const observers = new Map();
	let nextId = 1;
	return {
		get(key) { return map.get(key); },
		set(key, value) {
			map.set(key, value);
			for (const [prefix, list] of observers.entries()) {
				if (key.startsWith(prefix)) {
					for (const fn of list.values()) fn(key);
				}
			}
		},
		clear(key) { map.delete(key); },
		registerObserver(prefix, fn) {
			const id = `${prefix}:${nextId++}`;
			if (!observers.has(prefix)) observers.set(prefix, new Map());
			observers.get(prefix).set(id, fn);
			return id;
		},
		unregisterObserver(token) {
			const prefix = String(token).split(':')[0];
			observers.get(prefix)?.delete(token);
		},
	};
}

test('ReaderMarginController gates view context menu actions independently by marginComments and marginNotes switches', (t) => {
	const oldZotero = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = oldZotero; });

	const handlers = new Map();
	globalThis.Zotero = {
		Reader: {
			registerEventListener(type, fn) { handlers.set(type, fn); },
			unregisterEventListener(type) { handlers.delete(type); },
			_readers: [],
		},
		Items: {
			get(id) { return id === 42 ? { id: 42, isPDFAttachment: () => true } : null; },
		},
	};

	const kernel = new PluginKernel({
		prefAdapter: createMemoryPrefAdapter({
			'extensions.zotero.bridgeflow.visualNotes.marginComments.enable': true,
			'extensions.zotero.bridgeflow.visualNotes.marginNotes.enable': false,
		}),
	});
	kernel.init({ id: 'bridgeflow@groele', version: '2.9.1', rootURI: 'chrome://bridgeflow/' });
	const controller = new ReaderMarginController(kernel);
	controller.start();
	t.after(() => controller.stop());

	const onViewContextMenu = handlers.get('createViewContextMenu');
	assert.equal(typeof onViewContextMenu, 'function');

	const appended1 = [];
	onViewContextMenu({
		reader: { type: 'pdf', itemID: 42 },
		append: (...items) => appended1.push(...items),
	});
	assert.equal(appended1.length, 1);
	assert.match(appended1[0].label, /Margin Comments|页边批注/);

	kernel.prefs.set('visualNotes.marginComments.enable', false);
	kernel.prefs.set('visualNotes.marginNotes.enable', true);
	const appended2 = [];
	onViewContextMenu({
		reader: { type: 'pdf', itemID: 42 },
		append: (...items) => appended2.push(...items),
	});
	assert.equal(appended2.length, 1);
	assert.match(appended2[0].label, /Widened Margin|加宽留白/);

	kernel.prefs.set('visualNotes.marginNotes.enable', false);
	const appended3 = [];
	onViewContextMenu({
		reader: { type: 'pdf', itemID: 42 },
		append: (...items) => appended3.push(...items),
	});
	assert.equal(appended3.length, 0);
});

test('updatePreferenceDependencies cascades cross-module switches for PDF Reader and Overview fusion controls', () => {
	const ids = [
		'zbf-chk-fusion-copy-history',
		'zbf-chk-fusion-sidebar-badge',
		'zbf-chk-fusion-spotlight',
		'zbf-chk-fusion-lookup-jump',
		'zbf-chk-pdf-neighbor',
		'zbf-chk-reader-att-switcher',
		'zbf-sub-pdf-preview',
		'zbf-sub-reader-switcher-cfg',
		'zbf-option-workspace-research-compare',
	];
	const elements = Object.fromEntries(ids.map((id) => [id, {
		disabled: false,
		attrs: new Map(),
		setAttribute(k, v) { this.attrs.set(k, String(v)); },
		removeAttribute(k) { this.attrs.delete(k); },
		querySelectorAll() { return []; },
	}]));
	const doc = {
		defaultView: { Zotero: { isWin: true, isMac: false } },
		getElementById(id) { return elements[id] || null; },
		querySelectorAll() { return []; },
	};

	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter() });
	kernel.prefs.seedDefaults();

	// All enabled by default
	updatePreferenceDependencies(doc, kernel.prefs);
	assert.equal(elements['zbf-chk-pdf-neighbor'].disabled, false);
	assert.equal(elements['zbf-chk-reader-att-switcher'].disabled, false);
	assert.equal(elements['zbf-chk-fusion-copy-history'].disabled, false);
	assert.equal(elements['zbf-chk-fusion-sidebar-badge'].disabled, false);
	assert.equal(elements['zbf-chk-fusion-spotlight'].disabled, false);
	assert.equal(elements['zbf-chk-fusion-lookup-jump'].disabled, false);

	// Disabling Workspace disables neighbor compare and workspace-dependent fusion switches,
	// while Reader Attachment Switcher stays enabled under PDF Reader.
	kernel.prefs.set('modules.workspace.enable', false);
	updatePreferenceDependencies(doc, kernel.prefs);
	assert.equal(elements['zbf-chk-pdf-neighbor'].disabled, true);
	assert.equal(elements['zbf-chk-reader-att-switcher'].disabled, false);
	assert.equal(elements['zbf-chk-fusion-sidebar-badge'].disabled, true);
	assert.equal(elements['zbf-chk-fusion-spotlight'].disabled, true);
	assert.equal(elements['zbf-chk-fusion-lookup-jump'].disabled, false, 'lookup can still focus a native Zotero reader tab');
	assert.equal(elements['zbf-chk-fusion-copy-history'].disabled, false);

	// Re-enable Workspace, disable PDF Reader -> disables PDF Reader controls & research compare
	kernel.prefs.set('modules.workspace.enable', true);
	kernel.prefs.set('modules.pdfReader.enable', false);
	updatePreferenceDependencies(doc, kernel.prefs);
	assert.equal(elements['zbf-chk-pdf-neighbor'].disabled, true);
	assert.equal(elements['zbf-chk-reader-att-switcher'].disabled, true);
	assert.equal(elements['zbf-option-workspace-research-compare'].disabled, true);

	// Disable Inspector -> disables copy-history and lookup-jump fusion switches
	kernel.prefs.set('modules.pdfReader.enable', true);
	kernel.prefs.set('modules.inspector.enable', false);
	updatePreferenceDependencies(doc, kernel.prefs);
	assert.equal(elements['zbf-chk-fusion-copy-history'].disabled, true);
	assert.equal(elements['zbf-chk-fusion-lookup-jump'].disabled, true);
});

test('ColorStudioDomainModule dynamically mounts and removes main toolbar button via figureStudio.showToolbarButton', (t) => {
	const oldZotero = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = oldZotero; });

	const byId = new Map();
	const makeEl = (tag) => {
		const el = {
			tagName: tag.toUpperCase(),
			id: '',
			className: '',
			children: [],
			isConnected: true,
			parentElement: null,
			setAttribute(k, v) { if (k === 'id') { this.id = String(v); byId.set(this.id, this); } },
			addEventListener() {},
			querySelector() { return null; },
			appendChild(child) {
				child.parentElement = this;
				child.isConnected = true;
				this.children.push(child);
				if (child.id) byId.set(child.id, child);
				return child;
			},
			insertBefore(child) { return this.appendChild(child); },
			remove() {
				this.isConnected = false;
				if (this.id && byId.get(this.id) === this) byId.delete(this.id);
				if (this.parentElement) {
					const idx = this.parentElement.children.indexOf(this);
					if (idx >= 0) this.parentElement.children.splice(idx, 1);
				}
			},
		};
		return el;
	};
	const toolbar = makeEl('toolbar');
	toolbar.setAttribute('id', 'zotero-items-toolbar');
	const head = makeEl('head');
	const doc = {
		head,
		documentElement: head,
		getElementById(id) { return byId.get(id) || null; },
		createElementNS(_ns, tag) { return makeEl(tag); },
	};
	const win = { document: doc, setTimeout };
	globalThis.Zotero = { getMainWindows: () => [win] };

	const kernel = new PluginKernel({ prefAdapter: createMemoryPrefAdapter() });
	kernel.init({ id: 'bridgeflow@groele', version: '2.9.1', rootURI: 'chrome://bridgeflow/' });
	const mod = new ColorStudioDomainModule(kernel, {});
	mod.start();
	t.after(() => mod.stop());

	assert.ok(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), 'toolbar button mounted when showToolbarButton is true');

	kernel.prefs.set('figureStudio.showToolbarButton', false);
	assert.equal(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), null, 'toolbar button removed when showToolbarButton is false');

	kernel.prefs.set('figureStudio.showToolbarButton', true);
	assert.ok(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), 'toolbar button remounted when showToolbarButton is re-enabled');
});

test('Restored PDF gets a single margin toggle before the version switcher, including after re-enable', async () => {
	const { MarginToolbar } = await import('../src/domains/pdf-reader/margin-toolbar.ts');
	const reader = {};
	const sections = [];
	const version = {};
	const container = {
		querySelector() { return { closest: () => version }; },
		insertBefore(section, anchor) {
			assert.equal(anchor, version);
			sections.push(section);
			section.child.isConnected = true;
		},
	};
	version.parentNode = container;
	const toolbar = { querySelector: () => container };
	const doc = {
		querySelector: () => toolbar,
		createElementNS(_ns, tag) {
			return {
				tag, attrs: {}, isConnected: false,
				addEventListener(type, cb) { this[type] = cb; },
				setAttribute(k, v) { this.attrs[k] = v; },
				appendChild(el) { this.child = el; },
				remove() {
					this.isConnected = false;
					if (sections.includes(this)) {
						sections.splice(sections.indexOf(this), 1);
						this.child.isConnected = false;
					}
				},
			};
		},
	};
	let visible = true;
	const controls = new MarginToolbar(() => (visible = !visible));
	controls.mount(reader, doc, true);
	controls.mount(reader, doc, true);
	assert.equal(sections.length, 1);
	const button = sections[0].child;
	assert.equal(button.id, 'zbf-margin-comments-toggle');
	button.click();
	assert.equal(button.attrs['aria-pressed'], 'false');
	controls.clear();
	assert.equal(sections.length, 0);
	button.click();
	assert.equal(visible, false, 'retired handler is inert');
	controls.mount(reader, doc, true);
	assert.equal(sections.length, 1);
	let native;
	controls.mount(reader, doc, false, el => { native = el; });
	assert.equal(sections.length, 0);
	assert.equal(native.attrs['aria-pressed'], 'false');
	controls.clear();
});

function makeToolbarDocument(MutationObserver) {
	const toolbar = { querySelector: () => null };
	return {
		defaultView: { MutationObserver },
		querySelector: () => toolbar,
		createElementNS() {
			return {
				appendChild() {}, setAttribute() {}, addEventListener() {},
				remove() { this.removed = true; },
			};
		},
	};
}

test('Margin tracking uses the reader owner window and retires old document observers', async () => {
	const { MarginToolbar } = await import('../src/domains/pdf-reader/margin-toolbar.ts');
	const observations = [], errors = [];
	let disconnected = 0;
	class OwnerObserver {
		observe(target, options) { observations.push([target, options]); }
		disconnect() { disconnected++; }
	}
	class ContentObserver {
		constructor() { throw new Error('wrong compartment'); }
	}
	const reader = { _window: { MutationObserver: OwnerObserver } };
	const controls = new MarginToolbar(() => true, e => errors.push(e));
	const a = makeToolbarDocument(ContentObserver), b = makeToolbarDocument(ContentObserver);
	let first;
	controls.mount(reader, a, true, el => { first = el; });
	controls.mount(reader, a, true, () => {});
	assert.deepEqual(observations, [[a.querySelector(), { childList: true, subtree: true }]]);
	const beforeSwap = disconnected;
	controls.mount(reader, b, true, () => {});
	assert.ok(first.removed);
	assert.ok(disconnected > beforeSwap);
	assert.equal(observations[1][0], b.querySelector());
	controls.clear();
	assert.deepEqual(errors, []);
});

test('A rejected margin observer or dead toolbar cannot abort later renderToolbar listeners', async () => {
	const { MarginToolbar } = await import('../src/domains/pdf-reader/margin-toolbar.ts');
	const errors = [], calls = [];
	const failure = new TypeError('MutationObserver.observe: invalid options');
	const doc = makeToolbarDocument(class {
		disconnect() {}
		observe() { throw failure; }
	});
	const reader = {};
	const controls = new MarginToolbar(() => true, e => errors.push(e));
	// Match Zotero's sequential dispatch without a try/catch between listeners.
	for (const listener of [
		() => controls.mount(reader, doc, true, el => calls.push(el.id)),
		() => calls.push('figures'),
		() => calls.push('palette'),
	]) listener();
	assert.deepEqual(calls, ['zbf-margin-comments-toggle', 'figures', 'palette']);
	assert.deepEqual(errors, [failure]);
	const dead = new Error('dead toolbar');
	controls.mount(reader, doc, true, () => { throw dead; });
	assert.equal(errors.at(-1), dead);
	controls.clear();
});
