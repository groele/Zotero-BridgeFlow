import { tLocale } from '../../../kernel/locale.ts';
import type { FigureCropRect } from '../../../services/figure-bookmarks-schema.ts';
import { suggestSubfigureLabel } from '../../../services/figure-bookmarks-schema.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { createCropOverlayDom } from './figure-gallery-crop-bar.ts';
import {
	aspectRatioValue,
	buildDragDisplayRect,
	clientPointToDisplayUV,
	computeCropPixelRect,
	computeRenderedImageBox,
	displayRectToSourceRect,
	isCropRectValid,
	normalizeRotation,
	resizeDisplayRect,
	sourceRectToDisplayRect,
	type BoxRect,
	type CropAspectPreset,
	type CropHandle,
	type NormalizedRect,
} from './figure-gallery-crop-math.ts';
import { cropImageToPngDataUrl } from './figure-gallery-crop-render.ts';
import type { FigureDetailStageController } from './figure-gallery-detail-stage.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';

export interface CreateSubfigurePayload {
	readonly parent: VisualFigureItem;
	readonly figure: string;
	readonly cropRect: FigureCropRect;
	readonly imageDataUrl: string;
	readonly width: number;
	readonly height: number;
}

export interface FigureCropOverlayOptions {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly stageBody: HTMLElement;
	readonly stageView: HTMLElement;
	readonly statusEl: HTMLElement;
	readonly getStage: () => FigureDetailStageController;
	readonly getCurrentItem: () => VisualFigureItem;
	readonly getExistingLabels: (item: VisualFigureItem) => readonly string[];
	readonly resolveHighRes: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onCreateSubfigure: (payload: CreateSubfigurePayload) => Promise<VisualFigureItem | null>;
	readonly onStateChange?: (active: boolean) => void;
	readonly onCreated?: (created: VisualFigureItem) => void;
}

export interface FigureCropOverlayController {
	readonly isActive: () => boolean;
	readonly enter: () => boolean;
	readonly cancel: () => void;
	readonly toggle: () => void;
	readonly confirm: () => Promise<boolean>;
	readonly syncLayout: () => void;
	readonly getSourceRect: () => NormalizedRect | null;
	readonly setSourceRect: (rect: NormalizedRect | null) => void;
	readonly handleKeyDown: (ev: KeyboardEvent) => boolean;
	readonly dispose: () => void;
}

