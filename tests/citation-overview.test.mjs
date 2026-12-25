import test from 'node:test';
import assert from 'node:assert/strict';
import { citationRows, citationTable, distribution, loadCitationRows, matches, publicationYear, yearAxis } from '../src/domains/word-cite/word-panel/citation-overview.ts';

const item = (fields, itemType = 'journalArticle') => ({ itemType, getField: name => fields[name] || '' });
const doc = {
	activeSessionID: 'paper',
	byItemID: new Map([1,2,3,4,5,6,7,8].map(id => [id, { ordinal: id, occurrences: id === 1 ? 4 : id === 8 ? NaN : 1 }])),
	orphans: [{key:'broken'}],
	sessions:[{sessionID:'other', byItemID:new Map([[99, {}]])}],
};
const data = [
	item({title:'Article A', publicationTitle:'Optics  Letters', date:'May 2022', journalAbbreviation:'Opt. Lett.'}),
	item({publicationTitle:' optics letters ', year:'2023'}),
	item({journalAbbreviation:'Opt. Lett.', date:'2022-01-01'}),
	item({publicationTitle:'Nature', date:'2020'}),
	item({publicationTitle:'A book', date:'1988'}, 'book'),
	item({date:'in press'}),
	null,
	item({publicationTitle:'=X1\t+Y1', date:'2020/2021'}),
];
const rows = citationRows(doc, id => data[id - 1], true);

test('the active document supplies unique IDs, excluding other sessions and broken links', () => {
	assert.equal(rows.length, 8);
	assert.equal(rows.at(-1).mentions, 1);
	assert.equal(rows[6].available, false);
	assert.deepEqual(citationRows({...doc, activeSessionID:null}, () => assert.fail(), false), []);
	assert.equal(distribution(rows,'journal','papers',true)[0].count, 3);
	assert.equal(distribution(rows,'journal','mentions',true)[0].count, 6);
	for (const dim of ['year','journal']) for (const metric of ['papers','mentions']) {
		assert.equal(distribution(rows,dim,metric,true).reduce((n,e)=>n+e.count,0), metric==='papers'?8:11);
	}
});

test('publication year ignores ambiguous ranges and handles non-Latin dates and early year values', () => {
	for(const [value,year] of [['2022 年','2022'],['２0２３','2023'],['April 3, 1904','1904'],['12022',''],['0000',''],['2022–2023',''],['in press','']]) {
		assert.equal(publicationYear(value),year);
	}
	assert.deepEqual(distribution(rows,'year','papers',true).map(e=>e.key),['1988','2020','2022','2023','']);
});

test('journal normalization is conservative, with non-journal items and missing fields separate', () => {
	assert.equal(rows[0].journal,rows[1].journal);
	assert.equal(rows[0].journal,rows[2].journal);
	assert.equal(rows[4].journal,'other');
	assert.equal(rows[5].journal,'missing');
	assert.equal(rows[6].journal,'unavailable');
	const ambiguous = citationRows(doc, id => id === 2 ? item({publicationTitle:'Other',journalAbbreviation:'Opt. Lett.'}) : data[id-1], false);
	assert.notEqual(ambiguous[2].journal,ambiguous[0].journal);
	assert.notEqual(ambiguous[2].journal,ambiguous[1].journal);
});

test('cross-filter, unknown-year selection, spreadsheet-safe tabular copy and correct weighted totals', () => {
	const chosen = rows.filter(row=>matches(row,{journal:rows[0].journal,year:'2022'}));
	assert.deepEqual(chosen.map(row=>row.id),[1,3]);
	assert.equal(rows.filter(row=>matches(row,{year:''})).length,3);
	assert.equal(citationTable(chosen,true).split('\n')[1],'Optics Letters\t2022\t2\t5');
	assert.match(citationTable(rows,false),/\n'=X1 \+Y1\tN\/A\t1\t1/);
});

test('on-demand loading uses current IDs in bounded batches, preserves failures and handles cancellation', async () => {
	const saved=globalThis.Zotero;
	const all={...doc,byItemID:new Map(Array.from({length:230},(_,i)=>[i+1,{ordinal:i+1}]))};
	const sizes=[];
	const ac=new AbortController();
	try {
		globalThis.Zotero={Items:{
			get: id=>id===1?data[0]:null,
			getAsync: async ids=>{sizes.push(ids.length);if(ids[0]===102)throw Error('offline');return ids.map(id=>({...data[1],id}));},
		}};
		const result=await loadCitationRows(all,true,ac.signal);
		assert.deepEqual(sizes,[100,100,29]);
		assert.equal(result.filter(r=>r.available).length,130);
		globalThis.Zotero.Items.getAsync=async()=>{ac.abort();return []};
		assert.deepEqual(await loadCitationRows(all,false,ac.signal),[]);
	} finally {globalThis.Zotero=saved;}
});

test('continuous year axis preserves gaps in a selected journal and caps historical spans', () => {
	const scope = [{year:'2021'}, {year:'2024'}, {year:''}];
	const buckets = distribution(scope.slice(1),'year','papers',true);
	const axis = yearAxis(scope,buckets);
	assert.equal(axis.continuous,true);
	assert.deepEqual(axis.groups.map(entry => [entry.key,entry.count]),[['2021',0],['2022',0],['2023',0],['2024',1],['',1]]);
	assert.equal(yearAxis([...scope,{year:'1700'}],buckets).continuous,false);
	assert.deepEqual(yearAxis([],[]),{continuous:false,groups:[]});
});

test('an abbreviation colliding with another full title stays separate regardless of order', () => {
	const items = [item({publicationTitle:'Journal of Materials',journalAbbreviation:'JM'}),
		item({publicationTitle:'JM'}),item({journalAbbreviation:'jm'})];
	for (const ids of [[1,2,3],[3,2,1]]) {
		const snapshot = {...doc,byItemID:new Map(ids.map(id=>[id,{ordinal:id}]))};
		const result = citationRows(snapshot,id=>items[id-1],false);
		assert.equal(distribution(result,'journal','papers',false).length,3);
		assert.match(result[2].name,/abbreviation/i);
	}
});
