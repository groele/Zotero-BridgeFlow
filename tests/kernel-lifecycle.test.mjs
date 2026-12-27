import test from 'node:test';
import assert from 'node:assert/strict';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { NativeRuntime } from '../src/kernel/native-runtime.ts';
import { TypedEventBus } from '../src/kernel/event-bus.ts';
import { UnifiedNotifierHub } from '../src/kernel/notifier-hub.ts';
import { DisposableStack } from '../src/kernel/disposable.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { serializeCacheOperation } from '../src/services/cache-transactions.ts';

const defer = () => Promise.withResolvers();
function boot(t) {
	const values = new Map();
	const kernel = new PluginKernel({ prefAdapter: { get: k => values.get(k), set: (k, v) => values.set(k, v) } });
	t.after(() => kernel.shutdown());
	return kernel;
}

function component(id = 'workspace', overrides = {}) {
	let active = false;
	return { id, enabledPref: 'modules.' + id + '.enable', isActive: () => active,
		start() { active = true; }, stop() { active = false; }, ...overrides };
}

test('burst requests share one pass and stop consumers before their domain', async t => {
	const k = boot(t);
	const order = [];
	let probes = 0, active = false;
	k.registerDomain(component('workspace', {
		isActive() { probes++; return active; }, start() { active = true; },
		onMainWindowUnload() { order.push('detach'); },
		stop() { order.push('producer'); active = false; },
	}));
	k.registerBridge({ id: 'b', requires: ['workspace'], start() {}, stop() { order.push('consumer'); } });
	assert.equal(k.start(), k.start());
	await k.start();
	k.onMainWindowLoad({ closed: false });
	probes = 0;
	const tasks = Array.from({length:1000}, () => k.syncDomainStates());
	assert.equal(new Set(tasks).size, 1);
	await Promise.all(tasks);
	assert.equal(probes, 1);
	k.prefs.set('modules.workspace.enable', false);
	await k.syncDomainStates();
	assert.deepEqual(order, ['consumer', 'detach', 'producer']);
});

test('a preference change during suspended start revisits already processed domains', async t => {
	const k = boot(t), entered = defer(), waiting = defer();
	let second = false, links = 0;
	const first = component();
	k.registerDomain(first);
	k.registerDomain(component('inspector', { async start() { entered.resolve(); await waiting.promise; second = true; }, isActive:()=>second }));
	k.registerBridge({id:'both',requires:['workspace','inspector'],start:()=>links++,stop:()=>links--});
	const start = k.start();
	await entered.promise;
	k.prefs.set('modules.workspace.enable',false);
	const complete = k.syncDomainStates();
	waiting.resolve();
	await Promise.all([start,complete]);
	assert.equal(first.isActive(),false);
	assert.equal(second,true);
	assert.equal(links,0);
});

test('broken lifecycle hooks roll back partial resources without suppressing independent domains', async t => {
	const k = boot(t);
	let failed = 0, partial = 0, detached = 0, live = 0;
	k.registerDomain(component('workspace',{ start(){ throw Error('before marking active'); }, stop(){failed++;} }));
	k.registerDomain(component('inspector',{onMainWindowLoad(win){if(win.bad)throw Error('bad pane');live++;},
		onMainWindowUnload(win){if(win.bad)detached++;else live--;} }));
	k.registerBridge({id:'partial',requires:['inspector'],start(){partial++;throw Error('half started');},stop(){partial--;}});
	await k.start();
	k.onMainWindowLoad({get closed(){throw Error('dead object')}});
	const good={},bad={bad:true};
	k.onMainWindowLoad(good); k.onMainWindowLoad(good); k.onMainWindowLoad(bad); k.onMainWindowUnload(bad);
	assert.deepEqual([failed,partial,detached,live],[1,0,1,1]);
	k.shutdown();
	assert.equal(live,0);
});

test('domain probing failures cannot skip cleanup or unrelated modules',async t=>{
	const k=boot(t);
	const ok=component('inspector');
	k.registerDomain(component('workspace',{isActive(){throw Error('host destroyed')}}));
	k.registerDomain(ok);
	await k.start();
	assert.equal(ok.isActive(),true);
	k.shutdown();
	assert.equal(ok.isActive(),false);
});

