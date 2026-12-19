import test from 'node:test';
import assert from 'node:assert/strict';
import { backfillDailyCollectionsByDateAdded } from '../src/domains/daily-folder/daily-digest.ts';
import { isDailyLibraryWritable } from '../src/domains/daily-folder/collection-tree.ts';
import { createGalleryScrollIdle, createGalleryWorkQueue, makeAbortController } from '../src/services/pdf-cover-queue.ts';
import { CslPreviewSectionController } from '../src/domains/inspector/csl-preview/csl-preview-section.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';

test('v3.1.7 daily-folder: backfill skips read-only/feed libraries and rejects non-positive libraryID', async () => {
	let itemsQueried = false;
	let alerted = false;
	const win = {
		Zotero: {
			Libraries: {
				userLibraryID: 1,
				get: (id) => (id === 2 ? { libraryID: 2, editable: false, libraryType: 'group' } : { libraryID: 3, editable: true, libraryType: 'feed' }),
			},
			getActiveZoteroPane: () => ({ getSelectedLibraryID: () => 2 }),
			Items: { getAll: async () => { itemsQueried = true; return []; } },
		},
		alert: () => { alerted = true; },
	};
	assert.equal(isDailyLibraryWritable(win, 0), false);
	assert.equal(isDailyLibraryWritable(win, -1), false);
	const res = await backfillDailyCollectionsByDateAdded(win, 7, { rootName: 'Daily Folder', dateFormat: 'YYYY-MM-DD', hierarchyMode: 'year-month-day' });
	assert.deepEqual(res, { failed: [], scanned: 0, filed: 0, collectionsCreated: 0 });
	assert.equal(itemsQueried, false);
	assert.equal(alerted, false);
});

test('v3.1.7 pdf-cover-queue: scrollIdle.destroy() stops queued jobs instead of falling through', async () => {
	const scrollIdle = createGalleryScrollIdle();
	const enqueue = createGalleryWorkQueue((sig) => scrollIdle.wait(sig), 1);
	scrollIdle.setPaused(true);
	let ran = 0;
	const ac = makeAbortController();
	const jobPromise = enqueue(async () => { ran++; return 'done'; }, ac.signal);
	await new Promise((r) => setTimeout(r, 10));
	scrollIdle.destroy();
	const result = await jobPromise;
	assert.equal(result, undefined);
	assert.equal(ran, 0);
});

test('v3.1.7 csl-preview: unregister() prevents in-flight formatItems from mutating DOM after teardown', async () => {
	const resolvers = [];
	const services = {
		panePositions: { setTarget() {} },
		csl: {
			peekCached: () => null,
			formatItems: () => new Promise((r) => { resolvers.push(r); }),
		},
	};
	const kernel = new PluginKernel();
	const section = new CslPreviewSectionController(kernel, services);
	const makeMockEl = (tag) => ({ tagName: tag, className: '', style: {}, dataset: {}, setAttribute() {}, removeAttribute() {}, replaceChildren() {}, append() {}, appendChild() {}, addEventListener() {} });
	const body = {
		isConnected: true,
		innerHTML: '',
		textContent: '',
		children: [],
		ownerDocument: {
			createElementNS: (_ns, tag) => makeMockEl(tag),
		},
		append(...nodes) { this.children.push(...nodes); },
		replaceChildren(...nodes) { this.children = [...nodes]; },
		closest: () => null,
		addEventListener() {},
	};
	const item = { id: 1, key: 'ABCD1234', libraryID: 1, isRegularItem: () => true, getField: () => 'Paper' };
	section.states.set(body, {
		body,
		doc: body.ownerDocument,
		items: [item],
		itemsSig: '1',
		renderedSig: '',
		inFlight: null,
		inFlightSig: '',
		payload: null,
		failed: false,
		generation: 1,
		lastChangeAt: 0,
		debounceTimer: null,
		feedbackTimer: null,
		copyFeedback: new Map(),
		feedbackTimers: new Set(),
		setEnabled: undefined,
	});
	const renderPromise = section.renderState(body, true);
	await new Promise((r) => setTimeout(r, 5));
	section.unregister();
	for (const r of resolvers) r({ html: '<div>Late</div>', text: 'Late' });
	await renderPromise;
	assert.equal(body.children.length, 0);
	assert.equal(body.textContent, '正在生成预览…');
});
