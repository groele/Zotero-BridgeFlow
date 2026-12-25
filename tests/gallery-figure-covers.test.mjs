import test from 'node:test';
import assert from 'node:assert/strict';
import { coverCandidates, tocEntry, galleryCover, saveChoice, readChoice, watchCovers } from '../src/services/gallery-figure-covers.ts';
import { getCachedPdfCoverSync, invalidatePdfCover, disposePdfCoverService } from '../src/services/pdf-cover-service.ts';

test('TOC headings are standalone labels, not prose or a text contents page', () => {
	const item = str => [{ str, transform: [12, 0, 0, 12, 50, 680], width: 150 }];
	for (const heading of ['Graphical Abstract', 'TOC Graphic', '图文摘要', 'For Table of Contents Only']) {
		assert.equal(tocEntry(item(heading), 12)?.pageNumber, 12);
	}
	for (const text of ['Table of Contents', 'Table of Contents:', 'The Table of Contents：', 'Table of Contents.', 'See the graphical abstract for more information.', 'Figure 1']) {
		assert.equal(tocEntry(item(text), 1), undefined);
	}
});

test('selection survives reload, is library-specific, is reversible and notifies mounted boards', async t => {
	const store = new Map();
	let libraryID = 3;
	globalThis.Zotero = { Items: { get: () => ({ libraryID, key: 'ABCD' }) },
		Prefs: { get: k => store.get(k), set: (k,v) => store.set(k,v), clear: k => store.delete(k) } };
	const events = [];
	const stop = watchCovers(id => events.push(id));
	t.after(() => { stop(); delete globalThis.Zotero; });
	const entry = { id: 'a', kind: 'table', pageNumber: 7, rect: [10,20,300,400] };
	saveChoice(1, { entry, stamp: '[1,2]' });
	const fresh = await import('../src/services/gallery-figure-covers.ts?restart');
	assert.deepEqual(fresh.readChoice(1).entry, entry);
	libraryID++;
	assert.equal(readChoice(1), undefined);
	libraryID--;
	saveChoice(1);
	assert.equal(readChoice(1), undefined);
	assert.deepEqual(events, [1,1]);
	store.set('extensions.zotero.bridgeflow.coverChoice.3.ABCD','{oops');
	assert.equal(readChoice(1), undefined);
});

test('manual, TOC, first figure and PDF page have separate disk and memory slots; misses fall back', async t => {
	const store = new Map(), disk = new Map();
	const stamp = '[1,2]';
	const jpeg = name => 'data:image/jpeg;base64,' + name.repeat(32);
	const put = (variant, code) => disk.set('3-ABCD' + variant + '-480.json', JSON.stringify({ version:2, revision:'x', stamp, url:jpeg(code) }));
	globalThis.Zotero = { DataDirectory:{dir:'data'}, Items:{get:()=>({libraryID:3,key:'ABCD',getFilePathAsync:async()=> 'a.pdf'})},
		Prefs:{get:k=>store.get(k),set:(k,v)=>store.set(k,v),clear:k=>store.delete(k)} };
	globalThis.PathUtils = {join:(...parts)=>parts.join('/')};
	globalThis.IOUtils = {stat: async()=>({type:'regular',lastModified:1,size:2}),readUTF8:async path=>disk.get(path.split('/').pop())};
	t.after(()=>{disposePdfCoverService(); delete globalThis.Zotero; delete globalThis.PathUtils; delete globalThis.IOUtils;});
	const opts = {attID:42,doc:{defaultView:{}}};
	put('', 'P'); put('_toc','T'); put('_figure','F');
	saveChoice(42,{entry:{pageNumber:5,rect:[1,2,30,40]},stamp});
	put('_pick_'+readChoice(42).token,'M');
	for (const [mode,on,expected] of [['page',false,'P'],['toc',false,'T'],['figure',false,'F'],['page',true,'M'],['toc',true,'M']]) {
		assert.equal((await galleryCover(opts,mode,on)).url,jpeg(expected));
	}
	assert.equal((await galleryCover(opts,'tocOnly',false)).url,jpeg('P'), 'no TOC must bypass both cached TOC-first and figure slots');
	put('_toc_only','A');
	invalidatePdfCover(42);
	assert.equal((await galleryCover(opts,'tocOnly',false)).url,jpeg('A'));
	saveChoice(42);
	assert.equal((await galleryCover(opts,'figure',true)).url,jpeg('F'));
	invalidatePdfCover(42);
	disk.delete('3-ABCD_toc-480.json');
	assert.equal((await galleryCover(opts,'toc',true)).url,jpeg('P'));
	let ready;
	const stop = watchCovers((_, image) => { ready = image; });
	t.after(stop);
	saveChoice(42,{entry:{pageNumber:3,rect:[1,2,30,40]},stamp},jpeg('S'));
	assert.equal((await galleryCover(opts,'page',true,ready)).url,jpeg('S'), 'a checked selection reuses its preview without PDF.js');
	saveChoice(42,{entry:{pageNumber:4,rect:[1,2,30,40]},stamp:'old'},jpeg('X'));
	assert.equal((await galleryCover(opts,'page',true,ready)).url,jpeg('P'), 'changed file stamp rejects an obsolete selection');
	const ctrl = new AbortController();
	ctrl.abort();
	assert.equal((await galleryCover({...opts,signal:ctrl.signal},'toc',true)).url,null);
});

