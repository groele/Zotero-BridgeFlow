import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PREF_PREFIX, PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import {
	bindImagesPreferenceTools,
	IMAGES_GALLERY_TOOL_SWITCH_CONTROLS,
	syncImagesGallerySwitchControls,
} from '../src/prefs/images-tools.ts';

const ROOT = process.cwd();

const SHARED_GALLERY_TOOL_KEYS = [
	'images.gallery.paletteLink',
	'images.gallery.assetBackup',
];

function createObservableMemoryPrefAdapter(initial = {}) {
	const map = new Map(Object.entries(initial));
	const observers = new Map();
	let nextId = 1;
	return {
		map,
		observers,
		adapter: {
			get(key) { return map.get(key); },
			set(key, value) {
				map.set(key, value);
				for (const [watchedKey, list] of observers.entries()) {
					if (key === watchedKey || key.startsWith(watchedKey)) {
						for (const fn of [...list.values()]) fn(key);
					}
				}
			},
			clear(key) { map.delete(key); },
			registerObserver(key, fn) {
				const id = `${key}:${nextId++}`;
				if (!observers.has(key)) observers.set(key, new Map());
				observers.get(key).set(id, fn);
				return id;
			},
			unregisterObserver(token) {
				const idx = String(token).lastIndexOf(':');
				const key = idx >= 0 ? String(token).slice(0, idx) : String(token);
				observers.get(key)?.delete(token);
				if (observers.get(key)?.size === 0) observers.delete(key);
			},
		},
	};
}

function makePrefDom() {
	const byId = new Map();
	const makeNode = (tag, id = '') => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		const node = {
			tagName: tag.toUpperCase(),
			id,
			hidden: false,
			disabled: false,
			checked: false,
			textContent: '',
			children,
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
			click() {
				for (const fn of [...(listeners.get('click') ?? [])]) fn();
			},
			append(...nodes) {
				for (const n of nodes) {
					children.push(n);
					if (n.id) byId.set(n.id, n);
				}
			},
			querySelectorAll(sel) {
				const tags = sel.split(',').map((s) => s.trim().toUpperCase());
				const out = [];
				const walk = (el) => {
					for (const child of el.children) {
						if (tags.includes(child.tagName)) out.push(child);
						walk(child);
					}
				};
				walk(this);
				return out;
			},
		};
		if (id) byId.set(id, node);
		return node;
	};

	const offImages = makeNode('div', 'zbf-off-images');
	const groupImages = makeNode('div', 'zbf-group-images');
	const subGallery = makeNode('div', 'zbf-sub-images-gallery');
	const chkSamePaper = makeNode('checkbox', 'zbf-chk-images-same-paper');
	const chkAlbums = makeNode('checkbox', 'zbf-chk-images-albums');
	const subPaletteLink = makeNode('div', 'zbf-sub-images-palette-link');
	const chkPaletteLink = makeNode('checkbox', 'zbf-chk-images-palette-link');
	subPaletteLink.append(chkPaletteLink);
	const subAssetBackup = makeNode('div', 'zbf-sub-images-asset-backup');
	const chkAssetBackup = makeNode('checkbox', 'zbf-chk-images-asset-backup');
	subAssetBackup.append(chkAssetBackup);
	const btnResetExtract = makeNode('button', 'zbf-btn-images-reset-extract');
	const statusEl = makeNode('span', 'zbf-prefs-status');

	subGallery.append(chkSamePaper, chkAlbums, subPaletteLink, subAssetBackup);
	groupImages.append(subGallery, btnResetExtract);

	const doc = {
		defaultView: { Zotero: { isWin: true, isMac: false } },
		getElementById(id) { return byId.get(id) ?? null; },
		querySelectorAll() { return []; },
	};

	return {
		doc,
		offImages,
		groupImages,
		subGallery,
		chkSamePaper,
		chkAlbums,
		subPaletteLink,
		chkPaletteLink,
		subAssetBackup,
		chkAssetBackup,
		btnResetExtract,
		statusEl,
	};
}

