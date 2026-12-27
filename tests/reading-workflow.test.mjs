import test from 'node:test';
import assert from 'node:assert/strict';
import { clearStatusTagCache, listAvailableStatuses, setItemStatus, getItemStatus, syncNativeStatusTagDots } from '../src/services/status-tag-dots.ts';
import { loadStatusOwnership } from '../src/services/status-ownership.ts';
import { ItemRatingsDiskCache } from '../src/services/item-ratings-cache.ts';
import { MetadataRemindersDiskCache } from '../src/services/metadata-reminders-cache.ts';
import { CitationLookupEngine } from '../src/domains/inspector/lookup/citation-lookup-engine.ts';
import { queryPhysicalCandidates } from '../src/domains/inspector/lookup/citation-lookup-parser.ts';
import { WorkspaceSpotlightPanel } from '../src/domains/workspace/spotlight/spotlight-panel.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { CitationLookupSectionController } from '../src/domains/inspector/lookup/citation-lookup-section.ts';

test('per-library status adoption survives reload and native colors preserve manual edits', async t => {
	const colors = new Map([['1/Project', '#123456'], ['2/Project', '#abcdef']]);
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; loadStatusOwnership('', () => {}); });
	globalThis.Zotero = { Tags: {
		getColor: (id, tag) => colors.get(id + tag),
		setColor: async (id, tag, color) => color ? colors.set(id + tag, color) : colors.delete(id + tag),
	} };
	let saved = '';
	loadStatusOwnership(saved, value => { saved = value; });
	const item = (libraryID) => {
		const tags = new Set(['/Project', '/Citations', '/Custom']);
		return { id: libraryID, libraryID, getTags: () => [...tags].map(tag => ({tag})),
			addTag: tag => tags.add(tag), removeTag: tag => tags.delete(tag), saveTx: async () => {} };
	};
	const a = item(1), b = item(2);
	await setItemStatus(a, '/Custom', { color: '#211233', syncZoteroTagColor: true });
	loadStatusOwnership(saved, value => { saved = value; });
	assert.equal(getItemStatus(a)?.tag, '/Custom');
	assert.equal(getItemStatus(b), null);
	await setItemStatus(a, '/Done', { color: '#162334', syncZoteroTagColor: true });
	await setItemStatus(b, '/Done');
	assert.deepEqual(a.getTags().map(t => t.tag), ['/Project', '/Citations', '/Done']);
	assert.ok(b.getTags().some(t => t.tag === '/Custom'));
	colors.set('1/Done', '#888888');
	assert.equal(await syncNativeStatusTagDots(false), 1);
	assert.equal(colors.get('1/Done'), '#888888');
	assert.equal(colors.get('1/Project'), '#123456');
	assert.equal(colors.get('2/Project'), '#abcdef');
});

test('clearing stores waits for recovery copy and retries after a partial disk write', async t => {
	const old = globalThis.IOUtils;
	t.after(() => { globalThis.IOUtils = old; });
	for (const cache of [new ItemRatingsDiskCache('test'), new MetadataRemindersDiskCache('test')]) {
		const files = new Map();
		let fail = true;
		globalThis.IOUtils = {
			exists: async path => files.has(path),
			readUTF8: async path => files.get(path),
			writeUTF8: async (path, text) => {
				if (path === cache.getBackupFilePath() && fail) throw Error('disk full');
				files.set(path, text);
			},
		};
		assert.equal(await cache.clearAll(), false);
		assert.match(cache.lastError, /disk full/);
		fail = false;
		assert.equal(await cache.clearAll(), true);
		assert.equal(files.get(cache.getBackupFilePath()), files.get(cache.getFilePath()));
		cache.dispose();
	}
});

test('Spotlight Enter flushes the latest input and leaves IME composition alone', () => {
	const calls = [];
	const panel = new WorkspaceSpotlightPanel({ document: {}, clearTimeout: () => {} }, {});
	panel.inputEl = { value: 'new' };
	panel.timer = 42;
	panel.results = [{ action: () => calls.push('old') }];
	panel.close = () => {};
	panel.renderResults = value => { panel.results = [{ action: () => calls.push(value) }]; };
	panel.handleKeydown({ key: 'Enter', isComposing: true, preventDefault(){} });
	assert.deepEqual(calls, []);
	panel.handleKeydown({ key: 'Enter', preventDefault(){} });
	assert.deepEqual(calls, ['new']);
});

test('Word-dependent child controls remain disabled on unsupported platforms', () => {
	const child = { setAttribute(){}, removeAttribute(){} };
	const group = { setAttribute(){}, querySelectorAll: () => [child] };
	const doc = { defaultView: {Zotero:{isWin:false,isMac:false}}, querySelectorAll: () => [],
		getElementById: id => ({'zbf-chk-wc-children':child,'zbf-group-wordcite':group})[id] };
	updatePreferenceDependencies(doc,{invalidate(){},get:()=>true});
	assert.equal(child.disabled,true);
});

