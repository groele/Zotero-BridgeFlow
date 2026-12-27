import test from 'node:test';
import assert from 'node:assert/strict';
import { writeVerifiedBackup } from '../src/services/safe-io.ts';
import { bindPreferenceActions } from '../src/prefs/helpers.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';

function host(t, File, pickerResult = 0) {
	const before = Object.getOwnPropertyDescriptor(globalThis, 'Zotero');
	t.after(() => {
		if (before) Object.defineProperty(globalThis, 'Zotero', before);
		else delete globalThis.Zotero;
	});
	const data = JSON.stringify({ note: '引用 📑', test: true });
	globalThis.Zotero = { File, zoterobridgeflow: {
		workspace: { store: { exportJson: () => data } }, services: { writeVerifiedBackup },
	} };
	class FilePicker {
		file = 'export.json';
		returnOK = 0;
		returnReplace = 2;
		init() {}
		appendFilter() {}
		async show() { return pickerResult; }
	}
	const btn = { addEventListener(key, fn) { this[key] = fn; } };
	const status = { setAttribute(k, v) { this[k] = v; } };
	const elements = { 'zbf-btn-export-workspace': btn, 'zbf-prefs-status': status };
	const doc = { getElementById: k => elements[k] ?? null, querySelectorAll: () => [] };
	const win = { ChromeUtils: { importESModule: () => ({FilePicker}) } };
	const prefs = new UnifiedPrefService();
	t.after(() => prefs.dispose());
	bindPreferenceActions(doc, win, prefs, () => {});
	btn.click();
	return {status, data};
}

for (const scenario of ['missing reader', 'disk full', 'truncated', 'verified', 'cancelled']) {
	test('backup export feedback follows actual file contents: ' + scenario, async t => {
		let saved, writes = 0;
		const file = {
			async putContentsAsync(path, data) {
				writes++;
				if (scenario === 'disk full') throw Error('full');
				saved = data;
			},
			async getContentsAsync() { return scenario === 'truncated' ? saved.slice(1) : saved; },
		};
		if (scenario === 'missing reader') delete file.getContentsAsync;
		const {status, data} = host(t, file, scenario === 'cancelled' ? 1 : 0);
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(writes, ['cancelled', 'missing reader'].includes(scenario) ? 0 : 1);
		if (scenario === 'verified') {
			assert.equal(saved, data);
			assert.equal(status['data-l10n-id'], 'zbf-prefs-status-ws-exported');
		} else if (scenario === 'cancelled') assert.equal(status['data-l10n-id'], undefined);
		else assert.equal(status['data-l10n-id'], 'zbf-prefs-write-failed');
	});
}
