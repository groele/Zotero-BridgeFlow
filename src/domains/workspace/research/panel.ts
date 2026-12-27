import { tLocale } from '../../../kernel/locale.ts';
export function createPanel(win:Window) {
	const doc=win.document;
	const t=(zh:string,en:string)=>tLocale(zh,en,doc);
	const life=new (win as Window & typeof globalThis).AbortController();
	function el<K extends keyof HTMLElementTagNameMap>(tag:K,parent:Element,text='') {
		const node=doc.createElementNS('http://www.w3.org/1999/xhtml',tag) as HTMLElementTagNameMap[K];
		if (text) node.textContent=text;
		parent.appendChild(node);
		return node;
	}
	const dialog=el('dialog',doc.documentElement);
	dialog.id='zbf-research-desk';
	dialog.style.cssText='width:min(1200px,92vw);height:82vh;border:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));border-radius:10px;background:var(--material-background,light-dark(#fff,#28292c));color:var(--fill-primary,light-dark(#20242a,#ededf0));padding:18px;font:14px system-ui;overflow:auto';
	el('style',dialog).textContent=`
	#zbf-research-desk::backdrop{background:#14223b55}
	#zbf-research-desk :is(header,nav,section){display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
	#zbf-research-desk :is(button,input,select,textarea){font:inherit;padding:6px;border:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));border-radius:5px;color:inherit;background:var(--material-background,light-dark(#fff,#28292c));max-width:100%;box-sizing:border-box}
	#zbf-research-desk button{cursor:pointer;background:var(--material-sidepane,light-dark(#f5f6f8,#212225));color:inherit;padding-inline:10px}
	#zbf-research-desk button:hover{background:color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent);border-color:var(--accent-blue,light-dark(#245eb7,#85baff))}
	#zbf-research-desk th{background:var(--material-sidepane,light-dark(#f5f6f8,#212225));text-align:start;font-weight:600}
	#zbf-research-desk tbody tr:hover{background:color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent)}
	#zbf-research-desk table{border-collapse:collapse;width:100%;font-size:13px}
	#zbf-research-desk :is(td,th){border:1px solid color-mix(in srgb,CanvasText 18%,transparent);padding:8px;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}
	#zbf-research-desk article{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
	#zbf-research-desk label{display:grid;gap:5px}
	#zbf-research-desk output{display:block;margin:8px 0;white-space:pre-wrap}
	#zbf-research-desk :is(input:not([type=checkbox]),select){border:1px solid light-dark(#0002,#fff3);background:light-dark(#ffffff,#303034);min-height:30px}
	#zbf-research-desk :is(input,select,button):focus-visible{outline:2px solid var(--accent-blue,Highlight);outline-offset:1px}
	#zbf-research-desk nav{padding-block:10px;border-block:1px solid light-dark(#0001,#fff2)}
	#zbf-research-desk button[aria-pressed=true]{background:light-dark(#e9f1ff,#243952);color:light-dark(#1c559e,#b5d7ff);font-weight:600}
	#zbf-research-desk:has(.zbf-snapshot) .zbf-evidence-filter{display:none}
	#zbf-research-desk .zbf-source-context{font-size:13px;line-height:1.55;overflow-wrap:anywhere;color:var(--fill-secondary,GrayText)}
	#zbf-research-desk .zbf-snapshot label:first-child{grid-column:1/-1;max-width:320px}
	#zbf-research-desk .zbf-snapshot textarea{display:block;width:100%;min-height:128px;resize:vertical;padding:12px;line-height:1.6;background:Canvas;border:1px solid color-mix(in srgb,CanvasText 24%,transparent)}
	#zbf-research-desk .zbf-snapshot textarea[readonly]{background:light-dark(#f4f7fa,#252932);border-inline-start:3px solid light-dark(#4574ae,#8fb9ee)}
	#zbf-research-desk .zbf-snapshot-details{margin-block:14px;border-block-start:1px solid light-dark(#0002,#fff3);overflow-wrap:anywhere}
	#zbf-research-desk .zbf-snapshot-details summary{padding-block:12px;font-weight:600;cursor:pointer}
	#zbf-research-desk .zbf-snapshot-actions button:first-child{background:light-dark(#215fad,#a7cbff);color:light-dark(white,#122339);padding-inline:16px}
	@media(max-width:750px){#zbf-research-desk :is(.zbf-snapshot,.zbf-snapshot-details article){grid-template-columns:minmax(0,1fr)}}
	#zbf-research-desk .zbf-evidence-filter{order:1;flex-basis:100%;margin:2px 0 0}
	#zbf-research-desk .zbf-evidence-filter input{flex:1;max-width:330px}
	#zbf-research-desk nav:has([data-manuscripts][aria-pressed=true]) .zbf-evidence-filter{display:none}
	#zbf-research-desk .zbf-manuscript-results button.zbf-manuscript-title{display:block;background:transparent;border:0;padding:0;font-weight:500;text-align:start;line-height:1.5;overflow-wrap:anywhere;white-space:normal}
	#zbf-research-desk .zbf-manuscript-results button.zbf-manuscript-title:hover{color:var(--accent-blue,LinkText);text-decoration:underline}
	#zbf-research-desk .zbf-manuscript-results td small{display:block;margin-top:3px}
	#zbf-research-desk .zbf-manuscript-files{padding:12px;background:light-dark(#f4f5f7,#232326);border-radius:8px;align-items:end}
	#zbf-research-desk .zbf-manuscript-files label{font-weight:600;font-size:13px}
	#zbf-research-desk .zbf-manuscript-files select{width:100%;font-weight:400}
	#zbf-research-desk .zbf-manuscript-results p{font-size:13px;color:var(--fill-secondary,CanvasText)}
	#zbf-research-desk .zbf-manuscript-results :is(th,td){vertical-align:middle;padding:9px 10px;border:0;border-bottom:1px solid light-dark(#0002,#fff2)}
	#zbf-research-desk .zbf-manuscript-results :is(th,td):not(:first-child){text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums}
	#zbf-research-desk .zbf-manuscript-results td:first-child{width:50%}
	#zbf-research-desk .zbf-manuscript-results input[type=checkbox]{appearance:auto;accent-color:var(--accent-blue,#2b66bc);width:16px;height:16px;cursor:pointer}
	#zbf-research-desk .zbf-manuscript-results tr.is-missing{background:light-dark(#fff8ed,#392f22)}
	#zbf-research-desk .zbf-manuscript-results{overflow:auto}
	#zbf-research-desk .zbf-manuscript-search{flex:1;max-width:330px}
	#zbf-research-desk canvas{max-width:100%;height:auto!important}`;
	const head=el('header',dialog);
	el('strong',head,t('BridgeFlow · 科研工作区','BridgeFlow · Research workspace')).style.marginInlineEnd='auto';
	const nav=el('nav',dialog),status=el('output',dialog),body=el('main',dialog);
	function button(parent:Element,label:string,action:()=>unknown) {
		const node=el('button',parent,label);
		node.type='button';
		node.onclick=async()=>{
			node.disabled=true;
			try {await action();} catch (error) {status.textContent=String(error);}
			finally {node.disabled=false;}
		};
		return node;
	}
	function input(parent:Element,label:string,value='') {
		const field=el('input',parent);
		field.placeholder=label;field.setAttribute('aria-label',label);field.value=value;return field;
	}
	function select(parent:Element,options:[string,string][]) {
		const node=el('select',parent);
		for (const [value,label] of options) el('option',node,label).value=value;
		return node;
	}
	function table(labels:string[]) {
		const grid=el('table',body),row=el('tr',el('thead',grid));
		for (const label of labels) el('th',row,label);
		const tbody=el('tbody',grid);
		return (values:string[])=>{
			const tr=el('tr',tbody);
			for (const value of values) el('td',tr,value);
			return el('td',tr);
		};
	}
	let page=new (win as Window & typeof globalThis).AbortController();
	function clear() {
		page.abort();page=new (win as Window & typeof globalThis).AbortController();
		body.replaceChildren();status.textContent='';
		return page.signal;
	}
	function close(){page.abort();life.abort();dialog.remove();}
	button(head,t('关闭','Close'),close);
	dialog.addEventListener('close',close,{signal:life.signal});
	win.addEventListener('unload',close,{signal:life.signal});
	dialog.showModal();
	return {signal:life.signal,t,el,dialog,head,nav,status,body,button,input,select,table,clear,close};
}
export type Panel=ReturnType<typeof createPanel>;
