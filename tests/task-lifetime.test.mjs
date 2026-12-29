import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskPool } from '../src/services/task-pool.ts';

test('bounded backlog leaves regular turns for the oldest low priority job', async () => {
	const pool = new TaskPool(1), gate = Promise.withResolvers(), order = [];
	const first = pool.submit(() => gate.promise);
	const jobs = Array.from({ length: 10000 }, (_, i) => pool.submit(async () => order.push(i), i ? 10 : 0));
	const settled = Promise.allSettled(jobs);
	assert.deepEqual(pool.usage, { active: 1, waiting: 1024 });
	gate.resolve();
	await first;
	const outcomes = await settled;
	assert.equal(outcomes.filter(r => r.status === 'rejected' && r.reason.message === 'Task queue full').length, 8976);
	assert.ok(order.indexOf(0) >= 0 && order.indexOf(0) < 16);
	assert.deepEqual(order.filter(Boolean), Array.from({length:1023}, (_, i) => i + 1));
	assert.deepEqual(pool.usage, { active: 0, waiting: 0 });
});

test('cover backlog is bounded and periodically services old offscreen cards', async () => {
	const gate = Promise.withResolvers(), order = [];
	const queue = createGalleryWorkQueue(() => gate.promise, 1);
	const jobs = Array.from({length: 800}, (_, i) => queue(async () => order.push(i), new AbortController().signal, () => i ? 1 : 0));
	gate.resolve();
	const result = await Promise.all(jobs);
	assert.equal(result.filter(n => n === undefined).length, 288);
	assert.ok(order.indexOf(0) >= 0 && order.indexOf(0) < 16);
});
import { openBatch } from '../src/domains/workspace/tabs/batch-open.ts';
import { requestGalleryPdfCover, invalidatePdfCover, createGalleryWorkQueue } from '../src/services/pdf-cover-service.ts';

test('abort after reservation but before dispatch must not open tabs', async () => {
	const win = Object.assign(new EventTarget(), { AbortController, alert: () => assert.fail('late alert') });
	const opened = [];
	const result = openBatch(win, [1, 2, 3], async id => { opened.push(id); return true; });
	win.dispatchEvent(new Event('unload'));
	await result;
	assert.deepEqual(opened, []);
});

test('pool skips cancelled reservations and keeps its concurrency bound', async () => {
	const pool = new TaskPool(3);
	const seen = [];
	let active = 0, peak = 0;
	const jobs = Array.from({ length: 400 }, (_, i) => {
		const controller = new AbortController();
		const job = pool.submit(async () => {
			seen.push(i);
			peak = Math.max(peak, ++active);
			await new Promise(resolve => setImmediate(resolve));
			active--;
		}, i % 3, controller.signal);
		if (i % 2 === 0) controller.abort();
		return job;
	});
	const outcomes = await Promise.allSettled(jobs);
	assert.equal(peak, 3);
	assert.equal(outcomes.filter(x => x.status === 'rejected').length, 200);
	assert.equal(seen.length, 200);
	assert.ok(seen.every(i => i % 2 === 1));
});

test('a disposed gallery priority callback cannot strand other jobs', async () => {
	const queue = createGalleryWorkQueue(async () => {}, 1);
	const signal = new AbortController().signal;
	const first = queue(async () => 'first', signal, () => { throw Error('detached viewport'); });
	const second = queue(async () => 'second', signal, () => 5);
	assert.deepEqual(await Promise.all([first, second]), ['first', 'second']);
});

test('leaving one gallery releases its caller immediately while a shared disk lookup is blocked', async () => {
	const old = globalThis.Zotero;
	const gate = Promise.withResolvers();
	const started = Promise.withResolvers();
	let reads = 0;
	globalThis.Zotero = { Items: { get: () => ({ getFilePathAsync: () => {
		reads++; started.resolve(); return gate.promise;
	} }) } };
	const a = new AbortController(), b = new AbortController();
	const opts = { attID: 903, doc: {} };
	try {
		const first = requestGalleryPdfCover({ ...opts, signal: a.signal });
		const second = requestGalleryPdfCover({ ...opts, signal: b.signal });
		await started.promise;
		a.abort();
		assert.equal(await Promise.race([first, new Promise(resolve => setImmediate(() => resolve('stuck')))]), null);
		assert.equal(reads, 1);
		assert.equal(await Promise.race([second, new Promise(resolve => setImmediate(() => resolve('pending')))]), 'pending');
		invalidatePdfCover(opts.attID);
		assert.equal(await Promise.race([second, new Promise(resolve => setImmediate(() => resolve('stuck')))]), null);
	} finally {
		b.abort();
		gate.resolve(null);
		invalidatePdfCover(opts.attID);
		globalThis.Zotero = old;
	}
});
