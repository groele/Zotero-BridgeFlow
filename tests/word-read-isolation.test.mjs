import test from 'node:test';
import assert from 'node:assert/strict';
import { readOverviewSnapshot } from '../src/domains/word-cite/ipc/overview-reader.ts';
import { lockWordRead, runWordCommand } from '../src/domains/word-cite/ipc/word-command.ts';
import { openWordFieldReader } from '../src/domains/word-cite/ipc/word-field-reader.ts';

const code = 'ADDIN ZOTERO_ITEM CSL_CITATION {"citationItems":[{"id":11}]}';
const base = { activeSessionID: 'same-session', activeDocumentName: 'Draft.docx', byItemID: new Map() };
const never = () => new Promise(() => {});
function setup() {
	const events = [];
	const doc = {
		documentName: 'Draft.docx',
		getDocumentData: () => 'Field',
		getFields() { events.push('fields'); return [{ getCode: () => code }]; },
		cleanup() { events.push('cleanup'); }, complete() { events.push('complete'); },
	};
	const app = { getActiveDocument: () => doc };
	const Integration = {
		DocumentData: class {
			sessionID = base.activeSessionID;
			constructor(value) {
				this.prefs = { fieldType: value === 'Bookmark' ? value : 'Field', delayCitationUpdates: value === 'delayed' };
			}
		},
		getApplication: () => app,
	};
	const host = { isMac: true, Integration };
	const read = (ctrl = new AbortController()) => readOverviewSnapshot(base, ctrl.signal, host);
	return { events, doc, app, host, read, Integration };
}

function replace(t, name, value) {
	const original = Object.getOwnPropertyDescriptor(globalThis, name);
	Object.defineProperty(globalThis, name, { value, configurable: true });
	t.after(() => {
		if (original) Object.defineProperty(globalThis, name, original);
		else delete globalThis[name];
	});
}

test('same session but another manuscript is rejected both before and after field enumeration', async () => {
	const f = setup();
	f.doc.documentName = 'Reply.docx';
	await assert.rejects(f.read(), {reason:'different'});
	assert.deepEqual(f.events, ['cleanup','complete']);
	f.doc.documentName = 'Draft.docx';
	f.doc.getFields = () => {
		f.doc.documentName = 'Copy.docx';
		return [{getCode: () => code}];
	};
	await assert.rejects(f.read(), {reason:'different'});
	assert.deepEqual(f.events, ['cleanup','complete','cleanup','complete']);
});

test('mid-read field type and delayed-update transitions cannot publish a stale snapshot', async () => {
	for (const second of ['Bookmark','delayed']) {
		const f = setup();
		let reads = 0;
		f.doc.getDocumentData = () => reads++ ? second : 'Field';
		await assert.rejects(f.read(), {reason:'changed'});
		assert.equal((await f.read()).totalCitedCount,1);
	}
});

test('partial or malformed field data rejects the whole read and valid format switches are retained', async () => {
	const f = setup();
	for (const invalid of [
		code + ' trailing JSON {', code + ' corrupted', code.replace('CSL_CITATION','BROKEN'),
		'ZOTERO_ITEM CSL_CITATION {"citationItems":[{"uris":[],"itemData":{}}]}',
		'ITEM CSL_CITATION {"citationItems":[{"id":false}]}', null,
	]) {
		f.doc.getFields = () => [{getCode:()=>code},{getCode:()=>invalid}];
		await assert.rejects(f.read(), {reason:'invalid'});
	}
	f.doc.getFields = () => [{getCode:()=>code+' \\* MERGEFORMAT'}];
	assert.equal((await f.read()).totalCitedCount,1);
});

test('an interrupted adapter call releases the shared read/write lock and ignores an old unlock', {timeout:2000}, async t => {
	const f = setup();
	f.Integration.Interface = class { refresh() {} };
	f.Integration.execCommand = () => {throw Error('unexpected write');};
	replace(t,'Zotero',f.host);
	const ctrl = new AbortController();
	let observed;
	const entered = new Promise(resolve=>{observed=resolve;});
	const normal = f.doc.getFields;
	f.doc.getFields = () => {observed(); return never();};
	const pending = f.read(ctrl);
	await entered;
	assert.equal(await runWordCommand({},'refresh',async()=>{}),'busy');
	await assert.rejects(f.read(), {reason:'busy'});
	ctrl.abort();
	await assert.rejects(pending,{reason:'changed'});
	assert.deepEqual(f.events,['cleanup','complete']);
	const old = lockWordRead(f.Integration);
	old();
	const current = lockWordRead(f.Integration);
	old();
	assert.equal(lockWordRead(f.Integration),undefined);
	current();
	f.doc.getFields = normal;
	assert.equal((await f.read()).totalCitedCount,1);
});

test('a document arriving after cancellation is only cleaned up', {timeout:2000}, async () => {
	const f = setup(), ctrl = new AbortController();
	let ready;
	f.app.getActiveDocument = () => new Promise(resolve=>{ready=resolve;});
	const pending = f.read(ctrl);
	ctrl.abort();
	await assert.rejects(pending,{reason:'changed'});
	ready(f.doc);
	await new Promise(resolve=>setImmediate(resolve));
	assert.deepEqual(f.events,['cleanup','complete']);
});

test('Windows helper reports subject switches and interrupted field scans without exposing the path', async t => {
	const f = setup();
	f.host.isWin = true;
	f.host.isMac = false;
	const messages = [], sent = [];
	let killed = 0, started = 0;
	const proc = {
		stdin:{write:async text=>sent.push(text.trim()),close:async()=>{}},
		stdout:{readUint32:async()=>100,readJSON:async()=>messages.shift()},
		kill:async()=>{killed++;},
	};
	const runtime = { Services:{env:{get:()=> 'C:\\Windows'}}, ChromeUtils:{importESModule:()=>({
		Subprocess:{call:async opts=>{
			started++;
			const script = opts.arguments.at(-1);
			assert.match(script,/\$active\.FullName -cne \$source/);
			assert.match(script,/\$seen -ne \$count/);
			assert.doesNotMatch(script,/\.Save\(|\.ShowRevisions\s*=|\.Update\(|\.Activate\(/);
			assert.doesNotMatch(script,/Send-WordData[^\n]*\.FullName/);
			return proc;
		}},
	})}};
	replace(t,'Services',runtime.Services);
	replace(t,'ChromeUtils',runtime.ChromeUtils);
	const metadata = {name:'Draft.docx',data:'Field'};
	messages.push({...metadata,name:'Other.docx'});
	await assert.rejects(f.read(), {reason:'different'});
	assert.deepEqual(sent,['metadata']);
	messages.push(metadata,{changed:true});
	await assert.rejects(f.read(), {reason:'different'});
	messages.push(metadata,[code],{changed:true});
	await assert.rejects(f.read(), {reason:'different'});
	messages.push(metadata,[code],metadata);
	assert.equal((await f.read()).byItemID.get(11).occurrences,1);
	assert.equal(killed,4);
	const ctrl = new AbortController();
	ctrl.abort();
	await assert.rejects(openWordFieldReader(ctrl.signal,runtime));
	assert.equal(started,4);
});
