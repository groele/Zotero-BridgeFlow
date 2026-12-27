import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import type { Evidence } from '../store/research-data.ts';
import type { Panel } from './panel.ts';
import { personalOption } from './evidence-export.ts';
import { csv, makeEvidence, type Paper, type Sources } from './sources.ts';

export const UNCATEGORIZED_FILTER = '__uncategorized__';
const FIGURE_LABEL_RE = /\b(?:(?:Extended\s+Data|Supplementary|SI)\s+)?(?:Fig(?:ure|\.)?|Table|Scheme|Chart|Plate)\s*S?\d+[a-z]?\b|[图表]\s*S?\d+[a-z]?/i;

export function suggestFigureLabel(ann?: Paper): string {
	for (const raw of [ann?.annotationComment, ann?.annotationText]) {
		const hit = String(raw || '').match(FIGURE_LABEL_RE);
		if (hit) return hit[0].replace(/\s+/g, ' ').trim();
	}
	return '';
}

export function collectFigures(api: Sources, project: string, saved: Evidence[], papers: readonly Paper[] = api.selected): Evidence[] {
	const known = new Set(saved.filter((r) => r.figure.trim()).map((r) => r.annotation).filter(Boolean));
	const out: Evidence[] = [];
	for (const paper of papers) {
		for (const pdf of api.pdfs(paper)) {
			for (const ann of pdf.getAnnotations?.() ?? []) {
				if (ann.deleted || (ann.annotationType !== 'image' && ann.annotationType !== 'ink')) continue;
				const row = makeEvidence(project, paper, pdf, ann);
				if (!row.annotation || known.has(row.annotation)) continue;
				row.figure = suggestFigureLabel(ann);
				known.add(row.annotation);
				out.push(row);
			}
		}
	}
	return out;
}

export function buildSeedEvidence(
	api: Sources,
	project: string,
	saved: Evidence[],
	seed: FigureLibrarySeed,
): { row: Evidence; original?: Evidence } | undefined {
	if (seed.annotationID) {
		const ann = api.byId(seed.annotationID);
		const pdf = ann && !ann.deleted && ann.parentItemID ? api.byId(ann.parentItemID) : undefined;
		const paper = pdf && !pdf.deleted && pdf.parentItemID ? api.byId(pdf.parentItemID) : undefined;
		if (!ann || !pdf || !paper || paper.deleted) return undefined;
		const row = makeEvidence(project, paper, pdf, ann);
		if (seed.figure?.trim()) row.figure = seed.figure.trim();
		else row.figure = suggestFigureLabel(ann);
		if (seed.excerpt?.trim() && !row.excerpt) row.excerpt = seed.excerpt.trim();
		const existing = saved.find((r) => r.project === project && r.figure.trim() && r.annotation && r.annotation === row.annotation);
		return existing ? { row: existing, original: existing } : { row };
	}
	if (seed.attachmentID) {
		const pdf = api.byId(seed.attachmentID);
		const paper = pdf && !pdf.deleted && pdf.parentItemID ? api.byId(pdf.parentItemID) : undefined;
		if (!pdf || !paper || paper.deleted) return undefined;
		const row = makeEvidence(project, paper, pdf);
		if (Number.isInteger(seed.page) && (seed.page as number) > 0) row.page = String(seed.page);
		if (seed.figure?.trim()) row.figure = seed.figure.trim();
		if (seed.excerpt?.trim()) row.excerpt = seed.excerpt.trim();
		const normFig = row.figure.trim().toLowerCase();
		const existing = normFig
			? saved.find((r) => r.project === project && r.attachment === row.attachment && r.page === row.page && r.figure.trim().toLowerCase() === normFig)
			: undefined;
		return existing ? { row: existing, original: existing } : { row };
	}
	if (seed.itemID) {
		const paper = api.byId(seed.itemID);
		if (!paper || paper.deleted) return undefined;
		const row = makeEvidence(project, paper);
		if (seed.figure?.trim()) row.figure = seed.figure.trim();
		if (seed.excerpt?.trim()) row.excerpt = seed.excerpt.trim();
		return { row };
	}
	return undefined;
}

