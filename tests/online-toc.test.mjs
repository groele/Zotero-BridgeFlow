import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTocDoi, pmcMatch, pmcGraphic, markedGraphic, publisherPage } from '../src/services/toc-sources.ts';
import { fetchGraphic, imageKind, tocPaper, waitTocOperation } from '../src/services/toc-fetch.ts';

test('detached window during listener cleanup preserves the original outcome', {timeout: 3000}, async () => {
  const signal = {aborted:false, addEventListener(){}, removeEventListener(){throw Error('detached');}};
  assert.equal(await waitTocOperation(signal, async () => 'done'), 'done');
  await assert.rejects(waitTocOperation(signal, async () => {throw Error('download failed');}), /download failed/);
});
import { resetTocJobs, resolveToc } from '../src/services/toc-service.ts';
import { clearPdfCoverCache } from '../src/services/pdf-cover-service.ts';
import { readTocOptions } from '../src/domains/visual-notes/gallery/gallery-toc.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';

const doi = '10.1039/d1ra08255h';
const page = 'https://pubs.rsc.org/en/content/articlelanding/2022/ra/d1ra08255h';
const meta = '<meta name="citation_doi" content="10.1039/D1RA08255H">';
const paper = {id:51,libraryID:2,key:'ABC',doi,url:page,snapshots:[]};
const opts = {online:true,auto:true,publisher:false,preferWeb:false,snapshots:true,cache:false};
const signal = () => new AbortController().signal;
const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(80);
const doc = fetch => ({defaultView:{URL,AbortController,TextDecoder,Uint8Array,fetch}});
const blank = () => new Response('{"resultList":{"result":[]}}');
test.afterEach(resetTocJobs);

test('TOC options default to local extraction only and are inactive for figure/page modes', () => {
	const prefs = {get:key=>PREF_SCHEMA[key].defaultValue};
	assert.deepEqual(readTocOptions(prefs), {...opts,online:false,cache:true});
	for(const mode of ['page','figure']) {
		assert.equal(readTocOptions({get:k=>k.endsWith('coverSource')?mode:true}), undefined);
	}
});

test('DOI matching cannot select another paper, a non-OA hit or a malformed identifier', () => {
	assert.equal(normalizeTocDoi('https://doi.org/10.1039/D1RA08255H'),doi);
	for(const bad of ['file:///x','10.1021/../../x',doi+'?token=x',doi+' #']) assert.equal(normalizeTocDoi(bad),'');
	const rows = [{doi:'10.1039/no',isOpenAccess:'Y',pmcid:'PMC1'}, {doi,isOpenAccess:'N',pmcid:'PMC2'},
		{doi,isOpenAccess:'Y',pmcid:'PMC1/../x'}];
	const records = () => JSON.stringify({resultList:{result:rows}});
	assert.equal(pmcMatch(records(),doi),undefined);
	rows.push({doi,isOpenAccess:'Y',pmcid:'PMC8965659'});
	assert.equal(pmcMatch(records(),doi),'PMC8965659');
});

test('JATS graphics must belong to the correct article version and an explicit abstract', () => {
	const fields = {doi,pmcid:'PMC8965659','pmcid-ver':'PMC8965659.1'};
	let type = 'toc', file = 'd1ra08255h-ga.jpg';
	const abstract = {getAttribute:()=>type,querySelectorAll:()=>[{getAttributeNS:()=>file}]};
	const front = {querySelector:s=>({textContent:fields[s.split('"')[1]]}),querySelectorAll:()=>[abstract]};
	const parser = {parseFromString:xml=>{assert.ok(!xml.includes('DOCTYPE'));return {querySelector:s=>s==='parsererror'?null:front};}};
	const read = () => pmcGraphic('<!DOCTYPE article SYSTEM "x"><article/>','PMC8965659',doi,parser);
	assert.equal(read(),'https://pmc-oa-opendata.s3.amazonaws.com/PMC8965659.1/d1ra08255h-ga.jpg');
	type='summary';assert.equal(read(),undefined);
	type='graphical';file='../private.jpg';assert.equal(read(),undefined);
	file='ok.png'; fields['pmcid-ver']='PMC123.1';assert.equal(read(),undefined);
	assert.equal(pmcGraphic('<!ENTITY evil>','PMC8965659',doi,parser),undefined);
});