function parseFtlEntries(filePath) {
	const text = fs.readFileSync(filePath, 'utf8');
	const entries = new Map();
	let currentKey = null;
	for (const line of text.split(/\r?\n/)) {
		const m = line.match(/^([a-zA-Z][a-zA-Z0-9_-]*)\s*=\s*(.*)$/);
		if (m) {
			currentKey = m[1];
			entries.set(currentKey, m[2].trim());
			continue;
		}
		const attr = line.match(/^\s+\.label\s*=\s*(.*)$/);
		if (attr && currentKey) {
			entries.set(currentKey, attr[1].trim());
		}
	}
	return entries;
}

test('Shared gallery tool switches exist in PREF_SCHEMA, prefs.js, prefs.xhtml, and bilingual FTL with default true and zero digitizer or comparison keys', () => {
	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const xhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const zhFtl = parseFtlEntries(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'));
	const enFtl = parseFtlEntries(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'));
	const imagesPanel = xhtml.match(/<html:section id="zbf-panel-images"[\s\S]*?<\/html:section>/)?.[0] || '';
	assert.ok(imagesPanel, 'Expected #zbf-panel-images section');

	for (const key of SHARED_GALLERY_TOOL_KEYS) {
		assert.equal(PREF_SCHEMA[key]?.defaultValue, true, `${key} must default to true in PREF_SCHEMA`);
		assert.ok(
			prefsJs.includes(`pref("${PREF_PREFIX}${key}", true);`),
			`${key} must default to true in prefs.js`,
		);
		const re = new RegExp(`preference="extensions\\.zotero\\.bridgeflow\\.${key.replace(/\./g, '\\.')}"`, 'g');
		assert.equal((xhtml.match(re) || []).length, 1, `${key} must appear exactly once in prefs.xhtml`);
		assert.match(imagesPanel, re, `${key} must live inside #zbf-panel-images`);
	}

	assert.match(imagesPanel, /id="zbf-sub-images-palette-link"[\s\S]*?id="zbf-chk-images-palette-link"[^>]*data-l10n-id="zbf-pref-images-palette-link"/);
	assert.match(imagesPanel, /id="zbf-sub-images-asset-backup"[\s\S]*?id="zbf-chk-images-asset-backup"[^>]*data-l10n-id="zbf-pref-images-asset-backup"/);
	assert.equal(IMAGES_GALLERY_TOOL_SWITCH_CONTROLS.length, 2);

	// Ensure cancelled digitizer switch and files are completely removed
	assert.equal('images.gallery.digitizer' in PREF_SCHEMA, false, 'digitizer pref must be removed from PREF_SCHEMA');
	assert.doesNotMatch(prefsJs, /digitizer/i, 'digitizer pref must be removed from prefs.js');
	assert.doesNotMatch(xhtml, /digitizer/i, 'digitizer controls must be removed from prefs.xhtml');
	assert.equal(zhFtl.has('zbf-pref-images-digitizer'), false, 'digitizer FTL key must be removed from zh-CN');
	assert.equal(enFtl.has('zbf-pref-images-digitizer'), false, 'digitizer FTL key must be removed from en-US');
	const researchFiles = fs.readdirSync(path.join(ROOT, 'src/domains/workspace/research'));
	assert.equal(
		researchFiles.some((f) => /digitizer/i.test(f)),
		false,
		'No figure-gallery-digitizer* source files may remain',
	);

	const requiredL10nKeys = [
		'zbf-sec-images-gallery',
		'zbf-pref-images-palette-link',
		'zbf-desc-images-palette-link',
		'zbf-pref-images-asset-backup',
		'zbf-desc-images-asset-backup',
	];
	for (const l10nKey of requiredL10nKeys) {
		const zhVal = zhFtl.get(l10nKey) || '';
		const enVal = enFtl.get(l10nKey) || '';
		assert.ok(zhVal.length > 0, `Missing zh-CN FTL value for ${l10nKey}`);
		assert.ok(enVal.length > 0, `Missing en-US FTL value for ${l10nKey}`);
		assert.match(zhVal, /[\u4e00-\u9fff]/, `zh-CN FTL ${l10nKey} should contain Chinese copy`);
		assert.doesNotMatch(enVal, /[\u4e00-\u9fff]/, `en-US FTL ${l10nKey} must not contain Chinese copy`);
		assert.doesNotMatch(zhVal, /多图对比|固定图片对比|数字化/, `zh-CN FTL ${l10nKey} must not introduce banned copy`);
		assert.doesNotMatch(enVal, /multi-?image\s+compar|pinned\s+compar|digitiz/i, `en-US FTL ${l10nKey} must not introduce banned copy`);
	}

	// Ensure no multi-image, pinned comparison, or digitizer preference key exists in images.*
	const imageSchemaKeys = Object.keys(PREF_SCHEMA).filter((k) => k.startsWith('images.'));
	for (const k of imageSchemaKeys) {
		assert.doesNotMatch(k, /compare|pinCompare|multiImage|digitiz/i, `Forbidden pref key: ${k}`);
	}

	// Normalization & resetAllDefaults
	const mem = createObservableMemoryPrefAdapter();
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });
	prefs.seedDefaults();
	for (const key of SHARED_GALLERY_TOOL_KEYS) {
		assert.equal(prefs.get(key), true);
		assert.equal(prefs.set(key, false), false);
		assert.equal(prefs.set(key, 'true'), true);
		assert.equal(prefs.set(key, 'false'), false);
		assert.equal(prefs.set(key, 'invalid'), true);
		prefs.set(key, false);
	}
	prefs.resetAllDefaults();
	for (const key of SHARED_GALLERY_TOOL_KEYS) {
		assert.equal(prefs.get(key), true, `resetAllDefaults must restore ${key} to true`);
	}
	prefs.dispose();
});

