import { mountReadingIndex, type ReadingSelection } from '../reading-index.ts';
import { READING_LAYOUT_CSS } from '../reading-layout.ts';
import type { CollectedAnnotation } from '../../../services/annotation-utils.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import { formatHubAnnotationBody, type ItemNotesAggregate } from '../../../services/collection-notes.ts';
import { tokenizeAnnotationComment } from '../../../services/annotations/annotation-link-parser.ts';
import { getAnnotationLinkIndex, type AnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import { summarizeAnnotationEvidence } from '../../../services/annotations/evidence-chain-summary.ts';
import {
	createEvidenceLinkPill,
	renderHighlightedSnippet,
	renderHubEvidenceFooter,
	writeMatrixClipboard,
} from './annotation-matrix-ui.ts';
import { openItemPdfAtPage } from '../columns/column-popover-styles.ts';
import { readItemRemarkWithFallback, writeItemRemarkWithSync, type VisualNotesDataSource } from '../data-source.ts';
import type { CitationBadgeInfo } from '../../../kernel/types.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import { bindLiveBriefNoteInput, COLLECTION_HUB_CSS, mountHubAnnotationExtraButtons, renderHubBriefQuickTags } from './collection-notes-inline.ts';
import { appendMatrixWordBadge } from './annotation-matrix-cells.ts';
import { createGallerySvgIcon, renderRichTitleNodes, resolvePastelTagStyle } from '../gallery/gallery-icons.ts';

export { COLLECTION_HUB_CSS };

const HUB_STYLE_ID = 'zbf-collection-hub-style';

export function hubEl<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K): HTMLElementTagNameMap[K] {
	return doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
}

export function ensureCollectionHubStyles(doc: Document): void {
	if (!doc) return;
	const existing = doc.getElementById(HUB_STYLE_ID);
	if (existing) {
		if (existing.textContent !== COLLECTION_HUB_CSS + READING_LAYOUT_CSS) existing.textContent = COLLECTION_HUB_CSS + READING_LAYOUT_CSS;
		return;
	}
	const style = hubEl(doc, 'style');
	style.id = HUB_STYLE_ID;
	style.textContent = COLLECTION_HUB_CSS + READING_LAYOUT_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
}

