import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { connectFlowNetwork, disconnectFlowNetwork, runFlowNetwork } from '../src/services/flowNetwork.ts';
import { resolveToc, resetTocJobs } from '../src/services/toc-service.ts';

const origin = 'https://www.ebi.ac.uk';
const paper = {id: 7, libraryID: 1, key:'T7', doi: '10.1234/test', url:'', snapshots:[]};
const settings = {auto:true, snapshots:false, online:true, preferWeb:true, publisher:false, cache:false};
const empty = () => new Response('{"resultList":{"result":[]}}');
let now = Date.now();

function fixture(t, fetch) {
	const host = {};
	connectFlowNetwork(host, 'BridgeFlow');
	now += 3600_000;
	t.mock.timers.enable({apis:['setTimeout','Date'],now});
	t.after(() => {resetTocJobs();disconnectFlowNetwork();});
	const d = {defaultView:{URL,AbortController,Uint8Array,TextDecoder,fetch}};
	const begin = (signal = new AbortController().signal) => resolveToc(d,paper,settings,signal,'visible');
	const advance = async ms => {await tick(); t.mock.timers.tick(ms); await tick();};
	return { state: host.ZoteroFlowNetworkV1, begin, advance };
}

test('a departing subscriber returns immediately while another owns the transport', async t => {
	const gate = Promise.withResolvers();
	const f = fixture(t, () => gate.promise);
	const a = new AbortController(), b = new AbortController();
	const first = f.begin(a.signal), second = f.begin(b.signal);
	await f.advance(0);
	assert.equal(f.state.active.length,1);
	a.abort();
	assert.equal(await Promise.race([first.then(()=>true),tick().then(()=>false)]),true);
	assert.equal(f.state.active.length,1);
	gate.resolve(empty());
	await second;
	assert.equal(f.state.active.length,0);
});

for (const stage of ['fetch','read']) {
	test('20s timeout frees a permit after a stalled '+stage+' and admits another request', async t => {
		let attempts = 0, cancelled = 0;
		const never = new Promise(()=>{});
		const f = fixture(t, () => {
			if (++attempts > 1) return Promise.resolve(empty());
			if (stage === 'fetch') return never;
			return Promise.resolve({status:200,ok:true,headers:new Headers(),body:{getReader:()=>({
				read:()=>never, cancel:()=>{cancelled++;return never;},
			})}});
		});
		const first = f.begin();
		await f.advance(0);
		assert.equal(f.state.active.length,1);
		await f.advance(20000);
		assert.equal(f.state.active.length,0);
		assert.equal(cancelled,stage==='read'?1:0);
		assert.equal(await first,undefined);
		const again = f.begin();
		await f.advance(0);
		await again;
		assert.equal(attempts,2);
		await f.begin();
		assert.equal(attempts,2,'a successful empty search still cools down');
	});
}

for(const status of [429,503]) {
	test('retry after '+status+' expires without installing a missing-image cache entry', async t => {
		let attempts = 0;
		const f = fixture(t, async () => ++attempts === 1 ? new Response('busy',{status,headers:{'Retry-After':'2'}}) : empty());
		const first = f.begin();await f.advance(0);await first;
		const cooling = f.begin();await f.advance(700);await cooling;
		assert.equal(attempts,1);
		await f.advance(1400);
		const again = f.begin();await f.advance(0);await again;
		assert.equal(attempts,2);
		assert.equal(f.state.active.length,0);
	});
}

test('full shared origin queue rejects without pretending the paper has no image', async t => {
	let calls = 0;
	const f = fixture(t, async()=>{calls++;return empty();});
	const gate=Promise.withResolvers();
	const occupied=Array.from({length:36},()=>runFlowNetwork(origin,undefined,Date.now()+5000,()=>gate.promise));
	assert.equal(f.state.active.length,4);assert.equal(f.state.pending.length,32);
	const first=f.begin();await f.advance(0);await first;
	assert.equal(calls,0);assert.ok(f.state.rejected>0);
	gate.resolve();await Promise.all(occupied);
	const retry=f.begin();await f.advance(700);await retry;
	assert.equal(calls,1);assert.equal(f.state.active.length,0);
});

test('broken response and parse errors are retried after throttling, only a clean miss is cached',async t=>{
	let attempts=0;
	const f=fixture(t,async()=>{
		if(++attempts===1)throw Error('transport');
		if(attempts===2)return new Response('{');
		return empty();
	});
	for(const ms of [0,700,700]){
		const run=f.begin();await f.advance(ms);await run;
	}
	await f.begin();
	assert.equal(attempts,3);assert.equal(f.state.active.length,0);
});
