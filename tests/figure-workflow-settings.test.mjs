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
	IMAGES_GALLERY_WORKFLOW_SWITCH_CONTROLS,
	syncImagesGallerySwitchControls,
} from '../src/prefs/images-tools.ts';

const ROOT = process.cwd();

const WORKFLOW_GALLERY_KEYS = [
	'images.gallery.healthCheck',
	'images.gallery.handout',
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
	const subPaletteLink = makeNode('div', 'zbf-sub-images-palette-link');
	const chkPaletteLink = makeNode('checkbox', 'zbf-chk-images-palette-link');
	subPaletteLink.append(chkPaletteLink);
	const subAssetBackup = makeNode('div', 'zbf-sub-images-asset-backup');
	const chkAssetBackup = makeNode('checkbox', 'zbf-chk-images-asset-backup');
	subAssetBackup.append(chkAssetBackup);
	const subHealthCheck = makeNode('div', 'zbf-sub-images-health-check');
	const chkHealthCheck = makeNode('checkbox', 'zbf-chk-images-health-check');
	subHealthCheck.append(chkHealthCheck);
	const subHandout = makeNode('div', 'zbf-sub-images-handout');
	const chkHandout = makeNode('checkbox', 'zbf-chk-images-handout');
	subHandout.append(chkHandout);
	const btnResetExtract = makeNode('button', 'zbf-btn-images-reset-extract');
	const statusEl = makeNode('span', 'zbf-prefs-status');

	subGallery.append(subPaletteLink, subAssetBackup, subHealthCheck, subHandout);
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
		subPaletteLink,
		chkPaletteLink,
		subAssetBackup,
		chkAssetBackup,
		subHealthCheck,
		chkHealthCheck,
		subHandout,
		chkHandout,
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

test('v3.13 figure workflow switches (healthCheck & handout) exist in PREF_SCHEMA, prefs.js, prefs.xhtml, and bilingual FTL with default true', () => {
	const prefsJs = fs.readFileSync(path.join(ROOT, 'prefs.js'), 'utf8');
	const xhtml = fs.readFileSync(path.join(ROOT, 'prefs.xhtml'), 'utf8');
	const zhFtl = parseFtlEntries(path.join(ROOT, 'locale/zh-CN/zotero-bridgeflow.ftl'));
	const enFtl = parseFtlEntries(path.join(ROOT, 'locale/en-US/zotero-bridgeflow.ftl'));
	const imagesPanel = xhtml.match(/<html:section id="zbf-panel-images"[\s\S]*?<\/html:section>/)?.[0] || '';
	assert.ok(imagesPanel, 'Expected #zbf-panel-images section');

	for (const key of WORKFLOW_GALLERY_KEYS) {
		assert.equal(PREF_SCHEMA[key]?.defaultValue, true, `${key} must default to true in PREF_SCHEMA`);
		assert.ok(
			prefsJs.includes(`pref("${PREF_PREFIX}${key}", true);`),
			`${key} must default to true in prefs.js`,
		);
		const re = new RegExp(`preference="extensions\\.zotero\\.bridgeflow\\.${key.replace(/\./g, '\\.')}"`, 'g');
		assert.equal((xhtml.match(re) || []).length, 1, `${key} must appear exactly once in prefs.xhtml`);
		assert.match(imagesPanel, re, `${key} must live inside #zbf-panel-images`);
	}

	assert.match(imagesPanel, /id="zbf-sub-images-health-check"[\s\S]*?id="zbf-chk-images-health-check"[^>]*data-l10n-id="zbf-pref-images-health-check"/);
	assert.match(imagesPanel, /id="zbf-sub-images-handout"[\s\S]*?id="zbf-chk-images-handout"[^>]*data-l10n-id="zbf-pref-images-handout"/);
	assert.equal(IMAGES_GALLERY_TOOL_SWITCH_CONTROLS.length, 2, 'Keep legacy v3.12 tool switch list unchanged');
	assert.deepEqual(IMAGES_GALLERY_WORKFLOW_SWITCH_CONTROLS, [
		['zbf-chk-images-health-check', 'images.gallery.healthCheck'],
		['zbf-chk-images-handout', 'images.gallery.handout'],
	]);

	// Zero hardcoded CJK text in prefs.xhtml
	const strippedXhtml = xhtml.replace(/<!--[\s\S]*?-->/g, '');
	assert.doesNotMatch(strippedXhtml, /[\u4e00-\u9fff]/, 'prefs.xhtml must not contain hardcoded Chinese text');

	// Full bilingual FTL symmetry and banned copy guard
	assert.equal(zhFtl.size, enFtl.size, 'zh-CN and en-US FTL key counts must stay symmetric');
	const requiredL10nKeys = [
		'zbf-pref-images-health-check',
		'zbf-desc-images-health-check',
		'zbf-pref-images-handout',
		'zbf-desc-images-handout',
	];
	for (const l10nKey of requiredL10nKeys) {
		const zhVal = zhFtl.get(l10nKey) || '';
		const enVal = enFtl.get(l10nKey) || '';
		assert.ok(zhVal.length > 0, `Missing zh-CN FTL value for ${l10nKey}`);
		assert.ok(enVal.length > 0, `Missing en-US FTL value for ${l10nKey}`);
		assert.match(zhVal, /[\u4e00-\u9fff]/, `zh-CN FTL ${l10nKey} should contain Chinese copy`);
		assert.doesNotMatch(enVal, /[\u4e00-\u9fff]/, `en-US FTL ${l10nKey} must not contain Chinese copy`);
		assert.doesNotMatch(zhVal, /多图对比|固定图片对比|曲线数字化|数字化/, `zh-CN FTL ${l10nKey} must not contain banned copy`);
		assert.doesNotMatch(enVal, /multi-?image\s+compar|pinned\s+compar|digitiz/i, `en-US FTL ${l10nKey} must not contain banned copy`);
	}

	// Ban forbidden comparison or digitizer keys under images.*
	for (const key of Object.keys(PREF_SCHEMA).filter((k) => k.startsWith('images.'))) {
		assert.doesNotMatch(key, /compare|pinCompare|multiImage|digitiz/i, `Forbidden pref key: ${key}`);
	}

	// Normalization & resetAllDefaults
	const mem = createObservableMemoryPrefAdapter();
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });
	prefs.seedDefaults();
	for (const key of WORKFLOW_GALLERY_KEYS) {
		assert.equal(prefs.get(key), true);
		assert.equal(prefs.set(key, false), false);
		assert.equal(prefs.set(key, 'true'), true);
		assert.equal(prefs.set(key, 'false'), false);
		assert.equal(prefs.set(key, 'invalid'), true);
		prefs.set(key, false);
	}
	prefs.resetAllDefaults();
	for (const key of WORKFLOW_GALLERY_KEYS) {
		assert.equal(prefs.get(key), true, `resetAllDefaults must restore ${key} to true`);
	}
	prefs.dispose();
});

