import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskPool } from '../src/services/task-pool.ts';
import { encodeBundle, decodeBundle } from '../src/domains/workspace/store/backup-center.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { getActiveRatingsCache } from '../src/services/item-ratings-cache.ts';
import { fileMembers } from '../src/domains/daily-folder/filing.ts';

test('task pool prioritizes interactive work, continues after rejection and cancels queued tasks', async () => {
	const pool = new TaskPool(1);
	const order = [];
	const cancel = new AbortController();
	const outcomes = await Promise.allSettled([
		pool.submit(async () => { order.push(1); throw Error('test'); }),
		pool.submit(async () => order.push(3)),
		pool.submit(async () => order.push(2), 10),
		pool.submit(async () => order.push(4), 0, cancel.signal),
		Promise.resolve().then(() => cancel.abort()),
	]);
	assert.deepEqual(order,[1,2,3]);
	assert.equal(outcomes[3].status,'rejected');
});

test('bundle roundtrip, checksum failure and invalid schema', async () => {
	const store = new WorkspaceStateStore({get: () => ''});
	const data = { layout: store.exportJson(), reading: store.exportReadingJson(), notes: store.exportBriefNotesJson(),
		ratings: getActiveRatingsCache().exportJson(), research: JSON.stringify(store.research.value) };
	const text = await encodeBundle(data,globalThis);
	assert.deepEqual(await decodeBundle(text,globalThis),data);
	await assert.rejects(decodeBundle(text.replace('ratings','ratingz'),globalThis));
	await assert.rejects(decodeBundle(await encodeBundle({...data,notes:'{}'},globalThis),globalThis));
});

test('filing reports lock failure and preserves membership on retry', async () => {
	let saved = false, member = false;
	const item = { id: 8, libraryID: 2, inCollection: () => member, addToCollection: () => member=true,
		removeFromCollection: () => member=false, saveTx: async () => { if (!saved) throw Error('lock'); } };
	assert.deepEqual(await fileMembers([item],5,2),{added:0,failed:[8]});
	assert.equal(member,false);
	saved=true;
	assert.deepEqual(await fileMembers([item],5,2),{added:1,failed:[]});
	assert.deepEqual(await fileMembers([item],5,2),{added:0,failed:[]});
});

import { makeEvidence, searchPapers, csv } from '../src/domains/workspace/research/sources.ts';
test('closed PDF search retains physical page, stable source and quoted CSV',async()=>{
	const paper={id:1,key:'BOOK',libraryID:1,getField:()=> 'ReS2'};
	const ann={id:3,key:'ANNOT',libraryID:1,annotationPosition:'{"pageIndex":5}',annotationText:'=SHG, "test"'};
	const pdf={id:2,key:'PDF',libraryID:1,getAnnotations:()=>[ann]};
	const {out}=await searchPapers([paper],{pdfs:()=>[pdf]},{getItemRemark:()=>''},'res2 shg',new AbortController().signal,()=>{});
	assert.equal(out[0].page,'6');
	assert.equal(out[0].annotation,'1:ANNOT');
	assert.equal(out[0].attachment,'1:PDF');
	assert.ok(csv(out).includes(String.fromCharCode(39)+'=SHG'));
	assert.equal(makeEvidence('P',paper).item,'1:BOOK');
});

import { coverage, inspectCitations } from '../src/domains/workspace/research/writing.ts';
import { AnnotationIndex } from '../src/domains/workspace/research/sources.ts';
test('document audit normalizes DOIs and counts distinct evidence per section',()=>{
	const papers=[1,2].map(id=>({id,key:String(id),libraryID:1,getField:k=>k==='DOI'?(id===1?'https://doi.org/10.1/ABC':'10.1/abc'):'Paper'}));
	const api={byId:id=>papers[id-1],find:ref=>papers[Number(ref.split(':')[1])-1],pdfs:()=>[]};
	const session={byItemID:new Map([[1,{ordinal:1}],[2,{ordinal:2}]])};
	assert.ok(inspectCitations(session,api).every(row=>row.issues.includes('duplicate')));
	const row={item:'1:1',section:'Results'};
	assert.deepEqual(coverage([row,row,{item:'1:9',section:'Results'}],api,session),[{section:'Results',total:2,cited:1,missing:1}]);
});
test('annotation index reuses unchanged papers and invalidates annotation parents',()=>{
	let reads=0;
	const api={pdfs:()=>{reads++;return [{id:2,getAnnotations:()=>[{id:3,annotationText:'proof'}]}];}};
	const paper={id:1};
	const index=new AnnotationIndex();
	index.read(paper,api);index.read(paper,api);
	assert.equal(reads,1);
	index.invalidate([3]);index.read(paper,api);
	assert.equal(reads,2);
});

import {galleryTones} from '../src/domains/visual-notes/gallery/gallery-tones.ts';
test('gallery palette follows item identity when the virtual viewport sorts and filters',()=>{
	const doc={};
	const items=Array.from({length:100},(_,i)=>({itemID:i*7}));
	const palette=galleryTones(doc,items);
	const before=items.map(i=>palette.get(i.itemID));
	for(let i=0;i<95;i++) assert.equal(new Set(before.slice(i,i+6)).size,6);
	const sorted=galleryTones(doc,items.slice().reverse());
	assert.deepEqual(items.map(i=>sorted.get(i.itemID)),before);
	assert.equal(galleryTones(doc,[items[14]]).get(98),before[14]);
});

import { readFileSync } from 'node:fs';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';
import { researchCommands } from '../src/domains/workspace/research-commands.ts';
test('all boolean preferences have controls and all new controls have bilingual labels',()=>{
	const markup=readFileSync('prefs.xhtml','utf8');
	for(const [key,def] of Object.entries(PREF_SCHEMA)) if(typeof def.defaultValue==='boolean')
		assert.ok(markup.includes('preference="extensions.zotero.bridgeflow.'+key+'"'),key);
	for(const locale of ['en-US','zh-CN']){
		const ftl=readFileSync('locale/'+locale+'/zotero-bridgeflow.ftl','utf8');
		for(const [,id] of markup.matchAll(/data-l10n-id="(zbf-option-[^"]+)"/g)) assert.ok(ftl.includes(id+' ='),id);
	}
});
test('disabled commands disappear independently and restore without restarting',()=>{
	const disabled=new Set();
	let commands;
	const off=researchCommands({prefs:{get:key=>!disabled.has(key),observeKeys:()=>()=>{}},
		commands:{register:def=>{commands=def;return ()=>{};}}},{});
	const ids=()=>commands.build({},null).map(c=>c.id);
	assert.equal(ids().length,5);
	assert.ok(ids().includes('cmd:research-desk'));
	disabled.add('workspace.research.search');
	assert.equal(ids().length,4);
	disabled.add('workspace.research.enable');
	assert.equal(ids().length,3);
	disabled.add('workspace.localBackup');disabled.add('workspace.noteHistory');
	assert.deepEqual(ids(),[]);
	disabled.clear();
	assert.equal(ids().length,5);off();
});
