import test from 'node:test';
import assert from 'node:assert/strict';
import {
	extractPaletteFromPixels,
	formatColorCode,
	formatCssPalette,
	formatPaletteList,
	formatPythonPalette,
	mergePaperPalettes,
	rgbToHex,
	rgbToHsl,
	sortPaletteSwatches,
} from '../src/domains/visual-notes/reader/color-palette-extract.ts';
import {
	COLOR_PALETTE_BTN_CLASS,
	COLOR_PALETTE_PANEL_ID,
	ColorPalettePanel,
	mountColorPaletteButton,
} from '../src/domains/visual-notes/reader/color-palette-panel.ts';
import { ReaderColorPaletteController } from '../src/domains/visual-notes/reader/color-palette-controller.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';

function buildPixelBuffer(blocks) {
	let total = 0;
	for (const b of blocks) total += b.count;
	const buf = new Uint8ClampedArray(total * 4);
	let offset = 0;
	for (const b of blocks) {
		for (let i = 0; i < b.count; i++) {
			buf[offset] = b.r;
			buf[offset + 1] = b.g;
			buf[offset + 2] = b.b;
			buf[offset + 3] = b.a ?? 255;
			offset += 4;
		}
	}
	return { buf, width: total, height: 1 };
}

function makeMockDoc() {
	const byId = new Map();
	const makeEl = (tag = 'div') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const classes = new Set();
		const el = {
			tagName: tag.toUpperCase(),
			id: '',
			className: '',
			textContent: '',
			value: '',
			hidden: false,
			isConnected: true,
			parentElement: null,
			children,
			get childElementCount() { return children.length; },
			style: {},
			classList: {
				add: (c) => classes.add(c),
				remove: (c) => classes.delete(c),
				contains: (c) => classes.has(c),
				toggle(c, enabled) { if (enabled) classes.add(c); else classes.delete(c); },
			},
			setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } },
			getAttribute(k) { return attrs.get(k) ?? null; },
			append(...nodes) {
				for (const n of nodes) {
					n.parentElement = el;
					children.push(n);
					if (n?.id) byId.set(n.id, n);
				}
			},
			appendChild(n) {
				n.parentElement = el;
				children.push(n);
				if (n?.id) byId.set(n.id, n);
				return n;
			},
			remove() {
				el.isConnected = false;
				if (el.parentElement) {
					const idx = el.parentElement.children.indexOf(proxy);
					if (idx >= 0) el.parentElement.children.splice(idx, 1);
					el.parentElement = null;
				}
				if (el.id) byId.delete(el.id);
			},
			querySelector(sel) {
				return el.querySelectorAll(sel)[0] ?? null;
			},
			querySelectorAll(sel) {
				const out = [];
				const walk = (n) => {
					if (!n) return;
					if (sel.startsWith('.')) {
						const cls = sel.slice(1);
						if (String(n.className || '').split(/\s+/).includes(cls)) out.push(n);
					} else if (sel.includes('[data-value=')) {
						const m = /\[data-value="([^"]+)"\]/.exec(sel);
						if (m && n.getAttribute?.('data-value') === m[1]) out.push(n);
					}
					for (const c of n.children || []) walk(c);
				};
				walk(el);
				return out;
			},
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				listeners.set(type, (listeners.get(type) || []).filter((l) => l !== fn));
			},
			click() {
				for (const fn of listeners.get('click') || []) fn({ stopPropagation() {}, preventDefault() {}, target: el });
			},
		};
		const proxy = new Proxy(el, {
			set(target, prop, value) {
				target[prop] = value;
				if (prop === 'textContent') children.length = 0;
				if (prop === 'id' && value) byId.set(String(value), proxy);
				return true;
			},
		});
		return proxy;
	};

	const head = makeEl('head');
	const body = makeEl('body');
	const sidebar = makeEl('div');
	sidebar.id = 'sidebarContent';
	const tablist = makeEl('div');
	tablist.className = 'start';
	tablist.setAttribute('role', 'tablist');
	const viewOutline = makeEl('button');
	viewOutline.id = 'viewOutline';
	tablist.appendChild(viewOutline);
	body.append(tablist, sidebar);

	const doc = {
		head,
		body,
		documentElement: body,
		getElementById: (id) => byId.get(id) || null,
		querySelector: (sel) => body.querySelector(sel),
		querySelectorAll: (sel) => body.querySelectorAll(sel),
		addEventListener() {},
		removeEventListener() {},
		createElementNS(_ns, tag) {
			const el = makeEl(tag);
			el.ownerDocument = doc;
			return el;
		},
	};
	return { doc, tablist, sidebar };
}

