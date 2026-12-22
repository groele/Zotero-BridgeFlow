import test from 'node:test';
import assert from 'node:assert/strict';
import {gallerySlice,projectRows} from '../src/domains/workspace/research/figure-project.ts';
import {parseFigureReference,matchReferenceToEntries} from '../src/services/pdf-figures/figure-si-parser.ts';
test('large collections preserve order and shrink back to a valid page',()=>{
 for(const n of [1000,5000]){
 const rows=Array.from({length:n},(_,i)=>i), out=[];
 for(let i=0;i<n;i+=60){const r=gallerySlice(rows,i,true);assert.ok(r.rows.length<=60);out.push(...r.rows);}
 assert.deepEqual(out,rows);assert.equal(gallerySlice(rows,6000,true).rows.at(-1),n-1);
 assert.equal(gallerySlice(rows,60,false).rows.length,n);
 }
});
test('album source review excludes outsiders and flags cross-library attachment',()=>{
 const api={find:k=>({p:{id:1,libraryID:5},a:{parentItemID:1,libraryID:5},b:{parentItemID:1,libraryID:6}})[k]};
 const entries=['a','b','missing','a'].map((attachment,i)=>({item:'p',attachment,albumIds:[i===3?'other':'x'],page:1}));
 assert.deepEqual(projectRows(entries,'x',api).map(r=>r.valid),[true,false,false]);
});
test('SI navigation does not silently use a main figure when SI is missing',()=>{
 const ref=parseFigureReference('Fig. S2');assert.ok(ref);
 const result=matchReferenceToEntries(ref,[{role:'main',attachmentID:2,indexed:true,entries:[{label:'Fig. 2',pageNumber:3,kind:'figure'}]}]);
 assert.equal(result.candidates.length,0);
});
