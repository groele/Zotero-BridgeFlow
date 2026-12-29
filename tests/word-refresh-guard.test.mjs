import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { refreshActiveWordDocument } from '../src/domains/word-cite/ipc/word-inserter.ts';

function create(t) {
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; });
	const kernel = new PluginKernel();
	const events = [];
	const control = { saved: 'A', assigned: 'A', active: true };
	class UserCancelled extends Error {}
	class Interface { async refresh() { events.push('refresh'); } }
	const doc = {
		async getDocumentData() { events.push('read'); return control.saved; },
		async setDocumentData() { events.push('write'); },
	};
	const original = async () => {
		events.push('session');
		return [{ sessionID: control.assigned, progressBar: { hide() { events.push('hide'); } } }];
	};
	const integration = {
		Interface, getApplication: () => ({ getActiveDocument: async () => doc }),
		DocumentData: class { constructor(id) { this.sessionID = id; } },
		getSession: original,
		async execCommand(agent, command, id) {
			const app = this.getApplication(agent, command, id);
			const current = await app.getActiveDocument();
			let session;
			try {
				[session] = await this.getSession(app, current, agent, command);
				await Object.assign(new Interface(), { _app: app, _session: session, _doc: current }).refresh();
				await current.setDocumentData();
			} catch (error) {
				if (!(error instanceof UserCancelled)) throw error;
				if (session) await current.setDocumentData();
			}
		},
	};
	globalThis.Zotero = { isWin: true, Exception: { UserCancelled }, Integration: integration };
	return {
		control, events, integration, kernel, original,
		refresh: () => refreshActiveWordDocument(kernel, 'A', () => control.active),
	};
}

test('wrong manuscript is rejected before session setup or the final metadata write', async t => {
	const f = create(t);
	f.control.saved = 'B';
	assert.equal(await f.refresh(), false);
	assert.deepEqual(f.events, ['read']);
	assert.equal(f.integration.getSession, f.original);
	assert.equal(f.kernel.runtime.pendingPatchCount, 0);
});

test('a replaced session is rejected before Zotero can persist its metadata', async t => {
	const f = create(t);
	f.control.assigned = 'B';
	assert.equal(await f.refresh(), false);
	assert.deepEqual(f.events, ['read', 'session', 'hide']);
	f.control.assigned = 'A';
	f.events.length = 0;
	assert.equal(await f.refresh(), true);
	assert.deepEqual(f.events, ['read', 'session', 'refresh', 'write']);
	assert.equal(f.kernel.runtime.pendingPatchCount, 0);
});

test('an inactive refresh cannot reach session setup or metadata persistence', async t => {
	const f = create(t);
	f.control.active = false;
	assert.equal(await f.refresh(), false);
	assert.deepEqual(f.events, []);
});