test('healthCheck and handout dependencies gate strictly on Images + Figure Library and stay isolated from Workspace, Color Studio, and each other', () => {
	const dom = makePrefDom();
	const mem = createObservableMemoryPrefAdapter();
	const prefs = new UnifiedPrefService({ adapter: mem.adapter });
	prefs.seedDefaults();

	// 1. Disabling Workspace, Research, Color Studio, Figure Inspector, and v3.12 tools keeps both switches active
	prefs.set('modules.workspace.enable', false);
	prefs.set('workspace.research.enable', false);
	prefs.set('modules.colorStudio.enable', false);
	prefs.set('visualNotes.figureInspector.enable', false);
	prefs.set('images.gallery.paletteLink', false);
	prefs.set('images.gallery.assetBackup', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, true);
	assert.equal(dom.subGallery.getAttribute('data-disabled'), 'false');
	assert.equal(dom.subHealthCheck.getAttribute('data-disabled'), 'false');
	assert.equal(dom.subHandout.getAttribute('data-disabled'), 'false');
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);
	assert.equal(dom.chkPaletteLink.disabled, true, 'paletteLink still gates on Color Studio');

	// 2. Disabling Figure Library disables both switches and wrappers; re-enabling restores them
	prefs.set('workspace.research.figures', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.subHealthCheck.getAttribute('data-disabled'), 'true');
	assert.equal(dom.subHandout.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkHealthCheck.disabled, true);
	assert.equal(dom.chkHandout.disabled, true);

	prefs.set('workspace.research.figures', true);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.subHealthCheck.getAttribute('data-disabled'), 'false');
	assert.equal(dom.subHandout.getAttribute('data-disabled'), 'false');
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);

	// 3. Disabling Images master switch shows off banner and disables both switches; re-enabling restores them
	prefs.set('modules.images.enable', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, false);
	assert.equal(dom.groupImages.getAttribute('data-disabled'), 'true');
	assert.equal(dom.chkHealthCheck.disabled, true);
	assert.equal(dom.chkHandout.disabled, true);

	prefs.set('modules.images.enable', true);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.offImages.hidden, true);
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);

	// 4. Mutual independence between healthCheck and handout
	prefs.set('images.gallery.healthCheck', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);

	prefs.set('images.gallery.handout', false);
	updatePreferenceDependencies(dom.doc, prefs);
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);

	prefs.dispose();
});

