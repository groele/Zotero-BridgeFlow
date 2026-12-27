import type { CitationSessionSummary } from '../../../kernel/types.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { evidenceMarkdown, legacy, personalOption, sourceLabel } from './evidence-export.ts';
import type { Evidence, ResearchStore } from '../store/research-data.ts';
import type { Panel } from './panel.ts';
import { title, type Sources } from './sources.ts';

export function inspectCitations(session:CitationSessionSummary,api:Sources) {
	const duplicates=new Map<string,number[]>();
	const reports=[];
	for (const [id,hit] of session.byItemID) {
		const paper=api.byId(id);
		const issues:string[]=[];
		if(!paper || paper.deleted) issues.push('missing');
		else {
			const field=(name:string)=>{try{return String(paper.getField?.(name) || '').trim();}catch{return '';}};
			if(!field('title')) issues.push('title');
			if(!field('date')) issues.push('year');
			if(!field('firstCreator')) issues.push('author');
			if(!api.pdfs(paper).length) issues.push('pdf');
			const doi=field('DOI').toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'');
			if(doi) {
				const matches=duplicates.get(doi) ?? [];
				matches.push(id);
				duplicates.set(doi,matches);
			}
			if(paper.itemType==='preprint' || /arxiv/i.test(field('repository')) || doi.startsWith('10.48550/arxiv.')) issues.push('preprint');
		}
		reports.push({id,ordinal:hit.ordinal,title:paper?title(paper):hit.shortText,issues});
	}
	const repeated=new Set([...duplicates.values()].filter(ids=>ids.length>1).flat());
	for(const report of reports) if(repeated.has(report.id)) report.issues.push('duplicate');
	return reports;
}

export function coverage(rows:Evidence[],api:Sources,session:CitationSessionSummary) {
	const bySection=new Map<string,Map<string,string>>();
	for(const row of rows) {
		const paper=api.find(row.item);
		const subset=bySection.get(row.section) ?? new Map<string,string>();
		subset.set(row.item,!paper?'missing':session.byItemID.has(paper.id)?'cited':'pending');
		bySection.set(row.section,subset);
	}
	return [...bySection].map(([section,items])=>{
		const counts=[...items.values()];
		return {section,total:items.size,cited:counts.filter(v=>v==='cited').length,missing:counts.filter(v=>v==='missing').length};
	});
}