export function filterFigures(rows: Evidence[], category: string, query: string): Evidence[] {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	return rows.filter((r) => {
		if (category === UNCATEGORIZED_FILTER) {
			if (r.field.trim()) return false;
		} else if (category && r.field.trim() !== category) {
			return false;
		}
		if (!terms.length) return true;
		const text = Object.values(r).join(' ').toLowerCase();
		return terms.every((term) => text.includes(term));
	});
}

function cleanLine(text: string): string {
	return String(text || '').replace(/\r?\n+/g, ' ').trim();
}

function buildOpenPdfUri(row: Evidence): string {
	const [lib, attKey] = row.attachment.split(':');
	if (lib !== '1' || !attKey) return '';
	const params: string[] = [];
	if (/^[1-9]\d*$/.test(row.page)) params.push('page=' + row.page);
	const [annLib, annKey] = row.annotation.split(':');
	if (annLib === '1' && annKey) params.push('annotation=' + encodeURIComponent(annKey));
	return 'zotero://open-pdf/library/items/' + encodeURIComponent(attKey) + (params.length ? '?' + params.join('&') : '');
}

export function exportFiguresMarkdown(rows: Evidence[], api: Sources, zh: boolean, personal = false): string {
	const groups = new Map<string, Evidence[]>();
	const uncategorized = zh ? '未分类' : 'Uncategorized';
	for (const row of rows) {
		const cat = row.field.trim() || uncategorized;
		const list = groups.get(cat) ?? [];
		list.push(row);
		groups.set(cat, list);
	}
	const lines: string[] = [zh ? '# 科研图表库导出' : '# Scientific Figure Library Export'];
	for (const [cat, entries] of groups) {
		lines.push('', '## ' + cleanLine(cat));
		for (const row of entries) {
			const paper = api.find(row.item);
			const pdf = api.find(row.attachment);
			const doi = cleanLine(paper?.getField?.('DOI') || '');
			const head = [cleanLine(row.figure), cleanLine(row.title)].filter(Boolean).join(' · ');
			lines.push('', '### ' + (head || row.item));
			const sourceParts = [
				doi && ('DOI: ' + doi),
				pdf?.attachmentFilename && cleanLine(pdf.attachmentFilename),
				row.page && ('p. ' + row.page),
				row.item && ('Ref: ' + row.item),
				buildOpenPdfUri(row),
			].filter(Boolean);
			if (sourceParts.length) lines.push('- ' + (zh ? '来源：' : 'Source: ') + sourceParts.join(' | '));
			if (row.interpretation !== undefined) {
				if (row.excerpt.trim()) lines.push('> ' + cleanLine(row.excerpt));
				if (personal && row.interpretation) lines.push('- ' + (zh ? '我的解读 · ' : 'My interpretation · ') + cleanLine(row.interpretation));
			} else if (row.figureNote) {
				if (row.excerpt.trim()) lines.push('- ' + (zh ? '图表评注 · ' : 'Figure notes · ') + cleanLine(row.excerpt));
			} else if (row.excerpt.trim()) {
				lines.push((zh ? '历史摘录与评注 · ' : 'Legacy mixed excerpt and notes · ') + (personal ? cleanLine(row.excerpt) : zh ? '已省略' : 'Omitted'));
			}
			if (!personal) continue;
			const metric = [row.value, row.unit, row.source].map(cleanLine).filter(Boolean).join(' ');
			if (metric) lines.push('- ' + (zh ? '关键指标 · ' : 'Metric · ') + metric);
			const claim = [row.relation, row.claim, row.section].map(cleanLine).filter(Boolean).join(' · ');
			if (claim) lines.push('- ' + (zh ? '论点 · ' : 'Claim · ') + claim);
			if (row.reviewer.trim()) lines.push('- ' + (zh ? '审稿意见 · ' : 'Review · ') + cleanLine(row.reviewer));
		}
	}
	return lines.join('\n') + '\n';
}

