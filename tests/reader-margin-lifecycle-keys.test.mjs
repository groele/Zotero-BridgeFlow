import assert from 'node:assert/strict';
import test from 'node:test';
import { subscribeReaderPdfLifecycle } from '../src/services/host/reader-margin-lifecycle.ts';

function fakeSurface() {
	const listeners = new Map();
	const removed = [];
	const doc = {
		addEventListener(type, fn) { listeners.set(type, fn); },
		removeEventListener(type) { removed.push(type); },
	};
	const surface = {
		reader: {},
		tabID: 'tab-1',
		attachmentID: 1,
		attachmentKey: 'ITEMKEY',
		libraryID: 1,
		parentItemID: 2,
		filename: 'paper.pdf',
		isWidenedMarginPdf: false,
		primaryWin: {
			addEventListener() {},
			removeEventListener() {},
			PDFViewerApplication: {
				eventBus: {
					on() {},
					off() {},
				},
			},
		},
		primaryDoc: doc,
		viewerContainer: null,
		scale: 1,
	};
	return { surface, listeners, removed };
}

test('reader relayout follows delete, backspace, and modifier undo only', () => {
	const { surface, listeners, removed } = fakeSurface();
	let layouts = 0;
	const dispose = subscribeReaderPdfLifecycle(surface, () => { layouts += 1; });

	assert.equal(listeners.has('pointerup'), false);
	assert.equal(typeof listeners.get('keyup'), 'function');

	const keyup = listeners.get('keyup');
	keyup({ type: 'keyup', key: 'z', ctrlKey: false, metaKey: false });
	keyup({ type: 'keyup', key: 'Z', ctrlKey: false, metaKey: false });
	keyup({ type: 'keyup', key: 'x', ctrlKey: true, metaKey: false });
	assert.equal(layouts, 0);

	keyup({ type: 'keyup', key: 'z', ctrlKey: true, metaKey: false });
	keyup({ type: 'keyup', key: 'Z', ctrlKey: false, metaKey: true });
	keyup({ type: 'keyup', key: 'Delete' });
	keyup({ type: 'keyup', key: 'Backspace' });
	assert.equal(layouts, 4);

	dispose();
	assert.deepEqual(removed, ['keyup']);
});