test('Scientific Images master-slave dependencies enforce isolation from Workspace, Color Studio gating on paletteLink, and mutual independence', () => {
	const dom = makePrefDom();
	const mem = createObservableMemoryPrefAdapter();
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });
	prefs.seedDefaults();

	// 1. Disabling Workspace & Research leaves both switches active
	prefs.set('modules.workspace.enable', false);
	prefs.set('workspace.research.enable', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, true);
	assert.equal(dom.subGallery.getAttribute('data-disabled'), 'false');
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'false');
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);

	// 2. Disabling Color Studio disables ONLY paletteLink, leaving assetBackup enabled
	prefs.set('modules.colorStudio.enable', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.subGallery.getAttribute('data-disabled'), 'false');
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.chkAssetBackup.disabled, false);

	// Re-enabling Color Studio restores paletteLink immediately
	prefs.set('modules.colorStudio.enable', true);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'false');
	assert.equal(dom.chkPaletteLink.disabled, false);

	// 3. Disabling Figure Library disables both switches
	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.subGallery.getAttribute('data-disabled'), 'true');
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.chkAssetBackup.disabled, true);

	// Re-enabling Figure Library restores both switches
	prefs.set('workspace.research.figures', true);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);

	// 4. Disabling Images master switch shows off banner and disables both switches
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, false);
	assert.equal(dom.groupImages.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.chkAssetBackup.disabled, true);

	// Re-enabling Images master switch restores both switches
	prefs.set('modules.images.enable', true);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, true);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);

	// 5. Mutual independence between paletteLink and assetBackup
	prefs.set('images.gallery.paletteLink', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);
	assert.equal(dom.chkAlbums.disabled, false);

	prefs.set('images.gallery.assetBackup', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);
	assert.equal(dom.chkSamePaper.disabled, false);

	prefs.dispose();
});

