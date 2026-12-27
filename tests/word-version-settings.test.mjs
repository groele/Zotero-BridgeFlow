import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PREF_PREFIX, PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const key = 'wordCite.versionComparison.enable';
const requiredKey = 'wordCite.versionComparison.requiredPapers';
const panelKey = 'inspector.wordCite.enable';
const moduleKey = 'modules.wordCite.enable';
const id = 'zbf-chk-wc-version-comparison';

test('revision comparison is an opt-in Word sidebar control with accessible localized guidance', () => {
	assert.equal(PREF_SCHEMA[key].defaultValue, false);
	assert.ok(read('prefs.js').includes('pref("' + PREF_PREFIX + key + '", false);'));
	const ui = read('prefs.xhtml');
	assert.equal(PREF_SCHEMA[requiredKey].defaultValue, false);
	assert.ok(read('prefs.js').includes('pref("' + PREF_PREFIX + requiredKey + '", false);'));
	assert.ok(ui.includes('preference="' + PREF_PREFIX + requiredKey + '"'));
	assert.match(ui, /id="zbf-sub-wc-required-papers" class="zbf-sub-stack"/);
	const field = ui.match(/<checkbox id="zbf-chk-wc-version-comparison"[^>]*>/g);
	assert.equal(field?.length, 1);
	assert.ok(field[0].includes('preference="' + PREF_PREFIX + key + '"'));
	assert.ok(field[0].includes('aria-describedby="zbf-wc-version-comparison-help"'));
	assert.ok(field[0].includes('data-l10n-id="zbf-pref-wc-version-comparison"'));
	const panel = ui.split('id="zbf-sub-word-panel"')[1].split('</html:details>')[0];
	const before = panel.slice(0, panel.indexOf(field[0]));
	assert.ok(panel.includes(field[0]));
	assert.equal(before.match(/<html:div /g).length, before.match(/<\/html:div>/g).length);
	assert.match(panel, /id="zbf-wc-version-comparison-help"[^>]*data-l10n-id="zbf-desc-wc-version-comparison"/);
	for (const locale of ['zh-CN', 'en-US']) {
		const ftl = read('locale/' + locale + '/zotero-bridgeflow.ftl');
		assert.match(ftl, /^zbf-pref-wc-version-comparison =\s+\.label = .+/m);
		assert.match(ftl, /^zbf-desc-wc-version-comparison = .+/m);
	}
});

function element(name, pref) {
	const attrs = new Map(pref ? [['preference', PREF_PREFIX + pref]] : []);
	return Object.assign(new EventTarget(), {
		id: name, isConnected: true, checked: false, disabled: false,
		querySelectorAll: () => [], getAttribute: k => attrs.get(k) ?? null,
		setAttribute: (k, value) => attrs.set(k, value), removeAttribute: k => attrs.delete(k),
		hasAttribute: k => attrs.has(k),
	});
}

test('Word sidebar comparison tracks commands, external settings and reset without clearing a nested choice', async () => {
	const store = new Map([[PREF_PREFIX + panelKey, false]]);
	const listeners = new Map();
	const adapter = {
		get: k => store.get(k),
		set(k, value) {
			store.set(k, value);
			for (const row of listeners.values()) if (row.key === k) row.notify();
		},
		registerObserver(k, notify) {
			const token = Symbol(k);
			listeners.set(token, { key: k, notify });
			return token;
		},
		unregisterObserver: token => listeners.delete(token),
	};
	const prefs = new UnifiedPrefService({ adapter });
	const kernel = { prefPrefix: PREF_PREFIX, prefSchema: PREF_SCHEMA, createScopedPrefs: () => prefs };
	const Zotero = { isWin: true, Prefs: adapter, zoterobridgeflow: { kernel } };
	const pane = element('zotero-prefpane-zotero-bridgeflow');
	const hostModule = element('zbf-chk-mod-wordcite', moduleKey);
	const panel = element('panel', panelKey);
	const comparison = element(id, key);
	const required = element('zbf-chk-wc-required-papers', requiredKey);
	const child = element('zbf-sub-wc-required-papers');
	child.querySelectorAll = selector => selector.includes('checkbox') ? [required] : [];
	const reset = element('zbf-reset-defaults');
	const group = element('zbf-sub-word-panel');
	const nodes = [pane, hostModule, panel, comparison, reset, group, child, required];
	pane.querySelectorAll = selector => selector === 'checkbox[preference]' ? [hostModule, panel, comparison, required] : [];
	group.querySelectorAll = selector => selector.includes('checkbox') ? [comparison, required] : [];
	const doc = Object.assign(new EventTarget(), {
		getElementById: name => nodes.find(node => node.id === name) ?? null,
		querySelectorAll: () => [], querySelector: () => null, documentElement: pane,
	});
	const win = Object.assign(new EventTarget(), { document: doc, Zotero });
	doc.defaultView = win;
	runInNewContext(read('zoterobridgeflow_prefs.js'), { document: doc, window: win, Zotero });
	const command = (node, checked) => {
		node.checked = checked;
		node.dispatchEvent(new Event('command'));
	};
	assert.equal(comparison.checked, false);
	assert.equal(comparison.disabled, true);
	command(panel, true);
	assert.equal(comparison.disabled, false);
	assert.equal(required.checked, false);
	assert.equal(required.disabled, true);
	command(comparison, true);
	assert.equal(required.disabled, false);
	command(required, true);
	assert.equal(store.get(PREF_PREFIX + requiredKey), true);
	for (const parent of [key, 'modules.workspace.enable', 'workspace.research.enable', 'workspace.research.manuscripts']) {
		adapter.set(PREF_PREFIX + parent, false);
		await Promise.resolve();
		assert.equal(required.checked, true);
		assert.equal(required.disabled, true);
		assert.equal(child.getAttribute('data-disabled'), 'true');
		adapter.set(PREF_PREFIX + parent, true);
		await Promise.resolve();
		assert.equal(required.disabled, false);
	}
	assert.equal(store.get(PREF_PREFIX + key), true);
	command(hostModule, false);
	assert.equal(comparison.disabled, true);
	assert.equal(comparison.checked, true);
	adapter.set(PREF_PREFIX + moduleKey, true);
	adapter.set(PREF_PREFIX + 'inspector.wordCite.showOverview', false);
	await Promise.resolve();
	assert.equal(comparison.disabled, false);
	assert.equal(comparison.checked, true);
	adapter.set(PREF_PREFIX + panelKey, false);
	await Promise.resolve();
	assert.equal(comparison.disabled, true);
	assert.equal(group.getAttribute('data-disabled'), 'true');
	assert.equal(store.get(PREF_PREFIX + key), true);
	assert.equal(required.disabled, true);
	reset.dispatchEvent(new Event('command'));
	assert.equal(required.disabled, true);
	assert.equal(required.checked, false);
	assert.equal(store.get(PREF_PREFIX + requiredKey), false);
	assert.equal(store.get(PREF_PREFIX + key), false);
	assert.equal(comparison.checked, false);
	assert.equal(comparison.disabled, false);
	adapter.set(PREF_PREFIX + key, true);
	await Promise.resolve();
	assert.equal(comparison.checked, true);
	Zotero.isWin = false;
	adapter.set(PREF_PREFIX + key, false);
	await Promise.resolve();
	assert.equal(comparison.checked, false);
	assert.equal(comparison.disabled, true);
	win.dispatchEvent(new Event('unload'));
	assert.equal(listeners.size, 0);
});