export async function renderFigureThumbnail(container: HTMLElement, ann: Paper, signal: AbortSignal, maxHeight = 210): Promise<void> {
	type Host = {
		Zotero: {
			Annotations: { getCacheImagePath(a: Paper): string; hasCacheImage(a: Paper): Promise<boolean> };
			File: { generateDataURI(path: string, type: string): Promise<string> };
		};
	};
	try {
		const { Annotations, File } = (container.ownerDocument.defaultView as unknown as Host).Zotero;
		if (!await Annotations.hasCacheImage(ann) || signal.aborted || !container.isConnected) return;
		const uri = await File.generateDataURI(Annotations.getCacheImagePath(ann), 'image/png');
		if (!uri || signal.aborted || !container.isConnected) return;
		const img = container.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'img') as HTMLImageElement;
		img.alt = container.textContent || '';
		img.style.cssText = `width:100%;height:${maxHeight}px;object-fit:contain`;
		img.src = uri;
		container.replaceChildren(img);
	} catch { /* Uncached images still have source links. */ }
}

function downloadText(ui: Panel, anchorParent: Element, filename: string, content: string, mime: string): void {
	const win = ui.dialog.ownerDocument.defaultView as (Window & typeof globalThis) | null;
	if (!win) return;
	const url = win.URL.createObjectURL(new win.Blob([content], { type: mime }));
	const a = ui.el('a', anchorParent);
	a.href = url;
	a.download = filename;
	a.click();
	a.remove();
	win.setTimeout(() => win.URL.revokeObjectURL(url), 30000);
}

export interface FigureLibraryOptions {
	readonly project: string;
	readonly rows: Evidence[];
	readonly canExport: boolean;
	readonly jump: (row: Evidence) => Promise<void>;
	readonly edit: (row: Evidence, original?: Evidence) => void;
	readonly remove: (row: Evidence) => Promise<void>;
	readonly compare?: (selected: Evidence[]) => void;
	readonly browse: () => void;
}

