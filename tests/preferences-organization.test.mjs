import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { PREF_SCHEMA } from '../src/kernel/pref-schema.ts';

const source = readFileSync(new URL('../prefs.xhtml',import.meta.url),'utf8');
const values = (text,attr) => [...text.matchAll(new RegExp(' '+attr+'="([^"]+)"','g'))].map(m=>m[1]);

test('module switches, descriptions and jumps follow the same order as the eight feature tabs', () => {
	const tabs = values(source,'data-zbf-tab');
	assert.equal(tabs.length,10);
	assert.deepEqual(values(source,'data-zbf-jump'),tabs.slice(1,-1));
	assert.deepEqual(values(source,'id').filter(id=>id.startsWith('zbf-chk-mod-')),tabs.slice(1,-1).map(k=>'zbf-chk-mod-'+k));
	for(const k of tabs.slice(1,-1)){
		assert.ok(source.includes('id="zbf-purpose-'+k+'"'));
		assert.ok(source.includes('aria-controls="zbf-panel-'+k+'"'));
	}
	for (const [,key,body] of source.matchAll(/<html:section id="zbf-panel-([^"]+)"([^]*?)<\/html:section>/g)) {
		if(key==='overview')continue;
		const folds=body.match(/<html:details[^>]*>/g);
		assert.ok(folds[0].includes('open="open"'),key);
		assert.equal(folds.filter(f=>f.includes('open="open"')).length,1);
		assert.doesNotMatch(body,/<html:details(?:(?!<\/html:details>)[^])*<html:details/);
	}
});

test('cover, history and lookup controls follow their actual providers without modifying preferences', () => {
	const elements=new Map();
	const doc={defaultView:{Zotero:{isWin:true}},querySelectorAll:()=>[],getElementById:id=>elements.get(id)};
	for(const key of ['card-covers','need-covers','need-history','chk-fusion-copy-history','chk-fusion-lookup-jump','chk-fusion-spotlight','need-search','off-wordcite','word-unsupported-banner','chk-mod-wordcite']){
		elements.set('zbf-'+key,{querySelectorAll:()=>[],setAttribute(k,v){this[k]=v;},removeAttribute(){}});
	}
	const get=k=>doc.getElementById('zbf-'+k);
	const data=Object.fromEntries(Object.entries(PREF_SCHEMA).map(([k,v])=>[k,v.defaultValue]));
	const sync=()=>updatePreferenceDependencies(doc,{invalidate(){},get:k=>data[k]});
	data['modules.workspace.enable']=false;
	data['visualNotes.gallery.enable']=false;
	data['inspector.lookup.historyEnable']=false;
	sync();
	assert.equal(get('card-covers')['data-disabled'],'true');
	assert.equal(get('need-covers').hidden,false);
	assert.equal(get('chk-fusion-lookup-jump').disabled,false);
	assert.ok(get('chk-fusion-copy-history').disabled);
	data['modules.workspace.enable']=true;
	data['visualNotes.gallery.enable']=true;
	data['modules.wordCite.enable']=false;
	sync();
	assert.equal(get('card-covers')['data-disabled'],'false');
	assert.equal(get('chk-fusion-spotlight').disabled,false);
	data['inspector.lookup.enable']=false;
	sync();
	assert.ok(get('chk-fusion-spotlight').disabled);
	assert.equal(get('need-search').hidden,false);
	assert.equal(data['fusion.spotlightCrossDomain'],PREF_SCHEMA['fusion.spotlightCrossDomain'].defaultValue);
	doc.defaultView.Zotero.isWin=false;
	sync();
	assert.equal(get('off-wordcite').hidden,true);
	assert.equal(get('word-unsupported-banner').hidden,false);
	assert.ok(get('chk-mod-wordcite').disabled);
});
