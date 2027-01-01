// Synthetic reading tick. Run with node --experimental-strip-types scripts/bench-reading.mjs
import { performance } from 'node:perf_hooks';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { WorkspaceStateStore } from '../src/domains/workspace/store/state-store.ts';
import { WorkspaceTabController } from '../src/domains/workspace/tabs/tab-controller.ts';

const prefs = new PluginKernel().prefs;
const store = new WorkspaceStateStore(prefs);
const tabs = new WorkspaceTabController(prefs, store, {});
const pdf = { _iframeWindow: { PDFViewerApplication: { page: 5, pagesCount: 20 } } };
for (const size of [10, 100, 500]) {
	const records = Array.from({ length: size }, (_, i) => ({
		id: 'reader-' + i, type: 'reader', title: 'Sample ' + i, data: { itemID: i + 1 },
	}));
	const win = { Zotero_Tabs: { selectedID: records.at(-1).id, _tabs: records } };
	let reads = 0;
	globalThis.Zotero = { Items: { get() { reads++; return null; } }, Reader: { getByTabID: () => pdf } };
	function tick() {
		if (!tabs.trackReadingProgress(win, 15) || tabs.resolveActiveReaderSnapshot(win)?.page !== 5) {
			throw new Error('Reader state was not captured');
		}
	}
	for (let i = 0; i < 10; i++) tick();
	reads = 0;
	const times = [];
	for (let i = 0; i < 101; i++) {
		const start = performance.now();
		tick();
		times.push(performance.now() - start);
	}
	times.sort((a,b) => a-b);
	console.log(JSON.stringify({ tabs: size, itemReadsPerTick: reads / times.length, medianMs: times[50], p95Ms: times[95] }));
}