export function figureLibrary(ui: Panel, api: Sources, opts: FigureLibraryOptions): void {
	const { clear, body, el, button, select, input, t } = ui;
	const { project, rows, canExport, jump, edit, remove, compare, browse } = opts;
	const signal = clear();
	const saved = rows.filter((r) => r.figure.trim());
	const nav = el('section', body);
	const scope = select(nav, [
		['saved', t('项目图表', 'Project figures')],
		['selected', t('所选文献的未收藏区域批注', 'Unsaved area annotations (selected)')],
		['collection', t('当前分类的未收藏区域批注', 'Unsaved area annotations (collection)')],
	]);
	const hasUncategorized = saved.some((r) => !r.field.trim());
	const categories: [string, string][] = [
		['', t('全部分类', 'All categories')],
		...(hasUncategorized ? [[UNCATEGORIZED_FILTER, t('未分类', 'Uncategorized')] as [string, string]] : []),
		...Array.from(new Set(saved.map((r) => r.field.trim()).filter(Boolean)), (s): [string, string] => [s, s]),
	];
	const category = select(nav, categories);
	const query = input(nav, t('图号、分类、题名、解读或论点', 'Figure, category, title, notes or claim'));
	button(nav, t('手动采集', 'Manual capture'), browse);
	const selected = new Set<Evidence>();
	const paging = el('section', body);
	const grid = el('article', body);
	const cache: Partial<Record<'selected' | 'collection', Evidence[]>> = {};

	function draw(offset = 0) {
		grid.replaceChildren();
		paging.replaceChildren();
		const mode = scope.value as 'saved' | 'selected' | 'collection';
		const stored = mode === 'saved';
		category.disabled = !stored;
		const pool = stored
			? saved
			: (cache[mode] ??= collectFigures(api, project, saved, mode === 'collection' ? api.collection() : api.selected));
		const hits = filterFigures(pool, stored ? category.value : '', query.value);
		el('span', paging, (hits.length ? offset + 1 : 0) + '–' + Math.min(offset + 8, hits.length) + ' / ' + hits.length);
		if (offset) button(paging, t('上一页', 'Previous'), () => draw(offset - 8));
		if (offset + 8 < hits.length) button(paging, t('下一页', 'Next'), () => draw(offset + 8));
		if (compare && stored && selected.size >= 2) {
			button(paging, t('对照所选图表', 'Compare selection') + ' (' + selected.size + ')', () => compare([...selected]));
		}
		if (stored && selected.size > 0) {
			button(paging, t('清空选择', 'Clear selection'), () => { selected.clear(); draw(offset); });
		}
		if (stored && canExport && hits.length) {
			const exportRows = selected.size ? [...selected] : hits;
			const personal = personalOption(ui, paging);
			button(paging, t('导出 CSV', 'Export CSV'), () => {
				downloadText(ui, paging, 'BridgeFlow-figures.csv', '\uFEFF' + csv(exportRows, personal.checked), 'text/csv;charset=utf-8');
			});
			button(paging, t('导出 Markdown', 'Export Markdown'), () => {
				const md = exportFiguresMarkdown(exportRows, api, isChineseLocale(ui.dialog.ownerDocument), personal.checked);
				downloadText(ui, paging, 'BridgeFlow-figures.md', md, 'text/markdown;charset=utf-8');
			});
		}
		if (!hits.length) {
			el('p', grid, stored
				? t('选择未收藏区域批注，或在阅读器右键区域批注收藏，或手动采集并填写图号。', 'Choose unsaved area annotations, right-click an image annotation in the reader, or capture evidence with a figure label.')
				: t('当前范围没有未收藏的区域批注（image / ink）。', 'No unsaved area annotations (image / ink) found in this scope.'));
		}
		for (const row of hits.slice(offset, offset + 8)) {
			const card = el('div', grid);
			card.style.cssText = 'border:1px solid var(--material-border,#8886);border-radius:8px;padding:12px;overflow-wrap:anywhere';
			const paper = api.find(row.item), pdf = api.find(row.attachment), ann = api.find(row.annotation);
			el('strong', card, [row.figure, row.field, row.title].filter(Boolean).join(' · '));
			el('p', card, [paper?.getField?.('DOI'), pdf?.attachmentFilename, row.page && 'p. ' + row.page].filter(Boolean).join(' · '));
			const valid = Boolean(paper && pdf && pdf.parentItemID === paper.id);
			if (row.annotation) {
				if (valid && ann && ann.parentItemID === pdf?.id) {
					const preview = el('div', card, t('无缓存预览，可定位原文', 'No cached preview. Open the source.'));
					if (ann.annotationType === 'image' || ann.annotationType === 'ink') void renderFigureThumbnail(preview, ann, signal);
				} else {
					el('p', card, t('原批注不可用，请核对来源', 'Original annotation unavailable. Verify the source.'));
				}
			} else if (row.attachment && !valid) {
				el('p', card, t('原附件不可用，请核对来源', 'Original attachment unavailable. Verify the source.'));
			}
			const metric = [row.value, row.unit, row.source].filter(Boolean).join(' ');
			if (metric) el('p', card, metric);
			if (row.excerpt) el('p', card, row.excerpt);
			const claim = [row.relation, row.claim, row.section].filter(Boolean).join(' · ');
			if (claim) el('p', card, claim);
			const actions = el('section', card);
			button(actions, stored ? t('编辑解读', 'Edit & interpret') : t('收藏并解读', 'Save & interpret'), () => edit(row, stored ? row : undefined));
			button(actions, t('定位', 'Locate'), () => jump(row));
			if (stored && compare && valid && row.page) {
				button(actions, selected.has(row) ? t('取消选择', 'Deselect') : t('加入对照', 'Select for comparison'), () => {
					if (!selected.delete(row)) selected.add(row);
					draw(offset);
				});
			}
			if (stored) button(actions, t('移除', 'Remove'), () => remove(row));
		}
	}
	scope.onchange = category.onchange = query.oninput = () => draw();
	draw();
}
