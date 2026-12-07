import { yieldToHost } from '../../../services/cooperative-scheduling.ts';
import { awaitCrossCompartment, unwrapXray } from '../../../services/host/host-queries.ts';
import { cachePdfPageTextItems, type RawPdfTextItem } from '../../../services/host/reader-figure-crop-zones.ts';
import type { PdfTextItemLike } from './citation-preview-extract.ts';
import {
	findPrevSameColumnLine,
	scoreCaptionCandidate,
	type GroupedPdfLine,
} from './figure-caption-scoring.ts';

export interface PdfFigureEntry {
	readonly id: string;
	readonly kind: 'figure' | 'table';
	readonly label: string;
	readonly caption: string;
	readonly pageNumber: number;
	readonly pageLabel?: string;
	readonly x?: number;
	readonly endX?: number;
	readonly y?: number;
}

export interface PdfIndexDocLike {
	readonly numPages?: number;
	getPageLabels?(): Promise<readonly string[] | null>;
	getPage?(pageNumber: number): Promise<{
		getTextContent?(): Promise<{ items?: readonly PdfTextItemLike[] }>;
	}>;
}

interface ScoredFigureEntry {
	readonly entry: PdfFigureEntry;
	readonly score: number;
}

const CAPTION_RE = /^(?:(Fig(?:ure|s\.?|\.)?|Scheme|Chart|Plate|Box|Algorithm|图|算法)\s*(S?(?:\d+(?:\.\d+)?[A-Za-z]?|[IVX]{1,4}))|(Table|Tab\.|Tables|表)\s*(S?(?:\d+(?:\.\d+)?[A-Za-z]?|[IVX]{1,4})))(\s*[:：.|—\-]\s*|\s+(?=[A-Z\u4e00-\u9fa5(])|(?=\()|\s*$)(.*)$/i;
const ROMAN_ONLY_RE = /^[IVX]{1,4}$/i;
const VALID_ROMAN_RE = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/i;
const MAX_CACHED_ATTACHMENTS = 32;
const PAGE_SCAN_BATCH_SIZE = 4;
const figureIndexCache = new Map<number, readonly PdfFigureEntry[]>();

export function clearFigureIndexCache(attachmentID?: number): void {
	if (typeof attachmentID === 'number') {
		figureIndexCache.delete(attachmentID);
		return;
	}
	figureIndexCache.clear();
}

interface RawLinePart {
	readonly x: number;
	readonly endX: number;
	readonly hasWidth: boolean;
	readonly str: string;
	readonly fontSize: number;
	readonly fontName: string;
}

function groupPageLines(items: readonly PdfTextItemLike[]): { lines: GroupedPdfLine[]; medianFontSize: number } {
	const buckets: Array<{ y: number; parts: RawLinePart[] }> = [];
	const fontSizes: number[] = [];
	for (const rawItem of items) {
		const item = unwrapXray(rawItem) as PdfTextItemLike & { height?: number; fontName?: string };
		const str = String(item?.str || '');
		if (!str.trim()) continue;
		const x = Number(item.transform?.[4] ?? 0);
		const y = Number(item.transform?.[5] ?? 0);
		const scaleY = Math.hypot(Number(item.transform?.[0] ?? 0), Number(item.transform?.[1] ?? 0));
		const fontSize = Number(item.height || scaleY || 0);
		if (fontSize > 4 && str.length >= 4) fontSizes.push(fontSize);
		const fontName = String(item.fontName || '');
		const w = Number(item.width ?? 0);
		const hasWidth = w > 0;
		const endX = x + (hasWidth ? w : str.length * 4.2);
		const match = buckets.find((l) => Math.abs(l.y - y) <= 4.5);
		if (match) {
			match.parts.push({ x, endX, hasWidth, str, fontSize, fontName });
		} else {
			buckets.push({ y, parts: [{ x, endX, hasWidth, str, fontSize, fontName }] });
		}
	}
	buckets.sort((a, b) => b.y - a.y);
	fontSizes.sort((a, b) => a - b);
	const medianFontSize = fontSizes.length ? fontSizes[Math.floor(fontSizes.length / 2)] : 0;

	const lines: GroupedPdfLine[] = [];
	for (const bucket of buckets) {
		bucket.parts.sort((a, b) => a.x - b.x);
		let accText = '';
		let startX = 0;
		let prevEndX = -Infinity;
		let prevHasWidth = false;
		let firstFont = '';
		let hasFontSwitch = false;
		let lineFontSize = 0;

		const flush = () => {
			const cleaned = accText.replace(/\s+/g, ' ').trim();
			if (cleaned) {
				lines.push({
					x: startX,
					endX: prevEndX,
					y: bucket.y,
					text: cleaned,
					fontSize: lineFontSize,
					firstFont,
					hasFontSwitch,
				});
			}
			accText = '';
			hasFontSwitch = false;
			firstFont = '';
			lineFontSize = 0;
		};

		for (const p of bucket.parts) {
			if (accText && p.x - prevEndX > 14) flush();
			if (!accText) {
				startX = p.x;
				firstFont = p.fontName;
				lineFontSize = p.fontSize;
				accText = p.str;
			} else {
				if (firstFont && p.fontName && p.fontName !== firstFont) hasFontSwitch = true;
				const gap = p.x - prevEndX;
				// When exact glyph width is reported, intra-word kerning splits ("Fig"+"ure", "1"+".", "Fig. 1"+"(a)") have gap <= 1.35pt
				const intraWordKern = prevHasWidth && gap <= 1.35 && !/:$/.test(accText);
				const punctGlue = gap <= 1.1 && (/^[(),.:;\[\]–—\-]/.test(p.str) || /[(\[–—\-]$/.test(accText));
				accText += intraWordKern || punctGlue || /\s$/.test(accText) || /^\s/.test(p.str) ? p.str : ` ${p.str}`;
			}
			prevEndX = Math.max(prevEndX, p.endX);
			prevHasWidth = p.hasWidth;
		}
		if (accText) flush();
	}
	return { lines, medianFontSize };
}

function normalizePrefix(rawPrefix: string, isFig: boolean): string {
	if (!isFig) return rawPrefix.startsWith('表') ? '表' : 'Table';
	if (rawPrefix.startsWith('图') || rawPrefix.startsWith('算法')) return rawPrefix;
	if (/^(?:scheme|chart|plate|box|algorithm)$/i.test(rawPrefix)) {
		return rawPrefix.charAt(0).toUpperCase() + rawPrefix.slice(1).toLowerCase();
	}
	return 'Fig.';
}

function findNextColumnLineIndex(
	lines: readonly GroupedPdfLine[],
	fromIdx: number,
	minX: number,
	maxRight: number,
	allowCenteredUnder = false,
): number {
	const cur = lines[fromIdx];
	for (let j = fromIdx + 1; j < lines.length; j++) {
		const cand = lines[j];
		const dy = cur.y - cand.y;
		if (dy > 20) break;
		if (dy < 4) continue;
		const inSpan = cand.x >= minX - 16 && cand.x <= Math.max(minX + 72, maxRight - 16);
		const centeredHeader = allowCenteredUnder && cur.x >= cand.x - 12 && cur.endX <= cand.endX + 16 && cand.endX - cand.x <= 280;
		if (inSpan || centeredHeader) return j;
	}
	return -1;
}

function extractScoredPageCaptions(
	items: readonly PdfTextItemLike[],
	pageNumber: number,
): ScoredFigureEntry[] {
	const { lines, medianFontSize } = groupPageLines(items);
	const bestOnPage = new Map<string, ScoredFigureEntry>();

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const m = CAPTION_RE.exec(line.text);
		if (!m) continue;
		if ((m[1] && /^figs/i.test(m[1])) || (m[3] && /^tables$/i.test(m[3]))) continue;

		const isFig = Boolean(m[1]);
		const kind: 'figure' | 'table' = isFig ? 'figure' : 'table';
		const rawPrefix = isFig ? m[1] : m[3];
		const rawNum = isFig ? m[2] : m[4];
		if (ROMAN_ONLY_RE.test(rawNum)) {
			if (!VALID_ROMAN_RE.test(rawNum)) continue;
			if (isFig && rawNum.toUpperCase() === 'I' && !/[:：.|—\-]/.test(String(m[5] ?? ''))) continue;
		}

		const prefix = normalizePrefix(rawPrefix, isFig);
		const num = ROMAN_ONLY_RE.test(rawNum) ? rawNum.toUpperCase() : rawNum;
		const delimiter = String(m[5] ?? '');
		let caption = String(m[6] || '').trim();
		let minStartX = line.x;
		let maxEndX = line.endX;
		let anchorY = line.y;
		let standaloneHeader = false;
		let lookIdx = i;

		// Support Elsevier / IEEE / APA 2-line captions where line 1 is standalone "Table 1" / "TABLE I" / "Figure 1"
		// and the next same-column line directly below it is the descriptive title.
		if (!caption && !/[:：]/.test(delimiter)) {
			const nextIdx = findNextColumnLineIndex(lines, i, line.x, maxEndX, true);
			if (nextIdx !== -1) {
				const next = lines[nextIdx];
				if (!CAPTION_RE.test(next.text) && next.text.length >= 10) {
					caption = next.text.trim();
					minStartX = Math.min(minStartX, next.x);
					maxEndX = Math.max(maxEndX, next.endX);
					anchorY = next.y;
					standaloneHeader = true;
					lookIdx = nextIdx;
				}
			}
		}

		let mergedLines = 0;
		while (caption.length < 130 && mergedLines < 2) {
			if (/[.。!?]$/.test(caption) && caption.length >= 64) break;
			const nextIdx = findNextColumnLineIndex(lines, lookIdx, minStartX, maxEndX, false);
			if (nextIdx === -1) break;
			const nextLine = lines[nextIdx];
			if (CAPTION_RE.test(nextLine.text)) break;
			caption = `${caption} ${nextLine.text}`.trim();
			maxEndX = Math.max(maxEndX, nextLine.endX);
			lookIdx = nextIdx;
			mergedLines++;
		}

		const prevSameCol = findPrevSameColumnLine(lines, i);
		const score = scoreCaptionCandidate({
			line,
			rawNum: num,
			delimiter,
			caption,
			standaloneHeader,
			prevSameCol,
			medianFontSize,
		});
		if (score < 0) continue;

		const label = `${prefix} ${num}`;
		const dedupKey = `${prefix.toLowerCase()}:${num.toLowerCase()}`;
		const candidate: ScoredFigureEntry = {
			score,
			entry: {
				id: `p${pageNumber}-${prefix.toLowerCase()}-${num.toLowerCase()}`,
				kind,
				label,
				caption,
				pageNumber,
				x: minStartX,
				endX: maxEndX,
				y: anchorY,
			},
		};
		const prev = bestOnPage.get(dedupKey);
		if (!prev || candidate.score > prev.score) {
			bestOnPage.set(dedupKey, candidate);
		}
	}
	return [...bestOnPage.values()];
}

export function extractCaptionsFromPageItems(
	items: readonly PdfTextItemLike[],
	pageNumber: number,
): PdfFigureEntry[] {
	return extractScoredPageCaptions(items, pageNumber).map((s) => s.entry);
}

export async function extractPdfFiguresIndex(
	attachmentID: number,
	rawPdfDoc: PdfIndexDocLike | null | undefined,
	signal?: AbortSignal,
	readerPageLabels?: readonly string[],
): Promise<readonly PdfFigureEntry[]> {
	if (signal?.aborted) return [];
	if (attachmentID > 0 && figureIndexCache.has(attachmentID)) {
		const hit = figureIndexCache.get(attachmentID)!;
		const labelFor = (entry: PdfFigureEntry) => {
			const label = readerPageLabels?.[entry.pageNumber - 1]?.trim();
			return label && label !== String(entry.pageNumber) ? label : entry.pageLabel;
		};
		const labeled = hit.some((entry) => labelFor(entry) !== entry.pageLabel)
			? hit.map((entry) => ({ ...entry, pageLabel: labelFor(entry) }))
			: hit;
		figureIndexCache.delete(attachmentID);
		figureIndexCache.set(attachmentID, labeled);
		return labeled;
	}
	const pdfDoc = unwrapXray(rawPdfDoc);
	if (!pdfDoc || typeof pdfDoc.getPage !== 'function') return [];
	const total = Math.min(200, Math.max(0, Number(pdfDoc.numPages || 0)));
	if (!total) return [];

	let pageLabels: readonly string[] | null = null;
	try {
		pageLabels = unwrapXray(await awaitCrossCompartment<readonly string[] | null>(pdfDoc.getPageLabels?.()));
	} catch { /* PDF page numbers remain available without custom labels. */ }

	const bestByGlobalKey = new Map<string, ScoredFigureEntry>();
	for (let startPage = 1; startPage <= total; startPage += PAGE_SCAN_BATCH_SIZE) {
		if (signal?.aborted) return [];
		if (startPage > 1 && ((startPage - 1) / PAGE_SCAN_BATCH_SIZE) % 2 === 0) await yieldToHost();
		const endPage = Math.min(total, startPage + PAGE_SCAN_BATCH_SIZE - 1);
		const pageNums: number[] = [];
		for (let p = startPage; p <= endPage; p++) pageNums.push(p);

		const batchResults = await Promise.all(
			pageNums.map(async (p) => {
				try {
					const rawPage = await awaitCrossCompartment<unknown>(pdfDoc.getPage!(p));
					const page = unwrapXray(rawPage) as { getTextContent?: () => unknown } | null;
					const rawContent = await awaitCrossCompartment<unknown>(page?.getTextContent?.());
					const content = unwrapXray(rawContent) as { items?: readonly PdfTextItemLike[] } | null;
					if (!content?.items?.length) return { p, scored: [] as ScoredFigureEntry[] };
					cachePdfPageTextItems(pdfDoc as object, p, content.items as readonly RawPdfTextItem[]);
					return { p, scored: extractScoredPageCaptions(content.items, p) };
				} catch {
					return { p, scored: [] as ScoredFigureEntry[] };
				}
			}),
		);

		for (const { p, scored } of batchResults) {
			if (!scored.length) continue;
			const readerLabel = readerPageLabels?.[p - 1]?.trim();
			const pageLabel = readerLabel && readerLabel !== String(p) ? readerLabel : pageLabels?.[p - 1]?.trim();
			for (const candidate of scored) {
				const gk = candidate.entry.label.toLowerCase();
				const existing = bestByGlobalKey.get(gk);
				if (!existing || candidate.score > existing.score + 4) {
					const enriched = pageLabel && pageLabel !== String(p)
						? { ...candidate.entry, pageLabel }
						: candidate.entry;
					bestByGlobalKey.set(gk, { entry: enriched, score: candidate.score });
				}
			}
		}
	}

	const all = [...bestByGlobalKey.values()]
		.map((s) => s.entry)
		.sort((a, b) => (a.pageNumber !== b.pageNumber ? a.pageNumber - b.pageNumber : (b.y ?? 0) - (a.y ?? 0)));

	if (!signal?.aborted && attachmentID > 0) {
		if (figureIndexCache.size >= MAX_CACHED_ATTACHMENTS) {
			const oldest = figureIndexCache.keys().next().value;
			if (oldest !== undefined) figureIndexCache.delete(oldest);
		}
		figureIndexCache.set(attachmentID, all);
	}
	return all;
}
