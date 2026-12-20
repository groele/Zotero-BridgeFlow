import test from 'node:test';
import assert from 'node:assert/strict';
import {
	extractPaletteFromPixels,
	createSwatchFromRgb,
	formatColorCode,
	formatCssPalette,
	formatMatlabPalette,
	formatPaletteList,
	formatPythonPalette,
	formatRPalette,
	formatSvgPalette,
	mergePaperPalettes,
	rgbToHex,
	rgbToHsl,
	sortPaletteSwatches,
} from '../src/domains/color-studio/color-palette-extract.ts';
import {
	assessPaletteAccessibility,
	rgbToOklab,
	oklabDistance,
	samplePixelAtNormalized,
	simulateColorVision,
} from '../src/domains/color-studio/color-palette-science.ts';
import {
	autoFixCvdPalette,
	evaluatePaletteDiagnostics,
	harmonizePalette,
	matchJournalPalette,
} from '../src/domains/color-studio/color-palette-recommend.ts';
import {
	applyRefinementAlgorithm,
	fitOklchToSrgb,
	COLOR_REFINE_ALGORITHMS,
	rotateAndTuneSwatch,
} from '../src/domains/color-studio/color-palette-algorithms.ts';
import { COLOR_STUDIO_PALETTE_BTN_ID, ColorStudioDomainModule } from '../src/domains/color-studio/module.ts';
import { PdfReaderDomainModule } from '../src/domains/pdf-reader/module.ts';
import { ColorPaletteStore } from '../src/services/color-palette-store.ts';
import {
	condensePaperTitle,
	formatCondensedCardTitle,
	openPaletteLibraryModal,
	PALETTE_LIBRARY_PAGE_ID,
} from '../src/domains/color-studio/color-palette-library-modal.ts';
import { syncVisualNotesToolbarGroup } from '../src/domains/visual-notes/gallery/gallery-cover-hydrator.ts';
import {
	COLOR_PALETTE_BTN_CLASS,
	COLOR_PALETTE_PANEL_ID,
	ColorPalettePanel,
	mountColorPaletteButton,
} from '../src/domains/color-studio/color-palette-panel.ts';
import { ReaderColorPaletteController } from '../src/domains/color-studio/color-palette-controller.ts';
import { ServiceContainer } from '../src/services/service-container.ts';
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
			get lastElementChild() { return children[children.length - 1] ?? null; },
			contains(node) { return node === proxy || children.includes(node); },
			insertBefore(n, ref) {
				n.parentElement = el;
				const idx = children.indexOf(ref);
				if (idx >= 0) children.splice(idx, 0, n);
				else children.push(n);
				if (n?.id) byId.set(n.id, n);
				return n;
			},
			style: {
				setProperty(k, v) { this[k] = v; },
			},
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
						if (String(n.getAttribute?.('class') || n.className || '').split(/\s+/).includes(cls)) out.push(n);
					} else if (sel.includes('[')) {
						const m = /\[([a-z0-9-]+)="([^"]+)"\]/i.exec(sel);
						if (m && n.getAttribute?.(m[1]) === m[2]) out.push(n);
						if (!m && n.getAttribute?.(sel.slice(1, -1)) != null) out.push(n);
					} else if (n.tagName === sel.toUpperCase()) {
						out.push(n);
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

test('OKLab science helpers: multi-format export, CVD simulation, accessibility report, and eyedropper sampling', () => {
	const { buf, width, height } = buildPixelBuffer([
		{ r: 43, g: 108, b: 176, count: 200 },
		{ r: 237, g: 137, b: 54, count: 120 },
	]);
	const swatches = extractPaletteFromPixels(buf, width, height);
	assert.equal(formatRPalette(swatches), 'c("#2B6CB0", "#ED8936")');
	assert.equal(formatMatlabPalette(swatches), '[0.169 0.424 0.690; 0.929 0.537 0.212]');
	assert.match(formatSvgPalette(swatches), /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);

	assert.ok(oklabDistance({ r: 43, g: 108, b: 176 }, { r: 237, g: 137, b: 54 }) > 0.2);
	const gray = simulateColorVision(43, 108, 176, 'grayscale');
	assert.equal(gray.r, gray.g);
	assert.equal(gray.g, gray.b);

	const goodReport = assessPaletteAccessibility(swatches);
	assert.equal(goodReport.level, 'good');

	const sampled = samplePixelAtNormalized(buf, width, height, 0.1, 0.5);
	assert.deepEqual(sampled, { r: 43, g: 108, b: 176 });
});

test('Cross-paper ColorPaletteStore, Palette Library modal, and main toolbar palette icon work end-to-end', async (t) => {
	const previous = globalThis.IOUtils;
	t.after(() => { globalThis.IOUtils = previous; });
	const files = new Map();
	globalThis.IOUtils = {
		exists: async path => files.has(path), readUTF8: async path => files.get(path),
		writeUTF8: async (path, value) => { files.set(path, value); },
	};
	const store = new ColorPaletteStore();
	const { buf, width, height } = buildPixelBuffer([
		{ r: 43, g: 108, b: 176, count: 200 },
		{ r: 237, g: 137, b: 54, count: 100 },
	]);
	const swatches = extractPaletteFromPixels(buf, width, height);
	const saved = await store.savePalette({
		sourceKey: '101:fig1',
		name: 'Nature 2026 · Fig. 1',
		paperTitle: 'Quantum Dynamics in 1T-ReS2',
		figureLabel: 'Fig. 1',
		pageNumber: 2,
		itemID: 55,
		attachmentID: 101,
		swatches,
	});
	assert.ok(saved);
	assert.equal(store.listSaved().length, 1);

	const renamed = await store.renamePalette(saved.id, 'My Top Journal Palette');
	assert.equal(renamed, true);
	assert.equal(store.listSaved()[0].name, 'My Top Journal Palette');

	const exported = store.exportSavedJson();
	assert.match(exported, /My Top Journal Palette/);

	const { doc } = makeMockDoc();
	const toolbar = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	toolbar.id = 'zotero-items-toolbar';
	doc.body.appendChild(toolbar);

	let openedLib = 0;
	const mounted = syncVisualNotesToolbarGroup({
		doc,
		zh: true,
		galEnabled: true,
		hubEnabled: true,
		paletteEnabled: true,
		isOpen: false,
		existingGroup: null,
		onToggleGallery: () => {},
		onOpenHub: () => {},
		onOpenPaletteLibrary: () => { openedLib++; },
	});
	assert.ok(mounted.btnPalette);
	assert.equal(mounted.btnPalette.id, 'zbf-tb-palette-library');
	mounted.btnPalette.click();
	assert.equal(openedLib, 1);

	const copied = [];
	const openedSources = [];
	const tabContainer = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	doc.body.appendChild(tabContainer);
	let addedTabTitle = '';
	const fakeWin = {
		document: doc,
		Zotero_Tabs: {
			add(opts) { addedTabTitle = opts.title; return { id: 'tab-pal-1', container: tabContainer }; },
			select() {},
			close() {},
		},
		addEventListener() {},
		removeEventListener() {},
	};
	openPaletteLibraryModal({
		win: fakeWin,
		store,
		clipboard: { writePayload: (_h, t) => { copied.push(t); return true; } },
		onOpenSource: (target) => openedSources.push(target),
	});
	assert.equal(addedTabTitle, 'Palettes');
	const page = doc.getElementById(PALETTE_LIBRARY_PAGE_ID);
	assert.ok(page);
	// Left rail list + interactive hero pillars + 3 metrics + 3 recommendations
	assert.equal(page.querySelectorAll('.zbf-a1-pal-item').length, 1);
	assert.equal(page.querySelectorAll('.zbf-a1-pillar').length, 2);
	assert.equal(page.querySelectorAll('.zbf-a1-metric').length, 3);
	assert.equal(page.querySelector('.zbf-a1-insp').querySelectorAll('.zbf-a1-rec-card').length, 3);
	const modes = page.querySelector('.zbf-a1-view-tools');
	assert.equal(modes.querySelectorAll('.zbf-a1-seg-btn').length, 6);
	modes.querySelector('[data-value="grayscale"]').click();
	modes.querySelector('[data-value="darkness"]').click();
	assert.equal(modes.querySelector('[data-value="grayscale"]').getAttribute('aria-pressed'), 'true');
	assert.equal(modes.querySelector('[data-value="darkness"]').getAttribute('aria-pressed'), 'true');
	modes.querySelector('[data-value="normal"]').click();
	modes.querySelector('[data-value="ratio"]').click();
	assert.equal(page.querySelector('.zbf-a1-insp').querySelector('details'), null);
	assert.equal(page.querySelectorAll('.zbf-a1-insp-group').length, 2);
	assert.ok(page.querySelector('.zbf-a1-insp-meta'));
	assert.equal(page.querySelector('[data-proof-view]'), null);
	assert.equal(page.querySelectorAll('.zbf-a1-chart-slot').length, 2);
	const proof = page.querySelector('.zbf-a1-proof');
	assert.equal(proof.querySelectorAll('.zbf-a1-scope-svg').length, 1);
	assert.equal(proof.querySelectorAll('.zbf-a1-check').length, 2);
	assert.equal(proof.querySelectorAll('.zbf-a1-dm-cell').length, 0, 'Two swatches already have a single pair check');
	assert.equal(proof.querySelectorAll('.zbf-a1-rec-card').length, 0);
	assert.ok(page.querySelector('.zbf-a1-insp'), 'The editor owns the recommendations');
	assert.equal(page.querySelector('.zbf-a1-mode-number').textContent, '01');
	page.querySelector('[data-insp-tab="global"]').click();
	assert.equal(page.querySelector('[data-insp-tab="global"]').getAttribute('aria-pressed'), 'true');
	assert.equal(page.querySelector('.zbf-a1-insp').querySelector('details'), null);
	assert.equal(page.querySelectorAll('.zbf-a1-rec-card').length, 3);
	page.querySelector('[data-insp-tab="single"]').click();
	assert.equal(page.querySelector('[data-insp-tab="single"]').tabIndex, 0);
	assert.equal(page.querySelectorAll('.zbf-a1-var-btn').length, 5);
	assert.equal(page.querySelectorAll('.zbf-a1-de-pill').length, 1);
	assert.ok(page.querySelector('.zbf-a1-scope-svg'));
	assert.equal(page.querySelectorAll('.zbf-a1-chart-svg').length, 2);
	page.querySelector('.zbf-a1-compare').click();
	assert.equal(page.querySelector('.zbf-a1-check').disabled, true);
	assert.ok(page.querySelector('.zbf-a1-scope-svg'), 'Original comparison keeps OKLab visible');
	assert.equal(page.querySelector('.zbf-a1-chart-slot').getAttribute('data-original'), 'true');
	page.querySelector('.zbf-a1-compare').click();
	assert.equal(page.querySelectorAll('.zbf-a1-chart-slot').length, 2, 'A single proof surface shows spectra and cluster scatter');

	// Code bar removed from stage; code export moved into Save As menu
	assert.equal(page.querySelector('.zbf-a1-code-bar'), null);
	page.querySelector('.zbf-a1-save-as-btn').click();
	page.querySelector('[data-export-lang="r"]').click();
	assert.equal(copied[0], 'scale_color_manual(values = c("#2B6CB0", "#ED8936"))');
	page.querySelector('.zbf-a1-copy-list').click();
	assert.equal(copied[1], '#2B6CB0, #ED8936');

	// Click paper title jumps to original PDF page
	page.querySelector('.zbf-a1-stage-paper').click();
	assert.deepEqual(openedSources, [{ itemID: 55, attachmentID: 101, pageNumber: 2 }]);

	// Compare in place and keep history available in the single-color editor.
	assert.equal(page.querySelector('[data-chart-mode]'), null);
	assert.equal(page.querySelectorAll('.zbf-a1-chart-svg')[1].querySelectorAll('ellipse').length, 2);
	assert.equal(page.querySelectorAll('.zbf-a1-chart-svg')[1].querySelectorAll('circle').length, 76);
	page.querySelector('.zbf-a1-compare').click();
	assert.equal(page.querySelector('.zbf-a1-chart-slot').getAttribute('data-original'), 'true');
	page.querySelector('.zbf-a1-compare').click();
	page.querySelector('.zbf-a1-lock-btn').click();
	assert.equal(page.querySelector('.zbf-a1-pillar').getAttribute('data-locked'), 'true');
	page.querySelector('.zbf-a1-undo').click();
	assert.equal(page.querySelector('.zbf-a1-pillar').getAttribute('data-locked'), 'false');
	page.querySelector('.zbf-a1-redo').click();
	assert.equal(page.querySelector('.zbf-a1-pillar').getAttribute('data-locked'), 'true');
	assert.equal(page.querySelectorAll('.zbf-a1-chart-slot').length, 2);

	assert.equal(condensePaperTitle('Stacking-order-driven optical properties and carrier dynamics in 1T-ReS2', 30), 'Stacking-order-driven optical…');
	assert.equal(formatCondensedCardTitle({
		...saved,
		name: 'Stacking-order-driven optical properties and car · Fig. 1',
		paperTitle: 'Stacking-order-driven optical properties and carrier dynamics',
		figureLabel: 'Fig. 1',
		pageNumber: 3,
	}), 'Fig. 1 · P.3');
	// Switch to Journals preset tab
	page.querySelector('[data-value="journals"]').click();
	assert.equal(page.querySelectorAll('.zbf-a1-pal-item').length, 6);
	page.querySelector('[data-value="saved"]').click();
	assert.equal(page.querySelector('.zbf-a1-pillar').getAttribute('data-locked'), 'true');
	page.querySelector('.zbf-a1-undo').click();
	assert.equal(page.querySelector('.zbf-a1-pillar').getAttribute('data-locked'), 'false');
	const original = page.querySelector('.zbf-a1-insp-hex').value;
	page.querySelector('.zbf-a1-var-btn').click();
	const edited = page.querySelector('.zbf-a1-insp-hex').value;
	assert.notEqual(edited, original);
	assert.ok(page.querySelector('.zbf-a1-draft'));
	page.querySelector('[data-value="journals"]').click();
	page.querySelector('[data-value="saved"]').click();
	assert.equal(page.querySelector('.zbf-a1-insp-hex').value, edited);
	page.querySelector('.zbf-a1-save-copy').click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(store.listSaved().length, 2);
	assert.equal(page.querySelector('.zbf-a1-draft'), null);
	assert.equal(store.listSaved().find((p) => p.id === saved.id).swatches[0].hex, original);
});

test('ColorStudioDomainModule (7th) and PdfReaderDomainModule (6th) operate as independent subsystems', () => {
	const { buf, width, height } = buildPixelBuffer([
		{ r: 217, g: 38, b: 38, count: 200 },
		{ r: 38, g: 166, b: 55, count: 200 },
	]);
	const conflict = extractPaletteFromPixels(buf, width, height, { algorithm: 'chroma-weighted' });
	const before = evaluatePaletteDiagnostics(conflict);
	const fixed = autoFixCvdPalette(conflict);
	const after = evaluatePaletteDiagnostics(fixed);
	assert.ok(after.cvdScore >= before.cvdScore);

	const matched = matchJournalPalette(conflict);
	assert.ok(matched.preset.name.length > 0);
	assert.equal(harmonizePalette(conflict, 6).length, 6);

	const { doc } = makeMockDoc();
	const toolbar = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	toolbar.id = 'zotero-items-toolbar';
	doc.body.appendChild(toolbar);
	const store = new Map([
		['extensions.zotero.bridgeflow.modules.pdfReader.enable', true],
		['extensions.zotero.bridgeflow.modules.colorStudio.enable', true],
		['extensions.zotero.bridgeflow.visualNotes.colorPalette.enable', true],
		['extensions.zotero.bridgeflow.visualNotes.figureInspector.enable', true],
	]);
	const observers = new Map();
	const kernel = new PluginKernel({
		prefAdapter: {
			get: k => store.get(k), set(k,v) { store.set(k,v); observers.get(k)?.(); }, clear: k => store.delete(k),
			registerObserver(k, fn) { observers.set(k, fn); return k; }, unregisterObserver(k) { observers.delete(k); },
		},
	});
	const services = new ServiceContainer(kernel);
	const pdfMod = new PdfReaderDomainModule(kernel, services);
	const colorMod = new ColorStudioDomainModule(kernel, {});
	assert.equal(pdfMod.id, 'pdf-reader');
	assert.equal(colorMod.id, 'color-studio');
	pdfMod.start();
	colorMod.start();
	assert.equal(pdfMod.isActive(), true);
	assert.equal(colorMod.isActive(), true);
	const win = { document: doc };
	colorMod.onMainWindowLoad(win);
	assert.ok(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID));
	kernel.prefs.set('visualNotes.colorPalette.enable', false);
	assert.ok(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), 'Disabling PDF extraction must keep library access');
	pdfMod.stop();
	assert.equal(pdfMod.isActive(), false);
	assert.ok(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), 'Stopping PDF Reader must not remove Color Studio toolbar icon');
	colorMod.stop();
	services.dispose();
	assert.equal(doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID), null);
	kernel.shutdown();
});

