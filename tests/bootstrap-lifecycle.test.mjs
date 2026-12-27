import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { CopyHistoryBridge } from '../src/bridges/copy-history-bridge.ts';

const source = readFileSync(new URL('../bootstrap.js', import.meta.url), 'utf8');
const info = { rootURI: 'resource://bridgeflow/', id: 'bridgeflow@groele', version: 'test' };
const turn = () => new Promise(resolve => setImmediate(resolve));

function host({ start, stop, register } = {}) {
	const calls = [], errors = [];
	let next = 0;
	const Zotero = {
		logError: e => errors.push(String(e)),
		PreferencePanes: {
			register: () => register ? register(next) : 'pane-' + next,
			unregister: id => calls.push('unregister:' + id),
		},
		ftl: { addResourceIds: () => calls.push('add'), removeResourceIds: () => calls.push('remove') },
	};
	const ctx = { Zotero, Cu: {}, APP_SHUTDOWN: 2, ADDON_DISABLE: 4, Services: {
		obs: { notifyObservers: (_, topic) => calls.push(topic) },
		scriptloader: { loadSubScript() {
			const id = ++next;
			Zotero.zoterobridgeflow ??= {
				id, init: () => calls.push('init:' + id),
				start() { calls.push('start:' + id); return start?.(id); },
				shutdown() { calls.push('stop:' + id); return stop?.(id); },
			};
		} },
	} };
	runInNewContext(source, ctx);
	return { ctx, Zotero, calls, errors };
}

test('a failed startup releases its own pane and Fluent resources and can retry', async () => {
	const {ctx, Zotero, calls, errors} = host({start(id) {if(id===1) throw Error('failed start');}});
	await assert.rejects(ctx.startup(info), /failed start/);
	assert.deepEqual(calls, ['init:1','add','start:1','stop:1','remove','unregister:pane-1']);
	assert.equal(Zotero.zoterobridgeflow, undefined);
	await ctx.startup(info);
	assert.equal(Zotero.zoterobridgeflow.id, 2);
	await ctx.shutdown({},4);
	assert.equal(calls.at(-1),'startupcache-invalidate');
	assert.deepEqual(errors, []);
});

test('rapid reload waits for the previous write barrier and coalesces duplicate calls', async () => {
	const wait = Promise.withResolvers();
	const {ctx, Zotero, calls, errors} = host({stop: id => id===1 && wait.promise});
	await Promise.all([ctx.startup(info),ctx.startup(info)]);
	const closing = ctx.shutdown({},4);
	assert.equal(ctx.shutdown({},4),closing);
	const opening = ctx.startup(info);
	await turn();
	assert.deepEqual(calls,['init:1','add','start:1','stop:1']);
	wait.resolve();
	await Promise.all([closing,opening]);
	assert.equal(Zotero.zoterobridgeflow.id,2);
	assert.deepEqual(calls.slice(4),['remove','unregister:pane-1','startupcache-invalidate','init:2','add','start:2']);
	await ctx.shutdown({},4);
	assert.deepEqual(errors,[]);
});

test('a late pane registration cannot unregister the reused identifier of a subsequent generation', async () => {
	const delayed=Promise.withResolvers();
	const {ctx,calls}=host({register:id=>id===1?delayed.promise:'shared'});
	await ctx.startup(info);
	await ctx.shutdown({},4);
	await ctx.startup(info);
	delayed.resolve('shared');
	await turn();
	assert.ok(!calls.includes('unregister:shared'));
	await ctx.shutdown({},4);
	assert.equal(calls.filter(x=>x==='unregister:shared').length,1);
});

test('shutdown before host readiness cancels startup and preserves a replacement global', async () => {
	const ready=Promise.withResolvers();
	const {ctx,Zotero,calls}=host();
	Zotero.uiReadyPromise=ready.promise;
	const opening=ctx.startup(info);
	await turn();
	await ctx.shutdown({},4);
	ready.resolve();
	await opening;
	assert.ok(!calls.includes('init:1'));
	await ctx.startup(info);
	const closing=ctx.shutdown({},4);
	const replacement={};
	Zotero.zoterobridgeflow=replacement;
	await closing;
	assert.equal(Zotero.zoterobridgeflow,replacement);
	assert.ok(!calls.includes('remove'));
});

test('disabling inspector immediately ends copy-history recording and disconnects its bridge', async t => {
	const values=new Map();
	const kernel=new PluginKernel({prefAdapter:{get:key=>values.get(key),set:(key,v)=>values.set(key,v)}});
	t.after(()=>kernel.shutdown());
	let active=false, reads=0;
	kernel.registerDomain({id:'inspector',enabledPref:'modules.inspector.enable',
		start(){active=true;},stop(){active=false;},isActive(){return active;}});
	kernel.registerBridge(new CopyHistoryBridge(kernel,{history:{record(){throw Error('disabled history');}}}));
	await kernel.start();
	assert.ok(kernel.isBridgeActive('copy-history-bridge'));
	kernel.prefs.set('modules.inspector.enable',false);
	kernel.bus.emit('citation:copied',{get text(){reads++;return 'Reference';},itemIDs:[1]});
	assert.equal(reads,0);
	await kernel.syncDomainStates();
	assert.equal(kernel.isBridgeActive('copy-history-bridge'),false);
	assert.equal(kernel.bus.listenerCount('citation:copied'),0);
});
