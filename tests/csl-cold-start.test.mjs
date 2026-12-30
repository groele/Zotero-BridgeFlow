import test from 'node:test';
import assert from 'node:assert/strict';
import { CslFormattingEngine } from '../src/services/csl-engine.ts';

function fixture(t) {
	const original = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = original; });
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const attempts = [];
	const reads = [];
	globalThis.Zotero = {
		Styles: {
			init() {
				const attempt = Promise.withResolvers();
				attempts.push(attempt);
				return attempt.promise;
			},
			get(id) { reads.push(id); return { id }; },
		},
		QuickCopy: {
			unserializeSetting: () => ({ id: 'apa', mode: 'bibliography' }),
			getContentFromItems: (_items, _fmt, _cb, cite) => ({ text: cite ? 'citation' : 'bibliography', html: '' }),
		},
	};
	const engine = new CslFormattingEngine({ get: () => '' });
	const items = [{ id: 1 }];
	const format = asCitation => engine.formatItems(items, { asCitation });
	return { attempts, reads, format, peek: () => engine.peekCached(items) };
}

test('a cold database keeps citation and bibliography previews behind one style initialization', async t => {
	const { attempts, reads, format, peek } = fixture(t);
	const first = format(true);
	await Promise.resolve();
	t.mock.timers.tick(12_000);
	assert.equal(peek(), null);
	const second = format(false);
	await Promise.resolve();
	assert.equal(attempts.length, 1);
	assert.deepEqual(reads, []);
	attempts[0].resolve();
	assert.equal((await first).text, 'citation');
	assert.equal((await second).text, 'bibliography');
	assert.equal(peek().text, 'bibliography');
});

test('a stuck style loader fails all waiters without calling Styles.get and a fresh attempt recovers', async t => {
	const { attempts, reads, format } = fixture(t);
	const failed = Promise.all([true, false].map(cite =>
		assert.rejects(format(cite), { previewCode: 'styles-unavailable' })));
	await Promise.resolve();
	t.mock.timers.tick(60_000);
	await failed;
	assert.deepEqual(reads, []);
	const retry = format(true);
	await Promise.resolve();
	assert.equal(attempts.length, 2);
	attempts[0].reject(new Error('late failure'));
	attempts[1].resolve();
	assert.equal((await retry).text, 'citation');
	assert.equal((await format(true)).text, 'citation');
	assert.equal(attempts.length, 2);
});
