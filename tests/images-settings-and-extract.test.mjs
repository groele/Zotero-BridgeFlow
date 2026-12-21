import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { bindImagesPreferenceTools } from '../src/prefs/images-tools.ts';
import {
	FIGURE_EXTRACT_DEFAULTS,
	FIGURE_EXTRACT_PREF_KEYS,
	readFigureExtractConfig,
} from '../src/services/pdf-figures/figure-extract-config.ts';
import {
	clearFigureIndexCache,
	extractPdfFiguresIndex,
} from '../src/services/pdf-figures/figure-index-extract.ts';
import {
	createReaderFigureThumbnailRenderer,
	FIGURE_RENDER_MAX_SIDE,
} from '../src/services/host/reader-figure-thumbnail.ts';
import { FigureBookmarksStore } from '../src/services/figure-bookmarks-store.ts';
import { PdfReaderDomainModule } from '../src/domains/pdf-reader/module.ts';
import { FigureInspectorPanel } from '../src/domains/pdf-reader/figure-inspector-panel.ts';
import { toggleInspectorFigureBookmark } from '../src/domains/pdf-reader/figure-inspector-bookmarks.ts';
import { loadHighResFigureImage } from '../src/domains/workspace/research/figure-gallery-detail-loader.ts';

const ROOT = process.cwd();

function createMemoryPrefAdapter(initial = {}) {
	const map = new Map(Object.entries(initial));
	const observers = new Map();
	let nextId = 1;
	return {
		map,
		adapter: {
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
		},
	};
}

function makeSimpleDom() {
	const byId = new Map();
	const doc = {
		head: null,
		body: null,
		documentElement: null,
		defaultView: { Zotero: { isWin: true, isMac: false } },
		getElementById(id) { return byId.get(id) || null; },
		createElementNS(_ns, tag) { return makeNode(tag); },
		createElement(tag) { return makeNode(tag); },
		querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
		querySelector(sel) { return doc.body.querySelector(sel); },
		addEventListener() {},
		removeEventListener() {},
	};
	function makeNode(tag, id = '') {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let _textContent = '';
		const node = {
			tagName: tag.toUpperCase(),
			ownerDocument: doc,
			id,
			className: '',
			hidden: false,
			disabled: false,
			scrollTop: 0,
			clientHeight: 600,
			getBoundingClientRect() { return { top: 0, bottom: 200, left: 0, right: 200 }; },
			get textContent() { return _textContent; },
			set textContent(v) {
				_textContent = String(v ?? '');
				for (const ch of children) ch.parentElement = null;
				children.length = 0;
			},
			value: '',
			children,
			parentElement: null,
			isConnected: true,
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') { this.id = String(v); byId.set(this.id, this); }
			},
			getAttribute(k) { return attrs.get(k) ?? null; },
			removeAttribute(k) { attrs.delete(k); },
			hasAttribute(k) { return attrs.has(k); },
			addEventListener(type, fn) {
				if (!listeners.has(type)) listeners.set(type, []);
				listeners.get(type).push(fn);
			},
			removeEventListener(type, fn) {
				const arr = listeners.get(type);
				if (!arr) return;
				const idx = arr.indexOf(fn);
				if (idx >= 0) arr.splice(idx, 1);
			},
			click() {
				for (const fn of listeners.get('click') ?? []) fn({ preventDefault() {}, stopPropagation() {} });
			},
			appendChild(child) {
				child.parentElement = this;
				children.push(child);
				if (child.id) byId.set(child.id, child);
				return child;
			},
			append(...nodes) { for (const n of nodes) this.appendChild(n); },
			replaceChildren(...nodes) { children.length = 0; for (const n of nodes) this.appendChild(n); },
			remove() {
				this.isConnected = false;
				if (this.id && byId.get(this.id) === this) byId.delete(this.id);
				if (this.parentElement) {
					const idx = this.parentElement.children.indexOf(this);
					if (idx >= 0) this.parentElement.children.splice(idx, 1);
				}
			},
			classList: {
				_set: new Set(),
				toggle(cls, force) {
					if (force === undefined) {
						if (this._set.has(cls)) this._set.delete(cls);
						else this._set.add(cls);
					} else if (force) this._set.add(cls);
					else this._set.delete(cls);
				},
				contains(cls) { return this._set.has(cls); },
			},
			querySelectorAll(sel) {
				const tags = sel.split(',').map((s) => s.trim().toUpperCase());
				const out = [];
				const walk = (el) => {
					for (const child of el.children) {
						if (tags.includes(child.tagName) || (sel.startsWith('.') && child.className.split(/\s+/).includes(sel.slice(1)))) {
							out.push(child);
						}
						walk(child);
					}
				};
				walk(this);
				return out;
			},
			querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
		};
		if (id) byId.set(id, node);
		return node;
	}
	const body = makeNode('body');
	const head = makeNode('head');
	doc.head = head;
	doc.body = body;
	doc.documentElement = body;
	return { doc, makeNode, byId };
}

