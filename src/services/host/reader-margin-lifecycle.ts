import type { NativeRuntime } from '../../kernel/native-runtime.ts';
import type { ReaderPdfSurface } from './reader-margin-adapter.ts';

export function hasReaderPdfEventBus(surface: ReaderPdfSurface): boolean {
	const eventBus = (surface.primaryWin as any)?.PDFViewerApplication?.eventBus;
	return Boolean(eventBus && typeof eventBus.on === 'function' && typeof eventBus.off === 'function');
}

/**
 * Subscribes to PDF.js internal eventBus & container resize events inside the host fence
 * so margin layers survive zoom, rotation, page re-render, and scrolling without disappearing.
 */
export function subscribeReaderPdfLifecycle(
	surface: ReaderPdfSurface,
	onRelayout: () => void,
): () => void {
	const disposers: Array<() => void> = [];
	const pdfApp = (surface.primaryWin as any)?.PDFViewerApplication;
	const eventBus = pdfApp?.eventBus;
	const pdfEvents = ['scalechanging', 'scalechanged', 'pagerendered', 'pagesloaded', 'rotationchanging', 'updateviewarea'];

	if (eventBus && typeof eventBus.on === 'function' && typeof eventBus.off === 'function') {
		for (const evName of pdfEvents) {
			try {
				eventBus.on(evName, onRelayout);
				disposers.push(() => {
					try { eventBus.off(evName, onRelayout); } catch { /* ignore */ }
				});
			} catch { /* ignore */ }
		}
	}

	const winResize = () => onRelayout();
	try {
		surface.primaryWin.addEventListener('resize', winResize, { passive: true });
		disposers.push(() => {
			try { surface.primaryWin.removeEventListener('resize', winResize); } catch { /* ignore */ }
		});
	} catch { /* ignore */ }

	const ResizeObs = (surface.primaryWin as any)?.ResizeObserver || (globalThis as any).ResizeObserver;
	if (ResizeObs && surface.viewerContainer) {
		try {
			const ro = new ResizeObs(() => onRelayout());
			ro.observe(surface.viewerContainer);
			disposers.push(() => {
				try { ro.disconnect(); } catch { /* ignore */ }
			});
		} catch { /* ignore */ }
	}

	// Delete / Backspace remove an annotation; Ctrl/Cmd+Z is undo. Plain pointerup is not a layout change.
	const onAnnotationKey = (ev: Event) => {
		const ke = ev as KeyboardEvent;
		const undo = (ke.key === 'z' || ke.key === 'Z') && (ke.ctrlKey || ke.metaKey);
		if (ke.key !== 'Delete' && ke.key !== 'Backspace' && !undo) return;
		onRelayout();
	};
	try {
		surface.primaryDoc.addEventListener('keyup', onAnnotationKey, true);
		disposers.push(() => {
			try { surface.primaryDoc.removeEventListener('keyup', onAnnotationKey, true); } catch { /* ignore */ }
		});
	} catch { /* ignore */ }

	return () => {
		while (disposers.length) {
			try { disposers.pop()?.(); } catch { /* ignore */ }
		}
	};
}

/**
 * Reads the Reader's live in-memory annotation keys (updated synchronously on delete/edit,
 * ahead of Zotero's async SQLite Notifier) so deleted highlights vanish immediately.
 */
export function getLiveReaderAnnotationKeys(reader: any): ReadonlySet<string> | null {
	try {
		const internal = reader?._internalReader;
		const liveList = internal?._annotationManager?._annotations
			?? internal?._state?.annotations
			?? internal?._view?._annotations
			?? internal?._pdfView?._annotations;
		if (!Array.isArray(liveList)) return null;
		const keys = new Set<string>();
		for (const entry of liveList) {
			const idKey = String(entry?.id || '').trim().toUpperCase();
			const rawKey = String(entry?.key || '').trim().toUpperCase();
			if (idKey) keys.add(idKey);
			if (rawKey) keys.add(rawKey);
		}
		return keys;
	} catch {
		return null;
	}
}

/**
 * Patches Zotero.Item.prototype.getBestAttachment within the host fence so double-clicking
 * a multi-PDF parent item reopens the last-used attachment (e.g. *.margin.pdf).
 */
export function installLastOpenedPdfHook(
	runtime: NativeRuntime,
	isEnabled: () => boolean,
	getPreferredID: (parentItemID: number) => number | null,
): () => void {
	const itemProto = (globalThis as any).Zotero?.Item?.prototype;
	if (!itemProto || typeof itemProto.getBestAttachment !== 'function') return () => {};
	return runtime.patch(
		itemProto,
		'getBestAttachment',
		'Zotero.Item.prototype',
		(original) => function patchedGetBestAttachment(this: unknown, ...args: unknown[]) {
			const res = Reflect.apply(original, this, args) as any;
			const self = this as any;
			if (!isEnabled() || !self || typeof self.id !== 'number') return res;
			const preferredID = getPreferredID(self.id);
			if (!preferredID) return res;
			const resolvePreferred = (fallback: any) => {
				try {
					const zotero = (globalThis as any).Zotero;
					const prefAtt = zotero?.Items?.get?.(preferredID);
					if (prefAtt && !prefAtt.deleted && Number(prefAtt.parentItemID) === Number(self.id) && prefAtt.isPDFAttachment?.()) {
						return prefAtt;
					}
				} catch { /* fallback to original */ }
				return fallback;
			};
			return res && typeof res.then === 'function'
				? res.then(resolvePreferred)
				: resolvePreferred(res);
		},
	);
}