test('disposing during startup never mounts a late window or starts its bridge', async t=>{
	const k=boot(t), enter=defer(), release=defer();
	let calls=0,active=false;
	k.registerDomain(component('workspace',{async start(){enter.resolve();await release.promise;active=true;},
		isActive:()=>active,stop(){active=false;},onMainWindowLoad(){calls++;}}));
	k.registerBridge({id:'late',requires:['workspace'],start(){calls++;},stop(){}});
	const ready=k.start();await enter.promise;k.onMainWindowLoad({});k.shutdown();release.resolve();
	await ready;assert.equal(calls,0);assert.equal(active,false);
});

test('detached handles cannot delete new subscriptions and dispatch skips mid-flight removals', () => {
	const b = new TypedEventBus();
	const seen=[];
	const old=b.on('prefs:changed',()=>seen.push('old'));
	b.clear();
	let cancel;
	b.on('prefs:changed',()=>{seen.push('first');cancel();});
	cancel=b.on('prefs:changed',()=>seen.push('cancelled'));
	old(); b.emit('prefs:changed',{});
	assert.deepEqual(seen,['first']);
	let i=0;const callback=()=>i++;
	const a=b.on('prefs:changed',callback), c=b.on('prefs:changed',callback);
	b.emit('prefs:changed',{}); a(); b.emit('prefs:changed',{}); c();
	assert.equal(i,2);assert.equal(b.listenerCount(),1);
});

test('late Notifier callbacks are inert even with host token zero and asynchronous subscriber failures',async t=>{
	const prior=globalThis.Zotero; t.after(()=>{globalThis.Zotero=prior;});
	const handlers=[],tokens=[],errors=[];
	globalThis.Zotero={Notifier:{registerObserver(h){handlers.push(h);return handlers.length-1;},unregisterObserver(id){tokens.push(id)}}};
	const bus=new TypedEventBus(),hub=new UnifiedNotifierHub(bus,(key,e)=>errors.push([key,e.message]));
	let seen=0;bus.on('notifier:event',()=>seen++);
	hub.start();hub.start();hub.stop();hub.start();
	hub.subscribe(['item'],async()=>{throw Error('bad event')});
	handlers[0].notify('add','item',[1]);handlers[1].notify('add','item',[2]);
	await Promise.resolve();hub.stop();
	assert.deepEqual(tokens,[0,1]);assert.equal(seen,1);assert.deepEqual(errors,[['item','bad event']]);
});

test('native patches preserve inheritance, accessors and foreign replacements',()=>{
	const rt=new NativeRuntime();
	const proto=Object.freeze({fn(){return this.n;}});
	const child=Object.assign(Object.create(proto),{n:5});
	const wrap=orig=>function(){return orig.call(this)+1;};
	const off=rt.patch(child,'fn','test',wrap), outer=rt.patch(child,'fn','test',wrap);
	assert.equal(child.fn(),7);off();outer();
	assert.equal(Object.hasOwn(child,'fn'),false);
	const get=()=>()=>10;
	Object.defineProperty(child,'fn',{get,configurable:true});
	rt.patch(child,'fn','test',wrap)();
	assert.equal(Object.getOwnPropertyDescriptor(child,'fn').get,get);
	rt.patch(child,'fn','test',wrap);
	Object.defineProperty(child,'fn',{value:()=>44,configurable:true});
	rt.unregisterAll();assert.equal(child.fn(),44);
});

test('freezing one mounted target cannot leave any other hook active',()=>{
	const failures=[],rt=new NativeRuntime(e=>failures.push(e));
	const a={fn:()=>1},b={fn:()=>2};
	for(const target of [a,b])rt.patch(target,'fn','owner',fn=>()=>fn()+10);
	Object.freeze(b);rt.unregisterAll();rt.unregisterAll();
	assert.deepEqual([a.fn(),b.fn(),rt.pendingPatchCount,failures.length],[1,2,0,1]);
});

test('resource stack drains exactly once when disposers cancel peers or report errors',()=>{
	const stack=new DisposableStack(),sequence=[];
	const first=stack.add(()=>sequence.push(1));
	stack.add(()=>{first();sequence.push(2);throw Error('dispose')});
	stack.add(()=>{stack.add(()=>sequence.push(4));sequence.push(3);});
	stack.disposeAll(()=>{throw Error('report')});
	assert.deepEqual(sequence,[4,3,1,2]);assert.equal(stack.size,0);
	stack.reset();stack.add(()=>sequence.push(5));stack.disposeAll();assert.equal(sequence.at(-1),5);
});