function makeCanvasWindow({ inkRect, blank = false } = {}) {
	const created = [];
	const win = {
		Object,
		document: {
			getElementById() { return null; },
			querySelector() { return null; },
			createElement(tag) {
				assert.equal(tag, 'canvas');
				const canvas = {
					_w: 0,
					_h: 0,
					get width() { return this._w; },
					set width(v) { this._w = v; if (v > 0) this.maxW = Math.max(this.maxW || 0, v); },
					get height() { return this._h; },
					set height(v) { this._h = v; if (v > 0) this.maxH = Math.max(this.maxH || 0, v); },
					maxW: 0,
					maxH: 0,
					drawnRect: null,
					getContext(kind) {
						assert.equal(kind, '2d');
						const self = this;
						return {
							fillStyle: '',
							fillRect() {},
							drawImage(_src, sx, sy, sw, sh) {
								self.drawnRect = { sx, sy, sw, sh };
							},
							getImageData(_x, _y, w, h) {
								const data = new Uint8ClampedArray(w * h * 4).fill(255);
								if (!blank) {
									const rect = inkRect || { x0: Math.floor(w * 0.2), y0: Math.floor(h * 0.2), x1: Math.ceil(w * 0.8), y1: Math.ceil(h * 0.8) };
									const x0 = Math.max(0, Math.min(w, rect.x0));
									const y0 = Math.max(0, Math.min(h, rect.y0));
									const x1 = Math.max(x0, Math.min(w, rect.x1));
									const y1 = Math.max(y0, Math.min(h, rect.y1));
									for (let y = y0; y < y1; y++) {
										for (let x = x0; x < x1; x++) {
											const idx = (y * w + x) * 4;
											data[idx] = 20;
											data[idx + 1] = 30;
											data[idx + 2] = 40;
										}
									}
								}
								return { data };
							},
						};
					},
					toDataURL(mime) {
						return `data:${mime};base64,AAAA`;
					},
				};
				created.push(canvas);
				return canvas;
			},
		},
	};
	return { win, created };
}

function makeSingleFigurePdf({ hasGraphic = true } = {}) {
	const pageView = [0, 0, 600, 800];
	const graphicsOps = hasGraphic
		? {
			fnArray: [91],
			argsArray: [[20, null, [100, 500, 400, 700]]],
		}
		: { fnArray: [], argsArray: [] };
	return {
		numPages: 1,
		async getPage() {
			return {
				view: pageView,
				async getOperatorList() { return graphicsOps; },
				async getTextContent() { return { items: [] }; },
				getViewport({ scale }) {
					return {
						width: 600 * scale,
						height: 800 * scale,
						convertToViewportRectangle([l, b, r, t]) {
							return [l * scale, (800 - t) * scale, r * scale, (800 - b) * scale];
						},
					};
				},
				render() {
					return { promise: Promise.resolve(), cancel() {} };
				},
			};
		},
	};
}

