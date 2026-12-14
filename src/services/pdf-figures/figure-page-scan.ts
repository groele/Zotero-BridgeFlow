import { tLocale } from '../../kernel/locale.ts';
import { awaitCrossCompartment, unwrapXray } from '../host/host-queries.ts';
import { cachePdfPageTextItems, getCachedPdfPageTextItems, type Rect } from '../host/reader-figure-crop-zones.ts';
import { collectPdfGraphics, isTuple4, type OperatorList } from '../host/reader-pdf-operators.ts';
import { backgroundPool } from '../task-pool.ts';
import type { PdfFigureEntry, PdfIndexDocLike } from './figure-index-extract.ts';
import type { PdfTextItemLike } from './figure-line-grouping.ts';

interface ScanPage {
	view?: Rect;
	getTextContent?(): unknown;
	getOperatorList?(): unknown;
}

interface PageData {
	items: readonly PdfTextItemLike[];
	view?: Rect;
}

const pending = new WeakMap<object, Map<number, Promise<PageData>>>();

export function readFigurePage(pdf: PdfIndexDocLike, number: number): Promise<PageData> {
	let pages = pending.get(pdf);
	if (!pages) {
		pages = new Map();
		pending.set(pdf, pages);
	}
	const existing = pages.get(number);
	if (existing) return existing;
	const job = backgroundPool.submit(async () => {
		const page = unwrapXray(await awaitCrossCompartment<ScanPage>(pdf.getPage?.(number)));
		if (!page?.getTextContent) throw new Error('PDF text layer unavailable');
		const content = unwrapXray(await awaitCrossCompartment<{ items: readonly PdfTextItemLike[] }>(page.getTextContent()));
		const items = unwrapXray(content?.items);
		if (!items) throw new Error('PDF text layer incomplete');
		cachePdfPageTextItems(pdf, number, items);
		return { items, view: page.view };
	}).finally(() => pages.delete(number));
	pages.set(number, job);
	return job;
}

const GARBLED_CONTROL_RE = /[\x00-\x08\x0e-\x1f]/;

export function hasGarbledText(items: readonly PdfTextItemLike[]): boolean {
	let hits = 0;
	for (let i = 0; i < Math.min(80, items.length); i++) {
		const str = (unwrapXray(items[i]) as { str?: string } | null)?.str;
		if (str && GARBLED_CONTROL_RE.test(str) && ++hits >= 3) return true;
	}
	return false;
}

export function beginsSupplement(items: readonly PdfTextItemLike[]): boolean {
	// Require a standalone heading near the beginning, not a reference in the body.
	for (let i = 0; i < Math.min(12, items.length); i++) {
		const text = String(items[i]?.str ?? '').trim();
		if (/^(?:supplement(?:ary|al)|supporting) (?:information|materials?|data)(?: for)?$/i.test(text)) return true;
	}
	return false;
}

