import test from 'node:test';
import assert from 'node:assert/strict';
import { compareManuscripts } from '../src/domains/workspace/research/manuscript-comparison.ts';
import { evidenceFilter } from '../src/domains/workspace/research/evidence-filter.ts';
import { parseResearch } from '../src/services/research-data-store.ts';
import { MetadataRemindersDiskCache } from '../src/services/metadata-reminders-cache.ts';
import { buildMetadataRemindersModel, DEFAULT_REMINDER_RULE_CONFIG } from '../src/domains/word-cite/word-panel/word-cite-reminders-model.ts';

const paper = (id, extra = {}) => {
	const fields = { title: 'Paper ' + id, date: '2026', publicationTitle: 'Journal', volume: '1', pages: '45',
		DOI: '10.1234/' + id, ...extra };
	return { id, libraryID: 1, key: 'ITEM' + id, itemType: 'journalArticle', getCreators: () => [{}], getField: key => fields[key] || '' };
};
const session = (sessionID, ids, opts = {}) => ({ sessionID, documentName: 'draft.docx', totalCitedCount: ids.length,
	byItemID: new Map(ids.map((id, i) => [id, { itemID: id, occurrences: i + 1, ordinal: i+1 }])), ...opts });
const api = { byId: id => paper(id), find: key => paper(Number(key.slice(6))) };
const docs = { main: session('M', [1, 2]), supplement: session('S', [2]), response: session('R', [2, 3, 4]) };

test('only explicit targets missing from a healthy manuscript are flagged, despite identical filenames', () => {
	const {rows} = compareManuscripts(docs, ['1:ITEM3', '1:ITEM5'], api);
	assert.deepEqual(rows.filter(r => r.missing).map(r => r.ref), ['1:ITEM3','1:ITEM5']);
	assert.deepEqual(rows.find(r => r.ref === '1:ITEM2').counts, {main:2, supplement:1, response:1});
	assert.equal(rows.find(r => r.ref === '1:ITEM4').pending, false);
	assert.equal(compareManuscripts({ ...docs, main:docs.response }, [], api), undefined);
	assert.equal(compareManuscripts({...docs,main:session('M',[3])}, ['1:ITEM3'], api).rows.some(r=>r.missing), false);
});

test('an incomplete main document never produces a false missing flag', () => {
	for (const main of [undefined, session('M',[1],{orphans:[{}]}), session('M',[1],{delayCitationUpdates:true}),
		session('M',[1],{totalCitedCount:2}), session('M',[99])]) {
		const result = compareManuscripts({ ...docs, main }, ['1:ITEM3'], { ...api, byId(id){ if(id===99) throw Error('unloaded'); return paper(id); }});
		const row = result.rows.find(r => r.required);
		assert.equal(row.missing, false);
		assert.equal(row.pending, true);
	}
});

test('same DOI across libraries requires review without merging rows', () => {
	const other = { ...paper(2, { DOI:'https://doi.org/10.1234/1' }), key:'ITEM1', libraryID:2 };
	const result = compareManuscripts({main:session('a',[1]),response:session('b',[2])},['2:ITEM1'],
		{ ...api, byId: id => id === 2 ? other : paper(id) });
	assert.equal(result.rows.length,2);
	assert.ok(result.rows.every(r=>r.pending && !r.missing && r.conflict));
});

test('research records round trip with per-project targets and accept pre-feature data', () => {
	const base = {version:1,revisions:{},rows:[],views:{}};
	assert.deepEqual(parseResearch(JSON.stringify(base)),base);
	const value = {...base,manuscriptTargets:[{project:'P',item:'1:ITEM3'}]};
	assert.deepEqual(parseResearch(JSON.stringify(value)),value);
	assert.throws(()=>parseResearch(JSON.stringify({...base, manuscriptTargets:[{project:'P',item:'bad path'}]})));
});

test('mixed scopes count only cited papers, including when only the selection has issues', t => {
	const original = globalThis.Zotero;
	t.after(()=>{globalThis.Zotero=original;});
	globalThis.Zotero = { Items:{get: id => paper(id)} };
	const opts = {zh:true, snap:{activeSessionID:'A',...session('A',[1])}, selectedItems:[paper(2)],
		rules:DEFAULT_REMINDER_RULE_CONFIG, expanded:false, filter:'active', isIgnored:()=>false};
	assert.equal(buildMetadataRemindersModel(opts).headerTitle,'当前稿件 · 1 篇通过检查');
	assert.equal(buildMetadataRemindersModel({...opts,selectedItems:[paper(1)]}).checkedCount,1);
	assert.equal(buildMetadataRemindersModel({...opts,selectedItems:[paper(2,{date:''})]}).headerTitle,'1 篇所选文献信息待补全');
	assert.equal(buildMetadataRemindersModel({...opts,snap:{...opts.snap,delayCitationUpdates:true}}).headerBadgeTone,'neutral');
});

