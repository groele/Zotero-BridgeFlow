import { chooseFigure, selectedFigure } from './si-selection.ts';
import { tLocale } from '../../kernel/locale.ts';
import { getHostReaders,openAttachmentReaderTab } from '../../services/host/host-queries.ts';
import { extractPdfFiguresIndex } from '../../services/pdf-figures/figure-index-extract.ts';
import { parseFigureReference,matchReferenceToEntries,classifyAttachmentRole,type IndexedAttachmentFigures } from '../../services/pdf-figures/figure-si-parser.ts';
import {resolveReaderPdfContext} from './figure-inspector-bookmarks.ts';

type Attachment={id:number;parentItemID:number;libraryID:number;deleted?:boolean;attachmentFilename?:string;getField(key:string):string};
type Host={Reader:{getByTabID(id:string):object};Items:{get(id:number):Attachment}};
const history=new WeakMap<Window,{id:number;pageIndex:number;owner:number}>();
const running=new WeakMap<Window,AbortController>();
export function siCommands(win:Window, tab:string,enabled:()=>boolean,smart:()=>boolean=()=>false){
 const t=(cn:string,en:string)=>tLocale(cn,en,win.document);
 const run=async(back:boolean)=>{
  running.get(win)?.abort();
  const ctrl=new ((win as Window & typeof globalThis).AbortController ?? globalThis.AbortController)();
  running.set(win,ctrl);
  const active=()=> (win as unknown as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID;
  const live=()=>!ctrl.signal.aborted && enabled() && !win.closed && (!active() || active()===tab);
  const z=(globalThis as unknown as {Zotero:Host}).Zotero;
  const reader=z.Reader.getByTabID(tab);
  if(!reader||!live())return;
  const ctx=resolveReaderPdfContext(reader);
  const current=z.Items.get(ctx.attachmentID);
  if(!current?.parentItemID)return win.alert(t('请打开有父条目的 PDF','Open a PDF with a parent item'));
  if(back){
   const prev=history.get(win);
   if(!prev||prev.owner!==current.parentItemID)return win.alert(t('本篇没有返回记录','No return point for this paper'));
   if(await openAttachmentReaderTab(prev.id,{pageIndex:prev.pageIndex}))history.delete(win);
   return;
  }
  const selection=ctx.viewWin?.getSelection()?.toString() || '';
  const direct=smart()?selectedFigure(selection):undefined;
  const label=direct ?? win.prompt(t('输入图表编号（搜索本篇已打开的正文及 SI）','Figure or table in open PDFs of this paper'),selection.slice(0,80));
  if(!label)return;
  const ref=parseFigureReference(label);
  if(!ref)return win.alert(t('请输入 Fig. 2 或 Fig. S2 等编号','Enter a label such as Fig. 2 or Fig. S2'));
  const sources=new Map<number,IndexedAttachmentFigures>();
  for(const r of getHostReaders()){
   if(!live())return;
   const c=resolveReaderPdfContext(r);
   if(!c.pdfDoc||sources.has(c.attachmentID))continue;
   const a=z.Items.get(c.attachmentID);
   if(!a||a.deleted||a.parentItemID!==current.parentItemID||a.libraryID!==current.libraryID)continue;
   const title=a.getField('title'),filename=a.attachmentFilename||'';
   const entries=await extractPdfFiguresIndex(a.id,c.pdfDoc,ctrl.signal);
   sources.set(a.id,{attachmentID:a.id,ownerItemID:a.parentItemID,libraryID:a.libraryID,role:classifyAttachmentRole(title,filename),title,filename,entries,indexed:true});
  }
  if(!live()||z.Reader.getByTabID(tab)!==reader)return;
  const result=matchReferenceToEntries(ref,[...sources.values()],current.id);
  if(!result.candidates.length)return win.alert(t('未找到，请先打开同篇的目标 PDF 或补充材料。','No match. Open the relevant PDF or SI for this paper first.'));
  const inline=smart();
  const exact=result.status==='unique' && (!direct || result.candidates[0].tier===1);
  const n=exact?1:inline?await chooseFigure(win,result.candidates,ctrl.signal):Number(win.prompt(result.candidates.map((x,i)=>[i+1,x.filename||x.attachmentTitle,x.entry.label,'p.'+x.pageNumber].join(' · ')).join('\n')));
  const pick=result.candidates[n-1];
  if(!pick||!live()||z.Reader.getByTabID(tab)!==reader || (inline && !smart()))return;
  const target=z.Items.get(pick.attachmentID);
  if(!target||target.deleted||target.parentItemID!==current.parentItemID||target.libraryID!==current.libraryID)return;
  const page=Number((ctx.viewWin?.PDFViewerApplication as {page?:number})?.page);
  if(await openAttachmentReaderTab(pick.attachmentID,{pageIndex:pick.pageNumber-1})){
   history.set(win,{id:current.id,owner:current.parentItemID,pageIndex:Math.max(0,(page||1)-1)});
  }else win.alert(t('无法打开目标附件','Cannot open attachment'));
 };
 return [false,true].filter(back=>!back||history.has(win)).map(back=>({
  id:back?'cmd:si-return':'cmd:si-find',title:'> '+(back?t('返回图表跳转前位置','Return to source page'):t('正文与 SI 图号跳转','Find figure in main text or SI')),
  keywords:'SI figure table 图表 跳转 补充材料',badge:'PDF',subtitle:t('同篇已打开的 PDF','Open PDFs of this paper'),
  action:()=>{void run(back).catch(error=>{if(enabled() && !win.closed && error?.name!=='AbortError')win.alert(t('读取图表失败','Could not read figures'));});}
 }));
}
