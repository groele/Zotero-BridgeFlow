import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { installDocPrefsFocus } from '../src/domains/word-cite/ipc/doc-prefs-focus.ts';

test('Word focus helper ignores unrelated dialogs and stops watching a pending dialog on disposal', async t => {
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	const gate = Promise.withResolvers();
	let watching = 0, stops = 0;
	const integration = { displayDialog: async (url, flags) => url === 'other' ? flags : gate.promise };
	globalThis.Zotero = { Integration: integration };
	const dispose = installDocPrefsFocus(new PluginKernel(), {
		watchAndRaiseProcessDialog() { watching++; return () => { watching--; stops++; }; },
	}, { verifyDrop: false, isCurrent: () => true });
	try {
		assert.equal(await integration.displayDialog('other', 'modal'), 'modal');
		assert.equal(stops, 0);
		const pending = integration.displayDialog('chrome://zotero/content/integration/integrationDocPrefs.xhtml', '');
		assert.equal(watching, 1);
		dispose();
		assert.equal(watching, 0);
		gate.resolve('ok');
		assert.equal(await pending, 'ok');
		assert.equal(stops, 1);
	} finally {
		gate.resolve();
		dispose();
	}
});
