import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BridgeFlowApp } from '../src/index.ts';
import { ColorPaletteStore } from '../src/services/color-palette-store.ts';
import { bindColorStudioPreferenceTools } from '../src/prefs/color-studio-tools.ts';
import { PALETTE_LIBRARY_CSS } from '../src/domains/color-studio/color-palette-library-styles.ts';

const swatches = [{ hex: '#ff0000', r: 10, rgb: 'not an RGB value', hsl: 'bad', pixelCount: 10, ratio: .5 }];
const palette = { sourceKey: '54:p2-fig-7', name: 'Private name', itemID: 37, attachmentID: 54,
	paperTitle: 'Unpublished paper', figureLabel: 'Fig 7', pageNumber: 2, swatches };
const primary = 'lab/color-palette/saved-palettes.json';
const backup = 'lab/color-palette/saved-palettes.bak.json';
const figures = 'lab/color-palette/figure-cache.json';
const entries = new Map([['p2-fig-7', swatches]]);

function appWithHostObservers() {
	const values = new Map(), observers = new Map();
	return new BridgeFlowApp({prefAdapter:{
		get: key => values.get(key),
		set(key, value) { values.set(key, value); observers.get(key)?.(); },
		clear(key) { values.delete(key); observers.get(key)?.(); },
		registerObserver(key, fn) { observers.set(key, fn); return key; },
		unregisterObserver(key) { observers.delete(key); },
	}});
}

function host(t) {
	const old = globalThis.IOUtils;
	const files = new Map();
	const calls = [];
	const io = {
		async exists(path) { calls.push(path); return files.has(path); },
		async readUTF8(path) { return files.get(path); },
		async copy(a, b) { files.set(b, files.get(a)); },
		async writeUTF8(path, text) { calls.push(path); files.set(path, text); },
	};
	globalThis.IOUtils = io;
	t.after(() => { globalThis.IOUtils = old; });
	return { io, files, calls };
}

test('all eight registered domain toggles stop and restart only their owner without an explicit resync', async t => {
	const app = appWithHostObservers();
	const domains = [app.workspace, app.inspector, app.wordCite, app.visualNotes, app.dailyFolder, app.pdfReader, app.colorStudio, app.images];
	const active = new Set();
	for (const domain of domains) {
		domain.start = () => { active.add(domain.id); };
		domain.stop = () => { active.delete(domain.id); };
		domain.isActive = () => active.has(domain.id);
		app.kernel.prefs.set(domain.enabledPref, true);
	}
	t.after(() => app.kernel.shutdown());
	await app.kernel.start();
	assert.equal(active.size, 8);
	for (const domain of domains) {
		app.kernel.prefs.set(domain.enabledPref, false);
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(active.has(domain.id), false, domain.id);
		assert.equal(active.size, 7);
		app.kernel.prefs.set(domain.enabledPref, true);
		await new Promise(resolve => setImmediate(resolve));
		assert.equal(active.size, 8);
	}
});

test('Word panel lifecycle is owned by Word even with Inspector off', t => {
	const app = appWithHostObservers();
	const { wordCite, kernel } = app;
	t.after(() => { wordCite.stop(); kernel.shutdown(); });
	kernel.prefs.set('modules.inspector.enable', false);
	kernel.prefs.set('modules.wordCite.enable', true);
	kernel.prefs.set('inspector.wordCite.enable', true);
	let attached = false;
	wordCite.wordCiteSection.register = () => { attached = true; };
	wordCite.wordCiteSection.unregister = () => { attached = false; };
	wordCite.poller.start = () => {};
	wordCite.collections.purgeStaleCollections = async () => {};
	wordCite.start();
	assert.equal(attached, true);
	kernel.prefs.set('modules.inspector.enable', true);
	kernel.prefs.set('modules.inspector.enable', false);
	assert.equal(attached, true);
	kernel.prefs.set('inspector.wordCite.enable', false);
	assert.equal(attached, false);
	kernel.prefs.set('inspector.wordCite.enable', true);
	assert.equal(attached, true);
	wordCite.stop();
	assert.equal(attached, false);
});

