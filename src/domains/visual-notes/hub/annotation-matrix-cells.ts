import type { CitationBadgeInfo } from '../../../kernel/types.ts';
import type { CollectedAnnotation } from '../../../services/annotation-utils.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import type { AnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import { summarizeAnnotationEvidence } from '../../../services/annotations/evidence-chain-summary.ts';
import { copyQuoteWithCitation } from '../../../services/quote-citation.ts';
import { openItemPdfAtPage } from '../columns/column-popover-styles.ts';
import {
	matrixEl as el,
	renderHighlightedSnippet,
	renderMatrixEvidenceFooter,
	writeMatrixClipboard,
} from './annotation-matrix-ui.ts';

export type MatrixWordFilter = 'all' | 'cited' | 'uncited';

export function filterMatrixRowsByWordState<T extends { readonly itemID: number }>(
	rows: readonly T[],
	filter: MatrixWordFilter,
	wordBadges?: ReadonlyMap<number, CitationBadgeInfo> | null,
): T[] {
	if (filter === 'all' || !wordBadges) return [...rows];
	return rows.filter((r) => (filter === 'cited' ? wordBadges.has(r.itemID) : !wordBadges.has(r.itemID)));
}

export function createMatrixWordFilterChip(opts: {
	readonly doc: Document;
	readonly zh: boolean;
	readonly onChange: (next: MatrixWordFilter) => void;
}): HTMLButtonElement {
	let filter: MatrixWordFilter = 'all';
	const btn = el(opts.doc, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-matrix-chip';
	const sync = () => {
		btn.textContent = filter === 'cited'
			? (opts.zh ? 'Word：仅已引' : 'Word: Cited')
			: filter === 'uncited'
				? (opts.zh ? 'Word：仅未引' : 'Word: Uncited')
				: (opts.zh ? 'Word：全部' : 'Word: All');
		if (filter !== 'all') btn.setAttribute('data-active', 'true');
		else btn.removeAttribute('data-active');
	};
	sync();
	btn.addEventListener('click', () => {
		filter = filter === 'all' ? 'uncited' : (filter === 'uncited' ? 'cited' : 'all');
		sync();
		opts.onChange(filter);
	});
	return btn;
}

export function appendMatrixWordBadge(
	doc: Document,
	container: HTMLElement,
	badge: CitationBadgeInfo | undefined,
	zh: boolean,
): void {
	if (!badge) return;
	const pill = el(doc, 'span');
	pill.className = 'zbf-matrix-word-badge';
	pill.textContent = `[${badge.ordinal}]`;
	pill.title = zh
		? `当前 Word 文档「${badge.documentName}」已引用（序号 [${badge.ordinal}]）`
		: `Cited in Word "${badge.documentName}" as [${badge.ordinal}]`;
	container.appendChild(pill);
}

export function buildMatrixAnnotationBlock(opts: {
	readonly doc: Document;
	readonly ann: CollectedAnnotation;
	readonly itemID: number;
	readonly colColor: string;
	readonly terms: readonly string[];
	readonly linkIndex: AnnotationLinkIndex;
	readonly zh: boolean;
	readonly csl?: CslFormattingEngine;
	readonly clipboard?: UnifiedClipboardService;
	readonly onStatus: (msg: string) => void;
	readonly onJumpFallback: () => void;
}): HTMLElement {
	const { doc, ann, itemID, colColor, terms, linkIndex, zh, csl, clipboard, onStatus, onJumpFallback } = opts;
	const block = el(doc, 'div');
	block.className = 'zbf-matrix-ann';
	if (colColor) block.style.borderLeftColor = colColor;

	const page = ann.pageLabel ? `[p.${ann.pageLabel}] ` : '';
	const snippet = ann.comment && ann.text
		? `${page}${ann.text}${zh ? `（评注：${ann.comment}）` : ` (Comment: ${ann.comment})`}`
		: `${page}${ann.comment || ann.text}`;

	const content = el(doc, 'div');
	content.className = 'zbf-matrix-ann-body';
	renderHighlightedSnippet(doc, content, snippet, terms);
	block.appendChild(content);

	const tools = el(doc, 'div');
	tools.className = 'zbf-matrix-ann-tools';

	const jumpBtn = el(doc, 'button') as HTMLButtonElement;
	jumpBtn.type = 'button';
	jumpBtn.className = 'zbf-matrix-mini-btn';
	jumpBtn.textContent = '↗';
	jumpBtn.title = zh ? '跳至 PDF 精准标注页' : 'Jump to PDF annotation';
	jumpBtn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		void openItemPdfAtPage({ id: itemID }, Number(ann.pageLabel) || undefined, ann.annotationID).then((ok) => {
			if (!ok) onJumpFallback();
		});
	});

	const quoteBtn = el(doc, 'button') as HTMLButtonElement;
	quoteBtn.type = 'button';
	quoteBtn.className = 'zbf-matrix-mini-btn';
	quoteBtn.textContent = '❝';
	quoteBtn.title = zh
		? '带引文复制摘录（按住 Shift 复制 Markdown）'
		: 'Copy quote with in-text citation (Shift+Click for Markdown)';
	quoteBtn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		void copyQuoteWithCitation({
			itemOrID: itemID,
			quoteText: ann.text,
			commentText: ann.comment,
			pageLabel: ann.pageLabel,
			markdownMode: Boolean((ev as MouseEvent).shiftKey),
			csl,
			clipboard,
		}).then((res) => {
			onStatus(res.ok
				? (zh ? '✓ 已带引文复制该条标注' : '✓ Copied quote with citation')
				: (zh ? '✕ 复制失败' : '✕ Copy failed'));
		});
	});

	tools.append(jumpBtn, quoteBtn);
	block.appendChild(tools);

	const evidence = summarizeAnnotationEvidence(ann.comment, ann.annotationKey, linkIndex);
	if (evidence.hasLinks) renderMatrixEvidenceFooter(doc, block, evidence);

	block.title = zh ? '点击复制此条标注内容' : 'Click to copy annotation';
	block.addEventListener('click', () => {
		onStatus(writeMatrixClipboard(snippet, clipboard)
			? (zh ? '✓ 已复制单条标注内容' : '✓ Copied annotation')
			: (zh ? '✕ 复制失败' : '✕ Copy failed'));
	});
	return block;
}