test('Post-extraction color refinement algorithms respect locked colors and improve CVD, print, and contrast metrics', () => {
	const { buf, width, height } = buildPixelBuffer([
		{ r: 225, g: 55, b: 55, count: 200 },
		{ r: 58, g: 175, b: 70, count: 180 },
		{ r: 240, g: 215, b: 140, count: 140 },
		{ r: 90, g: 120, b: 220, count: 100 },
	]);
	const raw = extractPaletteFromPixels(buf, width, height);
	const items = raw.map((swatch, idx) => ({ swatch, locked: idx === 0 }));
	assert.equal(COLOR_REFINE_ALGORITHMS.length, 7);

	for (const spec of COLOR_REFINE_ALGORITHMS) {
		const out = applyRefinementAlgorithm(items, spec.id);
		assert.equal(out.length, raw.length);
		assert.equal(out[0].hex, raw[0].hex, `${spec.id} must preserve locked swatch #0`);
	}

	const vivid = applyRefinementAlgorithm(items, 'journal-vivid');
	const vividDiag = evaluatePaletteDiagnostics(vivid);
	assert.ok(vividDiag.minWhiteContrast >= 2.5);

	const grayPrint = applyRefinementAlgorithm(items, 'print-gray');
	assert.ok(evaluatePaletteDiagnostics(grayPrint).grayScore >= 60);

	const cvdSafe = applyRefinementAlgorithm(items, 'cvd-safe');
	assert.ok(evaluatePaletteDiagnostics(cvdSafe).cvdScore >= evaluatePaletteDiagnostics(raw).cvdScore);

	const rotated = rotateAndTuneSwatch(raw[0], 5, 10, 60);
	assert.notEqual(rotated.hex, raw[0].hex);
});