async function inspectIllustrations(
	pdf: PdfIndexDocLike,
	number: number,
): Promise<{ fullScan: boolean; boxes: Rect[] }> {
	const page = unwrapXray(await awaitCrossCompartment<ScanPage>(pdf.getPage?.(number)));
	const view = page?.view;
	if (!page?.getOperatorList || !view || !isTuple4(view)) return { fullScan: false, boxes: [] };
	const ops = unwrapXray(await awaitCrossCompartment<OperatorList>(page.getOperatorList()));
	const images: Rect[] = [];
	collectPdfGraphics(ops, view, undefined, images);
	const width = view[2] - view[0];
	const height = view[3] - view[1];
	const pageArea = width * height;
	let fullScan = false;
	const candidates: Rect[] = [];
	for (const box of images) {
		const [l, b, r, t] = box;
		const bw = r - l;
		const bh = t - b;
		if (bw >= width * 0.90 && bh >= height * 0.88) {
			fullScan = true;
			continue;
		}
		if (
			bw >= width * 0.28
			&& bh >= height * 0.15
			&& bw * bh >= pageArea * 0.09
			&& l >= view[0] - 4
			&& r <= view[2] + 4
			&& b >= view[1] - 4
			&& t <= view[3] + 4
		) {
			candidates.push([Math.max(view[0], l), Math.max(view[1], b), Math.min(view[2], r), Math.min(view[3], t)]);
		}
	}
	const merged: Rect[] = [];
	for (const box of candidates) {
		const hit = merged.find((m) => {
			const iw = Math.min(m[2], box[2]) - Math.max(m[0], box[0]);
			const ih = Math.min(m[3], box[3]) - Math.max(m[1], box[1]);
			if (iw <= 0 || ih <= 0) return false;
			const minArea = Math.min((m[2] - m[0]) * (m[3] - m[1]), (box[2] - box[0]) * (box[3] - box[1]));
			return minArea > 0 && (iw * ih) >= minArea * 0.55;
		});
		if (hit) {
			hit[0] = Math.min(hit[0], box[0]);
			hit[1] = Math.min(hit[1], box[1]);
			hit[2] = Math.max(hit[2], box[2]);
			hit[3] = Math.max(hit[3], box[3]);
		} else {
			merged.push([...box]);
		}
	}
	if (merged.length < 1 || merged.length > 3) return { fullScan, boxes: [] };
	merged.sort((a, b) => b[3] - a[3]);
	return { fullScan: false, boxes: merged };
}

// Only probe the previous page for a caption at the very top of the next one.
export async function precedingIllustration(
	pdf: PdfIndexDocLike, entry: PdfFigureEntry, view?: Rect,
): Promise<Rect | undefined> {
	if (!view || entry.kind !== 'figure' || entry.pageNumber < 2 || entry.y === undefined
		|| view[3] - entry.y > (view[3] - view[1]) * 0.13) return;
	const n = entry.pageNumber - 1;
	const items = getCachedPdfPageTextItems(pdf, n);
	if (!items?.length) return;
	const { boxes } = await inspectIllustrations(pdf, n);
	if (boxes.length !== 1) return;
	const box = boxes[0];
	if (box[1] > view[1] + (view[3] - view[1]) * 0.25) return;
	// A caption or body text underneath the image indicates a different figure.
	if (items.some(item => (item.transform?.[5] ?? 0) < box[1] && (item.str?.trim().length ?? 0) > 12)) return;
	return box;
}

// Text-poor or garbled-encoding PDFs can still expose embedded figures.
// Abort early on pure full-page raster scans so scanned books never stall.
export async function embeddedFigures(
	pdf: PdfIndexDocLike, pages: number[], signal?: AbortSignal,
	onPreview?: (entries: readonly PdfFigureEntry[]) => void,
): Promise<PdfFigureEntry[]> {
	const results: PdfFigureEntry[] = [];
	let consecutiveScans = 0;
	for (let i = 0; i < pages.length; i += 4) {
		if (signal?.aborted) return [];
		const batch = pages.slice(i, i + 4);
		const inspected = await Promise.all(
			batch.map((n) => inspectIllustrations(pdf, n).catch(() => ({ fullScan: false, boxes: [] as Rect[] }))),
		);
		if (signal?.aborted) return [];
		const first = !results.length;
		for (const [index, pageNumber] of batch.entries()) {
			const { fullScan, boxes } = inspected[index];
			if (!boxes.length) {
				if (fullScan && !results.length) {
					if (++consecutiveScans >= 3) return [];
				} else {
					consecutiveScans = 0;
				}
				continue;
			}
			consecutiveScans = 0;
			for (let k = 0; k < boxes.length; k++) {
				const suffix = boxes.length > 1 ? `-${k + 1}` : '';
				const enSuffix = boxes.length > 1 ? ` (${k + 1})` : '';
				results.push({
					id: `p${pageNumber}-image${suffix}`,
					kind: 'figure',
					label: tLocale(`嵌入图 ${pageNumber}${suffix}`, `Image on p. ${pageNumber}${enSuffix}`),
					caption: '',
					pageNumber,
					rect: boxes[k],
				});
			}
		}
		if (first && results.length && i + 4 < pages.length) onPreview?.(results.slice());
	}
	return results;
}
