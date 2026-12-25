import { cachePdfPageTextItems, getCachedPdfPageTextItems } from './host/reader-figure-crop-zones.ts';
import { createReaderFigureThumbnailRenderer, resolveFigureCrop } from './host/reader-figure-thumbnail.ts';
import { extractCaptionsFromPageItems, extractPdfFiguresIndex, type PdfFigureEntry, type PdfIndexDocLike } from './pdf-figures/figure-index-extract.ts';
import { groupPageLines, type PdfTextItemLike } from './pdf-figures/figure-line-grouping.ts';
import { locateAttachmentPdf, requestGalleryPdfCover } from './pdf-cover-service.ts';
import { renderFallbackPdfJsCover } from './pdf-cover-renderer.ts';

type Choice = { entry: PdfFigureEntry; stamp: string; token: string };
type Host = { Zotero?: {
	Items?: { get(id: number): { libraryID: number; key: string } | undefined };
	Prefs?: { get(key: string, global: boolean): unknown; set(key: string, value: string, global: boolean): void; clear(key: string, global: boolean): void };
} };
const host = () => (globalThis as Host).Zotero;
export type CoverPreview = { token: string; url: string };
type CoverListener = (id: number, preview?: CoverPreview) => void;
const listeners = new Set<CoverListener>();
export function watchCovers(fn: CoverListener) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}
function pref(id: number) {
	const item = host()?.Items?.get(id);
	return item?.libraryID && item.key ? 'extensions.zotero.bridgeflow.coverChoice.' + item.libraryID + '.' + item.key : '';
}
export function readChoice(id: number): Choice | undefined {
	try {
		const key = pref(id);
		const value = key && host()?.Prefs?.get(key, true);
		if (typeof value !== 'string' || !value) return;
		const c = JSON.parse(value);
		const r = c?.entry?.rect;
		if (typeof c.stamp === 'string' && c.stamp && /^[a-z0-9]{1,40}$/.test(c.token)
			&& Number.isSafeInteger(c.entry.pageNumber) && c.entry.pageNumber > 0 && Array.isArray(r)
			&& r.length === 4 && r.every(Number.isFinite) && r[0] < r[2] && r[1] < r[3]) return c;
	} catch { /* Ignore unreadable or obsolete choices. */ }
	return;
}
export function saveChoice(id: number, choice?: Omit<Choice, 'token'>, previewURL?: string) {
	const key = pref(id);
	const prefs = host()?.Prefs;
	if (!key || !prefs) throw Error('Missing attachment');
	let preview: CoverPreview | undefined;
	if (choice) {
		const token = Date.now().toString(36) + Math.random().toString(36).slice(2);
		prefs.set(key, JSON.stringify({ ...choice, token }), true);
		if (readChoice(id)?.token !== token) throw Error('Save failed');
		if (previewURL) preview = { token, url: previewURL };
	} else {
		prefs.clear(key, true);
		if (readChoice(id)) throw Error('Reset failed');
	}
	for (const refresh of listeners) refresh(id, preview);
}

export function tocEntry(items: readonly PdfTextItemLike[], pageNumber: number): PdfFigureEntry | undefined {
	const line = groupPageLines(items).lines.find(l =>
		/^(?:(?:for\s+)?(?:the\s+)?(?:table\s+of\s+contents|toc)(?:\s+(?:artwork|graphic|image|entry|figure|use|art))?(?:\s+only)?|graphical\s+abstract|图文摘要|图形摘要|目录图)\s*[:：.]?$/i.test(l.text.trim())
		&& !/^(?:the\s+)?table\s+of\s+contents\s*[:：.]?$/i.test(l.text.trim()));
	if (line) return { kind: 'figure', id: 'toc-' + pageNumber, label: 'TOC', caption: line.text,
		pageNumber, x: line.x, endX: line.endX, y: line.y };
}

