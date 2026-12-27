import test from 'node:test';
import assert from 'node:assert/strict';
import {
	activateOpenReaderComparison, syncNeighborCompareButtons,
} from '../src/domains/pdf-reader/preview/pdf-compare-helpers.ts';

const ref = id => ({ tabID: 'tab-' + id, itemID: id, parentItemID: 100, title: 'Paper ' + id });
const neighbors = { activeTabID: 'current', left: ref(1), right: ref(2) };
function setup(t) {
	const before = Object.getOwnPropertyDescriptor(globalThis, 'Zotero');
	t.after(() => {
		if (before) Object.defineProperty(globalThis, 'Zotero', before);
		else delete globalThis.Zotero;
	});
	const btn = () => ({
		style: {}, setAttribute(k,v) { this[k] = v; }, removeAttribute(k) { delete this[k]; },
		getAttribute(k) { return this[k]; }, appendChild() {},
	});
	const controls = { leftBtn: btn(), rightBtn: btn(), tabSelect: btn(), lockBtn: btn() };
	const state = {
		generation: 0, body: {isConnected:true}, statusEl: btn(), viewportEl: btn(), attachments: [],
		slots: [], pageByAttachment: new Map(), zoom: 1, pageLabel: btn(), zoomLabel: btn(),
		nextBtn: btn(), prevBtn: btn(), openBtn: btn(),
		compareUI: {bar:btn(),selfBtn:btn(),prevAttBtn:btn(),nextAttBtn:btn(),swapBtn:btn(),selectEl:btn(),countLabel:btn()},
		compare:{tabType:'reader',mode:'self',currentAttachmentID:9},
	};
	const pdf = id => ({id, parentID: 100, isPDFAttachment: () => true, getFilePathAsync: async () => ''});
	const calls = [], errors = [];
	const items = { get(id) { calls.push(id); return id === 100 ? null : pdf(id); } };
	globalThis.Zotero = {Items:items};
	const choose = id => activateOpenReaderComparison(state, controls, ref(id), neighbors,
		error => errors.push(error), id === 1 ? 'left' : 'right');
	return {state, controls, calls, items, errors, pdf, choose};
}

test('two rapid neighbor clicks cannot allow the first result to override the final choice', async t => {
	const {state, controls, choose} = setup(t);
	const first = choose(1), last = choose(2);
	assert.deepEqual(await Promise.all([first,last]), [false,true]);
	assert.equal(state.attachment.id, 2);
	assert.equal(controls.activeReaderTabID,'tab-2');
});

test('turning comparison off or replacing a tab during resolution prevents late activation', async t => {
	const {state, controls, choose} = setup(t);
	for (const next of [null, {...neighbors, left:ref(3)}, {...neighbors,activeTabID:'other'}]) {
		const pending = choose(1);
		syncNeighborCompareButtons(controls, state.compareUI.bar, 'reader', 0, next);
		assert.equal(await pending, false);
		assert.ok(!state.attachment);
	}
});

test('comparison reads the requested PDF only and never substitutes another attachment', async t => {
	const {state, items, pdf, calls, choose} = setup(t);
	const parent = {id:100,isRegularItem:()=>true,getBestAttachment:async()=>pdf(9),getAttachments:()=>[]};
	items.get = id => { calls.push(id);return id===100 ? parent : id===1 ? pdf(id) : null; };
	assert.equal(await choose(1), true);
	assert.deepEqual(calls,[1]);
	assert.equal(await choose(2), false);
	assert.equal(state.attachment.id,1);
});

test('a cold host cache falls back to async lookup and a lookup failure is contained', async t => {
	const {state,items,errors,pdf,choose} = setup(t);
	items.get = () => false;
	items.getAsync = async id => pdf(id);
	assert.equal(await choose(2), true);
	items.get = () => {throw Error('not cached');};
	items.getAsync = async id => {if (id===2) throw Error('unavailable');return pdf(id);};
	assert.equal(await choose(1),true);
	assert.equal(await choose(2),false);
	assert.equal(errors.length,1);
	assert.equal(state.attachment.id,1);
});

test('replacing the neighbor during path resolution cancels the old load and restores this item', async t => {
	const {state, controls, items, pdf, choose, errors} = setup(t);
	const gate = Promise.withResolvers(), started = Promise.withResolvers();
	const own = pdf(9);
	state.attachments = [{id:9,attachment:own}];
	items.get = id => ({...pdf(id), getFilePathAsync() { started.resolve(); return gate.promise; }});
	const pending = choose(1);
	await started.promise;
	assert.equal(controls.leftBtn['data-active'],'true');
	syncNeighborCompareButtons(controls, state.compareUI.bar, 'reader', 1, {...neighbors,left:ref(3)});
	assert.equal(controls.leftBtn['data-active'],undefined);
	assert.equal(controls.activeSide,null);
	assert.equal(controls.activeReaderTabID,null);
	assert.equal(state.attachment,own);
	assert.equal(state.compareUI.selfBtn['data-active'],'true');
	gate.resolve('stale-file-must-not-open');
	assert.equal(await pending,false);
	assert.equal(state.attachment,own);
	assert.deepEqual(errors,[]);
});

test('closing an active reader or replacing its attachment clears the comparison without a sibling', async t => {
	const {state, controls, choose} = setup(t);
	for (const next of [{...neighbors,left:undefined}, {...neighbors,left:{...ref(3),tabID:'tab-1'}}]) {
		assert.equal(await choose(1),true);
		syncNeighborCompareButtons(controls,state.compareUI.bar,'reader',0,next);
		assert.equal(state.attachment,null);
		assert.equal(controls.activeSide,null);
		assert.equal(controls.activeReaderTabID,null);
		assert.equal(controls.leftBtn['data-active'],undefined);
	}
});

test('a locked PDF survives a reused tab ID without highlighting its new document', async t => {
	const {state, controls, choose} = setup(t);
	const doc = {createElementNS: () => ({setAttribute(){}})};
	state.compareUI.bar.ownerDocument = doc;
	assert.equal(await choose(1),true);
	controls.lockedAttachmentID = 1;
	controls.lockedTitle = 'Paper 1';
	const replacement = {...ref(3),tabID:'tab-1'};
	syncNeighborCompareButtons(controls,state.compareUI.bar,'reader',0,
		{...neighbors,left:replacement,openReaders:[replacement,ref(2)]});
	assert.equal(state.attachment.id,1);
	assert.equal(controls.lockedAttachmentID,1);
	assert.equal(controls.leftBtn['data-active'],undefined);
	assert.equal(controls.activeSide,null);
	assert.equal(controls.tabSelect.value,'');
	assert.equal(controls.lockBtn['data-active'],'true');
});

test('a newer lookup survives removal of the previous neighbor', async t => {
	const {state,controls,choose} = setup(t);
	assert.equal(await choose(1),true);
	const next = choose(2);
	syncNeighborCompareButtons(controls,state.compareUI.bar,'reader',0,{...neighbors,left:ref(3)});
	assert.equal(await next,true);
	assert.equal(state.attachment.id,2);
	assert.equal(controls.rightBtn['data-active'],'true');
});
