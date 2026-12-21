import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureCustomTabIconStyle } from '../src/services/custom-tab-icon.ts';

function createMockStyleDocument({ withHead = true } = {}) {
	const byId = new Map();
	const makeContainer = (tag) => {
		const children = [];
		return {
			tagName: tag,
			children,
			appendChild(node) {
				children.push(node);
				if (node.id) byId.set(node.id, node);
				return node;
			},
		};
	};
	const head = withHead ? makeContainer('HEAD') : null;
	const documentElement = makeContainer('HTML');
	const doc = {
		head,
		documentElement,
		getElementById(id) {
			return byId.get(id) ?? null;
		},
		createElementNS(ns, tag) {
			let idVal = '';
			let textVal = '';
			let writes = 0;
			const node = {
				namespaceURI: ns,
				tagName: String(tag).toUpperCase(),
				get id() { return idVal; },
				set id(v) {
					if (idVal && byId.get(idVal) === node) byId.delete(idVal);
					idVal = String(v);
				},
				get textContent() { return textVal; },
				set textContent(v) {
					writes++;
					textVal = String(v);
				},
				get textContentWrites() { return writes; },
			};
			return node;
		},
	};
	return { doc, head, documentElement, byId };
}

test('ensureCustomTabIconStyle refreshes stale style in-place after upgrade without duplicating nodes', () => {
	const { doc, head } = createMockStyleDocument();
	const oldSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="20" height="20" fill="#111"/></svg>';
	const newSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#0EA5E9"/></svg>';

	ensureCustomTabIconStyle(doc, 'zbf-figure-library', oldSvg);
	assert.equal(head.children.length, 1);
	const styleNode = doc.getElementById('zbf-tab-icon-style-zbf-figure-library');
	assert.ok(styleNode);
	assert.equal(styleNode.namespaceURI, 'http://www.w3.org/1999/xhtml');
	assert.ok(styleNode.textContent.includes(encodeURIComponent(oldSvg)));

	// Upgrade path: existing style node is updated in-place rather than skipped by early return
	ensureCustomTabIconStyle(doc, 'zbf-figure-library', newSvg);
	assert.equal(head.children.length, 1);
	assert.equal(doc.getElementById('zbf-tab-icon-style-zbf-figure-library'), styleNode);
	assert.ok(styleNode.textContent.includes(encodeURIComponent(newSvg)));
	assert.ok(!styleNode.textContent.includes(encodeURIComponent(oldSvg)));
});

test('ensureCustomTabIconStyle keeps other tab icon styles untouched and avoids redundant writes', () => {
	const { doc, head } = createMockStyleDocument();
	const paletteSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="12" height="12" fill="#E11D48"/></svg>';
	const hubSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z" fill="#4F46E5"/></svg>';
	const figOldSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z" fill="#64748B"/></svg>';
	const figNewSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="12,2 22,22 2,22" fill="#10B981"/></svg>';

	ensureCustomTabIconStyle(doc, 'zbf-color-palette', paletteSvg);
	ensureCustomTabIconStyle(doc, 'zbf-notes-hub', hubSvg);
	ensureCustomTabIconStyle(doc, 'zbf-figure-library', figOldSvg);

	const paletteNode = doc.getElementById('zbf-tab-icon-style-zbf-color-palette');
	const hubNode = doc.getElementById('zbf-tab-icon-style-zbf-notes-hub');
	const figNode = doc.getElementById('zbf-tab-icon-style-zbf-figure-library');
	const paletteSnapshot = paletteNode.textContent;
	const hubSnapshot = hubNode.textContent;

	// Update only figure library tab icon
	ensureCustomTabIconStyle(doc, 'zbf-figure-library', figNewSvg);
	assert.equal(head.children.length, 3);
	assert.equal(paletteNode.textContent, paletteSnapshot);
	assert.equal(paletteNode.textContentWrites, 1);
	assert.equal(hubNode.textContent, hubSnapshot);
	assert.equal(hubNode.textContentWrites, 1);
	assert.equal(figNode.textContentWrites, 2);
	assert.ok(figNode.textContent.includes(encodeURIComponent(figNewSvg)));

	// Calling again with whitespace-equivalent SVG must not trigger a redundant DOM write
	ensureCustomTabIconStyle(doc, 'zbf-figure-library', `  ${figNewSvg.replace(' ', '\n  ')}  `);
	assert.equal(figNode.textContentWrites, 2);
});

test('ensureCustomTabIconStyle falls back to documentElement and safely ignores missing inputs', () => {
	const { doc, documentElement } = createMockStyleDocument({ withHead: false });
	const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';

	ensureCustomTabIconStyle(null, 'zbf-figure-library', svg);
	ensureCustomTabIconStyle(undefined, 'zbf-figure-library', svg);
	ensureCustomTabIconStyle(doc, '', svg);
	assert.equal(documentElement.children.length, 0);

	ensureCustomTabIconStyle(doc, 'zbf-figure-library', svg);
	assert.equal(documentElement.children.length, 1);
	assert.equal(doc.getElementById('zbf-tab-icon-style-zbf-figure-library'), documentElement.children[0]);

	// Document without head or documentElement does not throw
	ensureCustomTabIconStyle({ head: null, documentElement: null, getElementById: () => null }, 'zbf-figure-library', svg);
});
