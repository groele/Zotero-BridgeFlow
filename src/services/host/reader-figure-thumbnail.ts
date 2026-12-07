import { awaitCrossCompartment, cloneIntoWindow, unwrapXray } from './host-queries.ts';
import {
	buildPageTextZones,
	expandWithAxisLabels,
	getCachedPdfPageTextItems,
	hasBlockingBarrier,
	overlapsHorizontally,
	trimCanvasWhitespace,
	type PageTextZones,
	type RawPdfTextItem,
	type Rect,
} from './reader-figure-crop-zones.ts';
import { collectPdfGraphics, isTuple4, type OperatorList } from './reader-pdf-operators.ts';

export { buildPageTextZones, collectPdfGraphics, trimCanvasWhitespace, type PageTextZones };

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

export interface FigureThumbnailTarget {
	readonly kind: 'figure' | 'table';
	readonly pageNumber: number;
	readonly x?: number;
	readonly endX?: number;
	readonly y?: number;
}

export interface FigureThumbnail {
	readonly url: string;
	readonly cropped: boolean;
}

function findBelowCaptionCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones?: PageTextZones,
): Rect | null {
	const { x, y } = target;
	if (x === undefined || y === undefined) return null;
	const hasSpan = typeof target.endX === 'number' && target.endX > x + 36;
	const pageMid = (page[0] + page[2]) / 2;
	const spanLeft = Math.max(page[0], x - 24);
	const spanRight = hasSpan && target.endX! <= pageMid + 24 ? Math.min(page[2], target.endX! + 28) : page[2];
	const capBottom = y - 20;

	let floorY = page[1] + 28;
	for (const [bl, , br, bt] of zones?.barriers ?? []) {
		if (bt < capBottom - 12 && overlapsHorizontally(bl, br, spanLeft + 16, spanRight - 16)) {
			floorY = Math.max(floorY, bt + 3);
		}
	}

	const pool: Rect[] = [
		...graphics.filter(([l, b, r, t]) => t <= y - 2 && b >= floorY && overlapsHorizontally(l, r, spanLeft, spanRight)),
		...(zones?.tableRules ?? []).filter(([l, b, r, t]) => t <= y - 2 && b >= floorY && overlapsHorizontally(l, r, spanLeft, spanRight)),
	];
	if (!pool.length) return null;
	pool.sort((a, b) => b[3] - a[3]);
	if (pool[0][3] < y - 96) return null;

	const merged: Rect = [...pool[0]];
	for (let pass = 0; pass < 3; pass++) {
		for (const box of pool) {
			const [l, b, r, t] = box;
			const sameRuleSpan = Math.abs(l - merged[0]) <= 18 && Math.abs(r - merged[2]) <= 18;
			const maxGap = sameRuleSpan ? 180 : 52;
			if (
				merged[1] - t <= maxGap
				&& overlapsHorizontally(l, r, merged[0] - 36, merged[2] + 36)
				&& !hasBlockingBarrier(merged, box, zones?.barriers)
			) {
				merged[0] = Math.min(merged[0], l);
				merged[1] = Math.min(merged[1], b);
				merged[2] = Math.max(merged[2], r);
				merged[3] = Math.max(merged[3], t);
			}
		}
		if (zones?.labels.length) expandWithAxisLabels(merged, zones.labels, floorY, y - 3, zones.barriers);
	}
	if (merged[3] - merged[1] < 22) return null;
	const pad = 6;
	return [
		Math.max(page[0], merged[0] - pad), Math.max(page[1], merged[1] - pad),
		Math.min(page[2], merged[2] + pad), Math.min(page[3], y - 3, merged[3] + pad),
	];
}