test('publisher URLs strip tracking, reject arbitrary domains and require an exact DOI and TOC marker', () => {
	assert.equal(publisherPage({...paper,url:page+'?key=abc#part'},URL),page);
	assert.equal(publisherPage({...paper,url:'https://evil.example/doi/'+doi},URL),undefined);
	assert.equal(publisherPage({...paper,doi:'10.1021/test',url:''},URL),'https://pubs.acs.org/doi/10.1021/test');
	const pic = '<h2>Graphical abstract</h2><figure><img data-src="/toc.png"></figure>';
	assert.equal(markedGraphic(meta+pic,doi,page,URL),'https://pubs.rsc.org/toc.png');
	assert.equal(markedGraphic(meta+pic,'10.1039/other',page,URL),undefined);
	assert.equal(markedGraphic(pic,doi,page,URL),undefined);
	for(const bad of ['file:///private','https://pubs.rsc.org.evil.example/x','https://localhost/x','/logo.png','http://pubs.rsc.org/x','/a.svg','javascript:alert(1)']) {
		assert.equal(markedGraphic(meta+pic.replace('/toc.png',bad),doi,page,URL),undefined);
	}
	for(const bad of ['<meta property="og:image" content="/x.jpg">','<img alt="Fig. 1" src="/x.jpg">','<!--'+pic+'-->','<script>'+pic+'</script>']) {
		assert.equal(markedGraphic(meta+bad,doi,page,URL),undefined);
	}
});

test('local snapshots only accept inline raster graphics and skip other attachments', t => {
	const tag = '<img alt="TOC Graphic" src="'+jpeg+'">';
	assert.equal(markedGraphic(tag,doi),jpeg);
	assert.equal(markedGraphic(tag.replace(jpeg,'https://pubs.rsc.org/x.jpg'),doi),undefined);
	assert.equal(markedGraphic(meta+tag,'10.1039/no'),undefined);
	assert.equal(imageKind(new Uint8Array([255,216,255,0])),'image/jpeg');
	assert.equal(imageKind(new TextEncoder().encode('<svg/>')),undefined);
	const items = [{libraryID:1,key:'ABCD',getField:k=>k==='DOI'?doi:'',getAttachments:()=>[1,2,3]},
		{attachmentContentType:'text/html'},{attachmentContentType:'application/pdf'},{deleted:true,attachmentContentType:'text/html'}];
	globalThis.Zotero={Items:{get:i=>items[i]}};
	t.after(()=>{delete globalThis.Zotero;});
	assert.deepEqual(tocPaper(0).snapshots,[1]);
	assert.deepEqual(tocPaper(0,false).snapshots,[]);
});

test('manual-only mode never sends requests on view, concurrent requests share work, failures cool down',async()=>{
	const calls=[];
	const d=doc(async(url,config)=>{calls.push({url,config});return blank();});
	for(const settings of [{...opts,auto:false},{...opts,online:false}]) {
		await resolveToc(d,paper,settings,signal(),'visible');
	}
	assert.equal(calls.length,0);
	const run=()=>resolveToc(d,paper,opts,signal(),'batch');
	await Promise.all([run(),run()]);
	await run();
	assert.equal(calls.length,1);
	assert.ok(calls[0].url.includes(encodeURIComponent('DOI:'+doi)));
	assert.equal(calls[0].config.credentials,'omit');
	assert.equal(calls[0].config.redirect,'error');
	assert.equal(calls[0].config.referrerPolicy,'no-referrer');
	await resolveToc(d,paper,opts,signal(),'refresh');
	assert.equal(calls.length,2);
});