test('cited DOI-only pagination follows strict mode across selections, filtering and cache hits', t => {
	const original = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = original; });
	const fields = {volume:'', pages:'', DOI:'10.1038/s41467-026-79435-3', publicationTitle:'Nature Communications'};
	const article = {...paper(14, fields), version: 1};
	globalThis.Zotero = {Items:{get: () => article}};
	const options = {zh:true, snap:{activeSessionID:'A', ...session('A',[14])}, selectedItems:[paper(15)],
		expanded:true, filter:'active', isIgnored:()=>false};
	const view = (strictOnlineFirst,scope='both') => buildMetadataRemindersModel({...options,
		rules:{...DEFAULT_REMINDER_RULE_CONFIG,strictOnlineFirst,scope}});
	assert.equal(view(false).activeCount,0);
	assert.equal(view(true).rows[0].itemID,14);
	assert.equal(view(true).rows[0].fields[0].issue,'pagination');
	assert.equal(view(true,'selectionOnly').activeCount,0);
	assert.equal(view(false,'wordOnly').activeCount,0);
	options.selectedItems=[paper(15,{...fields,publicationTitle:''})];
	assert.deepEqual(view(false).rows.map(row=>row.itemID),[15]);
	options.selectedItems=[paper(15,{...fields,DOI:'invalid'})];
	assert.equal(view(false).rows[0].fields[0].issue,'pagination');
	for (const locator of [{articleNumber:'e14'}, {extra:'Article Number: 12345'}]) {
		options.selectedItems=[paper(15,{...fields, volume:'6', ...locator})];
		assert.equal(view(true,'selectionOnly').activeCount,0);
	}
});

test('ignore by field survives locale changes and expires after resolution without silencing new problems', () => {
	const cache = new MetadataRemindersDiskCache();
	cache.flushNow = async () => true;
	const view = (fields, opts={}) => buildMetadataRemindersModel({zh:true,snap:null,selectedItems:[paper(8,fields)],
		rules:DEFAULT_REMINDER_RULE_CONFIG,expanded:true,filter:'active',isIgnored:item=>cache.isIgnored(item),
		retire:(...args)=>cache.retire(...args),...opts});
	const first = view({date:''}).rows[0].ignoreKeys;
	assert.deepEqual(first,['issue:1:ITEM8:journalArticle:year']);
	cache.setIgnored(first[0],true,true);
	assert.equal(view({date:''},{zh:false}).ignoredCount,1);
	const both = view({date:'',title:''});
	assert.equal(both.ignoredCount,1);
	assert.deepEqual(both.rows[0].fields.map(f=>f.issue),['title']);
	assert.equal(view({}).ignoredCount,0);
	assert.equal(view({date:''}).activeCount,1);
	assert.deepEqual(view({date:''},{byIssue:false}).rows[0].ignoreKeys,['1:ITEM8']);
	cache.setIgnored('1:ITEM8',true,true);
	assert.equal(view({title:''}).ignoredCount,1);
	cache.dispose();
});

const record = { title:'ReS₂ bilayer',field:'PL',value:'1550',unit:'meV',excerpt:'Measured at 5 K.' };
test('value search uses exact decimals and retains the original evidence', () => {
	assert.ok(evidenceFilter('ReS2 1.550 eV PL',true)(record));
	assert.ok(evidenceFilter('1.55e6 µeV',true)(record));
	assert.ok(evidenceFilter('5 K',true)(record));
	assert.ok(evidenceFilter('500 nm',true)({...record,excerpt:'Laser: 0.50 μm.'}));
	assert.ok(evidenceFilter('-1 mV',true)({...record,value:'−0.001',unit:'V'}));
	assert.equal(record.value,'1550');
});
test('unit search preserves dimension, sign, case, condition and precision boundaries', () => {
	for(const q of ['1.55 mV','-1.55 eV','1.5500001 eV','1.55 eV room temperature','15.5 eV']) {
		assert.equal(evidenceFilter(q,true)(record),false,q);
	}
	for (const excerpt of ['12 MW','12 mW/cm²','-12 mW','1–12 mW','< 12 mW','12 mW²']) {
		assert.equal(evidenceFilter('0.012 W',true)({...record,excerpt}),false,excerpt);
	}
	assert.equal(evidenceFilter('1.55 eV',false)(record),false);
	assert.equal(evidenceFilter('bilayer',true)(record),true);
});
