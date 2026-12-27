import assert from 'node:assert/strict';
import test from 'node:test';
import { setup } from './si-reader-fixture.mjs';
import { scanLocalPdf } from '../src/domains/pdf-reader/si-local.ts';
import { PdfReaderDomainModule } from '../src/domains/pdf-reader/module.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';

function withReaderModule(t) {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Sample temperature.']);
	const values = new Map();
	const kernel = new PluginKernel({ prefAdapter: { get: k => values.get(k), set: (k, v) => values.set(k, v) } });
	kernel.init({ id: 'bridgeflow@groele', version: 'test', rootURI: 'chrome://bridgeflow/' });
	for (const key of ['inspector.pdfPreview.enable', 'inspector.pdfFolder.enable', 'visualNotes.figureInspector.enable',
		'workspace.research.figures', 'visualNotes.marginNotes.enable']) kernel.prefs.set(key, false);
	kernel.prefs.set('images.gallery.siSelection', true);
	const reader = new PdfReaderDomainModule(kernel, { panePositions: { queueAll() {}, setTarget() {} } });
	t.after(() => { reader.stop(); kernel.shutdown(); });
	reader.start();
	const find = () => kernel.commands.query('>', x.win).find(c => c.id === 'cmd:si-find');
	return { x, kernel, reader, find };
}

test('a rapid PDF module restart cannot revive an old search or a cached command', async t => {
	const { x, reader, find } = withReaderModule(t);
	const old = find();
	const read = x.win.IOUtils.read;
	x.win.IOUtils.read = async (...args) => {
		reader.stop();
		reader.start();
		return read(...args);
	};
	await old.action();
	x.win.IOUtils.read = read;
	await old.action();
	assert.deepEqual(x.opened, []);
	assert.equal(x.confirms.length, 1);
	await find().action();
	assert.deepEqual(x.opened, [[2, 0]]);
});

test('rapid SI preference changes cancel a hung worker before polling and allow a fresh search', { timeout: 2500 }, async t => {
	const { x, kernel, find } = withReaderModule(t);
	const load = x.win.document.load;
	let releases = 0;
	for (const key of ['images.gallery.siNavigation', 'images.gallery.siIncludeLocal', 'modules.images.enable']) {
		x.win.document.load = () => {
			queueMicrotask(() => {
				kernel.prefs.set(key, false);
				kernel.prefs.set(key, true);
			});
			return { promise: new Promise(() => {}), destroy() { releases++; } };
		};
		await find().action();
	}
	assert.equal(releases, 3);
	assert.deepEqual(x.opened, []);
	assert.deepEqual(x.alerts, []);
	x.win.document.load = load;
	await find().action();
	assert.deepEqual(x.opened, [[2, 0]]);
});

test('SI search asks once, reads only local same-paper PDFs and restores the exact original tab', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3 shows the same sample.', 'Fig. 3. Ordinary caption.', 'Figure S3. Sample composition.']);
	x.attach(3, 'other.pdf', ['Fig. S3. Wrong parent.'], { parentItemID: 101 });
	x.attach(4, 'cross.pdf', ['Fig. S3. Wrong library.'], { libraryID: 50 });
	x.attach(5, 'deleted.pdf', ['Fig. S3. Wrong item.'], { deleted: true });
	x.attach(6, 'web.html', ['Fig. S3. Wrong type.'], { isPDFAttachment: () => false });
	await x.run();
	assert.deepEqual(x.alerts, []);
	assert.equal(x.confirms.length, 1);
	assert.deepEqual(x.reads, ['SI.pdf']);
	assert.deepEqual(x.released, ['SI.pdf']);
	assert.deepEqual(x.opened, [[2, 2]]);
	x.source.container.scrollTop = 42;
	await x.run('cmd:si-return');
	assert.equal(x.win.Zotero_Tabs.selectedID, 'tab1');
	assert.equal(x.source.container.scrollTop, 141);
	assert.deepEqual(x.opened, [[2, 2]]);
});

