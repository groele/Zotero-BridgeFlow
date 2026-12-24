import { awaitCrossCompartment, cloneIntoWindow, unwrapXray } from './host-queries.ts';
import { findPdfFigureCrop, type FigureThumbnailTarget } from './reader-figure-crop-match.ts';
import {
	buildPageTextZones,
	getCachedPdfPageTextItems,
	isCanvasBlank,
	trimCanvasWhitespace,
	type PageTextZones,
	type RawPdfTextItem,
	type Rect,
} from './reader-figure-crop-zones.ts';
import { collectPdfGraphics, isTuple4, type OperatorList } from './reader-pdf-operators.ts';

export { buildPageTextZones, collectPdfGraphics, findPdfFigureCrop, isCanvasBlank, trimCanvasWhitespace, type FigureThumbnailTarget, type PageTextZones };

export const FIGURE_RENDER_MIN_SIDE = 240;
export const FIGURE_RENDER_MAX_SIDE = 2048;
export const FIGURE_RENDER_DEFAULT_SIDE = 440;

interface ThumbnailPage {
	view: Rect;
	getOperatorList?(): unknown;
	getTextContent?(): unknown;
	getViewport(options: object): {
		width: number;
		height: number;
		convertToViewportRectangle(rect: Rect): Rect;
	};
	render(options: object): { promise: unknown; cancel(): void };
}

export interface FigureThumbnail {
	readonly url: string;
	readonly cropped: boolean;
	readonly pixels?: Uint8ClampedArray;
	readonly width?: number;
	readonly height?: number;
}

export interface FigureThumbnailRendererOptions {
	readonly includePixels?: boolean;
	readonly maxSide?: number;
	readonly autoCrop?: boolean;
	readonly trimWhitespace?: boolean;
	readonly fallbackFullPage?: boolean;
}

interface FigureLayout {
	view: Rect;
	graphics: readonly Rect[];
	zones: PageTextZones;
}

// Share the same geometry between previews and clicks, including clicks before
// a lazy thumbnail finishes painting. No PDF pages or raster data are cached.
const layoutsByPdf = new WeakMap<object, Map<number, Promise<FigureLayout | null>>>();

async function readLayout(
	win: Window,
	pdf: { getPage?(pageNumber: number): unknown },
	pageNumber: number,
	loadedPage?: ThumbnailPage,
): Promise<FigureLayout | null> {
	const page = loadedPage ?? unwrapXray(await awaitCrossCompartment<ThumbnailPage | undefined>(pdf.getPage?.(pageNumber), win));
	if (!page?.getOperatorList || !isTuple4(page.view)) return null;
	const tableRules: Rect[] = [];
	const list = unwrapXray(await awaitCrossCompartment<OperatorList>(page.getOperatorList(), win));
	const graphics = collectPdfGraphics(list, page.view, tableRules);
	let items = getCachedPdfPageTextItems(pdf, pageNumber);
	if (!items && page.getTextContent) {
		try {
			const tc = unwrapXray(await awaitCrossCompartment<{ items?: readonly RawPdfTextItem[] }>(page.getTextContent(), win));
			items = Array.from(tc?.items ?? []);
		} catch { /* Graphics alone can still identify the target. */ }
	}
	return { view: page.view, graphics, zones: buildPageTextZones(items ?? [], page.view, tableRules) };
}

export async function resolveFigureCrop(
	win: Window,
	pdf: { getPage?(pageNumber: number): unknown },
	target: FigureThumbnailTarget,
	loadedPage?: ThumbnailPage,
): Promise<Rect | null> {
	if (target.rect) return target.rect;
	if (target.x === undefined || target.y === undefined) return null;
	const doc = unwrapXray(pdf);
	let layouts = layoutsByPdf.get(doc);
	if (!layouts) {
		layouts = new Map();
		layoutsByPdf.set(doc, layouts);
	}
	const pageNumber = target.pageNumber;
	let pending = layouts.get(pageNumber);
	if (!pending) {
		pending = readLayout(win, doc, pageNumber, loadedPage).catch(() => null);
		layouts.set(pageNumber, pending);
		if (layouts.size > 32) layouts.delete(layouts.keys().next().value!);
	}
	const layout = await pending;
	if (!layout) {
		if (layouts.get(pageNumber) === pending) layouts.delete(pageNumber);
		return null;
	}
	return findPdfFigureCrop(layout.graphics, layout.view, target, layout.zones);
}

