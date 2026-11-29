import test from 'node:test';
import assert from 'node:assert/strict';

import { buildMinimapModel } from '../src/services/annotations/minimap-model.ts';
import {
	FigurePinManager,
	localPathToFileUrl,
	pinAnnotationAsFloatingCard,
} from '../src/domains/visual-notes/reader/figure-pin-window.ts';

function makeAnnotation(id, pageIndex, y1, overrides = {}) {
	return {
		id,
		key: `ANN${String(id).padStart(4, '0')}`,
		pageIndex,
		pageLabel: String(pageIndex + 1),
		type: 'highlight',
		color: '#2ea8e5',
		colorLabel: 'Method',
		text: `Quoted text ${id}`,
		comment: `Comment ${id}`,
		tags: [],
		rect: { x1: 0.1, y1, x2: 0.6, y2: Math.min(1, y1 + 0.04) },
		...overrides,
	};
}

function createMockElement(tagName) {
	const attrs = new Map();
	const listeners = new Map();
	const children = [];
	const el = {
		tagName,
		id: '',
		className: '',
		textContent: '',
		src: '',
		alt: '',
		title: '',
		type: '',
		hidden: false,
		parentNode: null,
		children,
		style: {
			setProperty(k, v) { this[k] = v; },
		},
		setAttribute(k, v) { attrs.set(k, String(v)); },
		getAttribute(k) { return attrs.get(k) ?? null; },
		removeAttribute(k) { attrs.delete(k); },
		appendChild(child) {
			child.parentNode = el;
			children.push(child);
			return child;
		},
		removeChild(child) {
			const idx = children.indexOf(child);
			if (idx >= 0) children.splice(idx, 1);
			child.parentNode = null;
			return child;
		},
		remove() {
			if (el.parentNode) el.parentNode.removeChild(el);
		},
		addEventListener(type, fn) {
			const list = listeners.get(type) || [];
			list.push(fn);
			listeners.set(type, list);
		},
		removeEventListener(type, fn) {
			const list = listeners.get(type) || [];
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		contains(node) {
			return node === el || children.some((c) => c.contains?.(node));
		},
	};
	return el;
}

function createMockDocument() {
	const head = createMockElement('head');
	const body = createMockElement('body');
	const findById = (root, id) => {
		if (root.id === id) return root;
		for (const c of root.children) {
			const found = findById(c, id);
			if (found) return found;
		}
		return null;
	};
	return {
		head,
		body,
		documentElement: body,
		defaultView: {
			innerWidth: 1280,
			innerHeight: 800,
			addEventListener() {},
			removeEventListener() {},
		},
		createElementNS(_ns, tag) {
			return createMockElement(tag);
		},
		getElementById(id) {
			return findById(head, id) || findById(body, id);
		},
	};
}

test('buildMinimapModel maps multi-page annotations accurately to [0, 1] and sorts by ratioY', () => {
	const annotations = [
		makeAnnotation(2, 5, 0.5, { color: '#ff6666', colorLabel: 'Gap', comment: 'Later page note' }),
		makeAnnotation(1, 0, 0.25, { color: '#ffd400', colorLabel: 'Context', comment: '' }),
		makeAnnotation(3, 9, 0.8, { color: '#5fb236', colorLabel: 'Result', comment: 'Final finding' }),
	];
	const model = buildMinimapModel({ totalPages: 10, annotations });

	assert.equal(model.totalPages, 10);
	assert.equal(model.hasData, true);
	assert.equal(model.ticks.length, 3);
	assert.equal(model.ticks[0].annotationKey, 'ANN0001');
	assert.equal(model.ticks[0].ratioY, 0.025);
	assert.equal(model.ticks[0].preview, 'Quoted text 1'); // falls back to text when comment is empty
	assert.equal(model.ticks[1].annotationKey, 'ANN0002');
	assert.equal(model.ticks[1].ratioY, 0.55);
	assert.equal(model.ticks[1].preview, 'Later page note');
	assert.equal(model.ticks[2].annotationKey, 'ANN0003');
	assert.equal(model.ticks[2].ratioY, 0.98);
});

test('buildMinimapModel normalizes pageSeconds heat slices to [0, 1] and filters invalid entries', () => {
	const model = buildMinimapModel({
		totalPages: 8,
		annotations: [],
		pageSeconds: {
			'1': 30,
			'4': 120,
			'7': 60,
			'0': 50,      // invalid 1-based page
			'12': 200,    // out of range
			'3': -10,     // non-positive
		},
	});

	assert.equal(model.hasData, true);
	assert.equal(model.ticks.length, 0);
	assert.equal(model.heatSlices.length, 3);
	assert.deepEqual(model.heatSlices, [
		{ pageIndex: 0, intensity: 0.25 },
		{ pageIndex: 3, intensity: 1 },
		{ pageIndex: 6, intensity: 0.5 },
	]);
});

test('buildMinimapModel handles empty data and non-positive totalPages cleanly', () => {
	const empty = buildMinimapModel({ totalPages: 12, annotations: [], pageSeconds: {} });
	assert.equal(empty.hasData, false);
	assert.equal(empty.ticks.length, 0);
	assert.equal(empty.heatSlices.length, 0);

	const zeroPages = buildMinimapModel({
		totalPages: 0,
		annotations: [makeAnnotation(1, 0, 0.4)],
		pageSeconds: { '1': 45 },
	});
	assert.equal(zeroPages.totalPages, 0);
	assert.equal(zeroPages.hasData, false);
	assert.equal(zeroPages.ticks.length, 0);
	assert.equal(zeroPages.heatSlices.length, 0);
});

test('FigurePinManager manages multiple floating pins, opacity, collapse, and cleanup', () => {
	const doc = createMockDocument();
	const manager = new FigurePinManager();

	const first = manager.pin(doc, {
		id: 'pin-fig-1',
		title: 'Figure 1 · Architecture',
		color: '#2ea8e5',
		quoteText: 'Overview of the pipeline',
	});
	const second = manager.pin(doc, {
		id: 'pin-eq-2',
		title: 'Equation 3',
		commentText: 'Loss formulation',
	});

	assert.ok(first && second);
	assert.equal(manager.getCount(), 2);
	assert.deepEqual(manager.getPinnedIds(), ['pin-fig-1', 'pin-eq-2']);
	assert.ok(second.left > first.left && second.top > first.top, 'Subsequent pins should be staggered');

	assert.equal(manager.toggleOpacity('pin-fig-1'), 0.75);
	assert.equal(manager.getState('pin-fig-1')?.opacity, 0.75);
	assert.equal(manager.toggleOpacity('pin-fig-1'), 1);

	assert.equal(manager.toggleCollapse('pin-fig-1'), true);
	assert.equal(manager.getState('pin-fig-1')?.collapsed, true);
	assert.equal(manager.toggleCollapse('pin-fig-1'), false);

	assert.equal(manager.close('pin-fig-1'), true);
	assert.equal(manager.getCount(), 1);
	assert.equal(manager.has('pin-fig-1'), false);

	manager.closeAll();
	assert.equal(manager.getCount(), 0);
	assert.equal(doc.body.children.length, 0);
});

test('pinAnnotationAsFloatingCard converts cached image paths to file:// URLs and handles text annotations', async () => {
	assert.equal(localPathToFileUrl('C:\\Users\\demo\\fig 1.png'), 'file:///C:/Users/demo/fig%201.png');
	assert.equal(localPathToFileUrl('/tmp/chart.png'), 'file:///tmp/chart.png');

	const doc = createMockDocument();
	const manager = new FigurePinManager();
	const prevZotero = globalThis.Zotero;
	globalThis.Zotero = {
		locale: 'en-US',
		Annotations: {
			getCacheImagePath: (ann) => (ann.annotationType === 'image' ? 'C:\\cache\\fig2.png' : ''),
			hasCacheImage: async (ann) => ann.annotationType === 'image',
		},
	};
	try {
		const okImg = await pinAnnotationAsFloatingCard(
			doc,
			{
				key: 'IMG001',
				annotationType: 'image',
				annotationPageLabel: '4',
				annotationColor: '#a28ae5',
				annotationComment: 'Ablation chart',
				parentItemID: 101,
			},
			undefined,
			manager,
		);
		assert.equal(okImg, true);
		assert.equal(manager.has('zbf-pin-IMG001'), true);
		const cardEl = doc.body.children[0];
		const bodyEl = cardEl.children[1];
		assert.equal(bodyEl.children[0].tagName, 'img');
		assert.equal(bodyEl.children[0].src, 'file:///C:/cache/fig2.png');

		const okEmpty = await pinAnnotationAsFloatingCard(doc, { key: 'EMPTY1', annotationType: 'highlight' }, undefined, manager);
		assert.equal(okEmpty, false);

		globalThis.Zotero.File = {
			generateDataURI: async (_file, mime) => `data:${mime};base64,iVBORw0KGgo=`,
		};
		const okDataUri = await pinAnnotationAsFloatingCard(
			doc,
			{
				key: 'IMG002',
				annotationType: 'image',
				annotationPageLabel: '6',
				annotationColor: '#2ea8e5',
				annotationComment: 'Data URI check',
				parentItemID: 101,
			},
			undefined,
			manager,
		);
		assert.equal(okDataUri, true);
		const secondCard = doc.body.children[1];
		assert.equal(secondCard.children[1].children[0].src, 'data:image/png;base64,iVBORw0KGgo=');

		const okCleanNote = await pinAnnotationAsFloatingCard(
			doc,
			{
				key: 'NOTE01',
				annotationType: 'highlight',
				annotationPageLabel: '6',
				annotationColor: '#5fb236',
				annotationComment: '🔤 补充表2高度一致。🔤',
				parentItemID: 101,
			},
			undefined,
			manager,
		);
		assert.equal(okCleanNote, true);
		const thirdCard = doc.body.children[2];
		assert.equal(thirdCard.children[1].children[0].textContent, '补充表2高度一致。');
	} finally {
		globalThis.Zotero = prevZotero;
		manager.dispose();
	}
});