export function renderHubAnnotationsList(opts: {
	doc: Document;
	scroll: HTMLElement;
	selection?: ReadingSelection;
	annotations: readonly CollectedAnnotation[];
	colorHexByLabel: ReadonlyMap<string, string>;
	preferComment: boolean;
	enableAnnotationLinks?: boolean;
	linkIndex?: AnnotationLinkIndex; terms: readonly string[]; zh: boolean;
	csl?: CslFormattingEngine; clipboard?: UnifiedClipboardService;
	wordBadges?: ReadonlyMap<number, CitationBadgeInfo> | null;
	onCiteWord?: (itemID: number) => void; onAnnotationMutated?: () => void;
	onStatus: (msg: string) => void; onOpenItem: (itemID: number) => void;
}): void {
	const { doc, scroll, annotations, colorHexByLabel, preferComment, terms, zh } = opts;
	if (!annotations.length) {
		const empty = hubEl(doc, 'div');
		empty.className = 'zbf-matrix-empty';
		empty.textContent = zh ? '当前范围与筛选条件下暂无标注。' : 'No matching annotations in this scope.';
		scroll.appendChild(empty);
		return;
	}
	const byItem = new Map<number, CollectedAnnotation[]>();
	for (const a of annotations) {
		const list = byItem.get(a.itemID) || [];
		list.push(a);
		byItem.set(a.itemID, list);
	}
	mountReadingIndex(scroll, Array.from(byItem, ([id, list]) => {
		const weight = 2.2 + list.reduce((sum, a) => sum + 1.8 + Math.ceil((a.text.length + a.comment.length) / 90) * 0.9, 0);
		return { id, title: list[0].itemTitle, meta: list[0].creatorYear, count: list.length, weight, list };
	}), zh, opts.selection, ({ id: itemID, list }, page) => {
		const card = hubEl(doc, 'div');
		card.className = 'zbf-notebook-card';
		const head = hubEl(doc, 'div');
		head.className = 'zbf-notebook-card-head';
		const headMain = hubEl(doc, 'div');
		headMain.className = 'zbf-notebook-item-head-main';
		const itemBtn = hubEl(doc, 'button');
		itemBtn.type = 'button';
		itemBtn.className = 'zbf-notebook-item-btn';
		itemBtn.appendChild(createGallerySvgIcon(doc, 'doc', 15));
		const titleSpan = hubEl(doc, 'span');
		renderRichTitleNodes(doc, titleSpan, list[0].itemTitle);
		itemBtn.appendChild(titleSpan);
		appendMatrixWordBadge(doc, itemBtn, opts.wordBadges?.get(itemID), zh);
		itemBtn.addEventListener('click', () => {
			void openItemPdfAtPage({ id: itemID }).then((ok) => { if (!ok) opts.onOpenItem(itemID); });
		});
		const meta = hubEl(doc, 'span');
		meta.className = 'zbf-notebook-meta';
		meta.textContent = [list[0].creatorYear, zh ? `${list.length} 条标注` : `${list.length} notes`].filter(Boolean).join(' · ');
		headMain.append(itemBtn, meta);
		const headBtns = hubEl(doc, 'div');
		headBtns.className = 'zbf-reading-ref-actions';
		if (opts.onCiteWord) {
			const citeBtn = hubEl(doc, 'button');
			citeBtn.type = 'button';
			citeBtn.className = 'zbf-reading-open-pill';
			citeBtn.textContent = zh ? '插 Word' : 'Cite';
			citeBtn.addEventListener('click', () => opts.onCiteWord?.(itemID));
			headBtns.appendChild(citeBtn);
		}
		const openBtn = hubEl(doc, 'button');
		openBtn.type = 'button';
		openBtn.className = 'zbf-reading-open-pill';
		openBtn.textContent = zh ? '打开文献' : 'Open';
		openBtn.addEventListener('click', () => { void openItemPdfAtPage({ id: itemID }).then((ok) => { if (!ok) opts.onOpenItem(itemID); }); });
		headBtns.appendChild(openBtn);
		head.append(headMain, headBtns);
		card.appendChild(head);

		const annGrid = hubEl(doc, 'div');
		annGrid.className = 'zbf-notebook-ann-grid';
		if (list.length > 1) annGrid.setAttribute('data-multi', 'true');

		for (const ann of list) {
			const row = hubEl(doc, 'div');
			row.className = 'zbf-notebook-ann-row';
			const accent = colorHexByLabel.get(ann.colorLabel) || ann.color || '#3b82f6';
			row.style.borderInlineStartColor = accent;
			const linksEnabled = opts.enableAnnotationLinks !== false;
			const evidence = linksEnabled
				? summarizeAnnotationEvidence(ann.comment, ann.annotationKey, opts.linkIndex || getAnnotationLinkIndex())
				: null;
			const body = formatHubAnnotationBody(ann, preferComment);
			const bar = hubEl(doc, 'div');
			bar.className = 'zbf-reading-ref';
			const refLeft = hubEl(doc, 'div');
			refLeft.className = 'zbf-reading-ref-left';
			const badge = hubEl(doc, 'span');
			badge.className = 'zbf-ann-badge';
			const dot = hubEl(doc, 'span');
			dot.className = 'zbf-ann-badge-dot';
			dot.style.background = accent;
			const lbl = hubEl(doc, 'span');
			lbl.textContent = ann.colorLabel || 'Note';
			badge.append(dot, lbl);
			refLeft.appendChild(badge);
			if (ann.pageLabel) {
				const pg = hubEl(doc, 'span');
				pg.className = 'zbf-ann-page';
				pg.textContent = `p. ${ann.pageLabel}`;
				refLeft.appendChild(pg);
			}
			const refActs = hubEl(doc, 'div');
			refActs.className = 'zbf-reading-ref-actions';
			const jump = hubEl(doc, 'button');
			jump.type = 'button';
			jump.textContent = zh ? '跳至 PDF' : 'Open PDF';
			jump.addEventListener('click', () => {
				void openItemPdfAtPage({ id: itemID }, Number(ann.pageLabel) || undefined, ann.annotationID).then((ok) => {
					if (!ok) opts.onOpenItem(itemID);
				});
			});
			const copy = hubEl(doc, 'button');
			copy.type = 'button';
			const defaultCopyLabel = zh ? '复制' : 'Copy';
			copy.textContent = defaultCopyLabel;
			copy.addEventListener('click', () => {
				const ok = writeMatrixClipboard(body, opts.clipboard);
				copy.textContent = ok ? (zh ? '✓ 已复制' : '✓ Copied') : (zh ? '复制失败' : 'Copy failed');
				if (ok) copy.setAttribute('data-copied', 'true');
				opts.onStatus(copy.textContent);
				doc.defaultView?.setTimeout?.(() => {
					if (copy.isConnected) {
						copy.textContent = defaultCopyLabel;
						copy.removeAttribute('data-copied');
					}
				}, 1600);
			});
			refActs.append(jump, copy);
			mountHubAnnotationExtraButtons({ doc, refActs, row, ann, itemID, zh, csl: opts.csl, clipboard: opts.clipboard, onStatus: opts.onStatus, onAnnotationMutated: opts.onAnnotationMutated });
			bar.append(refLeft, refActs);
			row.appendChild(bar);
			if (ann.text && !(preferComment && ann.comment)) {
				const quote = hubEl(doc, 'blockquote');
				renderHighlightedSnippet(doc, quote, ann.text, terms);
				row.appendChild(quote);
			}
			if (ann.comment) {
				const comment = hubEl(doc, 'p');
				comment.className = 'zbf-reading-comment';
				const label = hubEl(doc, 'strong');
				label.textContent = zh ? '评注' : 'Comment';
				const content = hubEl(doc, 'span');
				const segments = linksEnabled ? tokenizeAnnotationComment(ann.comment) : [];
				if (segments.some((s) => s.kind === 'link')) {
					for (const seg of segments) {
						if (seg.kind === 'text') {
							const span = hubEl(doc, 'span');
							renderHighlightedSnippet(doc, span, seg.text, terms);
							content.appendChild(span);
						} else {
							content.appendChild(createEvidenceLinkPill(doc, seg.link));
						}
					}
				} else {
					renderHighlightedSnippet(doc, content, ann.comment, terms);
				}
				comment.append(label, content);
				row.appendChild(comment);
			}
			if (ann.tags.length) {
				const tagRow = hubEl(doc, 'div');
				tagRow.className = 'zbf-notebook-ann-tags';
				for (const t of ann.tags) {
					const pill = hubEl(doc, 'span');
					pill.className = 'zbf-notebook-ann-tag';
					const pal = resolvePastelTagStyle(t);
					pill.style.background = `light-dark(${pal.bg}, ${pal.darkBg})`;
					pill.style.color = `light-dark(${pal.fg}, ${pal.darkFg})`;
					pill.textContent = t;
					tagRow.appendChild(pill);
				}
				row.appendChild(tagRow);
			}
			if (evidence?.hasLinks) renderHubEvidenceFooter(doc, row, evidence, zh);
			annGrid.appendChild(row);
		}
		card.appendChild(annGrid);
		page.appendChild(card);
	});
}