export function createReaderFigureThumbnailRenderer(
	viewWin: Window,
	pdf: { getPage?(pageNumber: number): unknown },
	options?: FigureThumbnailRendererOptions,
): (target: FigureThumbnailTarget, signal: AbortSignal) => Promise<FigureThumbnail | null> {
	const includePixels = Boolean(options?.includePixels);
	const rawSide = Number(options?.maxSide);
	const maxSide = Number.isFinite(rawSide) && rawSide > 0
		? Math.max(FIGURE_RENDER_MIN_SIDE, Math.min(FIGURE_RENDER_MAX_SIDE, Math.round(rawSide)))
		: FIGURE_RENDER_DEFAULT_SIDE;
	const autoCrop = options?.autoCrop !== false;
	const trimWhitespace = options?.trimWhitespace !== false;
	const fallbackFullPage = options?.fallbackFullPage !== false;
	const useLosslessPng = maxSide >= 880;
	const jpegQuality = 0.88;
	const win = unwrapXray(viewWin) as Window & typeof globalThis;
	const opts = (props: object) => Object.assign(new (win.Object ?? Object)(), props);

	return async (target, signal) => {
		const raw = await awaitCrossCompartment<ThumbnailPage | undefined>(pdf.getPage?.(target.pageNumber), win);
		const page = unwrapXray(raw);
		if (signal.aborted || !page?.getViewport || !page.render || !isTuple4(page.view)) return null;
		const crop = autoCrop ? await resolveFigureCrop(win, pdf, target, page) : null;
		if (signal.aborted) return null;
		if (autoCrop && !crop && !fallbackFullPage) return null;

		const base = page.getViewport(opts({ scale: 1 }));
		const renderRegion = async (
			region: Rect | null,
		): Promise<{ url: string; cropped: boolean; blank: boolean; pixels?: Uint8ClampedArray; width?: number; height?: number } | null> => {
			const bounds = region ? base.convertToViewportRectangle(cloneIntoWindow(region, win)) : [0, 0, base.width, base.height];
			const left = Math.min(bounds[0], bounds[2]);
			const top = Math.min(bounds[1], bounds[3]);
			const width = Math.abs(bounds[2] - bounds[0]);
			const height = Math.abs(bounds[3] - bounds[1]);
			if (signal.aborted || !(width > 0 && height > 0)) return null;
			const scale = Math.min(maxSide / width, maxSide / height);
			const viewport = page.getViewport(opts({ scale }));
			const canvas = (win.document.createElementNS?.('http://www.w3.org/1999/xhtml', 'canvas') ?? win.document.createElement('canvas')) as HTMLCanvasElement;
			canvas.width = Math.ceil(width * scale);
			canvas.height = Math.ceil(height * scale);
			const context = canvas.getContext('2d');
			if (!context) return null;
			const transform = cloneIntoWindow([1, 0, 0, 1, -left * scale, -top * scale], win);
			const task = page.render(opts({ canvasContext: context, viewport, transform, annotationMode: 0, background: '#fff' }));
			const cancel = () => { try { task.cancel(); } catch { /* already finished */ } };
			signal.addEventListener('abort', cancel, { once: true });
			let trimmed: HTMLCanvasElement | null = null;
			try {
				await awaitCrossCompartment(task.promise, win);
				if (signal.aborted) return null;
				if (region) {
					if (trimWhitespace) {
						const trimRes = trimCanvasWhitespace(win, canvas, context);
						if (trimRes.blank) return { url: '', cropped: false, blank: true };
						if (trimRes.canvas !== canvas) trimmed = trimRes.canvas;
					} else if (fallbackFullPage && isCanvasBlank(context, canvas.width, canvas.height)) {
						return { url: '', cropped: false, blank: true };
					}
				}
				const outCanvas = trimmed ?? canvas;
				const outWidth = outCanvas.width > 0 ? outCanvas.width : undefined;
				const outHeight = outCanvas.height > 0 ? outCanvas.height : undefined;
				let pixels: Uint8ClampedArray | undefined;
				if (includePixels && outCanvas.width > 0 && outCanvas.height > 0) {
					try {
						const outCtx = trimmed ? trimmed.getContext('2d') : context;
						const imgData = outCtx?.getImageData?.(0, 0, outCanvas.width, outCanvas.height);
						if (imgData?.data) {
							pixels = new Uint8ClampedArray(imgData.data);
						}
					} catch {
						pixels = undefined;
					}
				}
				const url = useLosslessPng
					? outCanvas.toDataURL('image/png')
					: outCanvas.toDataURL('image/jpeg', jpegQuality);
				return url.startsWith('data:image/png;') || url.startsWith('data:image/jpeg;')
					? { url, cropped: Boolean(region), blank: false, pixels, width: outWidth, height: outHeight }
					: null;
			} finally {
				signal.removeEventListener('abort', cancel);
				canvas.width = 0;
				canvas.height = 0;
				if (trimmed) {
					trimmed.width = 0;
					trimmed.height = 0;
				}
			}
		};

		let rendered: { url: string; cropped: boolean; blank: boolean; pixels?: Uint8ClampedArray; width?: number; height?: number } | null = null;
		if (crop) {
			try {
				rendered = await renderRegion(crop);
			} catch {
				if (signal.aborted) return null;
				rendered = { url: '', cropped: false, blank: true };
			}
			if (!rendered || rendered.blank) {
				if (!fallbackFullPage || signal.aborted) return null;
				const fallback = await renderRegion(null);
				return fallback && !fallback.blank
					? { url: fallback.url, cropped: false, pixels: fallback.pixels, width: fallback.width, height: fallback.height }
					: null;
			}
			return { url: rendered.url, cropped: rendered.cropped, pixels: rendered.pixels, width: rendered.width, height: rendered.height };
		}

		rendered = await renderRegion(null);
		return rendered && !rendered.blank
			? { url: rendered.url, cropped: rendered.cropped, pixels: rendered.pixels, width: rendered.width, height: rendered.height }
			: null;
	};
}
