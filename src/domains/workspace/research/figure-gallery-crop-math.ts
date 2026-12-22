import type { FigureZoomMode } from './figure-gallery-detail-stage.ts';

export type CropRotation = 0 | 90 | 180 | 270;
export type CropAspectPreset = 'free' | '1:1' | '4:3' | '16:9';
export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface NormalizedRect {
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
}

export interface BoxRect {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
}

export interface CropPixelRect {
	readonly sx: number;
	readonly sy: number;
	readonly sw: number;
	readonly sh: number;
	readonly outW: number;
	readonly outH: number;
}

export interface StageTransformState {
	readonly zoomMode: FigureZoomMode;
	readonly scale: number;
	readonly panX: number;
	readonly panY: number;
	readonly rotation: number;
}

export const MIN_CROP_NORM = 0.015;
export const MIN_CROP_PIXELS = 8;

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
	return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
}

export function normalizeRotation(deg: number): CropRotation {
	const mod = ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
	if (mod === 90 || mod === 180 || mod === 270) return mod;
	return 0;
}

export function aspectRatioValue(preset: CropAspectPreset): number | null {
	if (preset === '1:1') return 1;
	if (preset === '4:3') return 4 / 3;
	if (preset === '16:9') return 16 / 9;
	return null;
}

export function clampNormalizedRect(rect: NormalizedRect): NormalizedRect {
	const x = clamp01(rect.x);
	const y = clamp01(rect.y);
	const w = clamp(Number.isFinite(rect.w) ? rect.w : 0, 0, 1 - x);
	const h = clamp(Number.isFinite(rect.h) ? rect.h : 0, 0, 1 - y);
	return { x, y, w, h };
}

/**
 * Maps a normalized rectangle in the currently displayed (clockwise-rotated) image frame
 * back to normalized coordinates on the unrotated source image.
 */
export function displayRectToSourceRect(display: NormalizedRect, rotation: number): NormalizedRect {
	const r = normalizeRotation(rotation);
	const d = clampNormalizedRect(display);
	const u1 = d.x;
	const v1 = d.y;
	const u2 = d.x + d.w;
	const v2 = d.y + d.h;
	if (r === 90) return clampNormalizedRect({ x: v1, y: 1 - u2, w: v2 - v1, h: u2 - u1 });
	if (r === 180) return clampNormalizedRect({ x: 1 - u2, y: 1 - v2, w: u2 - u1, h: v2 - v1 });
	if (r === 270) return clampNormalizedRect({ x: 1 - v2, y: u1, w: v2 - v1, h: u2 - u1 });
	return d;
}

/**
 * Projects a normalized rectangle on the unrotated source image into the currently
 * displayed (clockwise-rotated) image frame.
 */
export function sourceRectToDisplayRect(source: NormalizedRect, rotation: number): NormalizedRect {
	const r = normalizeRotation(rotation);
	const s = clampNormalizedRect(source);
	if (r === 90) return clampNormalizedRect({ x: 1 - s.y - s.h, y: s.x, w: s.h, h: s.w });
	if (r === 180) return clampNormalizedRect({ x: 1 - s.x - s.w, y: 1 - s.y - s.h, w: s.w, h: s.h });
	if (r === 270) return clampNormalizedRect({ x: s.y, y: 1 - s.x - s.w, w: s.h, h: s.w });
	return s;
}

export function clientPointToDisplayUV(
	clientX: number,
	clientY: number,
	box: BoxRect,
): { readonly u: number; readonly v: number } {
	if (box.width <= 0 || box.height <= 0) return { u: 0, v: 0 };
	return {
		u: clamp01((clientX - box.left) / box.width),
		v: clamp01((clientY - box.top) / box.height),
	};
}

function fitContainInsideBox(box: BoxRect, aspect: number): BoxRect {
	if (!Number.isFinite(aspect) || aspect <= 0 || box.width <= 0 || box.height <= 0) return box;
	const boxAspect = box.width / box.height;
	if (Math.abs(boxAspect - aspect) < 0.01) return box;
	if (boxAspect > aspect) {
		const w = box.height * aspect;
		return { left: box.left + (box.width - w) * 0.5, top: box.top, width: w, height: box.height };
	}
	const h = box.width / aspect;
	return { left: box.left, top: box.top + (box.height - h) * 0.5, width: box.width, height: h };
}