test('publisher fallback is opt-in, requests only a validated URL and rejects fake image bytes', async()=>{
	const calls=[];
	const d=doc(async url=>{
		calls.push(url);
		if(url===page)return new Response(meta+'<img alt="Graphical abstract" src="/toc.jpg">');
		return blank();
	});
	assert.equal(await fetchGraphic(d,paper,signal(),false),undefined);
	assert.equal(calls.length,1);
	assert.equal(await fetchGraphic(d,paper,signal(),true),undefined);
	assert.deepEqual(calls.slice(2),[page,'https://pubs.rsc.org/toc.jpg']);
});

test('cancelling one subscriber keeps shared work alive and cancelling all aborts transport',async()=>{
	const a=new AbortController(),b=new AbortController();
	let request,started;
	const launch=new Promise(resolve=>{started=resolve;});
	const d=doc((url,config)=>new Promise((resolve,reject)=>{
		request=config.signal;started();
		request.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
	}));
	const results=[a,b].map(c=>resolveToc(d,paper,opts,c.signal,'visible'));
	await launch;
	a.abort();assert.equal(request.aborted,false);
	b.abort();assert.equal(request.aborted,true);
	assert.deepEqual(await Promise.all(results),[undefined,undefined]);
});

test('separate snapshot and online cache slots respect preference changes, library identity and cache clearing',async t=>{
	const disk=new Map();
	globalThis.Zotero={DataDirectory:{dir:'data'}};
	globalThis.PathUtils={join:(...parts)=>parts.join('/')};
	globalThis.IOUtils={readUTF8:async path=>disk.get(path.split('/').pop()),getChildren:async()=>Array.from(disk.keys()),remove:async path=>disk.delete(path)};
	t.after(()=>{delete globalThis.Zotero;delete globalThis.IOUtils;delete globalThis.PathUtils;});
	const put=(key,revision,ids)=>disk.set('2-ABC_toc'+key+'-720.json',JSON.stringify({version:2,revision,stamp:JSON.stringify([doi,ids]),url:jpeg}));
	put('snap','snapshot',[4]);put('web','pmc',null);
	disk.set('notes.json','keep');
	let n=0;
	const d=doc(async()=>{n++;return blank();});
	const run=(changes={},item={...paper,snapshots:[4]})=>resolveToc(d,item,{...opts,auto:false,cache:true,...changes},signal(),'visible');
	assert.equal((await run()).source,'snapshot');
	assert.equal((await run({preferWeb:true})).source,'pmc');
	assert.equal((await run({snapshots:false},paper)).source,'pmc');
	assert.equal(await run({}, {...paper,libraryID:5}),undefined);
	assert.equal(await run({}, {...paper,doi:'10.1039/no'}),undefined);
	assert.equal(await clearPdfCoverCache(),true);
	assert.deepEqual([...disk.keys()],['notes.json']);
	assert.equal(await run(),undefined);
	assert.equal(n,0);
});

test('TOC replacement commits only the latest decoded image and preserves the old one on error', async () => {
	const { stageTocImage } = await import('../src/domains/visual-notes/gallery/gallery-toc.ts');
	const old = {};
	let visible = old;
	const state = { cover:{isConnected:true,querySelector:()=>visible,prepend:img=>{visible=img;}},button:{title:'old'} };
	old.remove = ()=>{ visible = undefined; };
	const stage = title => {
		const img = {title,hidden:true};
		stageTocImage(state,img,'retry',()=>true);
		return img;
	};
	const broken = stage('broken');
	broken.onerror();
	assert.equal(visible,old);
	assert.equal(state.button.title,'old');
	const stale = stage('stale'), next = stage('new');
	stale.onload();
	assert.equal(visible,old);
	next.onload();
	assert.equal(visible,next);
	assert.equal(next.hidden,false);
	assert.equal(state.button.title,'new · retry');
});
