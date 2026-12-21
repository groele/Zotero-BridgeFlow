import { itemRef, type Evidence } from '../store/research-data.ts';
import { openAttachmentReaderTab, resolveActivePaneLibraryID } from '../../../services/host/host-queries.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

export interface Paper {
	id:number; itemType?:string; key:string; libraryID:number; parentItemID?:number; deleted?:boolean;
	attachmentFilename?:string; annotationType?:string; annotationText?:string; annotationComment?:string; annotationPosition?:string;
	getField?(key:string):string; getAttachments?():number[]; getAnnotations?():Paper[];
	isPDFAttachment?():boolean; isRegularItem?():boolean;
}
interface Host {
	ZoteroPane:{ getSelectedItems():Paper[]; getSelectedCollections?():{getChildItems():Paper[]}[] };
	Zotero:{Items:{get(id:number):Paper|undefined;getByLibraryAndKey(lib:number,key:string):Paper|undefined;
		getAll(lib:number,top:boolean,deleted:boolean,ids:true):Promise<number[]>;getAsync(ids:number[]):Promise<Paper[]>}};
}
export function sources(win:Window) {
	const host=win as unknown as Partial<Host>;
	const pane=host.ZoteroPane;
	const items=host.Zotero?.Items ?? (globalThis as unknown as Partial<Host>).Zotero?.Items;
	function find(ref:string) {
		const [lib,key]=ref.split(':');
		if (!key || !Number(lib) || !items?.getByLibraryAndKey) return;
		const item=items.getByLibraryAndKey(Number(lib),key);
		return item?.deleted ? undefined : item;
	}
	function regular(list:Paper[]) {
		const out=new Map<string,Paper>();
		for (const raw of list) {
			const item=raw.parentItemID ? items?.get?.(raw.parentItemID) : raw;
			if (item && !item.deleted && item.isRegularItem?.() && itemRef(item)) out.set(itemRef(item),item);
		}
		return [...out.values()];
	}
	function pdfs(item:Paper) {
		return (item.getAttachments?.() ?? []).map(id=>items?.get?.(id)).filter((a):a is Paper=>!!a && !a.deleted && !!a.isPDFAttachment?.());
	}
	async function* library(signal:AbortSignal) {
		const lib=resolveActivePaneLibraryID(pane);
		if (!lib || !items?.getAll || !items?.getAsync) throw new Error('Select a library');
		const ids=await items.getAll(lib,true,false,true);
		for(let pos=0;pos<ids.length && !signal.aborted;pos+=128) {
			const batch=await items.getAsync(ids.slice(pos,pos+128));
			if (!signal.aborted) yield regular(batch);
		}
	}
	async function jump(row:Evidence) {
		const pdf=find(row.attachment);
		const parent=pdf ? items?.get?.(pdf.parentItemID || 0) : undefined;
		if (!pdf || !parent || parent.deleted || itemRef(parent)!==row.item) throw new Error('PDF unavailable');
		const ann=find(row.annotation);
		const loc=ann?.parentItemID===pdf.id ? {annotationID:ann.key} : {};
		if (!await openAttachmentReaderTab(pdf.id,{pageIndex:Math.max(0,Number(row.page)-1),...loc})) throw new Error('Cannot open PDF');
	}
	return {selected:regular(pane?.getSelectedItems?.() ?? []),find,pdfs,jump,library,byId:(id:number)=>items?.get?.(id),
		collection:()=>regular(pane?.getSelectedCollections?.()?.[0]?.getChildItems?.() ?? [])};
}
export type Sources=ReturnType<typeof sources>;
export function title(item:Paper) {return item.getField?.('title') || item.attachmentFilename || item.key;}
export function makeEvidence(project:string,item:Paper,pdf?:Paper,ann?:Paper):Evidence {
	let page='';
	try {
		const idx=JSON.parse(ann?.annotationPosition || '{}').pageIndex;
		if (Number.isInteger(idx) && idx>=0) page=String(idx+1);
	} catch { /* unknown physical page */ }
	return {project,item:itemRef(item),title:title(item),attachment:itemRef(pdf),page,annotation:itemRef(ann),
		field:'',value:'',unit:'',source:'',excerpt:[ann?.annotationText,ann?.annotationComment].filter(Boolean).join(' · '),
		figure:'',claim:'',relation:'',reviewer:'',section:'',document:''};
}
type Cached = { rows:Evidence[]; size:number };
export class AnnotationIndex {
	private entries=new Map<number,Cached>();
	private size=0;
	private parent=new Map<number,number>();
	clear(){this.entries.clear();this.parent.clear();this.size=0;}
	invalidate(ids:readonly number[]) {
		for(const id of ids) {
			const root=this.parent.get(id) ?? id;
			const cached=this.entries.get(root);
			if(cached) {this.size-=cached.size;this.entries.delete(root);}
			for(const [childId, parentId] of this.parent.entries()) {
				if (parentId === root) this.parent.delete(childId);
			}
		}
	}
	read(paper:Paper,api:Sources) {
		const hit=this.entries.get(paper.id);
		if(hit)return hit.rows;
		const rows:Evidence[]=[];
		let size=1;
		const refs:number[]=[];
		for (const pdf of api.pdfs(paper)) {
			refs.push(pdf.id);
			for (const ann of pdf.getAnnotations?.() ?? []) {
				if (ann.deleted) continue;
				refs.push(ann.id);
				const row=makeEvidence('',paper,pdf,ann);
				if(!row.excerpt)continue;
				size+=row.excerpt.length+256;
				rows.push(row);
			}
		}
		if (this.size+size>8_000_000 || this.parent.size>50000 || this.entries.size>30000) this.clear();
		if (size<8_000_000) {
			this.entries.set(paper.id,{rows,size});
			for (const ref of refs) this.parent.set(ref,paper.id);
			this.size+=size;
		}
		return rows;
	}
}
export async function searchPapers(papers:Paper[]|AsyncIterable<Paper[]>,api:Sources,store:WorkspaceStateStore,query:string,
	signal:AbortSignal,progress:(n:number)=>void,index=new AnnotationIndex()) {
	const tokens=query.toLowerCase().split(/\s+/).filter(Boolean);
	const out:Evidence[]=[];
	let skipped=0,scanned=0;
	let yieldAt=Date.now()+8;
	for await(const batch of Array.isArray(papers)?[papers]:papers) {
		for(const paper of batch) {
			if(signal.aborted)return {out,skipped,scanned};
			if (Date.now() >= yieldAt) {
				progress(scanned);
				await new Promise(resolve=>setTimeout(resolve,0));
				if (signal.aborted) return {out,skipped,scanned};
				yieldAt=Date.now()+8;
			}
			scanned++;
			try {
				const prefix=title(paper).toLowerCase()+' ';
				const match=(text:string)=>{
					if(!text)return false;
					const search=prefix+text.toLowerCase();
					return tokens.every(t=>search.includes(t));
				};
				const note=store.getItemRemark(paper.id);
				if(match(note))out.push({...makeEvidence('',paper),excerpt:note});
				for(const row of index.read(paper,api)) if(match(row.excerpt))out.push(row);
			} catch {skipped++;}
		}
	}
	return {out,skipped,scanned};
}
export function csv(rows:Evidence[]) {
	const escape=(text:string)=>'"'+(/^(?:[\s\t\r]*[=+@-]|[\t\r])/.test(text)?"'":'')+text.replace(/"/g,'""')+'"';
	if (!rows.length) return '';
	const keys=Object.keys(rows[0]) as (keyof Evidence)[];
	return [keys.join(','),...rows.map(row=>keys.map(k=>escape(row[k])).join(','))].join('\r\n');
}