test('Scientific Images settings panel migrates legacy switches without duplication and exposes all extraction preferences & bilingual FTL', () => {
	const xhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const zhFtl = fs.readFileSync(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'), 'utf8');
	const enFtl = fs.readFileSync(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'), 'utf8');

	// Independent tab, overview jump, and overview module toggle
	assert.match(xhtml, /id="zbf-tab-images"[^>]*data-zbf-tab="images"/);
	assert.match(xhtml, /data-zbf-jump="images"[^>]*data-l10n-id="zbf-step-sub-8"/);
	assert.match(xhtml, /id="zbf-chk-mod-images"[^>]*preference="extensions\.zotero\.bridgeflow\.modules\.images\.enable"/);
	assert.match(xhtml, /id="zbf-panel-images"[^>]*data-zbf-panel="images"/);
	assert.match(xhtml, /id="zbf-off-images"/);
	assert.match(xhtml, /data-zbf-enable-mod="modules\.images\.enable"/);

	// Migrated keys appear exactly once across the entire prefs.xhtml and sit inside #zbf-panel-images
	const imagesPanelMatch = xhtml.match(/<html:section id="zbf-panel-images"[\s\S]*?<\/html:section>/);
	assert.ok(imagesPanelMatch, 'Expected #zbf-panel-images section');
	const imagesPanel = imagesPanelMatch[0];
	const workspacePanel = xhtml.match(/<html:section id="zbf-panel-workspace"[\s\S]*?<\/html:section>/)?.[0] || '';
	const pdfPanel = xhtml.match(/<html:section id="zbf-panel-pdfreader"[\s\S]*?<\/html:section>/)?.[0] || '';

	for (const migratedKey of [
		'visualNotes.figureInspector.enable',
		'workspace.research.figures',
		'workspace.research.figuresToolbarButton',
	]) {
		const re = new RegExp(`extensions\\.zotero\\.bridgeflow\\.${migratedKey.replace(/\./g, '\\.')}"`, 'g');
		assert.equal((xhtml.match(re) || []).length, 1, `${migratedKey} must appear once without duplication`);
		assert.match(imagesPanel, re, `${migratedKey} must reside inside #zbf-panel-images`);
		assert.doesNotMatch(workspacePanel, re, `${migratedKey} must be removed from #zbf-panel-workspace`);
		assert.doesNotMatch(pdfPanel, re, `${migratedKey} must be removed from #zbf-panel-pdfreader`);
	}

	// All 6 extraction keys exist in PREF_SCHEMA, prefs.js, and #zbf-panel-images
	for (const key of FIGURE_EXTRACT_PREF_KEYS) {
		assert.ok(key in PREF_SCHEMA, `${key} missing from PREF_SCHEMA`);
		assert.ok(prefsJs.includes(`"extensions.zotero.bridgeflow.${key}"`), `${key} missing from prefs.js`);
		assert.ok(
			imagesPanel.includes(`preference="extensions.zotero.bridgeflow.${key}"`)
			|| imagesPanel.includes(`data-zbf-pref="${key}"`),
			`${key} missing from #zbf-panel-images`,
		);
	}
	assert.equal(PREF_SCHEMA['modules.images.enable'].defaultValue, true);
	assert.equal(PREF_SCHEMA['images.extract.scope'].defaultValue, 'all');
	assert.equal(PREF_SCHEMA['images.extract.thumbnailMaxSide'].defaultValue, 440);
	assert.equal(PREF_SCHEMA['images.extract.snapshotMaxSide'].defaultValue, 880);
	assert.equal(PREF_SCHEMA['images.extract.snapshotMaxSide'].max, 2048);
	assert.equal(PREF_SCHEMA['images.extract.autoCrop'].defaultValue, true);
	assert.equal(PREF_SCHEMA['images.extract.trimWhitespace'].defaultValue, true);
	assert.equal(PREF_SCHEMA['images.extract.fallbackFullPage'].defaultValue, true);

	// Bilingual FTL coverage
	for (const key of [
		'zbf-tab-images',
		'zbf-step-sub-8',
		'zbf-pref-mod-images',
		'zbf-sec-images-entries',
		'zbf-sec-images-extract',
		'zbf-pref-images-scope',
		'zbf-opt-images-scope-all',
		'zbf-opt-images-scope-figure',
		'zbf-opt-images-scope-table',
		'zbf-pref-images-thumb-side',
		'zbf-pref-images-snap-side',
		'zbf-pref-images-autocrop',
		'zbf-pref-images-trim',
		'zbf-pref-images-fallback',
		'zbf-btn-images-reset-extract',
		'zbf-prefs-status-images-extract-reset',
	]) {
		assert.ok(zhFtl.includes(`${key} =`), `Missing zh-CN FTL key: ${key}`);
		assert.ok(enFtl.includes(`${key} =`), `Missing en-US FTL key: ${key}`);
	}

	// Normalization & HD 2048 upper-bound clamping
	const prefs = new UnifiedPrefService({ adapter: createMemoryPrefAdapter().adapter });
	assert.equal(prefs.set('images.extract.snapshotMaxSide', 2048), 2048);
	assert.equal(prefs.set('images.extract.snapshotMaxSide', 4096), 2048);
	assert.equal(prefs.set('images.extract.snapshotMaxSide', 100), 480);
	assert.equal(prefs.set('images.extract.thumbnailMaxSide', 2000), 1024);
	assert.equal(prefs.set('images.extract.thumbnailMaxSide', 80), 240);
	assert.equal(prefs.set('images.extract.scope', 'invalid'), 'all');
	assert.deepEqual(readFigureExtractConfig(prefs), {
		scope: 'all',
		thumbnailMaxSide: 240,
		snapshotMaxSide: 480,
		autoCrop: true,
		trimWhitespace: true,
		fallbackFullPage: true,
	});
});

test('updatePreferenceDependencies enforces Images master-slave dependencies completely independent of Workspace', () => {
	const { doc, makeNode } = makeSimpleDom();
	const offBanner = makeNode('div', 'zbf-off-images');
	const groupImages = makeNode('div', 'zbf-group-images');
	const chkInspector = makeNode('checkbox', 'zbf-chk-fig-inspector');
	const chkFigures = makeNode('checkbox', 'zbf-option-workspace-research-figures');
	const subToolbar = makeNode('div', 'zbf-sub-research-figures-toolbar');
	const chkToolbar = makeNode('checkbox', 'zbf-option-workspace-research-figures-toolbar');
	const btnOpenLib = makeNode('button', 'zbf-btn-open-figure-library');
	subToolbar.append(chkToolbar, btnOpenLib);

	const subExtract = makeNode('div', 'zbf-sub-images-extract');
	const subScope = makeNode('div', 'zbf-sub-images-scope');
	const selScope = makeNode('menulist', 'zbf-sel-images-scope');
	subScope.append(selScope);
	const subThumb = makeNode('div', 'zbf-sub-images-thumb-side');
	const numThumb = makeNode('input', 'zbf-num-images-thumb-side');
	subThumb.append(numThumb);
	const subSnap = makeNode('div', 'zbf-sub-images-snap-side');
	const numSnap = makeNode('input', 'zbf-num-images-snap-side');
	subSnap.append(numSnap);
	const chkAutoCrop = makeNode('checkbox', 'zbf-chk-images-autocrop');
	const subAutoCrop = makeNode('div', 'zbf-sub-images-autocrop');
	const chkTrim = makeNode('checkbox', 'zbf-chk-images-trim');
	const chkFallback = makeNode('checkbox', 'zbf-chk-images-fallback');
	subAutoCrop.append(chkTrim, chkFallback);
	const btnReset = makeNode('button', 'zbf-btn-images-reset-extract');
	subExtract.append(subScope, subThumb, subSnap, chkAutoCrop, subAutoCrop, btnReset);

	groupImages.append(chkInspector, chkFigures, subToolbar, subExtract);
	doc.body.append(offBanner, groupImages);

	const prefs = new UnifiedPrefService({ adapter: createMemoryPrefAdapter().adapter });
	prefs.seedDefaults();

	// Workspace and Research disabled -> Images remains completely enabled
	prefs.set('modules.workspace.enable', false);
	prefs.set('workspace.research.enable', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(offBanner.hidden, true);
	assert.equal(chkInspector.disabled, false);
	assert.equal(chkFigures.disabled, false);
	assert.equal(chkToolbar.disabled, false);
	assert.equal(btnOpenLib.disabled, false);
	assert.equal(selScope.disabled, false);
	assert.equal(numThumb.disabled, false);
	assert.equal(numSnap.disabled, false);
	assert.equal(chkAutoCrop.disabled, false);
	assert.equal(chkTrim.disabled, false);
	assert.equal(chkFallback.disabled, false);

	// Disabling autoCrop disables trimWhitespace & fallbackFullPage only
	prefs.set('images.extract.autoCrop', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chkAutoCrop.disabled, false);
	assert.equal(chkTrim.disabled, true);
	assert.equal(chkFallback.disabled, true);
	prefs.set('images.extract.autoCrop', true);

	// Disabling figure library disables toolbar, open button, and snapshotMaxSide while keeping inspector controls active
	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chkToolbar.disabled, true);
	assert.equal(btnOpenLib.disabled, true);
	assert.equal(numSnap.disabled, true);
	assert.equal(selScope.disabled, false);
	assert.equal(numThumb.disabled, false);
	assert.equal(chkAutoCrop.disabled, false);

	// Disabling figureInspector too disables entire extraction card
	prefs.set('visualNotes.figureInspector.enable', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(selScope.disabled, true);
	assert.equal(numThumb.disabled, true);
	assert.equal(chkAutoCrop.disabled, true);
	assert.equal(chkTrim.disabled, true);
	assert.equal(btnReset.disabled, true);

	// Re-enable figure library only -> snapshot & crop active, scope/thumb remain disabled
	prefs.set('workspace.research.figures', true);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(chkToolbar.disabled, false);
	assert.equal(numSnap.disabled, false);
	assert.equal(chkAutoCrop.disabled, false);
	assert.equal(selScope.disabled, true);
	assert.equal(numThumb.disabled, true);

	// Disabling modules.images.enable shows banner and disables everything
	prefs.set('visualNotes.figureInspector.enable', true);
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(doc, prefs);
	assert.equal(offBanner.hidden, false);
	assert.equal(chkInspector.disabled, true);
	assert.equal(chkFigures.disabled, true);
	assert.equal(chkToolbar.disabled, true);
	assert.equal(numSnap.disabled, true);
	assert.equal(chkAutoCrop.disabled, true);
});

test('Reset extraction defaults and resetAllDefaults restore defaults while preserving saved bookmarks and image cache', async (t) => {
	const oldIo = globalThis.IOUtils;
	const files = new Map();
	globalThis.IOUtils = {
		async makeDirectory() {},
		async exists(p) { return files.has(p); },
		async read(p) { return files.get(p); },
		async write(p, data) { files.set(p, data); },
		async readUTF8(p) { return files.get(p); },
		async writeUTF8(p, text) { files.set(p, text); },
		async remove(p) { files.delete(p); },
	};
	t.after(() => { globalThis.IOUtils = oldIo; });

	const store = new FigureBookmarksStore('test-cache');
	const saved = await store.toggle('att:1:ATT1|p:2|fig:fig. 1', {
		item: '1:PAPER1',
		title: 'Paper Title',
		attachment: '1:ATT1',
		annotation: '',
		page: 2,
		pageLabel: '2',
		figure: 'Fig. 1',
		kind: 'figure',
		caption: 'Saved HD figure',
	}, {
		thumbnailDataUrl: 'data:image/jpeg;base64,AQIDBA==',
		width: 2048,
		height: 1536,
	});
	assert.equal(saved.ok, true);
	assert.equal(store.count(), 1);
	const cachedImgCountBefore = [...files.keys()].filter((k) => k.includes('figure-images')).length;
	assert.equal(cachedImgCountBefore, 1);

	const { doc, makeNode } = makeSimpleDom();
	const btnOpen = makeNode('button', 'zbf-btn-open-figure-library');
	const btnReset = makeNode('button', 'zbf-btn-images-reset-extract');
	const statusEl = makeNode('span', 'zbf-prefs-status');
	doc.body.append(btnOpen, btnReset, statusEl);

	const prefs = new UnifiedPrefService({ adapter: createMemoryPrefAdapter().adapter });
	prefs.seedDefaults();
	prefs.set('images.extract.scope', 'table');
	prefs.set('images.extract.thumbnailMaxSide', 720);
	prefs.set('images.extract.snapshotMaxSide', 2048);
	prefs.set('images.extract.autoCrop', false);
	prefs.set('images.extract.trimWhitespace', false);
	prefs.set('images.extract.fallbackFullPage', false);
	prefs.set('workspace.research.figuresToolbarButton', false);

	let syncCalls = 0;
	let openedWin = null;
	const fakeMainWin = { focus() {} };
	bindImagesPreferenceTools({
		doc,
		targetWin: null,
		prefs,
		bindActionBtn: (el, fn) => el?.addEventListener('click', fn),
		getApp: () => ({ images: { openFigureLibrary: (w) => { openedWin = w; return true; } } }),
		getMainWin: () => fakeMainWin,
		syncAll: () => { syncCalls++; },
	});

	btnOpen.click();
	assert.equal(openedWin, fakeMainWin);

	btnReset.click();
	assert.equal(syncCalls, 1);
	assert.deepEqual(readFigureExtractConfig(prefs), FIGURE_EXTRACT_DEFAULTS);
	assert.equal(prefs.get('workspace.research.figuresToolbarButton'), false, 'partial reset keeps entry toggle intact');
	assert.equal(statusEl.getAttribute('data-l10n-id'), 'zbf-prefs-status-images-extract-reset');

	// Full reset restores toolbar toggle too, while leaving bookmarks and cached files untouched
	prefs.resetAllDefaults();
	assert.equal(prefs.get('workspace.research.figuresToolbarButton'), true);
	assert.equal(store.count(), 1);
	assert.equal([...files.keys()].filter((k) => k.includes('figure-images')).length, 1);
});

test('extractPdfFiguresIndex filters by scope (all/figure/table) while keeping full cache reusable without re-scanning', async () => {
	clearFigureIndexCache(501);
	let getPageCalls = 0;
	const mockPdf = {
		numPages: 1,
		async getPage() {
			getPageCalls++;
			return {
				async getTextContent() {
					return {
						items: [
							{ str: 'Fig. 1.', width: 26, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 520] },
							{ str: 'Optical spectrum of sample.', width: 160, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 78, 520] },
							{ str: 'Table 1.', width: 32, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 48, 300] },
							{ str: 'Summary of device metrics.', width: 160, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 84, 300] },
						],
					};
				},
			};
		},
	};

	const figOnly = await extractPdfFiguresIndex(501, mockPdf, undefined, undefined, undefined, { scope: 'figure' });
	assert.deepEqual(figOnly.map((e) => e.label), ['Fig. 1']);
	assert.equal(getPageCalls, 1);

	const tableOnly = await extractPdfFiguresIndex(501, mockPdf, undefined, undefined, undefined, { scope: 'table' });
	assert.deepEqual(tableOnly.map((e) => e.label), ['Table 1']);
	assert.equal(getPageCalls, 1, 'Scope switch should reuse full cached index without re-reading PDF pages');

	const allEntries = await extractPdfFiguresIndex(501, mockPdf, undefined, undefined, undefined, { scope: 'all' });
	assert.deepEqual(allEntries.map((e) => e.label), ['Fig. 1', 'Table 1']);
	assert.equal(getPageCalls, 1);
	clearFigureIndexCache(501);
});