test('TOC and manual previews stop on the first match without building the full index', async () => {
	for (const mode of ['toc', 'manual', 'tocOnly']) {
		const pages = [];
		const pdf = { numPages: 90, async getPage(p) {
			pages.push(p);
			return { async getTextContent() { return {items:[{str:'Graphical Abstract', transform:[12,0,0,12,50,620], width:130}]}; } };
		} };
		const stream = coverCandidates(pdf, new AbortController().signal, mode, 7);
		assert.equal((await stream.next()).value.label, 'TOC');
		await stream.return();
		assert.deepEqual(pages, [1]);
	}
});

test('automatic strategies bound and reuse page text reads, and respect aborts', async () => {
	for (const [mode,expected] of [['page',[]],['tocOnly',[1,2,40,39]],['figure',[1,2,3,4,5,6]],['toc',[1,2,40,39,3,4,5,6]]]) {
		const pages = [];
		const pdf = {numPages:40,async getPage(p){ pages.push(p); return {getTextContent:async()=>({items:[]})}; }};
		const signal = new AbortController().signal;
		for await (const _ of coverCandidates(pdf,signal,mode,2)) assert.fail('empty pages');
		assert.deepEqual(pages, expected);
	}
	const ctrl = new AbortController();
	let reads = 0;
	const pdf = {numPages:34, async getPage(){reads++; ctrl.abort(); return {}; }};
	for await (const _ of coverCandidates(pdf,ctrl.signal,'manual',3)) assert.fail('aborted');
	assert.equal(reads,1);
});

test('late image events after a cover replacement leave the fallback and retry budget intact', async t => {
	const { createViewportCoverHydrator } = await import('../src/domains/visual-notes/gallery/gallery-cover-hydrator.ts');
	const store = new Map();
	const url = 'data:image/jpeg;base64,' + 'A'.repeat(64);
	globalThis.Zotero = { DataDirectory:{dir:'data'}, Items:{get:()=>({libraryID:3,key:'TEST',getFilePathAsync:async()=> 'a.pdf'})},
		Prefs:{get:k=>store.get(k),clear:k=>store.delete(k)} };
	globalThis.PathUtils = {join:(...parts)=>parts.join('/')};
	let reads = 0;
	globalThis.IOUtils = {stat:async()=>{ reads++; return {type:'regular',lastModified:1,size:2}; },
		readUTF8:async()=>JSON.stringify({version:2,revision:'x',stamp:'[1,2]',url})};
	const viewport = Object.assign(new EventTarget(), {isConnected:true});
	const placeholder = {hidden:false}, tools = {querySelector:()=>({})};
	let current;
	const cover = {isConnected:true,dataset:{pdfAttId:'43'},
		querySelector:q=>q === '.zbf-cover-tools' ? tools : q === '.zbf-gal-cover-img' ? current : placeholder,
		prepend(img){ current = img; }};
	const card = {isConnected:true,querySelector:()=>cover};
	const doc = {defaultView:{},createElementNS:()=>Object.assign(new EventTarget(),{
		setAttribute(){},remove(){ if (current === this) current = undefined; }})};
	const board = createViewportCoverHydrator(viewport,doc,'page',true);
	t.after(()=>{board.dispose(); disposePdfCoverService(); delete globalThis.Zotero; delete globalThis.PathUtils; delete globalThis.IOUtils;});
	async function image() {
		for (let i=0; !current && i<100; i++) await new Promise(resolve=>setTimeout(resolve,10));
		assert.ok(current);
		return current;
	}
	board.observeCard(card);
	const old = await image();
	saveChoice(43);
	const replacement = await image();
	assert.notEqual(old,replacement);
	old.dispatchEvent(new Event('load'));
	assert.equal(placeholder.hidden,false);
	old.dispatchEvent(new Event('error'));
	assert.equal(getCachedPdfCoverSync(43),url);
	const before = reads;
	replacement.dispatchEvent(new Event('error'));
	for (let i=0; reads === before && i<100; i++) await new Promise(resolve=>setTimeout(resolve,10));
	assert.ok(reads > before, 'the current image still gets a retry');
	assert.equal(placeholder.hidden,false);
});