test('bindImagesPreferenceTools hot-syncs healthCheck and handout live, isolates extract reset, and unregisters cleanly on dispose', () => {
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

	assert.equal(dom.chkHealthCheck.checked, true);
	assert.equal(dom.chkHandout.checked, true);

	// External pref changes hot-sync checked state without manual syncAll
	mem.adapter.set(`${PREF_PREFIX}images.gallery.healthCheck`, false);
	assert.equal(dom.chkHealthCheck.checked, false);
	assert.equal(dom.chkHealthCheck.hasAttribute('checked'), false);
	assert.equal(dom.chkHandout.checked, true);

	mem.adapter.set(`${PREF_PREFIX}images.gallery.handout`, false);
	assert.equal(dom.chkHandout.checked, false);
	assert.equal(dom.chkHandout.hasAttribute('checked'), false);

	mem.adapter.set(`${PREF_PREFIX}images.gallery.healthCheck`, true);
	assert.equal(dom.chkHealthCheck.checked, true);
	assert.equal(dom.chkHealthCheck.getAttribute('checked'), 'true');

	// External Color Studio toggle does not disable healthCheck or handout
	mem.adapter.set(`${PREF_PREFIX}modules.colorStudio.enable`, false);
	assert.equal(dom.chkPaletteLink.disabled, true);
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);

	// External Figure Library toggle hot-disables and re-enables while preserving checked state
	mem.adapter.set(`${PREF_PREFIX}workspace.research.figures`, false);
	assert.equal(dom.chkHealthCheck.disabled, true);
	assert.equal(dom.chkHandout.disabled, true);
	assert.equal(dom.chkHealthCheck.checked, true);
	assert.equal(dom.chkHandout.checked, false);

	mem.adapter.set(`${PREF_PREFIX}workspace.research.figures`, true);
	assert.equal(dom.chkHealthCheck.disabled, false);
	assert.equal(dom.chkHandout.disabled, false);
	assert.equal(dom.chkHealthCheck.checked, true);
	assert.equal(dom.chkHandout.checked, false);

	// Extract reset does not overwrite gallery workflow switches
	dom.btnResetExtract.click();
	assert.equal(syncAllCalls, 1);
	assert.equal(prefs.get('images.gallery.healthCheck'), true);
	assert.equal(prefs.get('images.gallery.handout'), false);

	// Dispose cleanly unregisters all observers and avoids detached DOM updates
	prefs.dispose();
	assert.equal(mem.observers.size, 0);
	mem.adapter.set(`${PREF_PREFIX}images.gallery.handout`, true);
	assert.equal(dom.chkHandout.checked, false);
});

test('docs/research-image-roadmap.md preserves v3.12 foundation, plans v3.13 parallel tracks and project gallery workflows, and bans forbidden features', () => {
	const roadmap = fs.readFileSync(path.join(ROOT, 'docs/research-image-roadmap.md'), 'utf8');

	for (const required of [
		'v3.8.0',
		'v3.9.0',
		'v3.10.0',
		'v3.11.0',
		'v3.12.0',
		'双线并行集成',
		'v3.13.0',
		'images.gallery.paletteLink',
		'images.gallery.assetBackup',
		'images.gallery.healthCheck',
		'images.gallery.handout',
		'只读收藏健康检查',
		'离线 HTML 组会图册',
		'正文与 SI 交叉引用导航',
		'项目图册',
		'图库大规模性能',
		'排期优先级矩阵',
		'验收标准',
		'绝不开发或规划「多图对比」及「固定图片对比」',
		'彻底取消并严禁开发或规划「曲线数字化」',
	]) {
		assert.ok(roadmap.includes(required), `Roadmap missing required content: ${required}`);
	}

	assert.doesNotMatch(roadmap, /images\.gallery\.digitizer|Plot Digitizer/i);
	const uncheckedCount = (roadmap.match(/^\s*- \[ \] /gm) || []).length;
	assert.ok(uncheckedCount >= 10, `Expected open acceptance items (- [ ]), found ${uncheckedCount}`);
});
