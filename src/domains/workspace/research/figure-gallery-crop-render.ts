import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import {
	computeCropPixelRect,
	MIN_CROP_PIXELS,
	normalizeRotation,
	type NormalizedRect,
} from './figure-gallery-crop-math.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface CroppedPngResult {
	readonly dataUrl: string;
	readonly width: number;
	readonly height: number;
}

export interface CropImageOptions {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly imgEl: HTMLImageElement | null;
	readonly imageUrl: string | null;
	readonly sourceRect: NormalizedRect;
	readonly rotation: number;
	readonly resolveHighRes?: (signal: AbortSignal) => Promise<LoadedFigureImage | null>;
}

function loadHtmlImage(
	win: (Window & typeof globalThis) | null,
	url: string,
): Promise<HTMLImageElement | null> {
	if (!url) return Promise.resolve(null);
	const ImgCtor = (win as (Window & { Image?: new () => HTMLImageElement }) | null)?.Image
		?? (globalThis as { Image?: new () => HTMLImageElement }).Image;
	if (typeof ImgCtor !== 'function') return Promise.resolve(null);
	return new Promise<HTMLImageElement | null>((resolve) => {
		const img = new ImgCtor();
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = url;
	});
}

function isUsableImage(img: HTMLImageElement | null | undefined): img is HTMLImageElement {
	if (!img) return false;
	const w = Number(img.naturalWidth || img.width || 0);
	const h = Number(img.naturalHeight || img.height || 0);
	return Boolean((img.complete !== false) && w > 0 && h > 0);
}

/**
 * Crops the normalized sourceRect from the highest available resolution image,
 * applies the current clockwise rotation (0/90/180/270), and encodes a lossless PNG data URL.
 */
export async function cropImageToPngDataUrl(opts: CropImageOptions): Promise<CroppedPngResult | null> {
	const AbortCtor = opts.win?.AbortController ?? globalThis.AbortController;
	const ctrl = new AbortCtor();
	let hdLoaded: LoadedFigureImage | null = null;
	try {
		let targetImg: HTMLImageElement | null = isUsableImage(opts.imgEl) ? opts.imgEl : null;
		const currentUrl = String(opts.imageUrl || targetImg?.src || '').trim();
		const currentIsHd = targetImg?.getAttribute?.('data-source') === 'hd';

		if (opts.resolveHighRes && (!targetImg || !currentIsHd)) {
			try {
				hdLoaded = await opts.resolveHighRes(ctrl.signal);
			} catch {
				hdLoaded = null;
			}
			if (hdLoaded?.url && hdLoaded.url !== currentUrl) {
				const loadedImg = await loadHtmlImage(opts.win, hdLoaded.url);
				if (isUsableImage(loadedImg)) {
					const curMax = targetImg ? Math.max(Number(targetImg.naturalWidth || targetImg.width || 0), Number(targetImg.naturalHeight || targetImg.height || 0)) : 0;
					const nextMax = Math.max(Number(loadedImg.naturalWidth || loadedImg.width || 0), Number(loadedImg.naturalHeight || loadedImg.height || 0));
					if (!targetImg || nextMax >= curMax) targetImg = loadedImg;
				}
			}
		}

		if (!targetImg && currentUrl) {
			const fallbackImg = await loadHtmlImage(opts.win, currentUrl);
			if (isUsableImage(fallbackImg)) targetImg = fallbackImg;
		}
		if (!targetImg) return null;

		const natW = Number(targetImg.naturalWidth || targetImg.width || 0);
		const natH = Number(targetImg.naturalHeight || targetImg.height || 0);
		const rot = normalizeRotation(opts.rotation);
		const px = computeCropPixelRect(opts.sourceRect, natW, natH, rot);
		if (!px || px.outW < MIN_CROP_PIXELS || px.outH < MIN_CROP_PIXELS) return null;

		const canvas = opts.doc.createElementNS(HTML_NS, 'canvas') as HTMLCanvasElement;
		canvas.width = px.outW;
		canvas.height = px.outH;
		const ctx = canvas.getContext?.('2d');
		if (!ctx) return null;

		ctx.imageSmoothingEnabled = true;
		if ('imageSmoothingQuality' in ctx) {
			try { (ctx as CanvasRenderingContext2D).imageSmoothingQuality = 'high'; } catch { /* ignore */ }
		}
		ctx.save?.();
		if (rot === 90) {
			ctx.translate(px.outW, 0);
			ctx.rotate(Math.PI / 2);
		} else if (rot === 180) {
			ctx.translate(px.outW, px.outH);
			ctx.rotate(Math.PI);
		} else if (rot === 270) {
			ctx.translate(0, px.outH);
			ctx.rotate(-Math.PI / 2);
		}
		ctx.drawImage(targetImg, px.sx, px.sy, px.sw, px.sh, 0, 0, px.sw, px.sh);
		ctx.restore?.();

		if (typeof canvas.toDataURL !== 'function') return null;
		const dataUrl = canvas.toDataURL('image/png');
		if (!dataUrl || !dataUrl.startsWith('data:image/png')) return null;
		return { dataUrl, width: px.outW, height: px.outH };
	} catch {
		return null;
	} finally {
		hdLoaded?.revoke?.();
	}
}