test('lookup bounds candidate loads, keeps cross-batch author preference and stops on cancellation', async t => {
	const old = globalThis.Zotero;
	t.after(()=>{globalThis.Zotero=old;});
	const rows = Array.from({length:400}, (_,i)=>({id:i+1,libraryID:1,firstCreator:i===399?'Li':'Smith',
		getField:k=>({date:'2025',publicationTitle:'Example Journal',title:'Shared article title'})[k] || ''}));
	const batches=[];
	let cancel;
	globalThis.Zotero={Libraries:{userLibraryID:1}, Search:class {addCondition(){} async search(){return rows.map(it=>it.id);}},
		Items:{getAsync: async ids=>{batches.push(ids.length);cancel?.abort();return ids.map(id=>rows[id-1]);}}};
	// Node 22 lazily loads undici for MessagePort events. Initialize it while
	// performance.markResourceTiming exists, before simulating the Zotero sandbox.
	void globalThis.MessageEvent;
	// Zotero bootstrap sandboxes can omit the Performance API.
	const clock = Object.getOwnPropertyDescriptor(globalThis, 'performance');
	Object.defineProperty(globalThis, 'performance', { configurable: true, value: undefined });
	t.after(() => { if (clock) Object.defineProperty(globalThis, 'performance', clock); else delete globalThis.performance; });
	const parsed={year:2025,journalText:'Example Journal',authorPrefix:'Li'};
	assert.deepEqual((await queryPhysicalCandidates(parsed,1)).map(it=>it.id),[400]);
	assert.deepEqual(batches,[128,128,128,16]);
	cancel=new AbortController();
	assert.deepEqual(await queryPhysicalCandidates(parsed,1,cancel.signal),[]);
	assert.equal(batches.length,5);
	const outcome=await new CitationLookupEngine({}).resolveRich('Example Journal 2025',{libraryItems:rows,useHistory:false});
	assert.deepEqual(outcome.candidates.map(c=>c.itemID),[1,2,3,4,5,6,7,8]);
});

test('PDF actions distinguish missing attachments, failed opens and readers created before a port failure', async t => {
	const old=globalThis.Zotero;
	t.after(()=>{globalThis.Zotero=old;});
	let calls=0, selected='';
	const win={Zotero_Tabs:{_tabs:[],select:id=>{selected=id;}}};
	globalThis.Zotero={Reader:{open:async()=>{calls++;throw Error('missing file');}}, getMainWindows:()=>[win]};
	const port={focusOrOpenItem:async()=> 'not-found'};
	const section=new CitationLookupSectionController({prefs:{get:()=>true},ports:{get:()=>port}}, {}, {});
	const entry={id:7,getBestAttachment:async()=>({id:8,isPDFAttachment:()=>true})};
	assert.equal(await section.openItemPdf({id:1},win),'missing');
	assert.equal(await section.openItemPdf(entry,win),'failed');
	port.focusOrOpenItem=async()=>{win.Zotero_Tabs._tabs.push({id:'tab8',type:'reader',data:{itemID:8}});throw Error('group assignment failed');};
	assert.equal(await section.openItemPdf(entry,win),'opened');
	assert.equal(calls,1);
	assert.equal(selected,'tab8');
});

test('turning off native dots during restoration cancels the remaining color writes', async t => {
	const previous = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = previous; loadStatusOwnership('', () => {}); });
	loadStatusOwnership('', () => {});
	const colors = new Map();
	const started = Promise.withResolvers();
	const resume = Promise.withResolvers();
	const attempts = [];
	const item = { libraryID: 1, getTags: () => [{ tag: '/Reading' }, { tag: '/Done' }] };
	globalThis.Zotero = {
		getMainWindows: () => [{ ZoteroPane: { itemsView: { rowCount: 1, getRow: () => ({ ref: item }) } } }],
		Tags: {
			getColor: (_lib, tag) => colors.get(tag),
			setColor: async (_lib, tag, color) => {
				if (!color) { colors.delete(tag); return; }
				attempts.push(tag);
				started.resolve();
				await resume.promise;
				colors.set(tag, color);
			},
		},
	};
	const enabling = syncNativeStatusTagDots(true);
	await started.promise;
	const disabling = syncNativeStatusTagDots(false);
	resume.resolve();
	await Promise.all([enabling, disabling]);
	assert.deepEqual(attempts, ['/Reading']);
	assert.equal(colors.size, 0);
});

test('registered statuses are available outside the current collection and isolated by library', async t => {
	t.after(() => { loadStatusOwnership('', () => {}); });
	let saved = '';
	loadStatusOwnership('', raw => { saved = raw; });
	const tags = new Set();
	const item = {
		id: 1, libraryID: 8, getTags: () => [...tags].map(tag => ({ tag })),
		addTag: tag => tags.add(tag), saveTx: async () => {},
	};
	await setItemStatus(item, '/Replicate');
	loadStatusOwnership(saved, () => {});
	assert.ok(listAvailableStatuses([], false, '/Citations', true, 8).some(status => status.tag === '/Replicate'));
	assert.ok(!listAvailableStatuses([item], false, '/Citations', true, 9).some(status => status.tag === '/Replicate'));
});

test('status cache invalidates only the requested item and native color follows successful save', async t => {
	const old = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = old; clearStatusTagCache(); loadStatusOwnership('', () => {}); });
	const reads = new Map();
	const writes = [];
	let saved = '';
	loadStatusOwnership('', value => { saved = value; });
	globalThis.Zotero = { Tags: { getColor: () => false, setColor: async (...args) => writes.push(args) } };
	const makeItem = id => ({
		id, libraryID: 1, version: 1,
		getTags: () => { reads.set(id, (reads.get(id) || 0) + 1); return [{ tag: '/Done' }]; },
		addTag: () => {}, removeTag: () => {}, saveTx: async () => { throw Error('disk write failed'); },
	});
	const a = makeItem(41), b = makeItem(42);
	getItemStatus(a);
	getItemStatus(b);
	clearStatusTagCache([41]);
	assert.equal(getItemStatus(a)?.tag, '/Done');
	assert.equal(getItemStatus(b)?.tag, '/Done');
	assert.deepEqual([...reads], [[41, 2], [42, 1]]);
	await assert.rejects(setItemStatus(a, '/Recheck', { color: '#169966', syncZoteroTagColor: true }), /disk write failed/);
	assert.equal(saved, '');
	assert.deepEqual(writes, []);
});