test('failed writes never publish optimistic state or roll back an adjacent successful edit', async t => {
	const { io, files } = host(t);
	const store = new ColorPaletteStore('lab');
	const item = await store.savePalette(palette);
	let events = 0;
	store.onChange(() => events++);
	const write = io.writeUTF8;
	let fail = true;
	io.writeUTF8 = async (path, data) => {
		if (path === primary && fail) { fail = false; throw new Error('disk full'); }
		await write(path, data);
	};
	assert.deepEqual(await Promise.all([store.removePalette(item.id), store.renamePalette(item.id,'Retained')]), [false,true]);
	assert.equal(events, 1);
	assert.equal(JSON.parse(files.get(primary)).palettes[0].name, 'Retained');
	io.writeUTF8 = async () => { throw new Error('read only'); };
	assert.equal(await store.savePalette({ ...palette, sourceKey: 'new' }), null);
	assert.equal(await store.clearSaved(), false);
	assert.equal(store.listSaved()[0].name, 'Retained');
	assert.equal(events, 1);
});

test('legacy favorites load independently of malformed derived data and recover from a valid backup', async t => {
	const { files } = host(t);
	files.set(primary, '{"palettes":"invalid"}');
	files.set(backup, JSON.stringify([{ ...palette, id: 'old' }]));
	files.set(figures, JSON.stringify({54:{filterKey:'F',updatedAt:Date.now(),entries:{bad:5,abc:[null]}}}));
	const store = new ColorPaletteStore('lab');
	store.figures.configure(true);
	await Promise.all([store.ensureLoaded(),store.figures.ready()]);
	assert.equal(store.getCachedPaper(54,'F'), null);
	assert.equal(store.listSaved()[0].name, 'Private name');
	assert.equal(store.listSaved()[0].swatches[0].rgb,'rgb(255, 0, 0)');
	assert.ok([...files.keys()].some(k => k.startsWith(primary + '.corrupt-')));
	assert.equal(await store.renamePalette('old', 'Recovered'), true);
	assert.equal(JSON.parse(files.get(primary)).palettes[0].id,'old');
});

test('unrecoverable palette data is not overwritten', async t => {
	const { files } = host(t);
	files.set(primary, '{bad data');
	const store = new ColorPaletteStore('lab');
	assert.equal(await store.savePalette(palette), null);
	assert.equal(store.readOnly, true);
	assert.equal(files.get(primary), '{bad data');
});

test('memory cache never leaks into opt-in storage, and maintenance clears both cache copies only', async t => {
	const { files, calls } = host(t);
	const store = new ColorPaletteStore('lab');
	await store.savePalette(palette);
	const saved = files.get(primary);
	await store.setCachedPaper(54, 'F', entries);
	assert.equal(store.getCachedPaper(54,'F').size,1);
	assert.ok(!calls.some(path => path.includes('figure-cache')));
	const oldRevision = store.figures.revision;
	store.figures.configure(true);
	assert.equal(await store.setCachedPaper(54,'F',entries,oldRevision),false);
	await store.setCachedPaper(55, 'F', entries);
	assert.deepEqual(Object.keys(JSON.parse(files.get(figures))),['55']);
	assert.doesNotMatch(files.get(figures),/Private name|Unpublished|paperTitle|thumbnail|data:image/);
	const other = new ColorPaletteStore('lab');
	other.figures.configure(true);
	await other.figures.ready();
	assert.equal(other.getCachedPaper(55,'F').size,1);
	assert.equal(other.getCachedPaper(55,'new filter'),null);
	other.figures.configure(false);
	assert.equal(other.getCachedPaper(55,'F'),null);
	assert.equal(await other.clearPaperCache(),true);
	assert.equal(files.get(figures),'{}');
	assert.equal(files.get(figures.replace('.json','.bak.json')),'{}');
	assert.equal(files.get(primary),saved);
});