export function createFigureCropOverlay(opts: FigureCropOverlayOptions): FigureCropOverlayController {
	const { doc, win, stageBody, stageView, statusEl } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	let active = false;
	let disposed = false;
	let saving = false;
	let aspectPreset: CropAspectPreset = 'free';
	let sourceRect: NormalizedRect | null = null;
	let dragMode: 'draw' | 'handle' | null = null;
	let dragHandle: CropHandle = 'move';
	let dragBox: BoxRect | null = null;
	let dragAnchorU = 0;
	let dragAnchorV = 0;
	let dragStartDisplay: NormalizedRect | null = null;

	const ui = createCropOverlayDom(doc, (preset) => {
		aspectPreset = preset;
		ui.syncAspectButtons(preset);
		applyAspectToCurrent();
	});

	const getContainerBox = (): BoxRect => {
		const r = typeof stageBody.getBoundingClientRect === 'function' ? stageBody.getBoundingClientRect() : null;
		if (r && r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height };
		const sv = typeof stageView.getBoundingClientRect === 'function' ? stageView.getBoundingClientRect() : null;
		if (sv && sv.width > 0 && sv.height > 0) return { left: sv.left, top: sv.top, width: sv.width, height: sv.height };
		return { left: 0, top: 0, width: Number(stageView.clientWidth || stageBody.clientWidth || 0), height: Number(stageView.clientHeight || stageBody.clientHeight || 0) };
	};

	const getImageBox = (): BoxRect | null => {
		const stage = opts.getStage();
		const pan = stage.getPan();
		return computeRenderedImageBox(stage.getImageElement(), stageView, {
			zoomMode: stage.getZoom(),
			scale: stage.getScale(),
			panX: pan.x,
			panY: pan.y,
			rotation: stage.getRotation(),
		});
	};

	const computeAspectNorm = (box: BoxRect | null): number | null => {
		const ratio = aspectRatioValue(aspectPreset);
		if (!ratio || !box || box.width <= 0 || box.height <= 0) return null;
		return ratio * (box.height / box.width);
	};

	const syncLayout = () => {
		if (!active) return;
		const stage = opts.getStage();
		const img = stage.getImageElement();
		const rot = normalizeRotation(stage.getRotation());
		const natW = Number(img?.naturalWidth || img?.width || 0);
		const natH = Number(img?.naturalHeight || img?.height || 0);
		const imgBox = getImageBox();
		ui.confirmBtn.disabled = saving || !isCropRectValid(sourceRect, natW, natH, rot);

		if (!sourceRect || !imgBox) {
			ui.cropBox.hidden = true;
			ui.dimReadout.textContent = t('拖拽框选子图区域', 'Drag to select subfigure');
			return;
		}
		const stageBox = getContainerBox();
		const disp = sourceRectToDisplayRect(sourceRect, rot);
		ui.cropBox.hidden = false;
		if (ui.cropBox.style) {
			ui.cropBox.style.left = `${Math.round(imgBox.left - stageBox.left + disp.x * imgBox.width)}px`;
			ui.cropBox.style.top = `${Math.round(imgBox.top - stageBox.top + disp.y * imgBox.height)}px`;
			ui.cropBox.style.width = `${Math.max(1, Math.round(disp.w * imgBox.width))}px`;
			ui.cropBox.style.height = `${Math.max(1, Math.round(disp.h * imgBox.height))}px`;
		}
		ui.cropBox.setAttribute('data-crop-x', String(sourceRect.x));
		ui.cropBox.setAttribute('data-crop-y', String(sourceRect.y));
		ui.cropBox.setAttribute('data-crop-w', String(sourceRect.w));
		ui.cropBox.setAttribute('data-crop-h', String(sourceRect.h));

		const px = natW > 0 && natH > 0 ? computeCropPixelRect(sourceRect, natW, natH, rot) : null;
		ui.dimReadout.textContent = px
			? `${px.outW} × ${px.outH} px`
			: `${Math.round(disp.w * 100)}% × ${Math.round(disp.h * 100)}%`;
	};

	const applyAspectToCurrent = () => {
		if (!active || !sourceRect) return;
		const aspectNorm = computeAspectNorm(getImageBox());
		if (!aspectNorm) { syncLayout(); return; }
		const rot = normalizeRotation(opts.getStage().getRotation());
		const disp = sourceRectToDisplayRect(sourceRect, rot);
		sourceRect = displayRectToSourceRect(resizeDisplayRect(disp, 'se', 0, 0, aspectNorm), rot);
		syncLayout();
	};

	const stopPointerDrag = () => { dragMode = null; dragBox = null; dragStartDisplay = null; };

	const onOverlayPointerDown = (ev: Event) => {
		if (!active || saving) return;
		const pe = ev as PointerEvent;
		if (pe.button !== undefined && pe.button !== 0) return;
		const imgBox = getImageBox();
		if (!imgBox) return;
		const handleAttr = (pe.target as HTMLElement | null)?.getAttribute?.('data-crop-handle') as CropHandle | null;
		const uv = clientPointToDisplayUV(Number(pe.clientX || 0), Number(pe.clientY || 0), imgBox);
		const rot = normalizeRotation(opts.getStage().getRotation());
		dragBox = imgBox;
		dragAnchorU = uv.u;
		dragAnchorV = uv.v;
		if (handleAttr && sourceRect) {
			dragMode = 'handle';
			dragHandle = handleAttr;
			dragStartDisplay = sourceRectToDisplayRect(sourceRect, rot);
		} else {
			dragMode = 'draw';
			dragStartDisplay = null;
			sourceRect = displayRectToSourceRect({ x: uv.u, y: uv.v, w: 0, h: 0 }, rot);
			syncLayout();
		}
		pe.preventDefault?.();
		pe.stopPropagation?.();
	};

	const onDocPointerMove = (ev: Event) => {
		if (!active || !dragMode || !dragBox) return;
		const pe = ev as PointerEvent;
		const uv = clientPointToDisplayUV(Number(pe.clientX || 0), Number(pe.clientY || 0), dragBox);
		const rot = normalizeRotation(opts.getStage().getRotation());
		const aspectNorm = computeAspectNorm(dragBox);
		const nextDisp = dragMode === 'draw'
			? buildDragDisplayRect(dragAnchorU, dragAnchorV, uv.u, uv.v, aspectNorm)
			: resizeDisplayRect(dragStartDisplay!, dragHandle, uv.u - dragAnchorU, uv.v - dragAnchorV, aspectNorm);
		sourceRect = displayRectToSourceRect(nextDisp, rot);
		syncLayout();
	};

	const onDocPointerUp = () => { stopPointerDrag(); };
	const onWinResize = () => { syncLayout(); };

	const detachListeners = () => {
		doc.removeEventListener?.('pointermove', onDocPointerMove);
		doc.removeEventListener?.('pointerup', onDocPointerUp);
		doc.removeEventListener?.('pointercancel', onDocPointerUp);
		win?.removeEventListener?.('resize', onWinResize);
	};

	const cancel = () => {
		if (!active) return;
		active = false;
		saving = false;
		sourceRect = null;
		stopPointerDrag();
		detachListeners();
		stageView.removeAttribute('data-cropping');
		ui.overlay.remove();
		ui.bar.remove();
		opts.onStateChange?.(false);
	};

	const confirm = async (): Promise<boolean> => {
		if (!active || saving || disposed) return false;
		const stage = opts.getStage();
		const img = stage.getImageElement();
		const rot = normalizeRotation(stage.getRotation());
		const natW = Number(img?.naturalWidth || img?.width || 0);
		const natH = Number(img?.naturalHeight || img?.height || 0);
		if (!sourceRect || !isCropRectValid(sourceRect, natW, natH, rot)) {
			statusEl.textContent = t('选区过小，请重新框选子图区域', 'Selection too small; drag a larger area');
			return false;
		}
		const target = opts.getCurrentItem();
		const rectSnapshot: NormalizedRect = { ...sourceRect };
		const label = ui.labelInput.value.trim() || suggestSubfigureLabel(target.figure, opts.getExistingLabels(target));

		saving = true;
		ui.confirmBtn.disabled = true;
		ui.cancelBtn.disabled = true;
		statusEl.textContent = t('正在裁切高清子图…', 'Cropping high-res subfigure…');
		try {
			const rendered = await cropImageToPngDataUrl({
				doc,
				win,
				imgEl: img,
				imageUrl: stage.getCurrentImageUrl(),
				sourceRect: rectSnapshot,
				rotation: rot,
				resolveHighRes: target.isSubfigure ? undefined : (signal) => opts.resolveHighRes(target, signal),
			});
			if (disposed || !active) return false;
			if (!rendered) {
				statusEl.textContent = t('子图裁切失败，请确保原图已加载完成', 'Crop failed; wait for image to load');
				return false;
			}
			const cropRect: FigureCropRect = rot ? { ...rectSnapshot, rotation: rot } : { ...rectSnapshot };
			const created = await opts.onCreateSubfigure({
				parent: target, figure: label, cropRect,
				imageDataUrl: rendered.dataUrl, width: rendered.width, height: rendered.height,
			});
			if (disposed || !active) return false;
			if (!created) {
				statusEl.textContent = t('子图保存失败，原图未受影响', 'Failed to save subfigure; original untouched');
				return false;
			}
			cancel();
			opts.onCreated?.(created);
			return true;
		} finally {
			saving = false;
			ui.cancelBtn.disabled = false;
			if (active) syncLayout();
		}
	};

	const enter = (): boolean => {
		if (disposed) return false;
		if (active) return true;
		const stage = opts.getStage();
		if (!stage.getImageElement() && !stage.getCurrentImageUrl()) {
			statusEl.textContent = t('图片尚未加载完成，暂无法裁剪', 'Image not ready to crop yet');
			return false;
		}
		const item = opts.getCurrentItem();
		active = true;
		saving = false;
		sourceRect = null;
		aspectPreset = 'free';
		ui.syncAspectButtons('free');
		ui.labelInput.value = suggestSubfigureLabel(item.figure, opts.getExistingLabels(item));
		stageView.setAttribute('data-cropping', 'true');
		stageBody.append(ui.overlay, ui.bar);
		doc.addEventListener?.('pointermove', onDocPointerMove);
		doc.addEventListener?.('pointerup', onDocPointerUp);
		doc.addEventListener?.('pointercancel', onDocPointerUp);
		win?.addEventListener?.('resize', onWinResize);
		syncLayout();
		opts.onStateChange?.(true);
		return true;
	};

	ui.overlay.addEventListener('pointerdown', onOverlayPointerDown);
	ui.confirmBtn.addEventListener('click', () => { void confirm(); });
	ui.cancelBtn.addEventListener('click', cancel);
	ui.labelInput.addEventListener('keydown', (ev) => {
		const ke = ev as KeyboardEvent;
		if (ke.key === 'Enter') { ke.preventDefault?.(); ke.stopPropagation?.(); void confirm(); }
		else if (ke.key === 'Escape') { ke.preventDefault?.(); ke.stopPropagation?.(); cancel(); }
	});

	return {
		isActive: () => active,
		enter,
		cancel,
		toggle: () => { if (active) cancel(); else enter(); },
		confirm,
		syncLayout,
		getSourceRect: () => (sourceRect ? { ...sourceRect } : null),
		setSourceRect: (rect) => { sourceRect = rect ? { ...rect } : null; syncLayout(); },
		handleKeyDown: (ke) => {
			if (!active) return false;
			if (ke.key === 'Escape') { ke.preventDefault?.(); ke.stopPropagation?.(); cancel(); return true; }
			if (ke.key === 'Enter' && sourceRect && !saving) { ke.preventDefault?.(); ke.stopPropagation?.(); void confirm(); return true; }
			if (['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(ke.key)) {
				ke.preventDefault?.(); ke.stopPropagation?.(); return true;
			}
			return false;
		},
		dispose: () => {
			if (disposed) return;
			disposed = true;
			cancel();
			ui.overlay.removeEventListener('pointerdown', onOverlayPointerDown);
		},
	};
}
