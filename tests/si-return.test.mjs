import assert from 'node:assert/strict';
import test from 'node:test';
import { siCommands } from '../src/domains/pdf-reader/si-navigation.ts';
import { setup } from './si-reader-fixture.mjs';

test('an SI return is specific to its destination reader even if another reader has the same attachment', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Target caption.']);
	await x.run();
	const commands = tab => siCommands(x.win, tab, () => true).map(c => c.id);
	assert.ok(commands('tab2').includes('cmd:si-return'));
	assert.ok(!commands('tab1').includes('cmd:si-return'));
	x.reader(2).tabID = 'duplicate';
	assert.ok(!commands('duplicate').includes('cmd:si-return'));
	await x.run('cmd:si-return');
	assert.ok(!commands('tab2').includes('cmd:si-return'));
});

test('return does not reopen a closed source after its local file was replaced', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Target caption.']);
	await x.run();
	x.source._isTabClosed = true;
	x.files.get('main.pdf').stamp++;
	await x.run('cmd:si-return');
	assert.deepEqual(x.opened, [[2, 0]]);
	assert.equal(x.win.Zotero_Tabs.selectedID, 'tab2');
	assert.match(x.alerts[0], /Check the original file/);
});

test('return uses a page-relative anchor after the source reflows or the viewer changes its zoom', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Target caption.']);
	const viewer = x.source.container;
	const app = x.source.view.PDFViewerApplication;
	app.pdfViewer = { currentScale: 1 };
	const page = { getBoundingClientRect: () => {
		const scale = app.pdfViewer.currentScale;
		return { top: 100 * scale - viewer.scrollTop, left: -viewer.scrollLeft, width: 500 * scale, height: 600 * scale };
	} };
	viewer.getBoundingClientRect = () => ({top: 0, left: 0});
	viewer.querySelector = selector => selector.includes('data-page-number="2"') ? page : null;
	await x.run();
	app.pdfViewer.currentScale = 2;
	viewer.scrollTop = 0;
	await x.run('cmd:si-return');
	assert.deepEqual(x.alerts, []);
	assert.equal(viewer.scrollTop, 282);
	assert.equal(viewer.scrollLeft, 6);
	assert.deepEqual(x.opened, [[2, 0]]);
});

test('a late file check must not pull the user back after an unrelated tab was selected', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Target caption.']);
	await x.run();
	const stat = x.win.IOUtils.stat;
	x.win.IOUtils.stat = async name => {
		x.win.Zotero_Tabs.selectedID = 'unrelated';
		return stat(name);
	};
	await x.run('cmd:si-return');
	assert.equal(x.win.Zotero_Tabs.selectedID, 'unrelated');
	assert.deepEqual(x.opened, [[2, 0]]);
	assert.deepEqual(x.alerts, []);
});

test('a rejected numbered open is not replayed as a successful unpositioned jump', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Target caption.']);
	const calls = [];
	globalThis.Zotero.Reader.open = async (id, loc) => { calls.push([id, loc]); throw Error('Location rejected'); };
	await x.run();
	assert.deepEqual(calls, [[2, { pageIndex: 0 }]]);
	assert.ok(!siCommands(x.win, 'tab1', () => true).some(c => c.id === 'cmd:si-return'));
	assert.match(x.alerts[0], /Could not locate/);
});