/**
 * Computes the screen-space bounding box of the rendered image inside stageView,
 * handling fit/actual zoom, scale, pan, and 90-degree rotations, with an analytical
 * fallback when DOM layout metrics are mocked in headless tests.
 */
export function computeRenderedImageBox(
	img: HTMLImageElement | null,
	stageView: HTMLElement,
	state: StageTransformState,
): BoxRect | null {
	if (!img) return null;
	const rot = normalizeRotation(state.rotation);
	const swapped = rot === 90 || rot === 270;
	const natW = Number(img.naturalWidth || img.width || 0);
	const natH = Number(img.naturalHeight || img.height || 0);
	const imgRect = typeof img.getBoundingClientRect === 'function' ? img.getBoundingClientRect() : null;
	if (imgRect && imgRect.width > 0 && imgRect.height > 0) {
		const rawBox: BoxRect = { left: imgRect.left, top: imgRect.top, width: imgRect.width, height: imgRect.height };
		if (state.zoomMode === 'fit' && natW > 0 && natH > 0) {
			const visualAspect = swapped ? (natH / natW) : (natW / natH);
			return fitContainInsideBox(rawBox, visualAspect);
		}
		return rawBox;
	}
	const stageRect = typeof stageView.getBoundingClientRect === 'function' ? stageView.getBoundingClientRect() : null;
	const stageLeft = stageRect && stageRect.width > 0 ? stageRect.left : 0;
	const stageTop = stageRect && stageRect.height > 0 ? stageRect.top : 0;
	const stageW = (stageRect && stageRect.width > 0 ? stageRect.width : Number(stageView.clientWidth || 0));
	const stageH = (stageRect && stageRect.height > 0 ? stageRect.height : Number(stageView.clientHeight || 0));
	if (stageW <= 0 || stageH <= 0 || natW <= 0 || natH <= 0) return null;

	const scale = state.zoomMode === 'actual'
		? Math.max(0.1, Number(state.scale) || 1)
		: Math.min(stageW / natW, stageH / natH, 1);
	const baseW = natW * scale;
	const baseH = natH * scale;
	const visW = swapped ? baseH : baseW;
	const visH = swapped ? baseW : baseH;
	const cx = stageLeft + stageW * 0.5 + (state.zoomMode === 'actual' ? Number(state.panX || 0) : 0);
	const cy = stageTop + stageH * 0.5 + (state.zoomMode === 'actual' ? Number(state.panY || 0) : 0);
	return { left: cx - visW * 0.5, top: cy - visH * 0.5, width: visW, height: visH };
}

export function computeCropPixelRect(
	sourceRect: NormalizedRect,
	naturalWidth: number,
	naturalHeight: number,
	rotation: number,
): CropPixelRect | null {
	const w = Math.floor(Number(naturalWidth || 0));
	const h = Math.floor(Number(naturalHeight || 0));
	if (w <= 0 || h <= 0) return null;
	const s = clampNormalizedRect(sourceRect);
	const sx = clamp(Math.round(s.x * w), 0, Math.max(0, w - 1));
	const sy = clamp(Math.round(s.y * h), 0, Math.max(0, h - 1));
	const sw = clamp(Math.round(s.w * w), 1, w - sx);
	const sh = clamp(Math.round(s.h * h), 1, h - sy);
	const rot = normalizeRotation(rotation);
	const swapped = rot === 90 || rot === 270;
	return { sx, sy, sw, sh, outW: swapped ? sh : sw, outH: swapped ? sw : sh };
}

export function isCropRectValid(
	sourceRect: NormalizedRect | null,
	naturalWidth: number,
	naturalHeight: number,
	rotation: number,
): boolean {
	if (!sourceRect) return false;
	if (sourceRect.w < MIN_CROP_NORM || sourceRect.h < MIN_CROP_NORM) return false;
	if (naturalWidth > 0 && naturalHeight > 0) {
		const px = computeCropPixelRect(sourceRect, naturalWidth, naturalHeight, rotation);
		if (!px || px.outW < MIN_CROP_PIXELS || px.outH < MIN_CROP_PIXELS) return false;
	}
	return true;
}