test('temporarily unreadable preferences are not overwritten with defaults during startup',()=>{
	const writes=[],key='extensions.zotero.bridgeflow.modules.workspace.enable';
	const prefs=new UnifiedPrefService({adapter:{get(k){if(k===key)throw Error('locked')},set(k){writes.push(k)}}});
	prefs.seedDefaults();assert.ok(!writes.includes(key));prefs.dispose();
});

test('app start is single-flight, shutdown waits for scheduled cache writes and isolates failures',async()=>{
	const {BridgeFlowApp}=await import('../src/index.ts');
	const app=new BridgeFlowApp();
	const entered=defer(),resume=defer(),release=defer();
	let starts=0,disposed=0,finished=false;
	app.backup.resumeRestore=async()=>{starts++;entered.resolve();await resume.promise;return false;};
	app.services.dispose=()=>{disposed++;throw Error('test cleanup failure');};
	const open=app.start();assert.equal(open,app.start());await entered.promise;
	const write=serializeCacheOperation('/synthetic/runtime.json',()=>release.promise);
	const closing=app.shutdown();assert.equal(closing,app.shutdown());
	void closing.then(()=>finished=true);resume.resolve();await open;await Promise.resolve();
	assert.equal(finished,false);release.resolve();await write;await closing;
	assert.equal(finished,true);assert.equal(disposed,1);assert.equal(starts,1);
});

test('failed application startup is cleaned once and does not remain half active',async()=>{
	const {BridgeFlowApp}=await import('../src/index.ts');
	const app=new BridgeFlowApp();
	app.backup.resumeRestore=async()=>false;
	app.services.init=async()=>{throw Error('unavailable')};
	app.workspace.initPersistence=async()=>{};
	await assert.rejects(app.start(),/unavailable/);
	assert.equal(app.kernel.isDisposed,true);
	await app.shutdown();
});

test('bootstrap without DOM globals resolves a native controller from the Zotero window', async t => {
	const { makeAbortController } = await import('../src/kernel/abort-controller.ts');
	const ctor = globalThis.AbortController;
	const original = Object.getOwnPropertyDescriptor(globalThis, 'Zotero');
	t.after(() => {
		globalThis.AbortController = ctor;
		if (original) Object.defineProperty(globalThis, 'Zotero', original);
		else delete globalThis.Zotero;
	});
	globalThis.AbortController = undefined;
	globalThis.Zotero = { getMainWindow: () => ({ AbortController: ctor }) };
	assert.ok(makeAbortController() instanceof ctor);
	const { BridgeFlowApp } = await import('../src/index.ts');
	const app = new BridgeFlowApp();
	assert.ok(app.lifetime instanceof ctor);
	assert.ok(app.wordCite.poller.cycle instanceof ctor);
	await app.shutdown();
	assert.equal(app.lifetime.signal.aborted, true);
	globalThis.Zotero = { getMainWindow: () => null };
	const early = makeAbortController();
	let fired = 0;
	early.signal.addEventListener('abort', () => fired++);
	early.abort();
	early.abort();
	assert.equal(fired, 1);
});

test('a failed preference read cannot cache an enabled default or publish a false state change', () => {
	const key = 'modules.wordCite.enable';
	let offline = true, notify;
	const seen = [];
	const bus = new TypedEventBus();
	bus.on('prefs:changed', e => seen.push(e.value));
	const prefs = new UnifiedPrefService({ bus, adapter: {
		get() { if (offline) throw Error('temporarily unavailable'); return false; },
		registerObserver(_, callback) { notify = callback; return 0; },
	}});
	prefs.observeKeys([key], (_, v) => seen.push(v));
	prefs.get(key);
	offline = false;
	assert.equal(prefs.get(key), false);
	offline = true;
	notify();
	assert.deepEqual(seen, []);
	offline = false;
	assert.equal(prefs.get(key), false);
	notify();
	assert.deepEqual(seen, [false, false]);
	prefs.dispose();
});

test('preference listeners detached during notification do not receive stale changes', () => {
	let notify, cancel;
	const key = 'modules.pdfReader.enable';
	const prefs = new UnifiedPrefService({adapter: {
		get: () => false, registerObserver(_, cb) { notify = cb; return 0; },
	}});
	const seen = [];
	prefs.observeKeys([key], () => { seen.push('first'); cancel(); });
	cancel = prefs.observeKeys([key], () => seen.push('late'));
	notify();
	assert.deepEqual(seen, ['first']);
	prefs.dispose();
});