test('Color proof checks every series and recomputes contrast on the selected background', async () => {
	const { diagnoseProof } = await import('../src/domains/color-studio/color-palette-proof.ts');
	const colors = [0, 35, 75, 110, 140, 190, 255, 255].map((v) => createSwatchFromRgb(v, v, v));
	const white = diagnoseProof(colors, 'normal', false);
	assert.deepEqual(white.closest, { a: 6, b: 7, distance: 0 });
	assert.equal(white.weakest, 6);
	assert.equal(white.contrast, 1);
	const dark = diagnoseProof([...colors.slice(0, 7), createSwatchFromRgb(17, 22, 34)], 'normal', true);
	assert.equal(dark.weakest, 7);
	assert.equal(dark.contrast, 1);
	assert.equal(evaluatePaletteDiagnostics(colors).grayScore, 0);
	assert.equal(evaluatePaletteDiagnostics(colors).cvdScore, 0);
	assert.equal(assessPaletteAccessibility(colors).level, 'caution');
	const pair = [createSwatchFromRgb(243, 14, 55), createSwatchFromRgb(15, 185, 61)];
	assert.notEqual(diagnoseProof(pair, 'normal', false).closest.distance, diagnoseProof(pair, 'protanopia', false).closest.distance);
});

test('OKLab ramp preserves both endpoints and cleanup preserves the locked background', async () => {
	const { buildOklabInterpolatedRamp, purgeLowContrastBgSwatches } = await import('../src/domains/color-studio/color-palette-vectorscope.ts');
	const colors = [0, 255].map((v) => createSwatchFromRgb(v, v, v));
	const ramp = buildOklabInterpolatedRamp(colors, 8);
	assert.equal(ramp[0].hex, '#000000');
	assert.equal(ramp.at(-1).hex, '#FFFFFF');
	const whites = [255, 240, 232, 228].map((v) => ({ swatch: createSwatchFromRgb(v, v, v), locked: v === 255 }));
	assert.deepEqual(purgeLowContrastBgSwatches(whites), [whites[0], whites[3]]);
});