export function buildDragDisplayRect(
	anchorU: number,
	anchorV: number,
	curU: number,
	curV: number,
	aspectNorm: number | null,
): NormalizedRect {
	const aU = clamp01(anchorU);
	const aV = clamp01(anchorV);
	const dx = clamp01(curU) - aU;
	const dy = clamp01(curV) - aV;
	let w = Math.abs(dx);
	let h = Math.abs(dy);
	const signX = dx < 0 ? -1 : 1;
	const signY = dy < 0 ? -1 : 1;
	if (aspectNorm && aspectNorm > 0) {
		const maxW = signX < 0 ? aU : (1 - aU);
		const maxH = signY < 0 ? aV : (1 - aV);
		if (w / aspectNorm > h) h = w / aspectNorm;
		else w = h * aspectNorm;
		if (w > maxW) { w = maxW; h = w / aspectNorm; }
		if (h > maxH) { h = maxH; w = h * aspectNorm; }
	}
	const x = signX < 0 ? aU - w : aU;
	const y = signY < 0 ? aV - h : aV;
	return clampNormalizedRect({ x, y, w, h });
}

export function resizeDisplayRect(
	start: NormalizedRect,
	handle: CropHandle,
	du: number,
	dv: number,
	aspectNorm: number | null,
): NormalizedRect {
	const s = clampNormalizedRect(start);
	if (handle === 'move') {
		return {
			x: clamp(s.x + du, 0, Math.max(0, 1 - s.w)),
			y: clamp(s.y + dv, 0, Math.max(0, 1 - s.h)),
			w: s.w,
			h: s.h,
		};
	}
	let left = s.x;
	let top = s.y;
	let right = s.x + s.w;
	let bottom = s.y + s.h;
	const hasW = handle.includes('w');
	const hasE = handle.includes('e');
	const hasN = handle.includes('n');
	const hasS = handle.includes('s');

	if (hasW) left = clamp(s.x + du, 0, right - MIN_CROP_NORM);
	if (hasE) right = clamp(s.x + s.w + du, left + MIN_CROP_NORM, 1);
	if (hasN) top = clamp(s.y + dv, 0, bottom - MIN_CROP_NORM);
	if (hasS) bottom = clamp(s.y + s.h + dv, top + MIN_CROP_NORM, 1);

	let w = right - left;
	let h = bottom - top;
	if (aspectNorm && aspectNorm > 0) {
		if ((hasW || hasE) && !(hasN || hasS)) {
			h = w / aspectNorm;
			const cy = s.y + s.h * 0.5;
			top = clamp(cy - h * 0.5, 0, Math.max(0, 1 - h));
			bottom = Math.min(1, top + h);
			h = bottom - top;
			w = h * aspectNorm;
			if (hasW) left = Math.max(0, right - w);
			else right = Math.min(1, left + w);
		} else if ((hasN || hasS) && !(hasW || hasE)) {
			w = h * aspectNorm;
			const cx = s.x + s.w * 0.5;
			left = clamp(cx - w * 0.5, 0, Math.max(0, 1 - w));
			right = Math.min(1, left + w);
			w = right - left;
			h = w / aspectNorm;
			if (hasN) top = Math.max(0, bottom - h);
			else bottom = Math.min(1, top + h);
		} else {
			if (w / aspectNorm > h) h = w / aspectNorm;
			else w = h * aspectNorm;
			const maxW = hasW ? right : (1 - left);
			const maxH = hasN ? bottom : (1 - top);
			if (w > maxW) { w = maxW; h = w / aspectNorm; }
			if (h > maxH) { h = maxH; w = h * aspectNorm; }
			if (hasW) left = right - w;
			else right = left + w;
			if (hasN) top = bottom - h;
			else bottom = top + h;
		}
	}
	return clampNormalizedRect({ x: left, y: top, w: right - left, h: bottom - top });
}