export function writingTools(ui:Panel,kernel:PluginKernel,api:Sources,rows:()=>Evidence[],store:ResearchStore,jump:(row:Evidence)=>Promise<void>) {
	const {clear,el,button,nav,body,table,select,status,t}=ui;
	const names:Record<string,string>={
		missing:t('条目失联','Missing item'),title:t('缺题名','Missing title'),author:t('缺作者','Missing author'),
		year:t('缺日期','Missing date'),pdf:t('无 PDF 附件','No PDF attachment'),preprint:t('核实预印本','Review preprint'),
		duplicate:t('重复 DOI','Duplicate DOI'),
	};
	function audit(id?:string) {
		clear();
		const snap=kernel.ports.get('word-cite')?.getSnapshot();
		const sessions=snap?.sessions ?? [];
		const session=sessions.find(s=>s.sessionID===(id ?? snap?.activeSessionID));
		const bar=el('section',body);
		button(bar,t('重新读取会话','Reload sessions'),()=>audit());
		const picker=select(bar,[['',t('选择文档','Select a document')],...sessions.map((s):[string,string]=>[s.sessionID,s.documentName+' · '+s.sessionID.slice(-6)])]);
		picker.value=session?.sessionID ?? '';
		picker.onchange=()=>audit(picker.value);
		if(!session){el('p',body,t('尚无可用文档。请在 Word 中打开手稿并刷新 Zotero 引文。','Open a document and refresh Zotero citations in Word.'));return;}
		const linked=rows().filter(r=>r.document===session.documentName);
		const ambiguous=sessions.some(s=>s!==session && s.documentName===session.documentName);
		const bind=button(bar,t('关联未绑定的项目记录','Link unassigned project records'),async()=>{
			const pending=rows().filter(row=>!row.document);
			if(!pending.length || !ui.dialog.ownerDocument.defaultView?.confirm(session.documentName+' · '+pending.length)) return;
			const saved = await store.changeRows(current => {
				if (!pending.every(row => current.includes(row) && !row.document)) throw new Error(t('记录已变化，请刷新。','Records changed. Refresh and retry.'));
				return current.map(row => pending.includes(row) ? { ...row, document: session.documentName } : row);
			});
			if (!saved) throw new Error(t('关联未保存，请重试。','Links were not saved. Retry.'));
			audit(session.sessionID);
		});
		bind.disabled=ambiguous;
		if(ambiguous)el('p',body,t('存在同名文档，已禁用按名称关联。','Duplicate document names. Linking by name disabled.'));
		const reports=inspectCitations(session,api);
		const orphans=session.orphans ?? [];
		status.textContent=t('只读快照 · 引用条目 / 有提醒条目 / 断链 ','Read-only snapshot · Cited / flagged / orphaned ')+
			[reports.length,reports.filter(r=>r.issues.length).length,orphans.length].join(' / ')+
			(session.delayCitationUpdates?t(' · Word 延迟更新中',' · Word updates delayed'):'');
		el('h3',body,t('项目覆盖 · 按手动标记的章节统计，引用判定范围为整篇文档','Project coverage by manually assigned section, citations counted document-wide'));
		const add=table([t('章节','Section'),t('候选','Candidates'),t('已引用','Cited'),t('待引用','Pending'),t('失联','Missing')]);
		const scope=ambiguous?rows():[...linked,...rows().filter(row=>!row.document)];
		for(const section of coverage(scope,api,session)) {
			add([section.section || '—',String(section.total),String(section.cited),String(section.total-section.cited-section.missing)]).textContent=String(section.missing);
		}
		el('h3',body,t('引文核对 · 仅基于 Zotero 会话和文库元数据','Citation review using Zotero session and library metadata'));
		const reportRow=table(['#',t('文献','Paper'),t('提醒','Flags'),t('操作','Actions')]);
		for(const orphan of orphans)reportRow([String(orphan.ordinal),orphan.title || orphan.shortText,orphan.kind]);
		for(const r of reports) {
			const actions=reportRow([String(r.ordinal),r.title,r.issues.map(i=>names[i]).join(' · ') || '—']);
			if(api.byId(r.id))button(actions,t('打开','Open'),async()=>{
				await kernel.ports.get('workspace')?.focusOrOpenItem({itemID:r.id});
				ui.close();
			});
		}
	}
	function claims(reviews=false) {
		clear();
		const groups=new Map<string,Evidence[]>();
		for(const row of rows()) {
			const key=(reviews?row.reviewer:row.claim).trim();
			if(!key)continue;
			const list=groups.get(key)??[];
			list.push(row);groups.set(key,list);
		}
		if(!groups.size)el('p',body,t('请在证据记录中填写论点或审稿意见。','Enter a claim or reviewer comment in an evidence record.'));
		const exportRows: Evidence[] = [];
		for(const [label,entries] of groups) {
			el('h3',body,label);
			const add=table([t('关系','Relation'),t('来源','Source'),t('摘录','Excerpt'),t('章节','Section'),t('定位','Locate')]);
			for(const row of entries){
				const source = sourceLabel(row);
				exportRows.push(row);
				button(add([row.relation,source,(legacy(row) ? t('历史摘录与评注\n', 'Legacy mixed excerpt and notes\n') : '') + row.excerpt,row.section]),t('原文','Source'),()=>jump(row));
			}
		}
		if (!exportRows.length || !kernel.prefs.get('workspace.research.export')) return;
		const bar = el('section', body);
		const option = personalOption(ui, bar);
		button(bar,t('生成 Markdown 汇总','Prepare Markdown'),()=>{
			const box=el('textarea',body);
			box.rows=10;
			box.style.width='100%';
			box.value = option.checked
				? Array.from(groups, ([label, entries]) => '## ' + label.replace(/[\r\n]+/g, ' ') + '\n\n' + evidenceMarkdown(entries, true, t)).join('\n')
				: evidenceMarkdown(exportRows, false, t);
			box.select();
		});
	}
	if(kernel.prefs.get('workspace.research.audit')) button(nav,t('写作检查','Writing audit'),()=>audit()).dataset.audit='true';
	if(kernel.prefs.get('workspace.research.claims')) button(nav,t('论点证据','Claims'),()=>claims());
	if(kernel.prefs.get('workspace.research.review')) button(nav,t('审稿意见','Peer review'),()=>claims(true));
}
