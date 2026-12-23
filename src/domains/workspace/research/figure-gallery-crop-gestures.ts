import {
	buildDragDisplayRect, clientPointToDisplayUV, displayRectToSourceRect,
	resizeDisplayRect, sourceRectToDisplayRect,
	type BoxRect, type CropHandle, type CropRotation, type NormalizedRect,
} from './figure-gallery-crop-math.ts';

interface CropInteraction {
	readonly overlay: HTMLElement;
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly getBox: () => BoxRect | null;
	readonly getRect: () => NormalizedRect | null;
	readonly getRotation: () => CropRotation;
	readonly getAspect: (box: BoxRect) => number | null;
	readonly update: (rect: NormalizedRect) => void;
}

/** At actual size the source may extend well beyond the viewport. Keep the grips reachable. */
export function visibleCropRect(box: BoxRect, view: HTMLElement, rotation: CropRotation): NormalizedRect {
	const bounds = view.getBoundingClientRect?.();
	const width = bounds?.width || view.clientWidth;
	const height = bounds?.height || view.clientHeight;
	const left = bounds?.left ?? 0;
	const top = bounds?.top ?? 0;
	const start = clientPointToDisplayUV(left, top, box);
	const end = clientPointToDisplayUV(left + width, top + height, box);
	if (!(end.u > start.u && end.v > start.v)) return { x: 0, y: 0, w: 1, h: 1 };
	return displayRectToSourceRect({ x: start.u, y: start.v, w: end.u - start.u, h: end.v - start.v }, rotation);
}

export function bindCropGestures(opts: CropInteraction): () => void {
	const { overlay, doc, win } = opts;
	const Controller = win?.AbortController ?? AbortController;
	const lifetime = new Controller();
	let finish: (() => void) | null = null;
	const down = (ev: PointerEvent) => {
		if (finish || ev.button !== 0 || ev.isPrimary === false || overlay.inert) return;
		const handle = (ev.target as HTMLElement)?.getAttribute?.('data-crop-handle') as CropHandle | null;
		// Redrawing is an explicit shortcut. A stray press on the matte never discards a crop.
		const draw = ev.shiftKey;
		if (!handle && !draw) return;
		const box = opts.getBox();
		const original = opts.getRect();
		if (!box || !original) return;
		const rotation = opts.getRotation();
		const aspect = opts.getAspect(box);
		const start = sourceRectToDisplayRect(original, rotation);
		const anchor = clientPointToDisplayUV(ev.clientX, ev.clientY, box);
		const drag = new Controller();
		const signal = drag.signal;
		const move = (pe: PointerEvent) => {
			if (pe.pointerId !== ev.pointerId) return;
			const pos = clientPointToDisplayUV(pe.clientX, pe.clientY, box);
			const next = draw
				? buildDragDisplayRect(anchor.u, anchor.v, pos.u, pos.v, aspect)
				: resizeDisplayRect(start, handle!, pos.u - anchor.u, pos.v - anchor.v, aspect);
			if (next.w > 0 && next.h > 0) opts.update(displayRectToSourceRect(next, rotation));
		};
		finish = () => {
			drag.abort();
			doc.removeEventListener('pointermove', move);
			doc.removeEventListener('pointerup', up);
			doc.removeEventListener('pointercancel', cancel);
			overlay.removeAttribute('data-dragging');
			if (overlay.hasPointerCapture?.(ev.pointerId)) overlay.releasePointerCapture(ev.pointerId);
			finish = null;
		};
		const up = (pe: PointerEvent) => { if (pe.pointerId === ev.pointerId) finish?.(); };
		const revert = () => { finish?.(); opts.update(original); };
		const cancel = (pe: PointerEvent) => { if (pe.pointerId === ev.pointerId) revert(); };
		overlay.setAttribute('data-dragging', handle || 'draw');
		// Gecko can reject a pointer that is no longer active. Keep document tracking usable.
		try { overlay.setPointerCapture?.(ev.pointerId); } catch { /* document listeners below */ }
		doc.addEventListener('pointermove', move, { signal });
		doc.addEventListener('pointerup', up, { signal });
		doc.addEventListener('pointercancel', cancel, { signal });
		overlay.addEventListener('lostpointercapture', cancel, { signal });
		win?.addEventListener?.('blur', revert, { signal });
		ev.preventDefault();
		ev.stopPropagation();
	};
	overlay.addEventListener('pointerdown', down, { signal: lifetime.signal });
	return () => {
		finish?.();
		lifetime.abort();
		overlay.removeEventListener('pointerdown', down);
	};
}