test('extractPaletteFromPixels ranks colors by descending ratio, excludes white background, and supports darkness order', () => {
	const { buf, width, height } = buildPixelBuffer([
		{ r: 255, g: 255, b: 255, count: 600 }, // paper background (excluded by default)
		{ r: 43, g: 108, b: 176, count: 200 },  // #2B6CB0 (50%)
		{ r: 237, g: 137, b: 54, count: 120 },  // #ED8936 (30%)
		{ r: 24, g: 32, b: 48, count: 80 },     // #182030 (20%, darkest)
	]);

	const byRatio = extractPaletteFromPixels(buf, width, height);
	assert.equal(byRatio.length, 3);
	assert.equal(byRatio[0].hex, '#2B6CB0');
	assert.ok(Math.abs(byRatio[0].ratio - 0.5) < 0.01);
	assert.equal(byRatio[1].hex, '#ED8936');
	assert.ok(Math.abs(byRatio[1].ratio - 0.3) < 0.01);
	assert.equal(byRatio[2].hex, '#182030');
	assert.ok(Math.abs(byRatio[2].ratio - 0.2) < 0.01);

	const byDarkness = sortPaletteSwatches(byRatio, 'darkness');
	assert.equal(byDarkness[0].hex, '#182030');
	assert.equal(byDarkness[1].hex, '#2B6CB0');
	assert.equal(byDarkness[2].hex, '#ED8936');

	const withWhite = extractPaletteFromPixels(buf, width, height, { excludeLightBg: false });
	assert.equal(withWhite[0].hex, '#FFFFFF');
	assert.ok(Math.abs(withWhite[0].ratio - 0.6) < 0.01);

	assert.equal(rgbToHex(43, 108, 176), '#2B6CB0');
	assert.deepEqual(rgbToHsl(43, 108, 176), { h: 211, s: 61, l: 43 });
	assert.equal(formatColorCode(byRatio[0], 'hex'), '#2B6CB0');
	assert.equal(formatColorCode(byRatio[0], 'rgb'), 'rgb(43, 108, 176)');
	assert.equal(formatColorCode(byRatio[0], 'hsl'), 'hsl(211, 61%, 43%)');
	assert.equal(formatPaletteList(byRatio, 'hex'), '#2B6CB0, #ED8936, #182030');
	assert.equal(formatPythonPalette(byRatio), "['#2B6CB0', '#ED8936', '#182030']");
	assert.match(formatCssPalette(byRatio), /--palette-1: #2B6CB0;/);

	// Neutral axis/text filter removes black/gray while keeping chromatic colors
	const mixed = buildPixelBuffer([
		{ r: 255, g: 255, b: 255, count: 400 },
		{ r: 30, g: 30, b: 30, count: 300 },    // black axis/text
		{ r: 160, g: 160, b: 160, count: 150 }, // gray grid
		{ r: 37, g: 99, b: 235, count: 150 },   // #2563EB plot curve
	]);
	const chromaticOnly = extractPaletteFromPixels(mixed.buf, mixed.width, mixed.height, { excludeNeutral: true });
	assert.equal(chromaticOnly.length, 1);
	assert.equal(chromaticOnly[0].hex, '#2563EB');

	// Monochrome TEM/SEM figure automatically falls back instead of returning empty
	const grayscale = buildPixelBuffer([
		{ r: 255, g: 255, b: 255, count: 200 },
		{ r: 32, g: 32, b: 32, count: 300 },
		{ r: 128, g: 128, b: 128, count: 200 },
	]);
	const monoRes = extractPaletteFromPixels(grayscale.buf, grayscale.width, grayscale.height, { excludeNeutral: true });
	assert.equal(monoRes.length, 2);
	assert.equal(monoRes[0].hex, '#202020');

	const merged = mergePaperPalettes([byRatio, byRatio]);
	assert.equal(merged[0].hex, '#2B6CB0');
});

test('ColorPalettePanel renders paper summary, per-figure swatches, format switching, and one-click copy', () => {
	const { doc, sidebar } = makeMockDoc();
	const copied = [];
	const jumped = [];
	let backed = 0;
	const panel = new ColorPalettePanel(doc, {
		onJump: (entry) => { jumped.push(entry.id); panel.setCanReturn(true); },
		onBack: () => { backed++; panel.setCanReturn(false); },
		onCopy: (code) => { copied.push(code); return true; },
	});

	const { buf: b1, width: w1, height: h1 } = buildPixelBuffer([
		{ r: 30, g: 64, b: 175, count: 300 },
		{ r: 220, g: 38, b: 38, count: 100 },
	]);
	const { buf: b2, width: w2, height: h2 } = buildPixelBuffer([
		{ r: 15, g: 118, b: 110, count: 200 },
		{ r: 245, g: 158, b: 11, count: 100 },
	]);
	const s1 = extractPaletteFromPixels(b1, w1, h1);
	const s2 = extractPaletteFromPixels(b2, w2, h2);

	const precomputed = new Map([
		['fig1', { swatches: s1, thumbnailUrl: 'data:image/jpeg;base64,AAA' }],
		['fig2', { swatches: s2 }],
	]);
	panel.setEntries([
		{ id: 'fig1', kind: 'figure', label: 'Fig. 1', caption: 'Spectrum', pageNumber: 2 },
		{ id: 'fig2', kind: 'figure', label: 'Fig. 2', caption: 'Dynamics', pageNumber: 4 },
	], undefined, precomputed, 99);

	assert.equal(panel.isOpen(), true);
	assert.equal(panel.hasCachedResults(99), true);
	const panelEl = doc.getElementById(COLOR_PALETTE_PANEL_ID);
	assert.ok(sidebar.children.includes(panelEl));

	// Summary card + 2 figure cards
	const cards = panelEl.querySelectorAll('.zbf-cp-card');
	assert.equal(cards.length, 3);

	// Click first swatch in Fig. 1 -> copies HEX
	const fig1Swatches = cards[1].querySelectorAll('.zbf-cp-swatch-row');
	assert.equal(fig1Swatches.length, 2);
	fig1Swatches[0].click();
	assert.equal(copied[0], '#1E40AF');

	// Click Copy All & Py copy on Fig. 1
	cards[1].querySelector('.zbf-cp-copy-all').click();
	assert.equal(copied[1], '#1E40AF, #DC2626');
	cards[1].querySelector('.zbf-cp-copy-py').click();
	assert.equal(copied[2], "['#1E40AF', '#DC2626']");

	// Toggle expanded thumbnail preview on Fig. 1
	cards[1].querySelector('.zbf-cp-thumb-btn').click();
	assert.equal(panelEl.querySelectorAll('.zbf-cp-thumb-preview').length, 1);

	// Switch format to RGB and copy again
	const rgbBtn = panelEl.querySelector('[data-value="rgb"]');
	rgbBtn.click();
	const updatedCards = panelEl.querySelectorAll('.zbf-cp-card');
	updatedCards[1].querySelectorAll('.zbf-cp-swatch-row')[0].click();
	assert.equal(copied[3], 'rgb(30, 64, 175)');

	// Jump to Fig. 2 and return to reading
	const backBtn = panelEl.querySelector('.zbf-cp-back');
	assert.equal(backBtn.hidden, true);
	updatedCards[2].querySelector('.zbf-cp-card-title-btn').click();
	assert.deepEqual(jumped, ['fig2']);
	assert.equal(backBtn.hidden, false);
	backBtn.click();
	assert.equal(backed, 1);
	assert.equal(backBtn.hidden, true);

	// Reopen from cache after closing
	panel.hide();
	assert.equal(panel.isOpen(), false);
	assert.equal(panel.hasCachedResults(99), true);
	panel.reopenCached();
	assert.equal(panel.isOpen(), true);
});

test('ReaderColorPaletteController mounts sidebar palette icon and respects preference toggle', () => {
	const { doc, tablist } = makeMockDoc();
	const store = new Map([['extensions.zotero.bridgeflow.visualNotes.colorPalette.enable', true]]);
	const kernel = new PluginKernel({
		prefAdapter: {
			get: (k) => store.get(k),
			set: (k, v) => store.set(k, v),
			clear: (k) => store.delete(k),
		},
	});
	const btn = mountColorPaletteButton(doc, () => {});
	assert.ok(btn);
	assert.equal(btn.id, COLOR_PALETTE_BTN_CLASS);
	assert.equal(btn.getAttribute('role'), 'tab');
	assert.ok(tablist.children.includes(btn));

	const ctrl = new ReaderColorPaletteController(kernel);
	ctrl.start();
	const fakeReader = { type: 'pdf', _iframeWindow: { document: doc } };
	ctrl.attachReader(fakeReader, undefined, doc);
	assert.equal(tablist.querySelectorAll(`.${COLOR_PALETTE_BTN_CLASS}`).length, 1);

	kernel.prefs.set('visualNotes.colorPalette.enable', false);
	ctrl.sync();
	assert.equal(tablist.querySelectorAll(`.${COLOR_PALETTE_BTN_CLASS}`).length, 0);
	ctrl.stop();
	kernel.shutdown();
});
