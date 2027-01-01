import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPageSlot, invalidateVisibleSlots, jumpToPreviewPage } from '../src/domains/pdf-reader/preview/pdf-page-pool.ts';
import { disposePreviewDocument } from '../src/domains/pdf-reader/preview/pdf-viewport-manager.ts';
import { updatePreviewPageFromScroll } from '../src/domains/pdf-reader/preview/pdf-preview-events.ts';
import { PdfPreviewSectionController } from '../src/domains/pdf-reader/preview/pdf-preview-section.ts';

function fixture(pages, render) {
	let touches=0;
	const slots=Array.from({length:pages},(_,i)=>({
		pageNumber:i+1, renderToken:0, rendering:false, renderedZoom:null,
		canvas:{style:{},width:0,height:0,getContext:()=>({})},
		card:{offsetTop:i*200,style:{},setAttribute(){},removeAttribute(){}},
	}));
	const state={
		slots:new Proxy(slots,{get(target,key) {
			if (typeof key==='string' && /^\d+$/.test(key)) touches++;
			return target[key];
		}}),
		attachments:[],currentPage:1, numPages:pages, generation:1, zoom:1, win:{devicePixelRatio:1},
		viewportEl:{clientWidth:200,scrollTop:0},body:{},pageLabel:{},zoomLabel:{},prevBtn:{},nextBtn:{},openBtn:{},
		pdfDoc:{getPage:async n=>({getViewport:({scale})=>({width:100*scale,height:200*scale}),
			render:()=>render?.(n)??{promise:Promise.resolve()},cleanup(){}})},
	};
	return {state,slots,reads:()=>touches};
}

test('scrolling and zooming a 10,000-page PDF inspect the active pages only',async()=>{
	const {state,slots,reads}=fixture(10000);
	await renderPageSlot(state,slots[0],1,assert.fail);
	assert.ok(slots[0].canvas.width>0);
	state.viewportEl.scrollTop=9000*200;
	updatePreviewPageFromScroll(state);
	assert.equal(state.currentPage,9001);
	assert.equal(slots[0].canvas.width,0);
	invalidateVisibleSlots(state,assert.fail);
	assert.ok(reads()<40,'slot reads: '+reads());
});

test('closing a long document releases only visited canvases and pending renders', async () => {
	const gate = Promise.withResolvers(), started = Promise.withResolvers();
	let cancelled = 0;
	const { state, slots, reads } = fixture(10000, page => {
		if (page === 2) {
			started.resolve();
			return { promise: gate.promise, cancel() { cancelled++; } };
		}
	});
	await renderPageSlot(state, slots[0], 1, assert.fail);
	const pending = renderPageSlot(state, slots[1], 1, assert.fail);
	await started.promise;
	disposePreviewDocument(state);
	gate.resolve();
	await pending;
	assert.equal(cancelled, 1);
	assert.equal(slots[0].canvas.width, 0);
	assert.equal(slots[1].canvas.width, 0);
	assert.equal(slots[1].rendering, false);
	assert.equal(reads(), 0);
});

test('collapsing a preview cancels a delayed scrub load even when the item is unchanged', () => {
	const { state } = fixture(0);
	const section = new PdfPreviewSectionController({ prefs: { get: () => true } }, {});
	const body = { contains: () => true };
	const item = { id: 81 };
	const timer = setTimeout(() => assert.fail('stale load'), 1000);
	Object.assign(state, { item, body, root: { setAttribute() {} }, collapsible: { open: false, contains: () => true },
		attIdsKey: '81:', compare: { tabType: 'reader' }, loadTimer: timer, attSelect: { style: {} } });
	section.states.set(body, state);
	try {
		section.renderSection({ body, item, tabType: 'reader' });
		assert.ok(state.loadTimer === null, 'scheduled load must be cleared on collapse');
	} finally { clearTimeout(timer); }
});

test('offscreen raster work is cancelled and cannot restore an evicted canvas',async()=>{
	const gate=Promise.withResolvers(),started=Promise.withResolvers();
	let cancelled=0;
	const {state,slots}=fixture(100,()=>{started.resolve();return {promise:gate.promise,cancel(){cancelled++;}};});
	const pending=renderPageSlot(state,slots[0],1,assert.fail);
	await started.promise;
	state.viewportEl.scrollTop=60*200;
	updatePreviewPageFromScroll(state);
	gate.resolve();
	await pending;
	assert.equal(cancelled,1);
	assert.equal(slots[0].renderedZoom,null);
	assert.equal(slots[0].canvas.width,0);
	assert.equal(slots[0].rendering,false);
});

test('replacement resets the old scroll offset and remembers the page only for the outgoing PDF', () => {
	const { state } = fixture(42, () => assert.fail('unexpected raster'));
	state.pageByAttachment = new Map();
	state.attachment = { id: 31 };
	state.currentPage = 25;
	state.viewportEl.scrollTop = 4800;
	disposePreviewDocument(state);
	assert.equal(state.viewportEl.scrollTop, 0);
	assert.deepEqual([...state.pageByAttachment], [[31, 25]]);
	assert.equal(state.currentPage, 0);
	assert.equal(state.slots.length, 0);
});

test('jump measures the target after recycling and preserves the height of non-A4 pages', async () => {
	const { state, slots } = fixture(42);
	await renderPageSlot(state, slots[0], 1, assert.fail);
	const height = slots[0].lastHeight;
	const target = slots[24];
	Object.defineProperty(target.card, 'offsetTop', {
		get: () => slots[0].canvas.width ? 4850 : 4800,
	});
	jumpToPreviewPage(state, 25, assert.fail);
	assert.equal(state.viewportEl.scrollTop, 4800);
	assert.equal(slots[0].card.style.aspectRatio, 'auto');
	assert.equal(slots[0].card.style.minBlockSize, (height + 2) + 'px');
	assert.equal(state.currentPage, 25);
});
