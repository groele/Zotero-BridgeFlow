import { openEvidenceReader } from '../../../services/host/evidence-reader.ts';
import { tLocale } from '../../../kernel/locale.ts';
import { itemRef, type Evidence } from '../store/research-data.ts';
import { resolveActivePaneLibraryID } from '../../../services/host/host-queries.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

export interface Paper {
	id:number; itemType?:string; key:string; libraryID:number; parentItemID?:number; deleted?:boolean;
	attachmentFilename?:string; annotationPageLabel?:string; annotationType?:string;
	fileExists?():Promise<boolean>; getFilePathAsync?():Promise<string | false>; annotationText?:string; annotationComment?:string; annotationPosition?:string;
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
		if (!/^\d+:[a-zA-Z0-9_]+$/.test(ref)) return;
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
	async function jump(row: Evidence, valid: () => boolean = () => true) {
		const t = (zh: string, en: string) => tLocale(zh, en, win.document);
		const status = await checkEvidenceSource(row, { find });
		if (!valid()) return;
		const pdf = find(row.attachment);
		if (!pdf || status === 'invalid' || status === 'missing-file') {
			throw new Error(t('原附件缺失或已变化，已保留摘录。', 'The original PDF is unavailable or changed. Your snapshot is preserved.'));
		}
		if (status === 'missing-annotation' || status === 'changed') {
			const reason = status === 'changed'
				? t('批注已变化，打开当前批注与快照对照？', 'The annotation has changed. Open it to compare with the saved snapshot?')
				: t('批注已失联，仅打开原附件第 ', 'The annotation is missing. Open the original PDF on page ') + row.page + '?';
			if (!win.confirm(reason)) throw new Error(t('已取消定位', 'Location cancelled'));
		}
		if (!valid()) return;
		const failed = t('无法定位原文', 'Cannot locate the source');
		const pageIndex = Number(row.page) - 1;
		if (row.annotation) {
			const ann = status === 'missing-annotation' ? undefined : find(row.annotation);
			if (status !== 'missing-annotation' && ann?.parentItemID !== pdf.id) throw new Error(failed);
			if (!await openEvidenceReader(pdf.id, ann ? { annotationID: ann.key } : { pageIndex })) throw new Error(failed);
		} else if (!await openEvidenceReader(pdf.id, { pageIndex })) throw new Error(failed);
	}
	return {selected:regular(pane?.getSelectedItems?.() ?? []),find,pdfs,jump,library,byId:(id:number)=>items?.get?.(id),
		collection:()=>regular(pane?.getSelectedCollections?.()?.[0]?.getChildItems?.() ?? [])};
}
export type Sources=ReturnType<typeof sources>;
export function title(item:Paper) {return item.getField?.('title') || item.attachmentFilename || item.key;}
function physicalPage(ann?: Paper): string {
	try {
		const idx = JSON.parse(ann?.annotationPosition || '{}').pageIndex;
		if (Number.isSafeInteger(idx) && idx >= 0) return String(idx + 1);
	} catch { /* Missing or invalid PDF coordinates do not imply page one. */ }
	return '';
}

export async function fileStamp(pdf: Paper): Promise<string> {
	const io = (globalThis as unknown as { IOUtils?: { stat(path: string): Promise<{ size: number; lastModified: number }> } }).IOUtils;
	if (!io?.stat || !pdf.getFilePathAsync) return '';
	const path = await pdf.getFilePathAsync();
	if (!path) throw new Error('PDF unavailable');
	const stat = await io.stat(path);
	return [stat.size, stat.lastModified].join('/');
}

type SourceState = 'ok' | 'changed' | 'missing-annotation' | 'missing-file' | 'invalid';
export async function checkEvidenceSource(row: Evidence, api: { find(ref: string): Paper | undefined }): Promise<SourceState> {
	try {
		const pdf = api.find(row.attachment);
		const parent = api.find(row.item);
		if (!pdf?.isPDFAttachment?.() || pdf.deleted || !parent || parent.deleted || parent.isRegularItem?.() === false ||
			pdf.libraryID !== parent.libraryID || pdf.parentItemID !== parent.id || itemRef(parent) !== row.item ||
			itemRef(pdf) !== row.attachment || row.filename && row.filename !== pdf.attachmentFilename ||
			!/^([1-9]\d*)$/.test(row.page) || !Number.isSafeInteger(Number(row.page))) return 'invalid';
		if (pdf.fileExists && !await pdf.fileExists()) return 'missing-file';
		if (row.fileStamp && await fileStamp(pdf) !== row.fileStamp) return 'invalid';
		if (!row.annotation) return 'ok';
		if (!row.annotation.startsWith(pdf.libraryID + ':')) return 'invalid';
		const ann = api.find(row.annotation);
		if (!ann || ann.deleted) return 'missing-annotation';
		if (ann.parentItemID !== pdf.id || itemRef(ann) !== row.annotation) return 'invalid';
		if (row.interpretation !== undefined && (ann.annotationText !== row.excerpt || physicalPage(ann) !== row.page)) return 'changed';
		return 'ok';
	} catch { return 'missing-file'; }
}

export function makeEvidence(project:string,item:Paper,pdf?:Paper,ann?:Paper):Evidence {
	const figure = ann?.annotationType === 'image' || ann?.annotationType === 'ink';
	const row: Evidence = {project,item:itemRef(item),title:title(item),attachment:itemRef(pdf),page:physicalPage(ann),annotation:itemRef(ann),
		field:'',value:'',unit:'',source:'',excerpt:ann?.annotationText || '',
		figure:'',claim:'',relation:'',reviewer:'',section:'',document:''};
	if (ann && !figure) {
		row.interpretation = ann.annotationComment || '';
		row.filename = pdf?.attachmentFilename || '';
		row.pageLabel = ann.annotationPageLabel || '';
		row.capturedAt = new Date().toISOString();
	} else if (figure) {
		row.figureNote = 'figure';
		row.excerpt = [ann?.annotationText, ann?.annotationComment].filter(Boolean).join(' · ');
	}
	return row;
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
				if(!row.excerpt && !row.interpretation)continue;
				size+=row.excerpt.length+(row.interpretation?.length || 0)+256;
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
				for(const row of index.read(paper,api)) if(match([row.excerpt, row.interpretation].join(' ').trim()))out.push(row);
			} catch {skipped++;}
		}
	}
	return {out,skipped,scanned};
}
export { csv } from './evidence-export.ts';