test('stale results are ignored and cache capacity follows timestamp, not numeric key order', async t => {
	const { files } = host(t);
	const record = n => ({ filterKey:'F', updatedAt:Date.now()-n, entries:Object.fromEntries(entries) });
	files.set(figures,JSON.stringify({9:record(31*86400_000),3:record(5)}));
	const store = new ColorPaletteStore('lab');
	store.figures.configure(true);
	await store.figures.ready();
	assert.equal(store.getCachedPaper(9,'F'),null);
	assert.ok(store.getCachedPaper(3,'F'));
	for (let i=80;i>=20;i--) await store.setCachedPaper(i,'F',entries);
	assert.equal(Object.keys(JSON.parse(files.get(figures))).length,60);
	assert.equal(store.getCachedPaper(80,'F'),null);
	assert.ok(store.getCachedPaper(20,'F'));
});

test('HEX-only sharing strips provenance and import is atomic, non-overwriting and detached by default', async t => {
	host(t);
	const store = new ColorPaletteStore('lab');
	const saved = await store.savePalette(palette);
	assert.deepEqual(JSON.parse(store.exportColorsJson()), {format:'bridgeflow-hex',colors:[['#FF0000']]});
	const imported = new ColorPaletteStore('other');
	assert.equal(await imported.importSavedJson(store.exportSavedJson()),1);
	assert.equal(imported.listSaved()[0].itemID,0);
	assert.equal(imported.listSaved()[0].attachmentID,0);
	assert.equal(await imported.importSavedJson(store.exportSavedJson()),0);
	assert.equal(await store.importSavedJson(JSON.stringify([{...saved,id:'different',name:'changed'}])),0);
	assert.equal(store.listSaved()[0].name, palette.name);
	assert.equal(await imported.importSavedJson(store.exportColorsJson()),1);
	await assert.rejects(imported.importSavedJson(JSON.stringify([{...saved,id:'valid'}, {id:'bad',swatches:[{hex:'bad'}]}])));
	assert.equal(imported.listSaved().length,2);
});

test('a full library rejects overflow without dropping existing favorites', async t => {
	const { files } = host(t);
	const store = new ColorPaletteStore('lab');
	const rows = Array.from({length:300},(_,i)=>({...palette,sourceKey:'figure'+i,id:'p'+i}));
	files.set(primary,JSON.stringify(rows));
	assert.equal(await store.savePalette(palette),null);
	assert.equal(await store.importSavedJson(JSON.stringify([{...palette,id:'new'}])),-1);
	assert.deepEqual(JSON.parse(files.get(primary)),rows);
	assert.equal(store.listSaved().length,300);
});

test('cache action cannot delete favorites and missing confirmation blocks bulk deletion', async () => {
	const actions = new Map();
	let cleared = 0, deleted = 0;
	const colorStudio = {clearFigureCache:()=>++cleared,clearSavedPalettes:()=>++deleted};
	bindColorStudioPreferenceTools({doc:{getElementById:id=>id==='zbf-prefs-status'?null:id},
		targetWin:null,bindActionBtn:(id,fn)=>actions.set(id,fn),getApp:()=>({colorStudio})});
	await actions.get('zbf-clear-palettes-cache')();
	await actions.get('zbf-clear-saved-palettes')();
	assert.deepEqual([cleared,deleted],[1,0]);
});

test('large studio panels never inherit the host border token, and keyboard focus stays visible', () => {
	assert.doesNotMatch(PALETTE_LIBRARY_CSS,/var\(--material-border/);
	assert.match(PALETTE_LIBRARY_CSS,/\.zbf-a1-panel-card\{border:0/);
	assert.match(PALETTE_LIBRARY_CSS,/\.zbf-a1-spectrum-card\{border:0/);
	assert.match(PALETTE_LIBRARY_CSS,/\.zbf-a1-pillar:focus-visible\{outline:2px/);
});
