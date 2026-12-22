import {galleryPageSize,galleryPageThreshold} from './figure-gallery-scale-config.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import type { Sources } from './sources.ts';
import { tLocale } from '../../../kernel/locale.ts';

export function gallerySlice<T>(items: T[], offset: number, enabled: boolean) {
 const size = enabled && items.length > galleryPageThreshold ? galleryPageSize : items.length || 1;
 const start = Math.max(0,Math.min(Math.floor(offset/size), Math.ceil(items.length/size)-1))*size;
 return { start, size, rows:items.slice(start,start+size) };
}
export function projectRows(items: VisualFigureItem[], id:string, api:Sources) {
 return items.filter(x=>id && x.albumIds?.includes(id)).map(x=>{
  const paper=api.find(x.item), pdf=api.find(x.attachment);
  return { x, valid:Boolean(paper && !paper.deleted && pdf && !pdf.deleted && pdf.parentItemID===paper.id && pdf.libraryID===paper.libraryID && x.page>0) };
 });
}
export function projectBar(doc:Document) {
 const root = doc.createElementNS('http://www.w3.org/1999/xhtml','div');
 root.style.cssText='display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 20px;font-size:13px';
 const t=(a:string,b:string)=>tLocale(a,b,doc);
 function button(label:string,click:()=>void){
  const b=doc.createElementNS('http://www.w3.org/1999/xhtml','button');
  b.textContent=label; b.setAttribute('type','button'); b.className='zbf-fl-btn'; b.addEventListener('click',click);root.appendChild(b);
 }
 let offset=0, last='', issues=false;
 function update(items:VisualFigureItem[],filtered:VisualFigureItem[],album:string,api:Sources,large:boolean,
  rerender:()=>void,exportAll:((rows:VisualFigureItem[])=>void)|null,reset:boolean){
  root.replaceChildren();
  if(last!==album){issues=false;last=album;offset=0;}
  if(reset)offset=0;
  const rows=projectRows(items,album,api);
  const missing=rows.filter(r=>!r.valid);
  if(!missing.length) issues=false;
  if(rows.length){
   const papers=new Set(rows.map(r=>r.x.item).filter(Boolean)).size;
   const label=doc.createElementNS('http://www.w3.org/1999/xhtml','span');
   label.textContent=t('项目图册','Project')+' · '+papers+t(' 篇',' papers')+' · '+rows.length+t(' 图',' figures');
   root.appendChild(label);
   if(missing.length)button(issues?t('显示全部','Show all'):t('来源待核 ','Check sources ')+missing.length,()=>{issues=!issues;offset=0;rerender();});
   button(t('来源清单','Sources'),()=> {
    const list=doc.createElementNS('http://www.w3.org/1999/xhtml','div');
    list.style.cssText='width:100%;max-height:24vh;overflow:auto;white-space:pre-wrap;user-select:text';
    list.textContent=rows.map(({x,valid})=>(valid?'':'⚠ ')+x.figure+' · '+x.title+' · p.'+x.page).join('\n');
    const prior=root.querySelector?.('[data-source-list]');
    if(prior)prior.remove();else{list.setAttribute('data-source-list','1');root.appendChild(list);}
   });
   if(exportAll)button(t('导出整本专辑','Export entire album'),()=>exportAll(rows.map(r=>r.x)));
  }
  const ids=new Set(missing.map(r=>r.x.id));
  const visible=issues?filtered.filter(x=>ids.has(x.id)):filtered;
  const part=gallerySlice(visible,offset,large);
  offset=part.start;
  if(visible.length>part.size){
   const change=(n:number)=>{offset+=n;rerender();};
   if(offset)button(t('上一页','Previous'),()=>change(-part.size));
   const count=doc.createElementNS('http://www.w3.org/1999/xhtml','span');
   count.textContent=(offset/part.size+1)+' / '+Math.ceil(visible.length/part.size);
   root.appendChild(count);
   if(offset+part.size<visible.length)button(t('下一页','Next'),()=>change(part.size));
  }
  root.style.display=root.children.length?'flex':'none';
  return {visible,rows:part.rows};
 }
 const progress=doc.createElementNS('http://www.w3.org/1999/xhtml','button');
 progress.setAttribute('type','button');
 progress.className='zbf-fl-btn';
 progress.hidden=true;
 return {root,update,progress};
}