export function renderHubNotesList(opts: {
	doc: Document;
	win: Window;
	scroll: HTMLElement;
	selection?: ReadingSelection;
	entries: readonly ItemNotesAggregate[];
	syncExtra: boolean;
	dataSource?: VisualNotesDataSource;
	terms: readonly string[];
	zh: boolean;
	clipboard?: UnifiedClipboardService;
	wordBadges?: ReadonlyMap<number, CitationBadgeInfo> | null;
	onCiteWord?: (itemID: number) => void;
	onRemarkMutated?: () => void;
	onStatus: (msg: string) => void;
	onOpenItem?: (itemID: number) => void;
}): void {
	const { doc, win, scroll, entries, syncExtra, dataSource, terms, zh } = opts;
	if (!entries.length) {
		const empty = hubEl(doc, 'div');
		empty.className = 'zbf-matrix-empty';
		empty.textContent = zh ? '当前范围下暂无匹配的文献或笔记。' : 'No matching items or notes.';
		scroll.appendChild(empty);
		return;
	}
	mountReadingIndex(scroll, entries.map(entry => ({
		id: entry.itemID, title: entry.title, meta: entry.creatorYear,
		count: entry.childNotes.length + Number(Boolean(entry.briefNote)),
		weight: 2.2 + entry.childNotes.length * 1.6 + (entry.briefNote ? 0.6 : 0),
		entry,
	})), zh, opts.selection, ({ entry }, page) => {
		const card = hubEl(doc, 'div');
		card.className = 'zbf-notebook-card';
		const head = hubEl(doc, 'div');
		head.className = 'zbf-notebook-card-head';
		const headMain = hubEl(doc, 'div');
		headMain.className = 'zbf-notebook-item-head-main';
		const itemBtn = hubEl(doc, 'button');
		itemBtn.type = 'button';
		itemBtn.className = 'zbf-notebook-item-btn';
		itemBtn.appendChild(createGallerySvgIcon(doc, 'doc', 15));
		const titleSpan = hubEl(doc, 'span');
		renderRichTitleNodes(doc, titleSpan, entry.title);
		itemBtn.appendChild(titleSpan);
		appendMatrixWordBadge(doc, itemBtn, opts.wordBadges?.get(entry.itemID), zh);
		const openEntry = () => {
			if (opts.onOpenItem) opts.onOpenItem(entry.itemID);
			else (win as any).ZoteroPane?.itemsView?.selectItem?.(entry.itemID);
		};
		itemBtn.addEventListener('click', openEntry);
		const meta = hubEl(doc, 'span');
		meta.className = 'zbf-notebook-meta';
		meta.textContent = entry.creatorYear;
		headMain.append(itemBtn, meta);
		const headBtns = hubEl(doc, 'div');
		headBtns.className = 'zbf-reading-ref-actions';
		if (opts.clipboard && entry.item) {
			const citeCopyBtn = hubEl(doc, 'button');
			citeCopyBtn.type = 'button';
			citeCopyBtn.className = 'zbf-reading-open-pill';
			citeCopyBtn.textContent = zh ? '复制引文' : 'Copy Cite';
			citeCopyBtn.addEventListener('click', () => {
				void opts.clipboard!.copyItems([entry.item], { source: 'tab-menu' }).then((ok) => {
					opts.onStatus(ok ? (zh ? '✓ 已复制 CSL 引文并记入反查历史' : '✓ Copied CSL citation') : (zh ? '✕ 复制失败' : '✕ Copy failed'));
				});
			});
			headBtns.appendChild(citeCopyBtn);
		}
		if (opts.onCiteWord) {
			const citeBtn = hubEl(doc, 'button');
			citeBtn.type = 'button';
			citeBtn.className = 'zbf-reading-open-pill';
			citeBtn.textContent = zh ? '插 Word' : 'Cite';
			citeBtn.addEventListener('click', () => opts.onCiteWord?.(entry.itemID));
			headBtns.appendChild(citeBtn);
		}
		const openBtn = hubEl(doc, 'button');
		openBtn.type = 'button';
		openBtn.className = 'zbf-reading-open-pill';
		openBtn.textContent = zh ? '打开文献' : 'Open';
		openBtn.addEventListener('click', openEntry);
		headBtns.appendChild(openBtn);
		head.append(headMain, headBtns);

		const briefRow = hubEl(doc, 'div');
		briefRow.className = 'zbf-notebook-brief-row';
		const briefTop = hubEl(doc, 'div');
		briefTop.className = 'zbf-notebook-brief-top';
		const briefLbl = hubEl(doc, 'span');
		briefLbl.className = 'zbf-notebook-brief-lbl';
		briefLbl.textContent = zh ? '简记' : 'Brief';
		briefTop.appendChild(briefLbl);
		const briefInput = hubEl(doc, 'textarea');
		briefInput.rows = Math.min(4, Math.max(1, (entry.briefNote.match(/\n/g)?.length || 0) + 1));
		briefInput.className = 'zbf-notebook-brief-input';
		briefInput.value = entry.briefNote;
		briefInput.placeholder = zh ? '添加多行简记（Enter 换行，Ctrl+Enter 保存，Esc 取消）…' : 'Add multiline brief note (Enter newline, Ctrl+Enter save)…';
		briefInput.setAttribute('aria-label', briefLbl.textContent);
		renderHubBriefQuickTags(doc, briefTop, briefInput, zh);
		bindLiveBriefNoteInput({
			input: briefInput,
			initialValue: entry.briefNote,
			readCurrent: () => readItemRemarkWithFallback(entry.item, dataSource),
			writeLive: (val) => { writeItemRemarkWithSync(entry.item, val, false, dataSource); opts.onRemarkMutated?.(); },
			writeFinal: (val) => { writeItemRemarkWithSync(entry.item, val, syncExtra, dataSource); opts.onRemarkMutated?.(); },
			persistDisk: dataSource?.persistRemarks ? () => dataSource.persistRemarks!() : undefined,
			onStatus: opts.onStatus,
			zh,
		});
		briefRow.append(briefTop, briefInput);
		card.append(head, briefRow);

		for (const cn of entry.childNotes) {
			const noteBox = hubEl(doc, 'details');
			const summary = hubEl(doc, 'summary');
			summary.textContent = (cn.duplicateCount || 1) > 1 ? `${cn.heading} (×${cn.duplicateCount})` : cn.heading;
			const excerpt = hubEl(doc, 'p');
			noteBox.className = 'zbf-notebook-note-box';
			const bodyText = cn.snippet.startsWith(`${cn.heading} · `) ? cn.snippet.slice(cn.heading.length + 3) : cn.snippet;
			renderHighlightedSnippet(doc, excerpt, `${cn.dateModified ? `[${cn.dateModified}] ` : ''}${bodyText}`, terms);
			const open = hubEl(doc, 'button');
			open.type = 'button';
			open.textContent = zh ? '打开完整笔记' : 'Open full note';
			open.addEventListener('click', () => (win as any).ZoteroPane?.openNote?.(cn.noteID, { openInWindow: false }));
			noteBox.append(summary, excerpt, open);
			card.appendChild(noteBox);
		}
		page.appendChild(card);
	});
}