test('Direct OKLCH editing limits chroma while preserving requested lightness and hue', () => {
	for (const [L, C, hue] of [[.48, .098, 220], [.62, .33, 140], [.82, .31, 12]]) {
		const { r, g, b } = fitOklchToSrgb(L, C, hue);
		const result = rgbToOklab(r, g, b);
		assert.ok(Math.abs(result.L - L) < .003);
		assert.ok(Math.hypot(result.a, result.b) <= C + .002);
		const h = Math.atan2(result.b, result.a) * 180 / Math.PI;
		assert.ok(Math.abs((h - hue + 540) % 360 - 180) < 1.5);
	}
	assert.deepEqual(fitOklchToSrgb(0, .24, 95), { r: 0, g: 0, b: 0 });
	assert.deepEqual(fitOklchToSrgb(1, .24, 95), { r: 255, g: 255, b: 255 });
});

test('Offset spectra use up to six palette positions while scatter and code export retain all eight', async () => {
	const { buildScientificChartSvg, buildScientificCodeSnippet } = await import('../src/domains/color-studio/color-palette-charts.ts');
	const { doc } = makeMockDoc();
	for (const count of [2, 5, 6, 7, 8]) {
		const colors = Array.from({ length: count }, (_, i) => createSwatchFromRgb(i * 30, 30, 120, 1 / count, 100));
		for (const size of [true, { width: 340, height: 240 }]) {
			const traces = buildScientificChartSvg(doc, colors, 'normal', 'line', size);
			const expected = colors.slice(0, 6).map((_, i) => String(i));
			assert.deepEqual(traces.querySelectorAll('[data-series]').map(g => g.getAttribute('data-series')), expected);
			const labels = traces.querySelectorAll('text').map(t => t.textContent).filter(t => /^0[1-8]$/.test(t));
			assert.deepEqual(labels, expected.map((_, i) => '0' + (i + 1)));
			const scatter = buildScientificChartSvg(doc, colors, 'normal', 'scatter', size);
			assert.equal(scatter.querySelectorAll('ellipse').length, count);
		}
		assert.equal(buildScientificCodeSnippet(colors, 'py').match(/#/g).length, count);
	}
});

test('Swatch values keep actual channels, mark the nearest peer and select by displayed position', async () => {
	const { buildSwatchValues } = await import('../src/domains/color-studio/color-palette-swatch-values.ts');
	const { doc } = makeMockDoc();
	const colors = [[255, 255, 255], [13, 88, 161], [13, 88, 161], [0, 0, 0]].map(rgb => createSwatchFromRgb(...rgb));
	let selected;
	for (const mode of ['normal', 'grayscale']) {
		const copied = [];
		const panel = buildSwatchValues(doc, colors, 1, mode, pos => { selected = pos; }, code => copied.push(code));
		const rows = panel.querySelectorAll('.zbf-a1-channel-row');
		assert.equal(rows.length, 3);
		assert.deepEqual(rows[0].querySelectorAll('span').map(node => node.textContent), ['RGB', '13', '88', '161']);
		const peers = panel.querySelectorAll('.zbf-a1-de-pill');
		assert.equal(peers.length, 3);
		assert.deepEqual(peers.map(node => node.getAttribute('data-nearest')), ['false', 'true', 'false']);
		assert.equal(panel.querySelector('.zbf-a1-de-val').textContent, 'ΔE 0.000');
		assert.equal(peers[1].querySelector('.zbf-a1-de-bar').style.height, '0%');
		assert.equal(peers[1].querySelector('.zbf-a1-de-idx').textContent, '3');
		assert.ok(parseFloat(peers[0].querySelector('.zbf-a1-de-bar').style.height) > 0);
		for (const row of rows) row.click();
		assert.deepEqual(copied, [colors[1].rgb, colors[1].hsl, 'oklab(0.460 -0.039 -0.130)']);
		assert.equal(peers[1].getAttribute('data-warn'), 'true');
		peers[1].click();
		assert.equal(selected, 2);
	}
	const single = buildSwatchValues(doc, colors.slice(0, 1), 0, 'normal', () => {}, () => {});
	assert.equal(single.querySelector('.zbf-a1-nearest'), null);
	assert.equal(single.querySelector('.zbf-a1-de-grid'), null);
});

test('Perception plots keep coincident samples addressable and protect read-only proofs', async () => {
	const { buildPerceptualSpace } = await import('../src/domains/color-studio/color-palette-proof.ts');
	const { doc } = makeMockDoc();
	const colors = Array.from({ length: 8 }, (_, i) => createSwatchFromRgb(i * 32, i * 32, i * 32, .125, 100));
	const selected = [];
	const options = {
		active: 0, vision: 'normal', darkPlot: false, showOriginal: false,
		onSelect: (pos) => selected.push(pos), onUpdateColor() {}, onApplyFixes() {},
	};
	const render = (extra = {}) => buildPerceptualSpace(doc, colors, { ...options, ...extra });
	const area = render();
	const wheel = area.querySelector('.zbf-a1-scope-svg');
	const positions = wheel.querySelectorAll('text').map((node) => [+node.getAttribute('x'), +node.getAttribute('y')]);
	assert.equal(positions.length, 8);
	for (const [i, [x, y]] of positions.entries()) {
		for (const [a, b] of positions.slice(i + 1)) assert.ok(Math.abs(x - a) >= 24 || Math.abs(y - b) >= 20);
	}
	const columns = area.querySelectorAll('.zbf-a1-light-key');
	assert.equal(columns.length, 8);
	assert.ok(columns.every(c => c.tagName === 'DIV' && c.getAttribute('role') === 'button' && c.tabIndex === 0),
		'Host button max-height must not constrain the plot columns');
	assert.equal(area.querySelector('.zbf-a1-de-matrix'), null);
	assert.equal(area.querySelectorAll('.zbf-a1-check').length, 2);
	area.querySelector('.zbf-a1-check').click();
	render({ active: selected[0] }).querySelector('.zbf-a1-check').click();
	assert.equal(selected.length, 2);
	assert.notEqual(selected[0], selected[1], 'The closest pair remains inspectable without a matrix');
	for (const state of [{ showOriginal: true }, { vision: 'grayscale' }, { locked: colors.map(() => true) }]) {
		const proof = render(state);
		assert.equal(proof.querySelectorAll('.zbf-a1-fix-btn').length, 0);
		assert.equal(proof.querySelectorAll('[data-drag]').length, 0);
	}
});

test('Perception contrasts use the actual paper and a fix leaves the original unchanged', async () => {
	const { analyzePerceptualMetrics, computeBoostedContrastSwatch, oklchToSwatch } =
		await import('../src/domains/color-studio/color-palette-perceptual.ts');
	const black = oklchToSwatch(0, 0, 0, .5);
	const white = oklchToSwatch(1, 0, 0, .5);
	const analyze = (dark) => analyzePerceptualMetrics([black, white], 'normal', dark);
	assert.equal(analyze(false).weakest, 1);
	assert.equal(analyze(true).weakest, 0);
	assert.equal(analyze(false).entries[0].cr, 21);
	for (const dark of [false, true]) {
		const next = computeBoostedContrastSwatch(dark ? black : white, dark);
		assert.ok(analyzePerceptualMetrics([next], 'normal', dark).contrast >= 3.2);
	}
	assert.deepEqual([black.hex, white.hex], ['#000000', '#FFFFFF']);
});

test('Perceptual deck metrics, pairwise ΔE separation, and contrast boost improve palette safety', async () => {
	const { createSwatchFromRgb } = await import('../src/domains/color-studio/color-palette-extract.ts');
	const {
		analyzePerceptualMetrics,
		computeBoostedContrastSwatch,
		computeSeparatedPairSwatches,
	} = await import('../src/domains/color-studio/color-palette-perceptual.ts');

	const swatches = [
		createSwatchFromRgb(92, 15, 11, 0.2, 100),
		createSwatchFromRgb(109, 123, 232, 0.2, 100),
		createSwatchFromRgb(91, 152, 196, 0.2, 100),
		createSwatchFromRgb(0, 168, 126, 0.2, 100),
	];
	const before = analyzePerceptualMetrics(swatches, 'normal', false);
	assert.ok(before.closest, 'computes closest pair');
	assert.ok(before.visionMin.normal > 0 && before.visionMin.deuteranopia > 0);
	assert.ok(before.contrast < 3.1, 'teal swatch starts below 3.1:1 on white');

	const boosted = computeBoostedContrastSwatch(swatches[before.weakest], false, 3.2);
	const afterBoost = analyzePerceptualMetrics(
		swatches.map((s, i) => (i === before.weakest ? boosted : s)),
		'normal',
		false,
	);
	assert.ok(afterBoost.entries[before.weakest].cr >= 3.2, `expected boosted swatch contrast >= 3.2, got ${afterBoost.entries[before.weakest].cr}`);
	assert.ok(afterBoost.contrast > before.contrast, 'palette minimum contrast improves after boosting weakest swatch');

	const separated = computeSeparatedPairSwatches(swatches, before.closest.a, before.closest.b, [true, false, false, false]);
	assert.ok(separated.length >= 1, 'produces unlocked separation updates');
	assert.equal(separated.some((u) => u.pos === 0), false, 'respects locked swatch');
	const nextColors = [...swatches];
	for (const u of separated) nextColors[u.pos] = u.swatch;
	const pair = [nextColors[before.closest.a], nextColors[before.closest.b]];
	const afterSep = analyzePerceptualMetrics(pair, 'normal', false);
	assert.ok(afterSep.closest.distance > before.closest.distance, 'increases OKLab distance for separated pair');
});