// Stop as soon as the caller has a usable image. TOC discovery never waits for the full index.
export async function* coverCandidates(pdf: PdfIndexDocLike, signal: AbortSignal, mode: string, id: number) {
	const n = pdf.numPages ?? 0;
	const read = async (pageNumber: number) => {
		const cached = getCachedPdfPageTextItems(pdf, pageNumber);
		if (cached) return cached;
		const page = await pdf.getPage?.(pageNumber);
		const items = (await page?.getTextContent?.())?.items ?? [];
		cachePdfPageTextItems(pdf, pageNumber, items);
		return items;
	};
	if (mode === 'page' || signal.aborted) return;
	if (mode !== 'figure') {
		for (const page of new Set([1, 2, n, n - 1])) {
			if (signal.aborted) return;
			if (page < 1 || page > n) continue;
			const items = await read(page).catch(() => []);
			if (signal.aborted) return;
			const entry = tocEntry(items, page);
			if (entry) yield entry;
		}
	}
	if (signal.aborted || mode === 'tocOnly') return;
	if (mode === 'manual') {
		for (const entry of await extractPdfFiguresIndex(id, pdf, signal)) {
			if (signal.aborted) return;
			yield entry;
		}
		return;
	}
	let remaining = 3;
	for (let page = 1; page <= Math.min(n, 6) && !signal.aborted; page++) {
		const items = await read(page).catch(() => []);
		if (signal.aborted) return;
		for (const entry of extractCaptionsFromPageItems(items, page)) {
			if (entry.kind !== 'figure') continue;
			yield entry;
			if (--remaining === 0 || signal.aborted) return;
		}
	}
}

type Request = Parameters<typeof requestGalleryPdfCover>[0];
export async function galleryCover(opts: Request, mode: string, manual: boolean, preview?: CoverPreview, separateToc = false): Promise<{url:string | null; variant:string}> {
	if (separateToc && mode === 'toc') {
		const first = await galleryCover(opts, 'tocOnly', manual, preview, true);
		return first.url || opts.signal?.aborted ? first : galleryCover(opts, 'figure', false);
	}
	const { attID, doc, signal } = opts;
	const choice = manual && readChoice(attID);
	const variants = [...(choice ? [choice] : []), ...(mode === 'page' ? [] : [undefined])];
	for (const selected of variants) {
		if (signal?.aborted || !doc.defaultView) break;
		const variant = selected ? '_pick_' + selected.token : mode === 'figure' ? '_figure' : mode === 'tocOnly' ? '_toc_only' : '_toc';
		const ready = selected && preview?.token === selected.token ? { stamp: selected.stamp, url: preview.url } : undefined;
		const url = await requestGalleryPdfCover({ ...opts, figure: { variant, ready, async render(pdf, abort, stamp) {
			if (selected && selected.stamp !== stamp) return false;
			const render = createReaderFigureThumbnailRenderer(doc.defaultView!, pdf, { maxSide: selected ? 480 : 720, fallbackFullPage: false });
			for await (const entry of selected ? [selected.entry] : coverCandidates(pdf, abort, mode, attID)) {
				if (abort.aborted) return false;
				const image = await render(entry, abort).catch(() => null);
				if (image?.cropped && image.url) return image.url;
			}
			return false;
		} } });
		if (url) return { url, variant };
	}
	return { url: separateToc && mode === 'tocOnly' ? null : await requestGalleryPdfCover(opts), variant: '' };
}

export async function listCoverFigures(id: number, doc: Document, signal: AbortSignal,
	add: (entry: PdfFigureEntry, url: string, stamp: string) => void) {
	const hint = await locateAttachmentPdf(id, 480);
	if (!hint || !doc.defaultView || signal.aborted) return false;
	let complete = false;
	await renderFallbackPdfJsCover(id, 480, signal, doc, host(), hint.path, hint.size, async pdf => {
		const render = createReaderFigureThumbnailRenderer(doc.defaultView!, pdf, { maxSide: 480, fallbackFullPage: false });
		for await (const entry of coverCandidates(pdf, signal, 'manual', id)) {
			if (signal.aborted) return false;
			const rect = await resolveFigureCrop(doc.defaultView!, pdf, entry).catch(() => null);
			if (!rect || signal.aborted) continue;
			const image = await render({ ...entry, rect }, signal).catch(() => null);
			if (!signal.aborted && image?.cropped && image.url) add({ ...entry, rect }, image.url, hint.stamp);
		}
		complete = true;
		return false;
	});
	return complete;
}
