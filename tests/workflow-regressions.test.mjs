import test from 'node:test';
import assert from 'node:assert/strict';
import { executeBatchLookup, splitBatchLookupLines } from '../src/domains/inspector/lookup/citation-batch-lookup.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';
import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';
import { disambiguateDocumentNames } from '../src/domains/word-cite/ipc/session-tracker.ts';
import { extractDirectDocCandidate } from '../src/domains/word-cite/ipc/word-poller-helpers.ts';
import { readOverviewSnapshot } from '../src/domains/word-cite/ipc/overview-reader.ts';
import {
	buildMetadataRemindersModel, clearReminderFieldsCache, DEFAULT_REMINDER_RULE_CONFIG,
} from '../src/domains/word-cite/word-panel/word-cite-reminders-model.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { backupCenter, decodeBundle } from '../src/domains/workspace/store/backup-center.ts';
import { checkBackupSize } from '../src/domains/workspace/store/workspace-backup-codec.ts';

function withGlobal(t, key, value) {
	const was = Object.getOwnPropertyDescriptor(globalThis, key);
	t.after(() => { if (was) Object.defineProperty(globalThis, key, was); else delete globalThis[key]; });
	globalThis[key] = value;
}

test('all batch rows checked, history reverified, ambiguity excluded, duplicates selected once', async () => {
	const lines = splitBatchLookupLines(Array.from({length: 25}, (_, i) => '10.1234/' + i).join('\n'));
	assert.equal(lines.length, 25);
	const elements = [];
	const doc = { createElementNS(_, tag) {
		const el = { tag, style:{}, appendChild(){}, addEventListener(k, fn){this[k]=fn;} };
		elements.push(el);
		return el;
	} };
	const statusDiv = { removeAttribute(){}, appendChild(){} };
	const target = (itemID, source='doi') => ({ itemID, title:'Article', source, score:100 });
	let selected;
	const calls = [];
	const engine = { resolveRich: async (line, {useHistory}) => {
		const i = Number(line.split('/')[1]);
		if (useHistory) return {historyMatched:true, candidates:[target(100,'history-exact')]};
		calls.push(i);
		return {historyMatched:false, candidates: i===24 ? [target(51),target(52)] : i===23 ? [] : [target(i || 1)]};
	} };
	await executeBatchLookup({doc, statusDiv, lines, engine, useHistory:true, skipped:1, onLocate(){},
		onSelectAll:ids=>{selected=ids;}, isActive:()=>true, signal:new AbortController().signal});
	assert.equal(calls.length,25);
	assert.match(elements.find(el=>el.className==='viewflow-lookup-card-head').textContent,/23 \/ 25.*22 unique.*1 short/);
	elements.find(el=>el.textContent?.startsWith('Select Matched')).click();
	assert.deepEqual(selected,Array.from({length:22},(_,i)=>i+1));
});

test('budget recalculated, oldest eligible readers slept in one write, failed unload is skipped', () => {
	let budget=4;
	const attempts=[],writes=[];
	const tabs = new WorkspaceTabController({get:k=>k==='workspace.activeReaderBudget'?budget:true},
		{setSleepingBatch:keys=>{writes.push(keys);return keys.length;}},{});
	const tracked = [0,5,1,3,2,4].map(i=>({tabID:String(i),key:'k'+i,lastViewedAt:i}));
	tabs.buildTrackedTabs=()=>[...tracked,{virtual:true},{sleeping:true}];
	const win={Zotero_Tabs:{selectedID:'0',unload:id=>{attempts.push(id);return id!=='2';}}};
	assert.equal(tabs.sleepExcessTabs(win),2);
	assert.deepEqual(writes,[['k1','k3']]);
	assert.deepEqual(attempts,['1','2','3']);
	budget=0;
	assert.equal(tabs.sleepExcessTabs(win),0);
	budget=6;
	assert.equal(tabs.sleepExcessTabs(win),0);
	budget=2;
	win.Zotero_Tabs.canUnload=id=>id!=='3';
	tracked[2].pinned=true;
	assert.equal(tabs.sleepExcessTabs(win),2);
	assert.deepEqual(writes.at(-1),['k4','k5']);
});

