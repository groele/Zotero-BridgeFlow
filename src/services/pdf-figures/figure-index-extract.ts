import { beginsSupplement, embeddedFigures, hasGarbledText, precedingIllustration, readFigurePage } from './figure-page-scan.ts';
import { yieldToHost } from '../cooperative-scheduling.ts';
import { awaitCrossCompartment, unwrapXray } from '../host/host-queries.ts';
import type { Rect } from '../host/reader-figure-crop-zones.ts';
import { filterEntriesByExtractScope, type FigureExtractScope } from './figure-extract-config.ts';
import { groupPageLines, type PdfTextItemLike } from './figure-line-grouping.ts';
import {
	findPrevSameColumnLine,
	scoreCaptionCandidate,
	type GroupedPdfLine,
} from './figure-caption-scoring.ts';

export interface ExtractPdfFiguresOptions {
	readonly scope?: FigureExtractScope;
}

export interface PdfFigureEntry {
	readonly id: string;
	readonly kind: 'figure' | 'table';
	readonly label: string;
	readonly caption: string;
	readonly pageNumber: number;
	readonly pageLabel?: string;
	readonly rect?: Rect;
	readonly x?: number;
	readonly endX?: number;
	readonly y?: number;
	readonly bottomY?: number;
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

const CAPTION_RE = /^(?:(Fig(?:ure|s\.?|\.)?|Scheme|Chart|Plate|Box|Algorithm|附图|图|算法)\s*([SA]?(?:\d+(?:[.\-]\d+)*[A-Za-z]?|[IVX]{1,7}))|(Table|Tab\.|Tables|附表|表)\s*([SA]?(?:\d+(?:[.\-]\d+)*[A-Za-z]?|[IVX]{1,7})))(\s*[:：.|—\-]\s*|\s+(?=[A-Z\u4e00-\u9fa5(（])|(?=[(\u4e00-\u9fa5（])|\s*$)(.*)$/i;
const VARIANT_PREFIX_RE = /^(Supplementary|Supplemental|Supporting|Extended\s+Data|Appendix)\s+/i;
const CAPTION_HINT_RE = /fig|ﬁg|tab|scheme|chart|plate|box|algorithm|图|表|算法|^\s*(?:f|fi|ﬁ|ta)\s*$/i;

function pageMayHaveCaptions(items: readonly PdfTextItemLike[]): boolean {
	for (const raw of items) {
		const str = (unwrapXray(raw) as { str?: string } | null)?.str;
		if (str && CAPTION_HINT_RE.test(str)) return true;
	}
	return false;
}
const ROMAN_ONLY_RE = /^[IVX]{1,7}$/i;
const VALID_ROMAN_RE = /^X{0,3}(?:IX|IV|V?I{0,3})$/i;
const MAX_CACHED_ATTACHMENTS = 32;
interface CachedIndex {
	document: WeakRef<PdfIndexDocLike>;
	entries: readonly PdfFigureEntry[];
}

const figureIndexCache = new Map<number, CachedIndex>();

export function applyReaderLabels(entries: readonly PdfFigureEntry[], labels?: readonly string[]): readonly PdfFigureEntry[] {
	if (!labels?.length) return entries;
	let result: PdfFigureEntry[] | undefined;
	for (let i = 0; i < entries.length; i++) {
		const entry = entries[i];
		const label = labels[entry.pageNumber - 1]?.trim();
		if (label && label !== String(entry.pageNumber) && label !== entry.pageLabel) {
			result ??= entries.slice();
			result[i] = { ...entry, pageLabel: label };
		}
	}
	return result ?? entries;
}

export function clearFigureIndexCache(attachmentID?: number): void {
	if (typeof attachmentID === 'number') {
		figureIndexCache.delete(attachmentID);
		return;
	}
	figureIndexCache.clear();
}

function normalizePrefix(rawPrefix: string, isFig: boolean): string {
	if (!isFig) return rawPrefix.endsWith('表') ? rawPrefix : 'Table';
	if (rawPrefix.endsWith('图') || rawPrefix.startsWith('算法')) return rawPrefix;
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
		if (Boolean(cand.rotated) !== Boolean(cur.rotated)) continue;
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
	if (!pageMayHaveCaptions(items)) return [];
	const { lines, medianFontSize, dominantFont } = groupPageLines(items);
	const bestOnPage = new Map<string, ScoredFigureEntry>();

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const variantMatch = VARIANT_PREFIX_RE.exec(line.text);
		const variant = variantMatch ? variantMatch[1].replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '';
		const m = CAPTION_RE.exec(variantMatch ? line.text.slice(variantMatch[0].length) : line.text);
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
				if (!CAPTION_RE.test(next.text) && (next.text.length >= 10 || (/[\u4e00-\u9fa5]/.test(next.text) && next.text.length >= 4))) {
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
			if (kind === 'table' && caption.length >= 4 && (Math.abs(nextLine.x - minStartX) > 18 || lines[lookIdx].y - nextLine.y > Math.max(13.5, (line.fontSize || 9) * 1.6))) {
				break;
			}
			caption = `${caption} ${nextLine.text}`.trim();
			maxEndX = Math.max(maxEndX, nextLine.endX);
			lookIdx = nextIdx;
			mergedLines++;
		}
		let bottomY = lines[lookIdx].y;
		for (let extra = 0; extra < (kind === 'table' ? 1 : 4); extra++) {
			const nextIdx = findNextColumnLineIndex(lines, lookIdx, minStartX, maxEndX, false);
			if (nextIdx === -1) break;
			const nextLine = lines[nextIdx];
			if (CAPTION_RE.test(nextLine.text) || (kind === 'table' && Math.abs(nextLine.x - minStartX) > 18)) break;
			bottomY = nextLine.y;
			lookIdx = nextIdx;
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
			dominantFont,
		});
		if (score < 0) continue;

		const label = `${variant ? `${variant} ` : ''}${prefix} ${num}`;
		const dedupKey = `${variant.toLowerCase()}|${prefix.toLowerCase()}:${num.toLowerCase()}`;
		const candidate: ScoredFigureEntry = {
			score,
			entry: {
				id: `p${pageNumber}-${variant ? `${variant.toLowerCase().replace(/\s+/g, '')}-` : ''}${prefix.toLowerCase()}-${num.toLowerCase()}`,
				kind,
				label,
				caption,
				pageNumber,
				...(line.rotated ? {} : { x: minStartX, endX: maxEndX, y: anchorY, bottomY }),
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
	onPreview?: (entries: readonly PdfFigureEntry[]) => void,
	options?: ExtractPdfFiguresOptions,
): Promise<readonly PdfFigureEntry[]> {
	if (signal?.aborted) return [];
	const scope = options?.scope ?? 'all';
	const emitPreview = onPreview
		? (entries: readonly PdfFigureEntry[]) => {
			const scoped = filterEntriesByExtractScope(entries, scope);
			if (scoped.length) onPreview(scoped);
		}
		: undefined;
	const pdfDoc = unwrapXray(rawPdfDoc);
	const hit = figureIndexCache.get(attachmentID);
	if (hit && pdfDoc && hit.document.deref() === pdfDoc) {
		hit.entries = applyReaderLabels(hit.entries, readerPageLabels);
		figureIndexCache.delete(attachmentID);
		figureIndexCache.set(attachmentID, hit);
		return filterEntriesByExtractScope(hit.entries, scope);
	}
	if (!pdfDoc || typeof pdfDoc.getPage !== 'function') return [];
	const total = Math.min(200, Math.max(0, Number(pdfDoc.numPages || 0)));
	if (!total) return [];

	const labels = Promise.resolve().then(() => awaitCrossCompartment<readonly string[] | null>(pdfDoc.getPageLabels?.()))
		.then(unwrapXray, () => null);
	const best = new Map<string, ScoredFigureEntry>();
	const sparse: number[] = [];
	const captionPages = new Set<number>();
	const snapshot = () => [...best.values()].map(item => item.entry)
		.sort((a, b) => a.pageNumber - b.pageNumber || (b.y ?? 0) - (a.y ?? 0));
	let supplement = false;
	let complete = true;
	let lastPreview = 0;
	// Keep four pages in flight and consume in document order. A slow page
	// cannot change the order in which section boundaries or duplicates win.
	const WINDOW = 4;
	const queue = new Map<number, ReturnType<typeof load>>();
	function load(n: number) {
		return readFigurePage(pdfDoc!, n).catch(() => null);
	}
	for (let n = 1; n <= Math.min(WINDOW, total); n++) queue.set(n, load(n));
	for (let p = 1; p <= total; p++) {
		const data = await queue.get(p);
		queue.delete(p);
		if (signal?.aborted) return [];
		if (p + WINDOW <= total) queue.set(p + WINDOW, load(p + WINDOW));
		if (!data) {
			complete = false;
			continue;
		}
		if (p > 1 && !supplement && best.size && beginsSupplement(data.items)) supplement = true;
		const scored = extractScoredPageCaptions(data.items, p);
		if (!scored.length && !best.size && (data.items.length < 180 || hasGarbledText(data.items))) sparse.push(p);
		for (const candidate of scored) {
			let entry = candidate.entry;
			if (supplement && !/^(Supplement|Supporting|Extended Data|Appendix)/i.test(entry.label)) {
				entry = { ...entry, label: `Supplementary ${entry.label}` };
			}
			const key = entry.label.toLowerCase();
			const prior = best.get(key);
			if (prior && candidate.score <= prior.score + 4) continue;
			if (p > 1 && !captionPages.has(p - 1)) {
				const rect = await precedingIllustration(pdfDoc, entry, data.view).catch(() => undefined);
				if (signal?.aborted) return [];
				if (rect) entry = { ...entry, pageNumber: p - 1, rect };
			}
			captionPages.add(p);
			best.set(key, { entry, score: candidate.score });
		}
		if (emitPreview && best.size && p < total && scored.length && (!lastPreview || p - lastPreview >= 12)) {
			emitPreview(snapshot());
			lastPreview = p;
		}
		if (p % 12 === 0) await yieldToHost();
	}
	const all = best.size ? snapshot() : await embeddedFigures(pdfDoc, sparse, signal, emitPreview);
	const pageLabels = await labels;
	if (signal?.aborted) return [];
	for (let i = 0; i < all.length; i++) {
		const entry = all[i];
		const p = entry.pageNumber;
		const readerLabel = readerPageLabels?.[p - 1]?.trim();
		const pageLabel = readerLabel && readerLabel !== String(p) ? readerLabel : pageLabels?.[p - 1]?.trim();
		if (pageLabel && pageLabel !== String(p)) all[i] = { ...entry, pageLabel };
	}
	if (complete && all.length && attachmentID > 0) {
		if (figureIndexCache.size >= MAX_CACHED_ATTACHMENTS) {
			const oldest = figureIndexCache.keys().next().value;
			if (oldest !== undefined) figureIndexCache.delete(oldest);
		}
		figureIndexCache.set(attachmentID, { document: new WeakRef(pdfDoc), entries: all });
	}
	return filterEntriesByExtractScope(all, scope);
}