test('createReaderFigureThumbnailRenderer honors maxSide (up to HD 2048 cap), autoCrop, trimWhitespace, and fallbackFullPage', async () => {
	const pdf = makeSingleFigurePdf({ hasGraphic: true });
	const target = { kind: 'figure', pageNumber: 1, x: 100, endX: 400, y: 480 };
	const signal = new AbortController().signal;

	// 1. HD 2048 snapshot max side and clamping above 2048
	assert.equal(FIGURE_RENDER_MAX_SIDE, 2048);
	const hdWin = makeCanvasWindow();
	const hdRenderer = createReaderFigureThumbnailRenderer(hdWin.win, pdf, {
		maxSide: 2048,
		autoCrop: true,
		trimWhitespace: false,
		fallbackFullPage: true,
	});
	const hd = await hdRenderer(target, signal);
	assert.ok(hd);
	assert.equal(hd.cropped, true);
	assert.equal(Math.max(hd.width, hd.height), 2048);

	const overCapWin = makeCanvasWindow();
	const overCapRenderer = createReaderFigureThumbnailRenderer(overCapWin.win, pdf, {
		maxSide: 4096,
		autoCrop: true,
		trimWhitespace: false,
	});
	const overCap = await overCapRenderer(target, signal);
	assert.equal(Math.max(overCap.width, overCap.height), 2048, 'maxSide above 2048 must clamp to 2048');

	// 2. trimWhitespace=true shrinks bordered canvas vs trimWhitespace=false keeps full crop canvas
	const trimOnWin = makeCanvasWindow({ inkRect: { x0: 100, y0: 80, x1: 200, y1: 160 } });
	const trimOn = await createReaderFigureThumbnailRenderer(trimOnWin.win, pdf, {
		maxSide: 440,
		autoCrop: true,
		trimWhitespace: true,
	})(target, signal);
	const trimOffWin = makeCanvasWindow({ inkRect: { x0: 100, y0: 80, x1: 200, y1: 160 } });
	const trimOff = await createReaderFigureThumbnailRenderer(trimOffWin.win, pdf, {
		maxSide: 440,
		autoCrop: true,
		trimWhitespace: false,
	})(target, signal);
	assert.ok(trimOn && trimOff);
	assert.equal(trimOn.width, 112); // (200 - 100) + 12px padding
	assert.equal(trimOn.height, 92); // (160 - 80) + 12px padding
	assert.ok(trimOff.width > trimOn.width && trimOff.height > trimOn.height);

	// 3. autoCrop=false renders full page directly (cropped=false)
	const fullPageWin = makeCanvasWindow();
	const noCrop = await createReaderFigureThumbnailRenderer(fullPageWin.win, pdf, {
		maxSide: 600,
		autoCrop: false,
		trimWhitespace: false,
		fallbackFullPage: false,
	})(target, signal);
	assert.ok(noCrop);
	assert.equal(noCrop.cropped, false);
	assert.equal(noCrop.height, 600);
	assert.equal(noCrop.width, 450);

	// 4. Crop detection failure: fallbackFullPage=true -> full page; fallbackFullPage=false -> null
	const emptyPdf = makeSingleFigurePdf({ hasGraphic: false });
	const fbTrueWin = makeCanvasWindow();
	const fbTrue = await createReaderFigureThumbnailRenderer(fbTrueWin.win, emptyPdf, {
		maxSide: 440,
		autoCrop: true,
		fallbackFullPage: true,
	})(target, signal);
	assert.ok(fbTrue);
	assert.equal(fbTrue.cropped, false);

	const fbFalseWin = makeCanvasWindow();
	const fbFalse = await createReaderFigureThumbnailRenderer(fbFalseWin.win, emptyPdf, {
		maxSide: 440,
		autoCrop: true,
		fallbackFullPage: false,
	})(target, signal);
	assert.equal(fbFalse, null);

	// 5. Blank crop: fallbackFullPage=false -> null; fallbackFullPage=true -> retries full page
	const blankFalseWin = makeCanvasWindow({ blank: true });
	const blankFalse = await createReaderFigureThumbnailRenderer(blankFalseWin.win, pdf, {
		maxSide: 440,
		autoCrop: true,
		trimWhitespace: true,
		fallbackFullPage: false,
	})(target, signal);
	assert.equal(blankFalse, null);
});