test('opaque Word tokens stay internal, names disambiguate independently of enumeration order', () => {
	assert.equal(extractDirectDocCandidate({docId:'km9TmaMH',documentName:'Draft.docx'}),'Draft.docx');
	assert.equal(extractDirectDocCandidate({docId:'km9TmaMH'}),'');
	const docs=['km9TmaMH','tokenB'].map(sessionID=>({sessionID,path:sessionID}));
	const labels=disambiguateDocumentNames(docs);
	assert.equal(new Set(labels.values()).size,2);
	assert.deepEqual(labels,disambiguateDocumentNames(docs.reverse()));
	for(const name of labels.values()) assert.doesNotMatch(name,/km9TmaMH|tokenB/);
});

test('manual Word reread with an unchanged set reflects reordered fields and leaves session untouched',async t=>{
	withGlobal(t,'Zotero',{Items:{get:id=>({id,isRegularItem:()=>true})}});
	const base={activeSessionID:'A',byItemID:new Map([[1,{ordinal:1}],[2,{ordinal:2}]])};
	const host={isMac:true,Integration:{DocumentData:class{sessionID='A';prefs={fieldType:'Field'};},
		getApplication:()=>({getActiveDocument:()=>({cleanup(){},getDocumentData:()=>'A',
			getFields:()=>[2,1,2].map(id=>({getCode:()=>'ITEM CSL_CITATION '+JSON.stringify({citationItems:[{id}]})}))})})}};
	const result=await readOverviewSnapshot(base,new AbortController().signal,host);
	assert.equal(result.byItemID.get(2).ordinal,1);
	assert.equal(result.byItemID.get(2).occurrences,2);
	assert.equal(base.byItemID.get(2).ordinal,2);
});

test('manuscript review reuses one snapshot, invalidates rules, ignore changes, hydration and item changes', t=>{
	let reads=0,ignored=false,unloaded=true,year='';
	const paper={id:10,key:'I10',libraryID:1,version:1,itemType:'journalArticle',getCreators:()=>[{lastName:'Li'}],
		getField:k=>({title:'One',publicationTitle:'Journal',DOI:'10.1234/a',date:year})[k]||''};
	withGlobal(t,'Zotero',{Items:{get:()=>{reads++;return unloaded?null:paper;}}});
	t.after(()=>clearReminderFieldsCache());
	const snap={activeSessionID:'a',byItemID:new Map([[10,{itemID:10,ordinal:1}]])};
	const view=(revision=0,strict=false)=>buildMetadataRemindersModel({snap,zh:true,selectedItems:[],
		expanded:false,filter:'active',isIgnored:()=>ignored,ignoreRevision:revision,
		rules:{...DEFAULT_REMINDER_RULE_CONFIG,strictOnlineFirst:strict}});
	assert.equal(view().headerBadgeTone,'neutral');
	unloaded=false;
	assert.equal(view().activeCount,1);
	for(let i=0;i<30;i++) assert.equal(view().activeCount,1);
	assert.equal(reads,2);
	ignored=true;
	assert.equal(view(1).ignoredCount,1);
	ignored=false;
	assert.equal(view(2).activeCount,1);
	year='2026';
	clearReminderFieldsCache([10]);
	assert.equal(view(2).activeCount,0);
	assert.equal(view(2,true).activeCount,1);
});