export function findPdfFigureCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones?: PageTextZones,
): Rect | null {
	const { x, y } = target;
	if (x === undefined || y === undefined) return null;
	if (target.kind === 'table') {
		return findBelowCaptionCrop(graphics, page, target, zones);
	}

	const hasSpan = typeof target.endX === 'number' && target.endX > x + 36;
	const pageMid = (page[0] + page[2]) / 2;
	const rightColCaption = x >= pageMid - 22;
	const minLeft = rightColCaption ? Math.max(page[0], x - 28) : page[0];

	let ceilingY = zones ? page[3] - 18 : y + 430;
	for (const [bl, bb, br] of zones?.barriers ?? []) {
		if (bb > y + 18 && overlapsHorizontally(bl, br, x, hasSpan ? target.endX! : x + 180)) {
			ceilingY = Math.min(ceilingY, bb - 3);
		}
	}

	const candidates = graphics.filter(([left, bottom, right, top]) =>
		bottom >= y - 4 && bottom <= y + 165 && top <= ceilingY && right >= minLeft && left <= page[2],
	);
	const score = ([left, bottom, right]: Rect) =>
		Math.abs(bottom - y) + Math.max(left - x, x - right, 0) * 0.65;
	const seedMaxRight = hasSpan ? Math.max(x + 200, target.endX!) : x + 200;
	const seed = candidates
		.filter(([left, , right]) => left <= seedMaxRight && right >= x + 20)
		.sort((a, b) => score(a) - score(b))[0];

	if (!seed || seed[1] > y + 130) {
		return zones ? findBelowCaptionCrop(graphics, page, target, zones) : null;
	}

	const merged: Rect = [...seed];
	const richContext = hasSpan || Boolean(zones);
	const maxHGap = richContext ? 46 : 14;
	const maxVGap = richContext ? 44 : 16;
	const minVOverlap = richContext ? 10 : 16;
	const minHOverlap = richContext ? 14 : 24;
	const passes = richContext ? 6 : 3;

	for (let pass = 0; pass < passes; pass++) {
		let grew = false;
		for (const box of candidates) {
			const [left, bottom, right, top] = box;
			if (left >= merged[0] && bottom >= merged[1] && right <= merged[2] && top <= merged[3]) continue;
			const verticalOverlap = Math.min(merged[3], top) - Math.max(merged[1], bottom);
			const horizontalOverlap = Math.min(merged[2], right) - Math.max(merged[0], left);
			const horizontalGap = Math.max(merged[0] - right, left - merged[2]);
			const verticalGap = Math.max(merged[1] - top, bottom - merged[3]);
			if (
				((verticalOverlap >= minVOverlap && horizontalGap <= maxHGap) || (horizontalOverlap >= minHOverlap && verticalGap <= maxVGap))
				&& !hasBlockingBarrier(merged, box, zones?.barriers)
			) {
				merged[0] = Math.min(merged[0], left);
				merged[1] = Math.min(merged[1], bottom);
				merged[2] = Math.max(merged[2], right);
				merged[3] = Math.max(merged[3], top);
				grew = true;
			}
		}
		if (!grew) break;
	}

	if (zones?.labels.length) {
		expandWithAxisLabels(merged, zones.labels, y + 8, ceilingY, zones.barriers);
	}
	const pad = 6;
	return [
		Math.max(page[0], merged[0] - pad), Math.max(page[1], y + 9, merged[1] - pad),
		Math.min(page[2], merged[2] + pad), Math.min(page[3], merged[3] + pad),
	];
}

export function createReaderFigureThumbnailRenderer(
	viewWin: Window,
	pdf: { getPage?(pageNumber: number): unknown },
): (target: FigureThumbnailTarget, signal: AbortSignal) => Promise<FigureThumbnail | null> {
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
		const renderRegion = async (region: Rect | null): Promise<{ url: string; cropped: boolean; blank: boolean } | null> => {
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
				const url = outCanvas.toDataURL('image/jpeg', 0.87);
				return url.startsWith('data:image/jpeg;') ? { url, cropped: Boolean(region), blank: false } : null;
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
			return fallback && !fallback.blank ? { url: fallback.url, cropped: false } : null;
		}
		return rendered && !rendered.blank ? { url: rendered.url, cropped: rendered.cropped } : null;
	};
}
