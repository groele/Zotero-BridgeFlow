import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { itemRef, type Evidence } from '../store/research-data.ts';
import { buildSeedEvidence, figureLibrary, renderFigureThumbnail } from './figure-library.ts';
import { prepareSnapshotEditor } from './snapshot-editor.ts';
import { createPanel } from './panel.ts';
import { sources, title, makeEvidence, searchPapers, AnnotationIndex, checkEvidenceSource, fileStamp } from './sources.ts';
import { legacy, matrixExports } from './evidence-export.ts';
import { evidenceFilter } from './evidence-filter.ts';
import { manuscriptPanel } from './manuscript-panel.ts';
import { writingTools } from './writing.ts';

export function openDesk(
	win: Window,
	kernel: PluginKernel,
	store: WorkspaceStateStore,
	search = false,
	figures = false,
	seed?: FigureLibrarySeed,
	onOpenVisualLibrary?: () => boolean | void,
) {
	if (win.document.getElementById('zbf-research-desk')) return;
	const api = sources(win);
	const ui = createPanel(win);
	const { t, el, body, button, input, select, head, nav, status, clear, table } = ui;
	const db = store.research.value;
	const writeError = t('未能保存，请检查存储位置后重试。', 'Not saved. Check the storage location and retry.');
	const stale = t('记录已修改或移除，请重新打开。', 'Record changed or removed. Reopen it.');
	const index = new AnnotationIndex();
	const off = kernel.notifier.subscribe(['item'], ({ event, ids }) => {
		if (event === 'modify' && ids.length) {
			const affected = new Set<number>();
			for (const raw of ids) {
				const id = Number(raw);
				affected.add(id);
				const parent = api.byId(id)?.parentItemID;
				if (parent) affected.add(parent);
			}
			index.invalidate([...affected]);
		} else index.clear();
	});
	ui.signal.addEventListener('abort', off, { once: true });
	const project = input(head, t('项目', 'Project'), t('默认项目', 'Default'));
	const projects = select(head, [['', t('切换项目', 'Switch project')], ...[...new Set([...db.rows, ...db.manuscriptTargets ?? []].map((r) => r.project))].map((p): [string, string] => [p, p])]);
	let activeView: 'matrix' | 'library' | 'compare' | 'browse' | 'other' = 'matrix';
	const current = () => db.rows.filter((row) => row.project === project.value.trim());
	const useUnits = kernel.prefs.get('workspace.research.matchUnits');
	const filters = el('section', nav);
	filters.className = 'zbf-evidence-filter';
	const filter = input(filters, useUnits ? t('关键词或数值，如 1.55 eV', 'Keyword or value, e.g. 1.55 eV') : t('关键词', 'Filter'));
	filter.addEventListener('keydown', event => {
		if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); matrix(); }
	}, { signal: ui.signal });
	const views = select(filters, [['', t('保存的视图', 'Saved views')], ...Object.keys(db.views).map((v): [string, string] => [v, v])]);
	views.hidden = !kernel.prefs.get('workspace.research.views');
	views.onchange = () => { filter.value = db.views[views.value] ?? ''; matrix(); };
	const save = async () => {
		if (store.research.value !== db || !await store.research.save()) throw new Error(writeError);
	};
	button(filters, t('筛选', 'Filter'), () => matrix());
	if (!views.hidden) button(filters, t('保存视图', 'Save view'), async () => {
		const name = win.prompt(t('视图名', 'View name'))?.trim();
		if (!name || name in Object.prototype) return;
		const hadView = Object.hasOwn(db.views, name);
		const prevVal = db.views[name];
		const addedOpt = !(name in db.views) ? Object.assign(el('option', views, name), { value: name }) : null;
		db.views[name] = filter.value;
		try {
			await save();
		} catch (err) {
			if (hadView) db.views[name] = prevVal;
			else delete db.views[name];
			addedOpt?.remove();
			throw err;
		}
	});
	function edit(row: Evidence, original?: Evidence, fromLibrary = false) {
		activeView = fromLibrary ? 'library' : 'other';
		const signal = clear();
		const snapshot = original && JSON.stringify(original);
		const captured = row.interpretation !== undefined;
		el('h3', body, row.title);
		const paper = api.find(row.item);
		const pdfs = paper ? api.pdfs(paper) : [];
		const ann = row.annotation ? api.find(row.annotation) : undefined;
		if (fromLibrary && ann && (ann.annotationType === 'image' || ann.annotationType === 'ink')) {
			const preview = el('div', body, t('无缓存预览，可定位原文', 'No cached preview. Open the source.'));
			void renderFigureThumbnail(preview, ann, signal, 180);
		}
		const files = select(body, [['', t('无附件', 'No attachment')], ...pdfs.map((p): [string, string] => [itemRef(p), p.attachmentFilename || title(p)])]);
		files.value = row.attachment;
		if (captured) files.remove();
		const form = el('article', body);
		const catListId = 'zbf-figure-categories';
		if (fromLibrary) {
			const dl = el('datalist', body);
			dl.id = catListId;
			for (const cat of new Set(current().map((r) => r.field.trim()).filter(Boolean))) el('option', dl).value = cat;
		}
		const fields: [Exclude<keyof Evidence, 'figureNote'>, string][] = [
			['project', t('项目', 'Project')], ['page', t('PDF 物理页码（从 1 开始）', 'Physical PDF page (1-based)')],
			['field', fromLibrary ? t('分类 / 类别', 'Category / field') : t('自定义字段', 'Field')],
			['value', t('数值或说明', 'Value')], ['unit', t('单位', 'Unit')],
			['source', t('来源类型（原文报告 / 自行推导）', 'Origin (reported / derived)')],
			['figure', fromLibrary ? t('图表编号或 SI 标记（必填）', 'Figure, table or SI reference (required)') : t('图表编号或 SI 标记', 'Figure, table or SI reference')],
			['excerpt', captured ? t('原文快照', 'Source snapshot') : legacy(row) ? t('历史摘录与评注', 'Legacy mixed excerpt and notes') :
				fromLibrary ? t('图表解读与评注', 'Figure interpretation and notes') : t('摘录与评注', 'Excerpt and notes')],
			['claim', t('论点', 'Claim')], ['relation', t('证据关系（支持 / 反对 / 待核实）', 'Relation (support / oppose / verify)')],
			['reviewer', t('审稿意见与回复思路', 'Reviewer comment and response notes')], ['section', t('手稿章节', 'Section')],
			['document', t('关联 Word 文档', 'Word document')],
		];
		if (captured) fields.splice(2, 0, ...fields.splice(7, 1), ['interpretation', t('我的解读', 'My interpretation')]);
		const draft = { ...row };
		const editor = captured ? prepareSnapshotEditor(ui, form, draft, api, signal) : undefined;
		for (const [key, label] of fields) {
			if (editor && key === 'page') continue;
			const main = !editor || ['excerpt', 'interpretation', 'project'].includes(key);
			const wrap = el('label', main ? form : editor.fields, label);
			const control = key === 'excerpt' || key === 'interpretation' || key === 'reviewer' ? el('textarea', wrap) : input(wrap, label);
			if (fromLibrary && key === 'field') control.setAttribute('list', catListId);
			control.value = row[key] ?? '';
			control.dataset.evidence = key;
			control.readOnly = captured && key === 'excerpt';
			if (!control.readOnly) control.oninput = () => { draft[key] = control.value; };
		}
		button(editor?.actions ?? body, t('保存证据', 'Save evidence'), async () => {
			draft.project = draft.project.trim();
			if (fromLibrary && !draft.figure.trim()) throw new Error(t('请填写图表编号', 'Enter a figure label'));
			const attachment = captured ? row.attachment : files.value;
			if (!draft.project || (attachment && !/^[1-9]\d*$/.test(draft.page))) throw new Error(t('请填写项目和有效页码', 'Enter a project and valid page'));
			if (!captured && (attachment !== row.attachment || row.page !== draft.page)) draft.annotation = '';
			if (editor?.changed() && await checkEvidenceSource(draft, api) !== 'ok') throw new Error(stale);
			draft.attachment = attachment;
			if (captured && !original) {
				const pdf = api.find(attachment);
				if (!pdf || await checkEvidenceSource(row, api) !== 'ok') throw new Error(t('请重新检索原批注。', 'Search for the annotation again.'));
				draft.capturedAt = new Date().toISOString();
				draft.fileStamp = await fileStamp(pdf);
			}
			const next = { ...draft };
			const ok = await store.research.changeRows(rows => {
				if (db !== store.research.value || (original && (!rows.includes(original) || snapshot !== JSON.stringify(original)))) throw new Error(stale);
				if ((captured || fromLibrary) && next.annotation && rows.some(r => r !== original && r.project === next.project && r.annotation === next.annotation)) {
					throw new Error(t('该项目已收藏此批注', 'Already saved in this project'));
				}
				return original ? rows.map(r => r === original ? next : r) : [...rows, next];
			}, () => !signal.aborted);
			if (!ok) throw new Error(writeError);
			if (signal.aborted) return;
			project.value = draft.project;
			if (![...projects.options].some((o) => o.value === draft.project)) el('option', projects, draft.project).value = draft.project;
			filter.value = '';
			if (fromLibrary) library();
			else matrix();
		});
		button(editor?.actions ?? body, t('取消', 'Cancel'), () => (fromLibrary ? library() : matrix()));
	}
	async function removeRow(row: Evidence, fromLibrary = false) {
		const msg = fromLibrary
			? t('移除这条图表记录？', 'Remove this figure record?')
			: t('移除这条证据记录？', 'Remove this evidence record?');
		if (!win.confirm(msg)) return;
		if (!await store.research.changeRows(rows => {
			if (db !== store.research.value || !rows.includes(row)) throw new Error(stale);
			return rows.filter(r => r !== row);
		})) throw new Error(writeError);
		if (fromLibrary) library();
		else matrix();
	}
	async function jump(row: Evidence) {
		if (row.attachment) await api.jump(row);
		else {
			const paper = api.find(row.item);
			if (!paper || await kernel.ports.get('workspace')?.focusOrOpenItem({ itemID: paper.id }, win) === 'not-found') {
				throw new Error(t('文献不可用', 'Paper unavailable'));
			}
		}
		ui.close();
	}
	function matrix(rows = current().filter(evidenceFilter(filter.value, useUnits)), hits = false, offset = 0) {
		activeView = 'matrix';
		clear();
		const bar = el('section', body);
		el('span', bar, (rows.length ? offset + 1 : 0) + '–' + Math.min(rows.length, offset + 40) + ' / ' + rows.length);
		if (offset > 0) button(bar, t('上一页', 'Previous'), () => matrix(rows, hits, offset - 40));
		if (offset + 40 < rows.length) button(bar, t('下一页', 'Next'), () => matrix(rows, hits, offset + 40));
		if (rows.length && kernel.prefs.get('workspace.research.export')) matrixExports(ui, bar, rows);
		if (!rows.length) { el('p', body, t('没有匹配记录。先在文库中选择文献，或检索批注后添加证据。', 'Select papers in Zotero or search annotations to add evidence.')); return; }
		const add = table([t('文献 / 来源', 'Paper / source'), t('字段与数据', 'Field and value'), t('原文 / 历史摘录', 'Source / legacy excerpts'), t('我的解读', 'My interpretation'), t('论点 / 关系', 'Claim / relation'), t('操作', 'Actions')]);
		for (const r of rows.slice(offset, offset + 40)) {
			const actions = add([[r.title, r.filename, r.figure, r.page && 'p. ' + r.page, r.pageLabel].filter(Boolean).join(' · '), [r.field, r.value, r.unit, r.source].join(' '), (legacy(r) ? t('历史摘录与评注\n', 'Legacy mixed excerpt and notes\n') : '') + r.excerpt, r.interpretation || '', [r.claim, r.relation, r.section, r.reviewer].join('\n')]);
			button(actions, t('定位', 'Locate'), () => jump(r));
			button(actions, hits ? t('采集', 'Capture') : t('编辑', 'Edit'), () => edit(hits ? { ...r, project: project.value } : r, hits ? undefined : r));
			if (!hits) button(actions, t('移除', 'Remove'), () => removeRow(r, false));
		}
	}
	let comparison: AbortSignal | undefined;
	function compare(selection?: Evidence[], fromLibrary = false) {
		if (!kernel.prefs.get('workspace.research.compare') || !kernel.ports.has('pdf-reader')) return;
		activeView = 'compare';
		const signal = clear();
		comparison = signal;
		if (fromLibrary && kernel.prefs.get('workspace.research.figures')) {
			const topBar = el('section', body);
			button(topBar, t('返回科研图表库', 'Back to figure library'), () => library());
		}
		const rows = (selection ?? current()).filter((r) => r.attachment && r.page);
		if (!rows.length) { el('p', body, t('先保存带附件和页码的证据。', 'Save evidence with a PDF and page first.')); return; }
		const grid = el('article', body);
		for (const side of [0, 1]) {
			const panel = el('div', grid);
			const picker = select(panel, rows.map((r, i) => [String(i), [r.figure, r.field, r.title, api.find(r.attachment)?.attachmentFilename, 'p.' + r.page].filter(Boolean).join(' · ')]));
			picker.selectedIndex = Math.min(side, rows.length - 1);
			const preview = el('div', panel);
			let controller: AbortController | undefined;
			signal.addEventListener('abort', () => controller?.abort(), { once: true });
			async function draw() {
				controller?.abort(); controller = new (win as Window & typeof globalThis).AbortController();
				const job = controller.signal;
				preview.replaceChildren();
				const row = rows[picker.selectedIndex];
				if (!row) return;
				const pdf = api.find(row.attachment);
				const render = kernel.ports.get('pdf-reader')?.renderEvidencePage;
				if (!pdf || pdf.parentItemID !== api.find(row.item)?.id || !render) {
					el('p', preview, t('附件或 PDF 阅读模块不可用', 'Attachment or PDF Reader unavailable'));
					return;
				}
				button(preview, t('打开原文', 'Open source'), () => jump(row));
				const meta = [row.figure, row.field, row.value && [row.value, row.unit].filter(Boolean).join(' '), row.relation, row.claim].filter(Boolean).join(' · ');
				if (meta) el('strong', preview, meta);
				if (row.excerpt) el('p', preview, row.excerpt);
				const ann = row.annotation ? api.find(row.annotation) : undefined;
				if (ann && ann.parentItemID === pdf.id && (ann.annotationType === 'image' || ann.annotationType === 'ink')) {
					const crop = el('div', preview);
					void renderFigureThumbnail(crop, ann, job, 160);
				}
				const canvas = el('canvas', preview);
				try { await render(pdf.id, Number(row.page), canvas, job); }
				catch (error) { if (!job.aborted) el('p', preview, String(error)); }
			}
			picker.onchange = () => void draw();
			void draw();
		}
	}
	function browse() {
		activeView = 'browse';
		const signal = clear();
		const bar = el('section', body);
		if (kernel.prefs.get('workspace.research.search')) {
			const scope = select(bar, [['selected', t('所选文献', 'Selection')], ['collection', t('当前分类', 'Collection')], ['library', t('当前文库', 'Library')]]);
			if (search) scope.value = 'library';
			const query = input(bar, t('批注或简记关键词', 'Annotation or note keywords'), filter.value);
			button(bar, t('检索', 'Search'), async () => {
				status.textContent = t('正在检索…', 'Scanning…');
				const papers = scope.value === 'library' ? api.library(signal) : scope.value === 'collection' ? api.collection() : api.selected;
				const result = await searchPapers(papers, api, store, query.value, signal, (n) => { status.textContent = t('正在检索 ', 'Scanning ') + n; }, index);
				if (signal.aborted) return;
				matrix(result.out, true);
				status.textContent = t('已扫描 / 读取异常 ', 'Scanned / errors ') + result.scanned + ' / ' + result.skipped;
			});
			button(bar, t('取消', 'Cancel'), () => matrix());
		}
		for (const paper of api.selected) {
			const row = el('section', body);
			el('span', row, title(paper));
			button(row, t('新增记录', 'Add record'), () => edit(makeEvidence(project.value, paper)));
			for (const pdf of api.pdfs(paper)) {
				const page = store.getReadingProgress(pdf.id)?.lastPage || 1;
				const entry = { ...makeEvidence(project.value, paper, pdf), page: String(page) };
				button(row, pdf.attachmentFilename || title(pdf), () => edit({ ...entry }));
				if (kernel.prefs.get('workspace.research.resume')) button(row, t('续读 p.', 'Resume p.') + page, () => jump(entry));
			}
		}
	}
	function library() {
		activeView = 'library';
		figureLibrary(ui, api, {
			project: project.value.trim(),
			rows: current(),
			canExport: Boolean(kernel.prefs.get('workspace.research.export')),
			jump,
			edit: (row, original) => edit(row, original, true),
			remove: (row) => removeRow(row, true),
			compare: compareButton.hidden ? undefined : (sel) => compare(sel, true),
			browse,
		});
	}
	function openSeed(nextSeed?: FigureLibrarySeed) {
		if (!kernel.prefs.get('workspace.research.figures')) return;
		if (!nextSeed) { library(); return; }
		const built = buildSeedEvidence(api, project.value.trim(), current(), nextSeed);
		if (built) edit(built.row, built.original, true);
		else library();
	}
	const refreshActiveProject = () => {
		if (activeView === 'library' && kernel.prefs.get('workspace.research.figures')) library();
		else matrix();
	};
	projects.onchange = () => { if (projects.value) { project.value = projects.value; refreshActiveProject(); } };
	project.onchange = refreshActiveProject;
	button(nav, t('证据矩阵', 'Evidence'), () => matrix());
	button(nav, t('采集与检索', 'Capture and search'), browse);
	const compareButton = button(nav, t('图表与 SI 对照', 'Figures and SI'), () => compare());
	const syncComparison = () => {
		compareButton.hidden = !kernel.prefs.get('workspace.research.compare') || !kernel.ports.has('pdf-reader');
		if (compareButton.hidden && comparison && !comparison.aborted) matrix();
		else if (activeView === 'library' && kernel.prefs.get('workspace.research.figures')) library();
	};
	syncComparison();
	const offReader = kernel.bus.on('pdf-reader:availability', syncComparison);
	const offCompare = kernel.prefs.observeKeys(['workspace.research.compare'], syncComparison);
	ui.signal.addEventListener('abort', () => { offReader(); offCompare(); }, { once: true });
	writingTools(ui, kernel, api, current, store.research, jump);
	manuscriptPanel(ui, kernel, api, db, () => project.value.trim(), save);
	const enabled = kernel.prefs.get('workspace.research.figures');
	if (enabled) button(nav, t('图表素材库', 'Figure library'), () => {
		if (onOpenVisualLibrary && onOpenVisualLibrary() !== false) ui.close();
		else library();
	});
	if (enabled && seed) openSeed(seed);
	else if (enabled && figures) library();
	else if (search || !db.rows.length) browse();
	else matrix();
	function openEvidence(row: Evidence) {
		if (!db.rows.includes(row)) { status.textContent = stale; return; }
		project.value = row.project;
		filter.value = '';
		edit(row, row);
	}
	if (store.research.isReadOnly?.()) status.textContent = t('科研记录格式无法识别，已禁止写入。', 'Unrecognized research format. Writes are disabled.');
	return { close: ui.close, signal: ui.signal, openSeed, openEvidence };
}