test('PdfReaderDomainModule hot-updates open figure inspector on extract pref changes and uses live snapshotMaxSide when bookmarking', async (t) => {
	clearFigureIndexCache(707);
	const oldZotero = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = oldZotero; clearFigureIndexCache(707); });

	const { doc: chromeDoc, makeNode } = makeSimpleDom();
	const sidebarContent = makeNode('div', 'sidebarContent');
	const tablist = makeNode('div');
	tablist.className = 'start';
	tablist.setAttribute('role', 'tablist');
	const outlineBtn = makeNode('button', 'viewOutline');
	tablist.appendChild(outlineBtn);
	chromeDoc.body.append(sidebarContent, tablist);
	chromeDoc.defaultView = { AbortController };

	const canvasHost = makeCanvasWindow();
	const mockPdf = {
		numPages: 1,
		async getPage() {
			return {
				view: [0, 0, 600, 800],
				async getOperatorList() { return { fnArray: [91], argsArray: [[20, null, [100, 500, 400, 700]]] }; },
				async getTextContent() {
					return {
						items: [
							{ str: 'Fig. 1.', width: 26, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 100, 480] },
							{ str: 'Device cross section.', width: 150, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 130, 480] },
							{ str: 'Table 1.', width: 32, height: 8.5, fontName: 'Times-Bold', transform: [8.5, 0, 0, 8.5, 100, 280] },
							{ str: 'Device benchmarks.', width: 140, height: 8.5, fontName: 'Times-Roman', transform: [8.5, 0, 0, 8.5, 138, 280] },
						],
					};
				},
				getViewport({ scale }) {
					return {
						width: 600 * scale,
						height: 800 * scale,
						convertToViewportRectangle([l, b, r, t]) {
							return [l * scale, (800 - t) * scale, r * scale, (800 - b) * scale];
						},
					};
				},
				render() { return { promise: Promise.resolve(), cancel() {} }; },
			};
		},
	};
	canvasHost.win.PDFViewerApplication = { page: 1, pdfDocument: mockPdf };

	const reader = {
		type: 'pdf',
		itemID: 707,
		_iframeWindow: { document: chromeDoc },
		_internalReader: { _primaryView: { _iframeWindow: canvasHost.win } },
	};
	globalThis.Zotero = {
		Reader: {
			_readers: [reader],
			registerEventListener() {},
			unregisterEventListener() {},
		},
		Notifier: {
			registerObserver() { return 'n1'; },
			unregisterObserver() {},
		},
		ItemPaneManager: { registerSection() {}, unregisterSection() {} },
	};

	const mem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.modules.pdfReader.enable': true,
		'extensions.zotero.bridgeflow.modules.images.enable': true,
		'extensions.zotero.bridgeflow.visualNotes.figureInspector.enable': true,
		'extensions.zotero.bridgeflow.workspace.research.figures': true,
		'extensions.zotero.bridgeflow.inspector.pdfPreview.enable': false,
		'extensions.zotero.bridgeflow.inspector.pdfFolder.enable': false,
		'extensions.zotero.bridgeflow.images.extract.scope': 'all',
		'extensions.zotero.bridgeflow.images.extract.snapshotMaxSide': 2048,
		'extensions.zotero.bridgeflow.images.extract.trimWhitespace': false,
	});
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	kernel.init({ id: 'bridgeflow@groele', version: '3.5.2', rootURI: 'chrome://bridgeflow/' });

	let capturedBookmark = null;
	kernel.ports.register('images', {
		openFigureLibrary: () => true,
		isFigureBookmarked: () => false,
		toggleFigureBookmark: async (input) => {
			capturedBookmark = input;
			return { ok: true, saved: true, id: 'bm-hd' };
		},
		getFigureBookmarkCount: () => 0,
		subscribeFigureBookmarks: () => () => {},
	});

	const mod = new PdfReaderDomainModule(kernel, {
		panePositions: { queueAll() {}, setTarget() {} },
		itemPanes: { register() {}, unregister() {} },
	});
	mod.start();
	t.after(() => { mod.stop(); kernel.shutdown(); });

	mod.figureInspector.attachReader(reader, undefined, chromeDoc);
	const figBtn = chromeDoc.getElementById('zbf-fig-inspector-btn');
	assert.ok(figBtn);
	figBtn.click();
	await new Promise((r) => setTimeout(r, 40));

	const panel = chromeDoc.getElementById('zbf-fig-inspector-panel');
	assert.ok(panel);
	assert.equal(panel.querySelectorAll('.zbf-fi-item').length, 2);

	// Hot-update extraction scope -> table only -> immediately refreshes open panel
	kernel.prefs.set('images.extract.scope', 'table');
	await new Promise((r) => setTimeout(r, 40));
	const tableItems = panel.querySelectorAll('.zbf-fi-item');
	assert.equal(tableItems.length, 1);
	assert.match(tableItems[0].getAttribute('data-entry-id'), /table-1/);

	// Hot-update back to figure only
	kernel.prefs.set('images.extract.scope', 'figure');
	await new Promise((r) => setTimeout(r, 40));
	const figItems = panel.querySelectorAll('.zbf-fi-item');
	assert.equal(figItems.length, 1);
	assert.match(figItems[0].getAttribute('data-entry-id'), /fig\.-1/);

	// Bookmarking uses live snapshotMaxSide (2048 HD)
	const bmRes = await toggleInspectorFigureBookmark(kernel, {
		id: 'p1-fig.-1',
		kind: 'figure',
		label: 'Fig. 1',
		caption: 'Device cross section.',
		pageNumber: 1,
		x: 100,
		endX: 400,
		y: 480,
	}, {
		attachmentID: 707,
		viewWin: canvasHost.win,
		pdfDoc: mockPdf,
		chromeDoc,
	});
	assert.equal(bmRes.ok, true);
	assert.equal(Math.max(capturedBookmark.width, capturedBookmark.height), 2048);

	// Turning off modules.images.enable detaches Figure Inspector from open reader
	kernel.prefs.set('modules.images.enable', false);
	assert.equal(chromeDoc.getElementById('zbf-fig-inspector-btn'), null);
	assert.equal(chromeDoc.getElementById('zbf-fig-inspector-panel'), null);
});

