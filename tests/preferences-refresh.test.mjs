import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';

const source = readFileSync(new URL('../zoterobridgeflow_prefs.js', import.meta.url), 'utf8');
const form = readFileSync(new URL('../prefs.xhtml', import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function paneFixture(t) {
	const values = new Map(), observers = new Map(), controls = new Map(), timers = [];
	const prefix = 'extensions.zotero.bridgeflow.';
	let serial = 0, reads = 0, writes = 0, rendered = 0, invalidations = 0;
	const adapter = {
		get(key) { reads++; return values.get(key); },
		set(key, val) {
			writes++;
			if (values.get(key) === val) return;
			values.set(key, val);
			for (const [k, fn] of [...observers.values()]) if (key === k) fn();
		},
		registerObserver(key, fn) { observers.set(++serial, [key, fn]); return serial; },
		unregisterObserver(token) { observers.delete(token); },
	};
	const kernel = new PluginKernel({prefAdapter: adapter});
	kernel.createScopedPrefs = () => new UnifiedPrefService({adapter});
	function element(id, attrs = {}) {
		const events = new Map();
		const el = {
			id, type: attrs.type, value: '', isConnected: true, checked: false, disabled: false,
			getAttribute: name => attrs[name] ?? null,
			setAttribute(name, val) { rendered++; attrs[name] = String(val); },
			removeAttribute(name) { rendered++; delete attrs[name]; },
			hasAttribute: name => name in attrs,
			addEventListener(type, fn, opts) {
				if (!events.has(type)) events.set(type, []);
				events.get(type).push([fn, opts]);
			},
			dispatch(type) {
				for (const [fn, opts] of events.get(type) ?? []) {
					if (!opts?.signal?.aborted) fn({target:el,type});
				}
			},
			querySelectorAll: () => [], querySelector: () => null,
		};
		controls.set(id, el);
		return el;
	}
	const groups = { 'checkbox[preference]':[], 'menulist[preference]':[], 'input[data-zbf-pref]':[] };
	for (const [, tag, props] of form.matchAll(/<(?:html:)?(checkbox|menulist|input)\b([^>]*)>/g)) {
		const attrs = Object.fromEntries([...props.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
		if (!attrs.preference && !attrs['data-zbf-pref']) continue;
		const e = element(attrs.id, attrs);
		groups[tag + (tag === 'input' ? '[data-zbf-pref]' : '[preference]')].push(e);
	}
	const pane = element('zotero-prefpane-zotero-bridgeflow');
	const win = element('window');
	const doc = { defaultView:win, documentElement:pane, addEventListener(){},
		getElementById(id) { if (id === 'zbf-off-workspace') invalidations++; return controls.get(id) ?? null; },
		querySelector:()=>null,querySelectorAll:()=>[] };
	win.document = doc;
	win.setTimeout = fn=>{timers.push(fn);return timers.length;};
	win.AbortController = AbortController;
	pane.ownerDocument = doc;
	pane.querySelectorAll = selector => groups[selector] ?? [];
	win.Zotero = {Prefs:adapter,zoterobridgeflow:{kernel}};
	runInNewContext(source, {Zotero:win.Zotero,document:doc,window:win,AbortController});
	t.after(()=>{win.dispatch('unload');kernel.shutdown();});
	const stats = () => ({reads, writes, rendered, invalidations, observers:observers.size});
	const initial = stats();
	for (const fn of timers) fn();
	const reset = () => { reads = writes = rendered = invalidations = 0; };
	const external = (key,v) => adapter.set(prefix+key,v);
	const value = key => values.get(prefix+key);
	return {stats, initial, reset, win, doc, controls, external, value, observers};
}

test('settings retain a focused draft across unrelated notifications and update the changed checkbox', async t => {
	const p = paneFixture(t), width = p.controls.get('zbf-num-vsidewidth');
	p.doc.activeElement = width;
	width.value = '301';
	p.reset();
	p.external('modules.wordCite.enable',false);
	await flush();
	t.diagnostic(JSON.stringify({initial:p.initial,oneChange:p.stats()}));
	assert.equal(width.value,'301');
	assert.equal(p.controls.get('zbf-chk-mod-wordcite').checked,false);
	assert.ok(p.stats().reads < 10);
	assert.ok(p.stats().invalidations <= 1);
});

test('rapid menu selections keep the last value and paired command/change events write it once', async t => {
	const p = paneFixture(t), menu = p.controls.get('zbf-sel-hcompact');
	p.reset();
	for (const mode of ['compact','normal']) {
		menu.value = mode;
		menu.dispatch('command');
		menu.dispatch('change');
	}
	await flush();
	assert.equal(p.value('workspace.horizontalTabCompactMode'),'normal');
	assert.equal(p.stats().writes,2);
});

test('an observer per preference is enough and pagehide detaches the old controls', async t => {
	const p = paneFixture(t);
	const counts = new Map();
	for (const [k] of p.observers.values()) counts.set(k,(counts.get(k) ?? 0)+1);
	p.win.dispatch('pagehide');
	assert.equal(p.observers.size,0);
	p.reset();
	const cb = p.controls.get('zbf-chk-mod-wordcite');
	cb.checked=false;
	cb.dispatch('command');
	await flush();
	assert.equal(p.stats().writes,0);
	assert.equal(Math.max(...counts.values()),1);
});

test('one settings burst applies all changed values without rewriting the whole form',async t=>{
	const p = paneFixture(t);
	p.reset();
	for(let i=0;i<80;i++) p.external('workspace.verticalSidebarWidth',300+i);
	await flush();
	t.diagnostic(JSON.stringify(p.stats()));
	assert.equal(p.controls.get('zbf-num-vsidewidth').value,'379');
	assert.ok(p.stats().reads<100);
	assert.ok(p.stats().rendered<15);
});
