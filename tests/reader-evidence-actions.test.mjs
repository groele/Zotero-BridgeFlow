import test from 'node:test';
import assert from 'node:assert/strict';
import { appendEvidenceActions, evidenceAction } from '../src/domains/pdf-reader/evidence-actions.ts';
import { resolveContextMenuAnnotationItem } from '../src/services/host/reader-margin-adapter.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';

test('reader item keys take precedence, including numeric keys, and must belong to the current file and library', (t) => {
	const previous = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = previous; });
	const reader = { itemID: 13 };
	const good = { id: 25, libraryID: 3, parentID: 13 };
	const wrong = { id: 12345678, libraryID: 3, parentID: 12 };
	globalThis.Zotero = { Items: {
		get: id => id === 13 ? { libraryID: 3 } : id === 25 ? good : wrong,
		getByLibraryAndKey: (lib, key) => lib === 3 && key === '12345678' ? good : null,
	} };
	assert.equal(resolveContextMenuAnnotationItem('12345678', reader), good);
	assert.equal(resolveContextMenuAnnotationItem(25, reader), good);
	assert.equal(resolveContextMenuAnnotationItem(12345678, reader), null);
	good.libraryID = 4;
	assert.equal(resolveContextMenuAnnotationItem('12345678', reader), null);
	good.libraryID = 3;
	good.deleted = true;
	assert.equal(resolveContextMenuAnnotationItem('12345678', reader), null);
});

test('save actions bind the right window and library, re-check stale project labels and respect module changes', async () => {
	const owner = { closed: false };
	const reader = { _window: owner, type: 'pdf' };
	let project, off, port;
	const called = [];
	port = {
		getEvidenceProject: (win, lib) => win === owner && lib === 3 ? project : undefined,
		captureAnnotation: async (...args) => { called.push(args); return true; },
	};
	const kernel = { prefs: { get: k => off !== k }, ports: { get: () => port } };
	const menu = (annotationType = 'highlight') => {
		const items = [];
		appendEvidenceActions(kernel, { reader, append: e => items.push(e) }, { id: 8, libraryID: 3, annotationType }, true);
		return items;
	};
	assert.deepEqual(menu('image'), []);
	assert.deepEqual(menu('ink'), []);
	assert.equal(menu().length, 1);
	menu()[0].onCommand();
	project = 'A';
	const stale = menu('underline');
	assert.match(stale[0].label, /A/);
	stale[0].onCommand();
	stale[1].onCommand();
	project = 'B';
	stale[0].onCommand();
	assert.deepEqual(called, [true, false, true, true].map(change => [owner, 8, change]));
	for (off of ['modules.workspace.enable', 'modules.pdfReader.enable', 'workspace.research.enable', 'workspace.research.capture']) {
		assert.equal(menu().length, 0);
		stale[0].onCommand();
	}
	off = undefined;
	assert.equal(menu().length, 2);
	const button = evidenceAction(kernel, reader, { annotationID: 8, libraryID: 3, type: 'highlight' });
	port = null;
	assert.equal(await button.save(), false);
	assert.equal(called.length, 4);
});

test('capture, quick search and unopened SI switches follow their independent prerequisites', () => {
	const nodes = new Map(['option-workspace-research-capture', 'option-workspace-research-quick-find',
		'chk-images-si-include-local'].map(id => ['zbf-' + id, { setAttribute() {}, removeAttribute() {} }]));
	const doc = { getElementById: id => nodes.get(id), querySelectorAll: () => [] };
	const state = off => {
		updatePreferenceDependencies(doc, { invalidate() {}, get: k => k !== off });
		return [...nodes.values()].map(n => n.disabled);
	};
	assert.deepEqual(state(), [false, false, false]);
	assert.deepEqual(state('workspace.enableSpotlight'), [false, true, false]);
	assert.deepEqual(state('modules.pdfReader.enable'), [true, false, true]);
	assert.deepEqual(state('workspace.research.enable'), [true, true, false]);
	assert.deepEqual(state('images.gallery.siNavigation'), [false, false, true]);
	assert.deepEqual(state(), [false, false, false]);
});

test('SI search remains configurable independently of figure inspector and figure gallery', () => {
	const controls = ['navigation', 'selection', 'include-local'].map(() => ({ setAttribute() {}, removeAttribute() {} }));
	const group = { setAttribute(key, value) { this[key] = value; }, querySelectorAll: () => controls };
	const nodes = new Map([['zbf-sub-images-si-navigation', group],
		...['navigation', 'selection', 'include-local'].map((suffix, i) => ['zbf-chk-images-si-' + suffix, controls[i]])]);
	const doc = { getElementById: id => nodes.get(id), querySelectorAll: () => [] };
	const state = off => {
		const disabled = new Set(['visualNotes.figureInspector.enable', 'workspace.research.figures', off]);
		updatePreferenceDependencies(doc, { invalidate() {}, get: key => !disabled.has(key) });
		return [group['data-disabled'], ...controls.map(control => control.disabled)];
	};
	assert.deepEqual(state(), ['false', false, false, false]);
	assert.deepEqual(state('images.gallery.siNavigation'), ['false', false, true, true]);
	assert.deepEqual(state('modules.pdfReader.enable'), ['true', true, true, true]);
	assert.deepEqual(state('modules.images.enable'), ['true', true, true, true]);
	assert.deepEqual(state(), ['false', false, false, false]);
});
