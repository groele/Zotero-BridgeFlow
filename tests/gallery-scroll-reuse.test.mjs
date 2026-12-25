import test from 'node:test';
import assert from 'node:assert/strict';
import { galleryHostElement, getGallerySourceSnapshot } from '../src/domains/visual-notes/gallery/gallery-pane-adapter.ts';
import { createGalleryVirtualLayout } from '../src/domains/visual-notes/gallery/gallery-virtual-layout.ts';

test('gallery stays scoped to the current library even when its pane is still loading', () => {
	const win = { document:{getElementById:()=>1}, ZoteroPane:{libraryView:{getElement:()=>2}} };
	assert.equal(galleryHostElement(win,'zotero-items-pane'),2);
	win.ZoteroPane.libraryView.getElement = () => null;
	assert.equal(galleryHostElement(win,'zotero-items-pane'),null);
	delete win.ZoteroPane.libraryView;
	assert.equal(galleryHostElement(win,'zotero-items-pane'),1);
});

class NodeStub extends EventTarget {
	children = [];
	style = {};
	dataset = {};
	isConnected = true;
	classList = {contains:key=>this.className===key};
	get firstElementChild(){return this.children[0] ?? null;}
	get nextElementSibling(){const list=this.parent.children;return list[list.indexOf(this)+1] ?? null;}
	contains(el){return el===this;}
	setAttribute(){}
	replaceChildren(){this.children=[];}
	appendChild(el){this.insertBefore(el,null);}
	insertBefore(el,ref){
		el.remove();
		el.parent=this;
		this.children.splice(ref ? this.children.indexOf(ref) : this.children.length,0,el);
	}
	remove(){
		if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);
		this.parent=null;
	}
}

test('5000 rows reuse edge spacers and keep a focused card across a long jump', () => {
	const doc = {createElementNS:()=>new NodeStub(),activeElement:null};
	const scroll = Object.assign(new NodeStub(),{clientHeight:500,clientWidth:300,scrollTop:1100});
	const content = new NodeStub();
	const layout = createGalleryVirtualLayout({doc,scroll,content,board:false,cardMinWidth:230,
		gap:10,estimateHeight:100,overscan:0,createCard:()=>new NodeStub(),
		items:Array.from({length:5000},(_,i)=>({id:i+1,key:String(i),data:i}))});
	const list=content.firstElementChild.children;
	const head=list[0],tail=list.at(-1);
	scroll.scrollTop+=110;
	layout.refresh();
	assert.equal(list[0],head);
	assert.equal(list.at(-1),tail);
	assert.equal(head.style.height,'1200px');
	const anchor=doc.activeElement=list[1];
	scroll.scrollTop=330000;
	layout.refresh();
	assert.equal(list[1],anchor);
	assert.equal(list[2].className,'zbf-gal-virtual-spacer');
	assert.equal(list[3].dataset.itemId,'3001');
	doc.activeElement=null;
	layout.refresh();
	assert.equal(list[1].dataset.itemId,'3001');
	assert.ok(!list.includes(anchor));
	assert.equal(list.filter(n=>!n.dataset.itemId).length,2);
	layout.destroy();
	assert.equal(layout.getMountedCards().length,0);
});

test('changing a secondary collection invalidates the snapshot without a legacy host call', () => {
	const selected = [{id:'C1'},{id:'C2'}];
	const win = {ZoteroPane:{getCollectionTreeRows:()=>selected,getCollectionTreeRow:()=>assert.fail()}};
	const before = getGallerySourceSnapshot(win);
	selected[1] = {id:'C3'};
	assert.notEqual(getGallerySourceSnapshot(win).context,before.context);
});