test('bindImagesPreferenceTools hot-syncs shared gallery switches and master-slave states live, keeps extract reset isolated, and cleans up on dispose', () => {
	const dom = makePrefDom();
	const mem = createObservableMemoryPrefAdapter();
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });
	prefs.seedDefaults();

	let syncAllCalls = 0;
	bindImagesPreferenceTools({
		doc: dom.doc,
		targetWin: null,
		prefs,
		bindActionBtn: (el, fn) => el?.addEventListener('click', fn),
		getApp: () => ({}),
		getMainWin: () => null,
		syncAll: () => { syncAllCalls += 1; },
	});
	syncImagesGallerySwitchControls(dom.doc, prefs);

	assert.equal(dom.chkPaletteLink.checked, true);
	assert.equal(dom.chkAssetBackup.checked, true);

	// Hot-switch individual gallery prefs externally via adapter -> checkboxes sync live without manual syncAll
	mem.adapter.set(`${PREF_PREFIX}images.gallery.paletteLink`, false);
	assert.equal(dom.chkPaletteLink.checked, false);
	assert.equal(dom.chkPaletteLink.hasAttribute('checked'), false);
	assert.equal(dom.chkAssetBackup.checked, true);

	mem.adapter.set(`${PREF_PREFIX}images.gallery.assetBackup`, false);
	assert.equal(dom.chkAssetBackup.checked, false);

	// Hot-switch Color Studio off/on externally -> paletteLink disables & re-enables live while preserving checked state
	mem.adapter.set(`${PREF_PREFIX}images.gallery.paletteLink`, true);
	assert.equal(dom.chkPaletteLink.checked, true);
	mem.adapter.set(`${PREF_PREFIX}modules.colorStudio.enable`, false);
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkPaletteLink.checked, true);
	assert.equal(dom.chkAssetBackup.disabled, false);

	mem.adapter.set(`${PREF_PREFIX}modules.colorStudio.enable`, true);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.subPaletteLink.getAttribute('data-disabled'), 'false');
	assert.equal(dom.chkPaletteLink.checked, true);

	// Hot-switch Images master off/on externally
	mem.adapter.set(`${PREF_PREFIX}modules.images.enable`, false);
	assert.equal(dom.offImages.hidden, false);
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.chkAssetBackup.disabled, true);

	mem.adapter.set(`${PREF_PREFIX}modules.images.enable`, true);
	assert.equal(dom.offImages.hidden, true);
	assert.equal(dom.chkPaletteLink.disabled, false);
	assert.equal(dom.chkAssetBackup.disabled, false);

	// Extract-only reset keeps gallery toggles untouched and triggers syncAll exactly once
	dom.btnResetExtract.click();
	assert.equal(syncAllCalls, 1);
	assert.equal(prefs.get('images.gallery.paletteLink'), true);
	assert.equal(prefs.get('images.gallery.assetBackup'), false);

	// Dispose unregisters observers cleanly
	prefs.dispose();
	assert.equal(mem.observers.size, 0);
	mem.adapter.set(`${PREF_PREFIX}images.gallery.assetBackup`, true);
	assert.equal(dom.chkAssetBackup.checked, false, 'disposed observer must not mutate detached DOM');
});

test('docs/research-image-roadmap.md documents dual-track integration (palette linkage & backup) and bans comparison and digitizer features', () => {
	const roadmap = fs.readFileSync(path.join(ROOT, 'docs/research-image-roadmap.md'), 'utf8');

	for (const required of [
		'v3.12.0',
		'双线并行集成',
		'images.gallery.paletteLink',
		'images.gallery.assetBackup',
		'配色联动',
		'备份',
		'验收标准',
		'绝不开发或规划「多图对比」及「固定图片对比」',
		'彻底取消并严禁开发或规划「曲线数字化」',
	]) {
		assert.ok(roadmap.includes(required), `Roadmap missing required content: ${required}`);
	}

	assert.doesNotMatch(roadmap, /images\.gallery\.digitizer|Plot Digitizer/i);
	const uncheckedCount = (roadmap.match(/^\s*- \[ \] /gm) || []).length;
	assert.ok(uncheckedCount >= 5, `Expected open real-device acceptance items (- [ ]), found ${uncheckedCount}`);
});
