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