test('an exact open caption bypasses sibling discovery and any file reads', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Existing open result.']);
	x.attach(3, 'SI-other.pdf', ['Fig. S3. On disk only.']);
	x.reader(2);
	await x.run();
	assert.deepEqual(x.opened, [[2, 0]]);
	assert.deepEqual(x.confirms, []);
	assert.deepEqual(x.reads, []);
});

test('ambiguous local versions show filenames, physical pages and caption snippets before opening one PDF', async t => {
	const x = setup(t);
	x.config.smart = false;
	x.attach(2, 'SI-first.pdf', ['Fig. S3. Thermal expansion.']);
	x.attach(3, 'SI-second.pdf', ['', 'Fig. S3. Different material.']);
	await x.run();
	assert.deepEqual(x.alerts, []);
	assert.match(x.prompts[1], /p\.1 · SI-first.pdf · Thermal expansion/);
	assert.match(x.prompts[1], /p\.2 · SI-second.pdf · Different material/);
	assert.deepEqual(x.opened, [[3, 1]]);
	assert.deepEqual(x.released, ['SI-first.pdf', 'SI-second.pdf']);
});

test('declining, disabling or switching away prevents automatic PDF opens', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Sample composition.']);
	x.config.local = false;
	await x.run();
	assert.deepEqual(x.confirms, []);
	assert.deepEqual(x.reads, []);
	x.config.local = true;
	x.win.confirm = () => false;
	await x.run();
	assert.deepEqual(x.reads, []);
	x.win.confirm = () => true;
	const read = x.win.IOUtils.read;
	x.win.IOUtils.read = async (...args) => { x.win.Zotero_Tabs.selectedID = 'other'; return read(...args); };
	await x.run();
	x.win.Zotero_Tabs.selectedID = 'tab1';
	x.win.IOUtils.read = async (...args) => { x.config.local = false; return read(...args); };
	await x.run();
	assert.deepEqual(x.opened, []);
});

test('missing, oversized, encrypted, and scanned files are isolated, released, and accounted for', async t => {
	const x = setup(t);
	x.attach(2, 'missing.pdf');
	x.attach(3, 'large.pdf', ['']);
	x.files.get('large.pdf').size = 81 * 1024 * 1024;
	x.attach(4, 'locked.pdf', ['']);
	x.files.get('locked.pdf').encrypted = true;
	x.attach(5, 'scan.pdf', ['', '']);
	await x.run();
	assert.deepEqual(x.reads, ['locked.pdf', 'scan.pdf']);
	assert.deepEqual(x.released, x.reads);
	assert.equal(x.alerts.length, 1);
	assert.match(x.alerts[0], /Open PDFs: 1.*Other local PDFs: 1.*Skipped: 3/);
	assert.deepEqual(x.opened, []);
});

test('a replacement at the same path is reindexed, including replacement while the picker is open', async t => {
	const x = setup(t);
	const si = x.attach(2, 'SI.pdf', ['Fig. S3. Old version.']);
	const file = x.files.get('SI.pdf');
	const scan = () => scanLocalPdf(x.win, si, new AbortController().signal);
	assert.equal((await scan()).source.entries[0].label, 'Fig. S3');
	file.stamp++;
	file.pages = ['Fig. S4. New version.'];
	assert.equal((await scan()).source.entries[0].label, 'Fig. S4');
	x.config.smart = false;
	file.pages = ['Fig. S3. Latest version.'];
	x.attach(3, 'SI2.pdf', ['Fig. S3. Another result.']);
	x.win.prompt = (message, selected) => {
		if (selected) return selected;
		file.stamp++;
		return message.split('\n').find(row => row.includes('SI.pdf')).split(' · ')[0];
	};
	await x.run();
	assert.deepEqual(x.opened, []);
	assert.match(x.alerts[0], /changed/);
});