test('annotation search defers page parsing, narrows completed scans and cancels superseded ones', async t=>{
	let positions=0,scans=0,reads=0;
	const annotations=Array.from({length:600},(_,i)=>({get annotationText(){reads++;return 'alpha '+i;},
		get annotationPosition(){positions++;return '{"pageIndex":3}';}}));
	const attachment={getAnnotations:()=>{scans++;return annotations;}};
	withGlobal(t,'Zotero',{Items:{get:()=>attachment}});
	const win={Zotero_Tabs:{_tabs:[{id:'paper',type:'reader',data:{itemID:1}}]}};
	const engine=new WorkspaceSpotlightEngine({get:k=>k==='workspace.annotationSearch'},{},{});
	const query=(s,ac=new AbortController())=>engine.queryAnnotations(s,win,1,ac.signal);
	assert.deepEqual(await query('@absent'),[]);
	assert.deepEqual(await query('@absent-more'),[]);
	assert.equal(scans,1);
	assert.equal(positions,0);
	annotations.push({annotationText:'absent-more',annotationPosition:'{"pageIndex":3}'});
	engine.annotationCache.clear();
	assert.equal((await query('@absent-more p.4')).length,1);
	assert.equal((await query('@alpha')).length,41);
	assert.equal((await query('@alpha 599')).length,1);
	const ac=new AbortController();
	reads=0;
	const job=query('@unmatched',ac);
	ac.abort();
	assert.deepEqual(await job,[]);
	assert.ok(reads>0 && reads<600);
});

test('large workspace exports and restores a checked JSON file above 32 MiB, preserving the recovery copy',async t=>{
	const store=new WorkspaceStateStore({get:()=>''});
	const files=new Map(),names=['bundle.json','bundle.json','recovery.json'];
	// Explicitly model an empty, readable profile. Missing IOUtils means the
	// research cache is unavailable, and must block backup instead.
	withGlobal(t,'IOUtils',{
		exists:async p=>files.has(p),readUTF8:async p=>files.get(p),
		writeUTF8:async (p,s)=>files.set(p,s)
	});
	class Picker {returnOK=0;modeOpen=0;modeSave=1;init(){} async show(){this.file=names.shift();return 0;}}
	withGlobal(t,'ChromeUtils',{importESModule:()=>({FilePicker:Picker})});
	withGlobal(t,'Zotero',{File:{putContentsAsync:async(p,s)=>files.set(p,s),getContentsAsync:async p=>files.get(p)}});
	const win={crypto:globalThis.crypto,TextEncoder,alert(){},prompt:()=> '3'};
	const text='a'.repeat(32*1024*1024)+'end';
	store.state.remarks['item:2']='河流 🌊'.repeat(512);
	store.state.remarks['item:1']=text;
	await backupCenter(win,store,false);
	const exported=files.get('bundle.json');
	assert.match(exported.slice(0,90),/"version":2/);
	assert.ok(exported.length>32*1024*1024);
	assert.equal(JSON.parse((await decodeBundle(exported,win)).notes).state.remarks['item:1'],text);
	await assert.rejects(decodeBundle(exported.replace('aaaaend','aaaxend'),win),/checksum/);
	assert.throws(()=>checkBackupSize(128*1024*1024+1,win),/128 MiB/);
	store.state.remarks={'item:1':'before'};
	store.notesCache.flushNow=async()=>true;
	store.notesCache.scheduleSave=()=>{};
	await backupCenter(win,store,true);
	assert.equal(store.state.remarks['item:1'].length,text.length);
	assert.ok(store.state.remarks['item:1']===text);
	assert.equal(store.state.remarks['item:2'],'河流 🌊'.repeat(512));
	assert.equal(JSON.parse((await decodeBundle(files.get('recovery.json'),win)).notes).state.remarks['item:1'],'before');
});

test('missing research cache access blocks backup without creating an empty replacement',async t=>{
	const store=new WorkspaceStateStore({get:()=>''});
	let writes=0;
	class Picker {returnOK=0; modeSave=1; init(){} async show(){this.file='unchecked.json';return 0;}}
	withGlobal(t,'ChromeUtils',{importESModule:()=>({FilePicker:Picker})});
	withGlobal(t,'IOUtils',undefined);
	withGlobal(t,'Zotero',{File:{putContentsAsync:async()=>{writes++;}}});
	await assert.rejects(backupCenter({crypto:globalThis.crypto,TextEncoder},store,false),/Research records could not be read safely/);
	assert.equal(writes,0);
});
