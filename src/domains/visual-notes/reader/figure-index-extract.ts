import { yieldToHost } from '../../../services/cooperative-scheduling.ts';
import { awaitCrossCompartment, unwrapXray } from '../../../services/host/host-queries.ts';
import type { PdfTextItemLike } from './citation-preview-extract.ts';

export interface PdfFigureEntry {
	readonly id: string;
	readonly kind: 'figure' | 'table';
	readonly label: string;
	readonly caption: string;
	readonly pageNumber: number;
	readonly y?: number;
}

export interface PdfIndexDocLike {
	readonly numPages?: number;
	getPage?(pageNumber: number): Promise<{
		getTextContent?(): Promise<{ items?: readonly PdfTextItemLike[] }>;
	}>;
}

const CAPTION_RE = /^(?:(Fig(?:ure|\.)?|Scheme|Chart|图)\s*(S?\d+[A-Za-z]?)|(Table|Tab\.|表)\s*(S?\d+[A-Za-z]?))(?:\s*[:：.|—\-]\s*|\s+(?=[A-Z\u4e00-\u9fa5(]))(.*)$/i;
const MAX_CACHED_ATTACHMENTS = 32;
const figureIndexCache = new Map<number, readonly PdfFigureEntry[]>();

export function clearFigureIndexCache(attachmentID?: number): void {
	if (typeof attachmentID === 'number') {
		figureIndexCache.delete(attachmentID);
		return;
	}
	figureIndexCache.clear();
}

function groupPageLines(items: readonly PdfTextItemLike[]): Array<{ y: number; text: string }> {
	const buckets: Array<{ y: number; parts: Array<{ x: number; endX: number; str: string }> }> = [];
	for (const rawItem of items) {
		const item = unwrapXray(rawItem);
		const str = String(item?.str || '');
		if (!str.trim()) continue;
		const x = Number(item.transform?.[4] ?? 0);
		const y = Number(item.transform?.[5] ?? 0);
		const w = Number(item.width ?? 0);
		const endX = x + (w > 0 ? w : str.length * 4.2);
		const match = buckets.find((l) => Math.abs(l.y - y) <= 4.5);
		if (match) {
			match.parts.push({ x, endX, str });
		} else {
			buckets.push({ y, parts: [{ x, endX, str }] });
		}
	}
	buckets.sort((a, b) => b.y - a.y);

	const out: Array<{ y: number; text: string }> = [];
	for (const bucket of buckets) {
		bucket.parts.sort((a, b) => a.x - b.x);
		let segParts: string[] = [];
		let prevEndX = -Infinity;
		for (const p of bucket.parts) {
			if (segParts.length > 0 && p.x - prevEndX > 14) {
				const joined = segParts.join(' ').replace(/\s+/g, ' ').trim();
				if (joined) out.push({ y: bucket.y, text: joined });
				segParts = [];
			}
			segParts.push(p.str);
			prevEndX = Math.max(prevEndX, p.endX);
		}
		if (segParts.length > 0) {
			const joined = segParts.join(' ').replace(/\s+/g, ' ').trim();
			if (joined) out.push({ y: bucket.y, text: joined });
		}
	}
	return out;
}

export function extractCaptionsFromPageItems(
	items: readonly PdfTextItemLike[],
	pageNumber: number,
): PdfFigureEntry[] {
	const lines = groupPageLines(items);
	const out: PdfFigureEntry[] = [];
	const seen = new Set<string>();

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const m = CAPTION_RE.exec(line.text);
		if (!m) continue;

		const isFig = Boolean(m[1]);
		const kind: 'figure' | 'table' = isFig ? 'figure' : 'table';
		const rawPrefix = isFig ? m[1] : m[3];
		const prefix = isFig
			? (rawPrefix.startsWith('图') ? '图' : /^(?:scheme|chart)$/i.test(rawPrefix) ? rawPrefix : 'Fig.')
			: (rawPrefix.startsWith('表') ? '表' : 'Table');
		const num = isFig ? m[2] : m[4];
		const label = `${prefix} ${num}`;
		const dedupKey = `${prefix.toLowerCase()}:${num.toLowerCase()}`;
		if (seen.has(dedupKey)) continue;

		let caption = String(m[5] || '').trim();
		if (
			caption.length < 80
			&& !/[.。!?]$/.test(caption)
			&& i + 1 < lines.length
			&& Math.abs(line.y - lines[i + 1].y) <= 18
		) {
			const nextText = lines[i + 1].text;
			if (!CAPTION_RE.test(nextText)) {
				caption = `${caption} ${nextText}`.trim();
			}
		}
		// Require either a non-trivial caption or explicit punctuation so inline "Fig. 1" mentions at line start aren't false positives
		if (!caption && !/[:：]/.test(line.text)) continue;

		seen.add(dedupKey);
		out.push({
			id: `p${pageNumber}-${kind}-${num}`,
			kind,
			label,
			caption: caption.length > 140 ? `${caption.slice(0, 139).trimEnd()}…` : caption,
			pageNumber,
			y: line.y,
		});
	}
	return out;
}

export async function extractPdfFiguresIndex(
	attachmentID: number,
	rawPdfDoc: PdfIndexDocLike | null | undefined,
	signal?: AbortSignal,
): Promise<readonly PdfFigureEntry[]> {
	if (attachmentID > 0 && figureIndexCache.has(attachmentID)) {
		const hit = figureIndexCache.get(attachmentID)!;
		figureIndexCache.delete(attachmentID);
		figureIndexCache.set(attachmentID, hit);
		return hit;
	}
	const pdfDoc = unwrapXray(rawPdfDoc);
	if (!pdfDoc || typeof pdfDoc.getPage !== 'function') return [];
	const total = Math.min(200, Math.max(0, Number(pdfDoc.numPages || 0)));
	if (!total) return [];

	const all: PdfFigureEntry[] = [];
	const seenGlobal = new Set<string>();
	for (let p = 1; p <= total; p++) {
		if (signal?.aborted) return [];
		if (p > 1 && p % 8 === 1) await yieldToHost();
		try {
			const rawPage = await awaitCrossCompartment<unknown>(pdfDoc.getPage(p));
			const page = unwrapXray(rawPage) as { getTextContent?: () => unknown } | null;
			const rawContent = await awaitCrossCompartment<unknown>(page?.getTextContent?.());
			const content = unwrapXray(rawContent) as { items?: readonly PdfTextItemLike[] } | null;
			if (!content?.items?.length) continue;
			for (const entry of extractCaptionsFromPageItems(content.items, p)) {
				const gk = entry.label.toLowerCase();
				if (seenGlobal.has(gk)) continue;
				seenGlobal.add(gk);
				all.push(entry);
			}
		} catch { /* skip unreadable page */ }
	}

	if (!signal?.aborted && attachmentID > 0) {
		if (figureIndexCache.size >= MAX_CACHED_ATTACHMENTS) {
			const oldest = figureIndexCache.keys().next().value;
			if (oldest !== undefined) figureIndexCache.delete(oldest);
		}
		figureIndexCache.set(attachmentID, all);
	}
	return all;
}