test('loadHighResFigureImage upgrades cached 880px bookmark to HD 2048 on demand and preserves higher-res cache & annotation originals', async () => {
	const mem = createMemoryPrefAdapter({
		'extensions.zotero.bridgeflow.images.extract.snapshotMaxSide': 2048,
	});
	const kernel = new PluginKernel({ prefAdapter: mem.adapter });
	let renderCalls = 0;
	let attached = null;
	kernel.ports.register('pdf-reader', {
		renderEvidencePage: async () => {},
		renderFigureSnapshot: async () => {
			renderCalls++;
			return { url: 'data:image/jpeg;base64,HD2048', cropped: true, width: 2048, height: 1536 };
		},
	});

	const store = {
		figureBookmarks: {
			async loadImageUrl(file) { return { url: `blob:${file}` }; },
			async attachImage(id, url, w, h) { attached = { id, url, w, h }; return 'fig-hd.jpg'; },
		},
	};
	const api = {
		find(ref) {
			if (ref === '1:ATT1') return { id: 88, deleted: false };
			if (ref === '1:ANN1') return { id: 99, deleted: false };
			return undefined;
		},
	};
	const win = {
		Zotero: {
			Annotations: {
				hasCacheImage: async () => true,
				getCacheImagePath: () => '/cache/ann99.png',
			},
			File: {
				generateDataURI: async () => 'data:image/png;base64,ORIG_PNG',
			},
		},
	};

	// 1. Existing 880px bookmark upgrades to 2048px when snapshotMaxSide=2048
	const item880 = {
		id: 'bm-1',
		origin: 'bookmark',
		kind: 'figure',
		attachment: '1:ATT1',
		annotation: '',
		page: 3,
		imageFile: 'fig-old.jpg',
		width: 880,
		height: 660,
		bookmark: { id: 'bm-1' },
	};
	const upgraded = await loadHighResFigureImage(item880, store, win, kernel, api, new AbortController().signal);
	assert.equal(upgraded.url, 'data:image/jpeg;base64,HD2048');
	assert.equal(renderCalls, 1);
	assert.deepEqual(attached, { id: 'bm-1', url: 'data:image/jpeg;base64,HD2048', w: 2048, h: 1536 });

	// 2. Lowering snapshotMaxSide to 640 keeps existing 2048px cached image without re-rendering or downgrading
	kernel.prefs.set('images.extract.snapshotMaxSide', 640);
	const item2048 = { ...item880, imageFile: 'fig-hd.jpg', width: 2048, height: 1536 };
	const preserved = await loadHighResFigureImage(item2048, store, win, kernel, api, new AbortController().signal);
	assert.equal(preserved.url, 'blob:fig-hd.jpg');
	assert.equal(renderCalls, 1, 'Higher-resolution cached image must be preserved');

	// 3. Zotero annotation bookmark prefers lossless original annotation PNG directly
	const annItem = { ...item880, annotation: '1:ANN1', kind: 'annotation' };
	const orig = await loadHighResFigureImage(annItem, store, win, kernel, api, new AbortController().signal);
	assert.equal(orig.url, 'data:image/png;base64,ORIG_PNG');
	assert.equal(renderCalls, 1, 'Annotation original image must bypass PDF re-render');
});

