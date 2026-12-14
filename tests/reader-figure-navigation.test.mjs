import test from 'node:test';
import assert from 'node:assert/strict';
import { createFigureNavigation, figureDestination } from '../src/services/host/reader-figure-navigation.ts';

const viewport = {
	width: 600, height: 800,
	convertToViewportPoint: (x, y) => [x, 800 - y],
	convertToPdfPoint: (x, y) => [x, 800 - y],
};
const figure = { kind: 'figure', pageNumber: 4, x: 40, y: 300 };
const container = { clientWidth: 300, clientHeight: 300 };
const destination = (target, crop, view = viewport) => figureDestination(view, container, target, crop);

test('A figure is centered on its graphic, including a right-column or side-caption crop', () => {
	assert.deepEqual(destination(figure, [350, 320, 550, 520]), [null, { name: 'XYZ' }, 300, 570, null]);
	assert.deepEqual(destination(figure, [40, 330, 560, 770]).slice(2), [24, 786, null]);
	assert.deepEqual(destination(figure, [40, 620, 260, 798]).slice(2), [0, 800, null]);
});

test('A rotated page uses display coordinates and a table includes the title above it', () => {
	const rotated = {
		width: 800, height: 600,
		convertToViewportPoint: (x, y) => [y, x],
		convertToPdfPoint: (x, y) => [y, x],
	};
	assert.deepEqual(destination(figure, [210, 420, 410, 620], rotated).slice(2), [160, 370, null]);
	assert.deepEqual(destination({ ...figure, kind: 'table', y: 600 }, [20, 210, 500, 580]).slice(2), [4, 628, null]);
	assert.deepEqual(destination(figure, null).slice(2), [16, 525, null]);
	assert.equal(destination({ ...figure, y: undefined }, null), undefined);
});

test('Late page analysis cannot override the latest click or a return to reading', async () => {
	const calls = [];
	const scroller = { ...container, isConnected: true, scrollLeft: 7, scrollTop: 123,
		scrollTo: (x, y) => calls.push([x, y]) };
	const waits = new Map();
	const win = {
		document: { getElementById: () => scroller },
		PDFViewerApplication: {
			page: 1,
			pdfDocument: { getPage: n => new Promise(resolve => waits.set(n, resolve)) },
			pdfViewer: { getPageView: () => ({ viewport }), scrollPageIntoView: opts => calls.push(opts.pageNumber) },
		},
	};
	const nav = createFigureNavigation({ type: 'pdf', _internalReader: { _primaryView: { _iframeWindow: win } } });
	const tick = () => new Promise(resolve => setImmediate(resolve));
	assert.equal(nav.jump(figure), true);
	nav.jump({ ...figure, pageNumber: 5 });
	waits.get(5)(null);
	await tick();
	waits.get(4)(null);
	await tick();
	assert.deepEqual(calls, [5]);
	nav.jump({ ...figure, pageNumber: 6 });
	nav.back();
	waits.get(6)(null);
	await tick();
	assert.deepEqual(calls, [5, [7, 123]]);
});
