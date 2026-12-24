import { unwrapXray } from './host-queries.ts';

export type Rect = [left: number, bottom: number, right: number, top: number];

export interface RawPdfTextItem {
	readonly str?: string;
	readonly width?: number;
	readonly height?: number;
	readonly fontName?: string;
	readonly transform?: readonly number[];
}

export interface PageTextZones {
	readonly barriers: readonly Rect[];
	readonly labels: readonly Rect[];
	readonly tableRules: readonly Rect[];
}

const CAPTION_HEAD_RE = /^(?:Fig(?:ure|\.)?|Scheme|Chart|Plate|Box|Algorithm|Table|Tab\.|图|表|算法)\s*(?:[SA]?\d+(?:\.\d+)?[A-Za-z]?|[IVX]{1,4})(?:\s*[:：.|—\-]|\s+[A-Z\u4e00-\u9fa5(]|$)/i;

function isInsideTableRuleBand(
	left: number,
	bottom: number,
	right: number,
	top: number,
	tableRules: readonly Rect[],
): boolean {
	if (tableRules.length < 2) return false;
	for (let i = 0; i < tableRules.length; i++) {
		const rTop = tableRules[i];
		if (!overlapsHorizontally(left, right, rTop[0] - 12, rTop[2] + 12)) continue;
		for (let j = i + 1; j < tableRules.length; j++) {
			const rBot = tableRules[j];
			if (!overlapsHorizontally(rTop[0], rTop[2], rBot[0] - 24, rBot[2] + 24)) continue;
			const bandTop = Math.max(rTop[3], rBot[3]) + 4;
			const bandBot = Math.min(rTop[1], rBot[1]) - 4;
			if (bandTop - bandBot <= 420 && bottom >= bandBot && top <= bandTop) {
				return true;
			}
		}
	}
	return false;
}

const pageTextCache = new WeakMap<object, Map<number, readonly RawPdfTextItem[]>>();

export function cachePdfPageTextItems(pdfDoc: object | null | undefined, pageNumber: number, items: readonly RawPdfTextItem[]): void {
	if (!pdfDoc || pageNumber <= 0) return;
	let byPage = pageTextCache.get(pdfDoc);
	if (!byPage) {
		byPage = new Map();
		pageTextCache.set(pdfDoc, byPage);
	}
	if (!byPage.has(pageNumber) && byPage.size >= 96) {
		const oldest = byPage.keys().next().value;
		if (oldest !== undefined) byPage.delete(oldest);
	}
	byPage.set(pageNumber, items);
}

export function getCachedPdfPageTextItems(pdfDoc: object | null | undefined, pageNumber: number): readonly RawPdfTextItem[] | undefined {
	return pdfDoc ? pageTextCache.get(pdfDoc)?.get(pageNumber) : undefined;
}

export function overlapsHorizontally(aLeft: number, aRight: number, bLeft: number, bRight: number, tol = 0): boolean {
	return Math.min(aRight, bRight) - Math.max(aLeft, bLeft) >= -tol;
}

export function overlapsVertically(aBottom: number, aTop: number, bBottom: number, bTop: number, tol = 0): boolean {
	return Math.min(aTop, bTop) - Math.max(aBottom, bBottom) >= -tol;
}

export function buildPageTextZones(
	items: readonly RawPdfTextItem[],
	page: Rect,
	tableRules: readonly Rect[] = [],
): PageTextZones {
	const rows: Array<{ left: number; bottom: number; right: number; top: number; text: string }> = [];
	for (const raw of items) {
		const it = unwrapXray(raw);
		const str = String(it?.str || '');
		if (!str.trim()) continue;
		const x = Number(it.transform?.[4] ?? 0);
		const y = Number(it.transform?.[5] ?? 0);
		const scaleH = Math.hypot(Number(it.transform?.[0] ?? 0), Number(it.transform?.[1] ?? 0));
		const h = Math.max(7, Number(it.height || scaleH || 9));
		const w = Number(it.width ?? 0) > 0 ? Number(it.width) : str.length * 4.2;
		const endX = x + w;
		const hit = rows.find((r) => Math.abs(r.bottom - y) <= 4.2 && x - r.right <= 14 && r.left - endX <= 14);
		if (hit) {
			hit.left = Math.min(hit.left, x);
			hit.right = Math.max(hit.right, endX);
			hit.top = Math.max(hit.top, y + h);
			hit.text += ` ${str}`;
		} else {
			rows.push({ left: x, bottom: y, right: endX, top: y + h, text: str });
		}
	}
	rows.sort((a, b) => b.bottom - a.bottom);

	const barriers: Rect[] = [];
	const labels: Rect[] = [];
	const pageBottom = page[1];
	const pageTop = page[3];
	// Boxed figures can look like ruled tables. Follow the caption column through
	// short final lines so label expansion cannot pull them into the next figure.
	const figureLines = new Set<number>();
	const proseLines = new Set<number>();

	for (let i = 0; i < rows.length; i++) {
		const r = rows[i];
		const clean = r.text.replace(/\s+/g, ' ').trim();
		const width = r.right - r.left;
		const isHeaderFooter = r.bottom > pageTop - 36 || r.top < pageBottom + 32;
		const isCaption = CAPTION_HEAD_RE.test(clean);
		let captionLine = isCaption && /^(?:Fig|Scheme|Chart|Plate|图)/i.test(clean);
		const sentenceEnd = /[.。]$/.test(clean);
		if (!isCaption && !isHeaderFooter && (clean.length >= 16 || sentenceEnd)) {
			for (let j = i - 1; j >= 0 && rows[j].bottom - r.bottom <= 15.5; j--) {
				const above = rows[j];
				if (above.bottom - r.bottom < 6 || Math.abs(above.left - r.left) > 12) continue;
				if (!figureLines.has(j) && !(sentenceEnd && proseLines.has(j))) continue;
				if (above.right - above.left >= 135 && above.text.trim().length >= 32
					&& Math.abs((above.top - above.bottom) - (r.top - r.bottom)) <= 2) {
					if (figureLines.has(j)) captionLine = true;
					else proseLines.add(i);
					break;
				}
			}
		}
		if (captionLine) figureLines.add(i);
		const hasProseNeighbor = rows.some((o, j) =>
			j !== i
			&& Math.abs(o.left - r.left) <= 28
			&& Math.abs(o.bottom - r.bottom) >= 7.5
			&& Math.abs(o.bottom - r.bottom) <= 15.5
			&& (o.right - o.left) >= 135
			&& o.text.trim().length >= 32,
		);
		const isProse = !isCaption && width >= 135 && clean.length >= 34 && hasProseNeighbor
			&& !isInsideTableRuleBand(r.left, r.bottom, r.right, r.top, tableRules);
		if (isProse) proseLines.add(i);
		if (isHeaderFooter || isCaption || captionLine || proseLines.has(i)) {
			barriers.push([r.left, r.bottom, r.right, r.top]);
		} else if (clean.length <= 46 && width <= 240) {
			labels.push([r.left, r.bottom, r.right, r.top]);
		}
	}
	return { barriers, labels, tableRules };
}

export function hasBlockingBarrier(
	merged: Rect,
	candidate: Rect,
	barriers: readonly Rect[] | undefined,
): boolean {
	if (!barriers?.length) return false;
	const unionL = Math.min(merged[0], candidate[0]) + 4;
	const unionB = Math.min(merged[1], candidate[1]) + 2;
	const unionR = Math.max(merged[2], candidate[2]) - 4;
	const unionT = Math.max(merged[3], candidate[3]) - 2;
	for (const [bl, bb, br, bt] of barriers) {
		if (overlapsHorizontally(unionL, unionR, bl, br) && overlapsVertically(unionB, unionT, bb, bt)) {
			return true;
		}
	}
	return false;
}

export function expandWithAxisLabels(
	merged: Rect,
	labels: readonly Rect[],
	minY: number,
	maxY: number,
	barriers?: readonly Rect[],
): void {
	for (let pass = 0; pass < 2; pass++) {
		for (const box of labels) {
			const [l, b, r, t] = box;
			if (b < minY || t > maxY) continue;
			const hGap = Math.max(merged[0] - r, l - merged[2], 0);
			const vGap = Math.max(merged[1] - t, b - merged[3], 0);
			if (hGap <= 32 && vGap <= 26 && !hasBlockingBarrier(merged, box, barriers)) {
				merged[0] = Math.min(merged[0], l);
				merged[1] = Math.min(merged[1], b);
				merged[2] = Math.max(merged[2], r);
				merged[3] = Math.max(merged[3], t);
			}
		}
	}
}

export function isCanvasBlank(
	context: CanvasRenderingContext2D,
	width: number,
	height: number,
): boolean {
	if (width < 16 || height < 16 || typeof context.getImageData !== 'function') {
		return false;
	}
	try {
		const data = unwrapXray(context.getImageData(0, 0, width, height))?.data;
		if (!data || data.length < width * height * 4) return false;
		let inkPixels = 0;
		for (let i = 0; i < width * height * 4; i += 4) {
			if (data[i] < 246 || data[i + 1] < 246 || data[i + 2] < 246) {
				inkPixels++;
				if (inkPixels >= 20) return false;
			}
		}
		return true;
	} catch {
		return false;
	}
}

export function trimCanvasWhitespace(
	win: Window & typeof globalThis,
	source: HTMLCanvasElement,
	context: CanvasRenderingContext2D,
): { canvas: HTMLCanvasElement; blank: boolean } {
	const w = source.width;
	const h = source.height;
	if (w < 16 || h < 16 || typeof context.getImageData !== 'function') {
		return { canvas: source, blank: false };
	}
	try {
		const data = unwrapXray(context.getImageData(0, 0, w, h))?.data;
		if (!data || data.length < w * h * 4) return { canvas: source, blank: false };
		let minX = w;
		let minY = h;
		let maxX = -1;
		let maxY = -1;
		let inkPixels = 0;
		for (let y = 0; y < h; y++) {
			const rowOff = y * w * 4;
			for (let x = 0; x < w; x++) {
				const idx = rowOff + x * 4;
				if (data[idx] < 246 || data[idx + 1] < 246 || data[idx + 2] < 246) {
					inkPixels++;
					if (x < minX) minX = x;
					if (x > maxX) maxX = x;
					if (y < minY) minY = y;
					if (y > maxY) maxY = y;
				}
			}
		}
		if (inkPixels < 20 || maxX < minX || maxY < minY) {
			return { canvas: source, blank: true };
		}
		const pad = Math.max(6, Math.min(18, Math.round(Math.min(w, h) * 0.012)));
		const cropL = Math.max(0, minX - pad);
		const cropT = Math.max(0, minY - pad);
		const cropW = Math.min(w, maxX + 1 + pad) - cropL;
		const cropH = Math.min(h, maxY + 1 + pad) - cropT;
		if (cropW >= w - 8 && cropH >= h - 8) {
			return { canvas: source, blank: false };
		}
		const out = (win.document.createElementNS?.('http://www.w3.org/1999/xhtml', 'canvas') ?? win.document.createElement('canvas')) as HTMLCanvasElement;
		out.width = cropW;
		out.height = cropH;
		const outCtx = out.getContext('2d');
		if (!outCtx) return { canvas: source, blank: false };
		outCtx.fillStyle = '#fff';
		outCtx.fillRect(0, 0, cropW, cropH);
		outCtx.drawImage(source, cropL, cropT, cropW, cropH, 0, 0, cropW, cropH);
		return { canvas: out, blank: false };
	} catch {
		return { canvas: source, blank: false };
	}
}