test('FigureInspectorPanel invalidates thumbnailCache when renderer changes even if cached entries array reference is unchanged', async () => {
	const { doc, makeNode } = makeSimpleDom();
	const origCreate = doc.createElementNS.bind(doc);
	doc.createElementNS = (ns, tag) => {
		const el = origCreate(ns, tag);
		el.ownerDocument = doc;
		el.clientHeight = 320;
		el.getBoundingClientRect = () => ({ top: 0, bottom: 120, left: 0, right: 200 });
		return el;
	};
	doc.defaultView = { AbortController, addEventListener() {}, removeEventListener() {} };
	const sidebar = makeNode('div', 'sidebarContent');
	doc.body.appendChild(sidebar);

	const panel = new FigureInspectorPanel(doc, { onJump() {}, onBack() {} });
	const sharedEntries = [{
		id: 'p1-fig.-1',
		kind: 'figure',
		label: 'Fig. 1',
		caption: 'Optical map',
		pageNumber: 1,
	}];

	let calls1 = 0;
	let calls2 = 0;
	const renderer1 = async () => {
		calls1++;
		return { url: 'data:image/jpeg;base64,OLD440', cropped: true, width: 440, height: 300 };
	};
	const renderer2 = async () => {
		calls2++;
		return { url: 'data:image/jpeg;base64,NEW1024', cropped: false, width: 1024, height: 700 };
	};

	panel.setEntries(sharedEntries, renderer1);
	await new Promise((r) => setTimeout(r, 25));
	assert.equal(calls1, 1);
	assert.equal(sidebar.querySelector('img')?.src, 'data:image/jpeg;base64,OLD440');

	// Same cached entries array reference (scope='all' cache hit) with a new renderer from updated thumbnailMaxSide/autoCrop
	panel.setEntries(sharedEntries, renderer2);
	await new Promise((r) => setTimeout(r, 25));
	assert.equal(calls2, 1, 'New renderer must not be bypassed by stale thumbnailCache');
	assert.equal(sidebar.querySelector('img')?.src, 'data:image/jpeg;base64,NEW1024');
	panel.hide();
});
