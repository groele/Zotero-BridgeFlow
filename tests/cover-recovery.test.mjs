import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { invalidatePdfCover, requestGalleryPdfCover } from '../src/services/pdf-cover-service.ts';
import { renderFallbackPdfJsCover } from '../src/services/pdf-cover-renderer.ts';

const data = 'data:image/jpeg;base64,' + 'A'.repeat(64);
function options(id, signal) {
	return { attID: id, doc: {}, signal, figure: {
		variant: '_test', ready: { stamp: '[1,16]', url: data }, render: async () => false,
	} };
}
for (const reason of ['cancel', 'timeout']) {
	test('eight stalled native reads release all I/O workers on ' + reason, async t => {
		t.mock.timers.enable({apis:['setTimeout']});
		const gate = Promise.withResolvers();
		let reads = 0;
		const old = { Zotero:globalThis.Zotero, IOUtils:globalThis.IOUtils };
		globalThis.Zotero = { Items:{ get:id=>({
			id, libraryID:1, key:'A' + id,
			getFilePathAsync:async()=>{ reads++; return id < 9 ? gate.promise : 'ready'; },
		}) } };
		globalThis.IOUtils = {stat: async()=>({type:'regular',lastModified:1,size:16})};
		t.after(() => {
			gate.resolve('late path');
			for (let id = 1; id <= 9; id++) invalidatePdfCover(id);
			Object.assign(globalThis, old);
		});
		const ctrls = Array.from({length:8}, () => new AbortController());
		const first = ctrls.map((ctrl,i) => requestGalleryPdfCover(options(i+1,ctrl.signal)));
		await tick();
		assert.equal(reads,8);
		if (reason === 'cancel') ctrls.forEach(ctrl=>ctrl.abort());
		else t.mock.timers.tick(15_000);
		const next = requestGalleryPdfCover(options(9));
		assert.equal(await Promise.race([next,tick().then(()=>'stalled')]), data);
		assert.deepEqual(await Promise.all(first),Array(8).fill(null));
		assert(ctrls.every(c=>getEventListeners(c.signal,'abort').length===0));
	});
}

test('aborted figure extraction does not hang on a stalled renderer or PDF cleanup', async t => {
	const old = {IOUtils:globalThis.IOUtils, ChromeUtils:globalThis.ChromeUtils};
	const gate = Promise.withResolvers(), started = Promise.withResolvers();
	globalThis.IOUtils = {read:async()=>new Uint8Array([1])};
	globalThis.ChromeUtils = {importESModule:()=>({getDocument:()=>({
		promise:Promise.resolve({destroy:()=>gate.promise}),destroy:()=>gate.promise,
	})})};
	t.after(()=>{gate.resolve(false);Object.assign(globalThis,old)});
	const ctrl = new AbortController();
	const operation = renderFallbackPdfJsCover(1,480,ctrl.signal,{},null,'stub.pdf',1,()=>{
		started.resolve();
		return gate.promise;
	});
	await started.promise;
	ctrl.abort();
	assert.equal(await Promise.race([operation,tick().then(()=>'stalled')]),false);
	assert.equal(getEventListeners(ctrl.signal,'abort').length,0);
});
