import { awaitCrossCompartment, cloneIntoWindow, unwrapXray } from './host-queries.ts';
import { findPdfFigureCrop, type FigureThumbnailTarget } from './reader-figure-crop-match.ts';
import {
	buildPageTextZones,
	getCachedPdfPageTextItems,
	trimCanvasWhitespace,
	type PageTextZones,
	type RawPdfTextItem,
	type Rect,
} from './reader-figure-crop-zones.ts';
import { collectPdfGraphics, isTuple4, type OperatorList } from './reader-pdf-operators.ts';

export { buildPageTextZones, collectPdfGraphics, findPdfFigureCrop, trimCanvasWhitespace, type FigureThumbnailTarget, type PageTextZones };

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
}

export function createReaderFigureThumbnailRenderer(
	viewWin: Window,
	pdf: { getPage?(pageNumber: number): unknown },
	options?: FigureThumbnailRendererOptions,
): (target: FigureThumbnailTarget, signal: AbortSignal) => Promise<FigureThumbnail | null> {
	const includePixels = Boolean(options?.includePixels);
	const layouts = new Map<number, { graphics: readonly Rect[]; zones: PageTextZones }>();
	const win = unwrapXray(viewWin) as Window & typeof globalThis;
	const unwrappedPdf = unwrapXray(pdf) as object;
	const opts = (props: object) => Object.assign(new (win.Object ?? Object)(), props);

	return async (target, signal) => {
		const raw = await awaitCrossCompartment<ThumbnailPage | undefined>(pdf.getPage?.(target.pageNumber), win);
		const page = unwrapXray(raw);
		if (signal.aborted || !page?.getViewport || !page.render || !isTuple4(page.view)) return null;
		let crop: Rect | null = null;
		if (page.getOperatorList) {
			let cached = layouts.get(target.pageNumber);
			if (!cached) {
				const tableRules: Rect[] = [];
				let graphics: Rect[] = [];
				try {
					const list = unwrapXray(await awaitCrossCompartment<OperatorList>(page.getOperatorList(), win));
					graphics = collectPdfGraphics(list, page.view, tableRules);
				} catch {
					graphics = [];
				}
				let textItems = getCachedPdfPageTextItems(unwrappedPdf, target.pageNumber);
				if (!textItems && page.getTextContent) {
					try {
						const tc = unwrapXray(await awaitCrossCompartment<{ items?: readonly RawPdfTextItem[] }>(page.getTextContent(), win));
						textItems = Array.from(tc?.items ?? []);
					} catch {
						textItems = [];
					}
				}
				if (signal.aborted) return null;
				cached = { graphics, zones: buildPageTextZones(textItems ?? [], page.view, tableRules) };
				layouts.set(target.pageNumber, cached);
				if (layouts.size > 32) layouts.delete(layouts.keys().next().value!);
			}
			crop = findPdfFigureCrop(cached.graphics, page.view, target, cached.zones);
		}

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
			const scale = Math.min(440 / width, 440 / height);
			const viewport = page.getViewport(opts({ scale }));
			const canvas = win.document.createElement('canvas');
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
					const trimRes = trimCanvasWhitespace(win, canvas, context);
					if (trimRes.blank) return { url: '', cropped: false, blank: true };
					if (trimRes.canvas !== canvas) trimmed = trimRes.canvas;
				}
				const outCanvas = trimmed ?? canvas;
				let pixels: Uint8ClampedArray | undefined;
				let outWidth: number | undefined;
				let outHeight: number | undefined;
				if (includePixels && outCanvas.width > 0 && outCanvas.height > 0) {
					try {
						const outCtx = trimmed ? trimmed.getContext('2d') : context;
						const imgData = outCtx?.getImageData?.(0, 0, outCanvas.width, outCanvas.height);
						if (imgData?.data) {
							pixels = new Uint8ClampedArray(imgData.data);
							outWidth = outCanvas.width;
							outHeight = outCanvas.height;
						}
					} catch {
						pixels = undefined;
					}
				}
				const url = outCanvas.toDataURL('image/jpeg', 0.87);
				return url.startsWith('data:image/jpeg;')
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

		const rendered = await renderRegion(crop);
		if (rendered?.blank && crop) {
			const fallback = await renderRegion(null);
			return fallback && !fallback.blank
				? { url: fallback.url, cropped: false, pixels: fallback.pixels, width: fallback.width, height: fallback.height }
				: null;
		}
		return rendered && !rendered.blank
			? { url: rendered.url, cropped: rendered.cropped, pixels: rendered.pixels, width: rendered.width, height: rendered.height }
			: null;
	};
}