test('Escape tears down an in-flight PDF.js task without opening the next attachment', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. First result.']);
	x.attach(3, 'SI-alt.pdf', ['Fig. S3. Next result.']);
	let count = 0;
	x.win.document.load = () => {
		let cancel;
		const promise = new Promise((resolve, reject) => { cancel = reject; });
		queueMicrotask(() => x.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' })));
		return { promise, destroy() { count++; cancel(Error('Cancelled')); } };
	};
	await x.run();
	assert.equal(count, 1);
	assert.equal(x.reads.length, 1);
	assert.deepEqual(x.alerts, []);
	assert.deepEqual(x.opened, []);
});

test('an unnumbered SI filename hint cannot silently turn Fig. 3 into Fig. S3', async t => {
	const x = setup(t);
	x.config.smart = false;
	x.attach(2, 'SI.pdf', ['Fig. 3. A plain label.']);
	await x.run();
	assert.equal(x.prompts.length, 2);
	assert.match(x.prompts[1], /Fig\. 3 · p\.1 · SI\.pdf · A plain label/);
	assert.deepEqual(x.opened, []);
});

test('page-only fallback is explicit if the source viewer was rebuilt', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Sample temperature.']);
	await x.run();
	x.source.container.isConnected = false;
	await x.run('cmd:si-return');
	assert.deepEqual(x.opened, [[2, 0], [1, 1]]);
	assert.match(x.alerts[0], /exact position was unavailable/);
});

test('a closed source tab with a missing file is never opened to test its availability', async t => {
	const x = setup(t);
	x.attach(2, 'SI.pdf', ['Fig. S3. Sample temperature.']);
	await x.run();
	x.source._isTabClosed = true;
	x.files.delete('main.pdf');
	await x.run('cmd:si-return');
	assert.deepEqual(x.opened, [[2, 0]]);
	assert.match(x.alerts[0], /Could not reopen/);
});

test('inline choice shows both captions and closes cleanly after one click', async t => {
	const x = setup(t);
	x.attach(2, 'SI-one.pdf', ['Fig. S3. Material A.']);
	x.attach(3, 'SI-two.pdf', ['', 'Fig. S3. Material B.']);
	let rows;
	let removed = false;
	x.win.document.createElementNS = () => Object.assign(new EventTarget(), {
		style: {}, children: [], setAttribute() {},
		append(...nodes) { this.children.push(...nodes); },
		remove() { removed = true; },
	});
	x.win.document.documentElement = { append(panel) {
		rows = panel.children.slice(2);
		queueMicrotask(() => rows[1].dispatchEvent(new Event('click')));
	} };
	await x.run();
	assert.equal(rows.length, 2);
	assert.match(rows[0].textContent, /p\.1 · SI-one.pdf · Material A/);
	assert.match(rows[1].textContent, /p\.2 · SI-two.pdf · Material B/);
	assert.equal(removed, true);
	assert.deepEqual(x.opened, [[3, 1]]);
});

test('checking one paper is bounded to eight additional files and the first 200 pages', async t => {
	const x = setup(t);
	for (let id = 2; id <= 10; id++) x.attach(id, 'SI-' + id + '.pdf', ['']);
	x.files.get('SI-2.pdf').pages = [...Array(200).fill(''), 'Fig. S3. Beyond the limit.'];
	x.files.get('SI-10.pdf').pages = ['Fig. S3. Outside the checked files.'];
	await x.run();
	assert.equal(x.reads.length, 8);
	assert.equal(x.released.length, 8);
	assert.match(x.alerts[0], /Other local PDFs: 8\. Skipped: 1.*200 pages/);
	assert.deepEqual(x.opened, []);
});

test('disabling navigation cancels a stuck PDF.js worker even when destroy does not reject the loading promise',
	{ timeout: 2000 }, async t => {
		const x = setup(t);
		x.attach(2, 'SI.pdf', ['Fig. S3. Sample temperature.']);
		let released = 0;
		x.win.document.load = () => {
			x.config.enabled = false;
			return { promise: new Promise(() => {}), destroy() { released++; } };
		};
		await x.run();
		assert.equal(released, 1);
		assert.deepEqual(x.alerts, []);
		assert.deepEqual(x.opened, []);
	});
