import type { NormalizedRect } from '../annotations/margin-layout.ts';
import type { ParsedAnnotationLink } from '../annotations/annotation-link-parser.ts';
import { isWidenedMarginFilename } from '../annotations/pdf-margin-generator.ts';
import {
	getHostReaders,
	getReaderDocument,
	getReaderPrimaryDocument,
	getReaderPrimaryWindow,
	openAttachmentReaderTab,
	resolveReaderOwnerWindow,
} from './host-queries.ts';
import { showAttachmentInReaderTab } from './reader-tab-adapter.ts';

export interface ReaderPdfSurface {
	readonly reader: any;
	readonly tabID: string;
	readonly attachmentID: number;
	readonly attachmentKey: string;
	readonly libraryID: number;
	readonly parentItemID: number;
	readonly filename: string;
	readonly isWidenedMarginPdf: boolean;
	readonly primaryWin: Window;
	readonly primaryDoc: Document;
	readonly viewerContainer: HTMLElement | null;
	readonly scale: number;
}

export interface AnnotationPreviewInfo {
	readonly found: boolean;
	readonly itemTitle: string;
	readonly attachmentFilename: string;
	readonly pageLabel: string;
	readonly color: string;
	readonly text: string;
	readonly comment: string;
	readonly uri: string;
}

export function getReaderPdfSurface(reader: any): ReaderPdfSurface | null {
	if (!reader || reader._isTabClosed || reader._isUninitialized) return null;
	if (reader.type && reader.type !== 'pdf') return null;
	const primaryWin = getReaderPrimaryWindow(reader) as Window | null;
	const primaryDoc = getReaderPrimaryDocument(reader);
	if (!primaryWin || !primaryDoc) return null;

	const attachmentID = Number(reader.itemID || 0);
	const zotero = (globalThis as any).Zotero;
	const att = attachmentID > 0 ? zotero?.Items?.get?.(attachmentID) : null;
	const filename = String(att?.attachmentFilename || att?.getField?.('title') || '');
	const pdfApp = (primaryWin as any).PDFViewerApplication;
	const rawScale = Number(pdfApp?.pdfViewer?.currentScale || reader._internalReader?._state?.primaryViewState?.scale || 1);
	const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;

	return {
		reader,
		tabID: String(reader.tabID || ''),
		attachmentID,
		attachmentKey: String(att?.key || '').toUpperCase(),
		libraryID: Number(att?.libraryID || zotero?.Libraries?.userLibraryID || 1),
		parentItemID: Number(att?.parentItemID || 0),
		filename,
		isWidenedMarginPdf: isWidenedMarginFilename(filename),
		primaryWin,
		primaryDoc,
		viewerContainer: (primaryDoc.getElementById('viewerContainer') as HTMLElement | null)
			|| (primaryDoc.querySelector('.pdfViewer') as HTMLElement | null),
		scale,
	};
}

export interface PdfPageBox {
	readonly x0: number;
	readonly y0: number;
	readonly width: number;
	readonly height: number;
	readonly rotation?: number;
}

export function resolveGroupIdForLibrary(libraryID: number | null | undefined): number | undefined {
	const libId = Number(libraryID || 0);
	if (!(libId > 0)) return undefined;
	try {
		const lib = (globalThis as any).Zotero?.Libraries?.get?.(libId);
		const gid = Number(lib?.groupID || 0);
		return gid > 0 ? gid : undefined;
	} catch { return undefined; }
}

export function getReaderPageBox(surface: ReaderPdfSurface, pageIndex: number): PdfPageBox {
	try {
		const pdfViewer = (surface.primaryWin as any)?.PDFViewerApplication?.pdfViewer;
		const pageView = pdfViewer?.getPageView?.(pageIndex);
		const view: number[] | undefined = pageView?.pdfPage?.view || pageView?.viewport?.viewBox;
		const rawRot = Number(pageView?.viewport?.rotation ?? pageView?.rotation ?? 0) || 0;
		const rotation = ((rawRot % 360) + 360) % 360;
		if (Array.isArray(view) && view.length >= 4) {
			const x0 = Number(view[0]) || 0;
			const y0 = Number(view[1]) || 0;
			const width = Math.max(1, (Number(view[2]) || 612) - x0);
			const height = Math.max(1, (Number(view[3]) || 792) - y0);
			return { x0, y0, width, height, rotation };
		}
	} catch { /* fallback to standard Letter box */ }
	return { x0: 0, y0: 0, width: 612, height: 792, rotation: 0 };
}

export function extractAnnotationNormalizedRect(
	ann: any,
	pageBox?: PdfPageBox,
): { readonly pageIndex: number; readonly rect: NormalizedRect } | null {
	let pos: any = null;
	try {
		pos = typeof ann?.annotationPosition === 'string'
			? JSON.parse(ann.annotationPosition)
			: ann?.annotationPosition;
	} catch {
		return null;
	}
	if (!pos || typeof pos !== 'object') return null;
	const pageIndex = Math.max(0, Number(pos.pageIndex ?? 0) || 0);
	const rects: number[][] = Array.isArray(pos.rects) ? pos.rects : [];
	const validRects = rects.filter((r) => Array.isArray(r) && r.length >= 4);
	if (!validRects.length) {
		return { pageIndex, rect: { x1: 0.72, y1: 0.15, x2: 0.82, y2: 0.2 } };
	}

	const x0 = pageBox?.x0 ?? 0;
	const y0 = pageBox?.y0 ?? 0;
	const pw = Math.max(1, pageBox?.width ?? 612);
	const ph = Math.max(1, pageBox?.height ?? 792);

	// Use first highlight line for vertical anchor and full bounding box horizontally
	const first = validRects[0].map((v) => Number(v) || 0);
	let minX = Math.min(first[0], first[2]);
	let maxX = Math.max(first[0], first[2]);
	const topY = Math.max(first[1], first[3]);
	const botY = Math.min(first[1], first[3]);
	for (let i = 1; i < validRects.length; i++) {
		const r = validRects[i].map((v) => Number(v) || 0);
		minX = Math.min(minX, r[0], r[2]);
		maxX = Math.max(maxX, r[0], r[2]);
	}

	// PDF coordinate origin is bottom-left; convert to top-left normalized [0..1] and apply page rotation
	const ux1 = Math.min(1, Math.max(0, (minX - x0) / pw));
	const ux2 = Math.min(1, Math.max(0, (maxX - x0) / pw));
	const midY = (topY + botY) / 2;
	const uy1 = Math.min(1, Math.max(0, 1 - (midY - y0) / ph));
	const uy2 = Math.min(1, Math.max(0, 1 - (botY - y0) / ph));
	const rot = ((Number(pageBox?.rotation || 0) % 360) + 360) % 360;
	if (rot === 90) return { pageIndex, rect: { x1: 1 - uy2, y1: ux1, x2: 1 - uy1, y2: ux2 } };
	if (rot === 180) return { pageIndex, rect: { x1: 1 - ux2, y1: 1 - uy2, x2: 1 - ux1, y2: 1 - uy1 } };
	if (rot === 270) return { pageIndex, rect: { x1: uy1, y1: 1 - ux2, x2: uy2, y2: 1 - ux1 } };
	return { pageIndex, rect: { x1: ux1, y1: uy1, x2: ux2, y2: uy2 } };
}

export function resolveAnnotationPreview(link: ParsedAnnotationLink): AnnotationPreviewInfo {
	const zotero = (globalThis as any).Zotero;
	const fallback: AnnotationPreviewInfo = {
		found: false,
		itemTitle: link.label,
		attachmentFilename: '',
		pageLabel: link.page ? String(link.page) : '',
		color: '#2ea8e5',
		text: '',
		comment: '',
		uri: link.uri,
	};
	if (!zotero?.Items?.getByLibraryAndKey) return fallback;
	const libID = link.libraryScope === 'group' && link.groupID
		? (zotero.Libraries?.getLibraryIDFromGroupID?.(link.groupID) ?? zotero.Libraries?.userLibraryID ?? 1)
		: (zotero.Libraries?.userLibraryID ?? 1);

	const annItem = link.annotationKey
		? zotero.Items.getByLibraryAndKey(libID, link.annotationKey)
		: null;
	const targetItem = zotero.Items.getByLibraryAndKey(libID, link.itemKey);
	const parentID = Number(targetItem?.parentItemID || annItem?.parentItem?.parentItemID || 0);
	const parentItem = parentID > 0 ? zotero.Items.get(parentID) : targetItem;

	if (!annItem && !targetItem) return fallback;
	return {
		found: true,
		itemTitle: String(parentItem?.getField?.('title') || targetItem?.getField?.('title') || link.label),
		attachmentFilename: String(targetItem?.attachmentFilename || ''),
		pageLabel: String(annItem?.annotationPageLabel || link.page || ''),
		color: String(annItem?.annotationColor || '#2ea8e5'),
		text: String(annItem?.annotationText || '').trim(),
		comment: String(annItem?.annotationComment || '').trim(),
		uri: link.uri,
	};
}

export async function navigateToParsedAnnotationLink(
	link: ParsedAnnotationLink,
	currentSurface?: ReaderPdfSurface | null,
): Promise<boolean> {
	const zotero = (globalThis as any).Zotero;
	if (!zotero?.Items?.getByLibraryAndKey) return false;

	const libID = link.libraryScope === 'group' && link.groupID
		? (zotero.Libraries?.getLibraryIDFromGroupID?.(link.groupID) ?? zotero.Libraries?.userLibraryID ?? 1)
		: (zotero.Libraries?.userLibraryID ?? 1);

	const targetItem = zotero.Items.getByLibraryAndKey(libID, link.itemKey);
	if (!targetItem) return false;

	const locArg: Record<string, unknown> = {};
	if (link.page && link.page > 0) locArg.pageIndex = link.page - 1;
	if (link.annotationKey) locArg.annotationID = link.annotationKey;

	// 1. Same open PDF attachment
	if (currentSurface && Number(targetItem.id) === currentSurface.attachmentID) {
		try {
			await currentSurface.reader.navigate?.(locArg);
			return true;
		} catch { /* fall through */ }
	}

	// 2. Sibling attachment (e.g. Main Paper <-> SI or *.margin.pdf): swap in-place via Warm Reader Deck
	if (
		currentSurface
		&& currentSurface.tabID
		&& currentSurface.parentItemID > 0
		&& Number(targetItem.parentItemID || 0) === currentSurface.parentItemID
	) {
		const ownerWin = resolveReaderOwnerWindow(currentSurface.reader);
		if (ownerWin) {
			const pageLoc = link.page && link.page > 0 ? { pageIndex: link.page - 1 } : undefined;
			const swapped = await showAttachmentInReaderTab(
				ownerWin,
				Number(targetItem.id),
				currentSurface.tabID,
				pageLoc,
				undefined,
				{ keepWarm: true },
			);
			if (swapped) {
				const refreshed = (zotero.Reader?.getByTabID?.(currentSurface.tabID)) || currentSurface.reader;
				try { await refreshed?.navigate?.(locArg); } catch { /* ignore */ }
				return true;
			}
		}
	}

	// 3. Already open in another reader tab
	const existing = getHostReaders().find((r) => Number(r?.itemID) === Number(targetItem.id) && !r._isTabClosed);
	if (existing?.tabID) {
		const win = resolveReaderOwnerWindow(existing);
		(win as any)?.Zotero_Tabs?.select?.(existing.tabID, true);
		try { await existing.navigate?.(locArg); } catch { /* ignore */ }
		return true;
	}

	// 4. Open attachment or select library item
	if (link.kind === 'open-pdf' || targetItem.isAttachment?.()) {
		return openAttachmentReaderTab(Number(targetItem.id), Object.keys(locArg).length ? locArg : undefined);
	}
	try {
		const pane = zotero.getActiveZoteroPane?.();
		await pane?.selectItem?.(Number(targetItem.id));
		return true;
	} catch {
		return false;
	}
}

export async function updateNativeAnnotation(
	annotationID: number,
	patch: { readonly comment?: string; readonly color?: string; readonly addTag?: string; readonly removeTag?: string },
): Promise<boolean> {
	const zotero = (globalThis as any).Zotero;
	const item = zotero?.Items?.get?.(annotationID);
	if (!item || item.deleted || !item.isAnnotation?.()) return false;
	let changed = false;
	if (typeof patch.comment === 'string' && item.annotationComment !== patch.comment) {
		item.annotationComment = patch.comment;
		changed = true;
	}
	if (typeof patch.color === 'string' && patch.color && item.annotationColor !== patch.color) {
		item.annotationColor = patch.color;
		changed = true;
	}
	if (patch.addTag) {
		const clean = patch.addTag.trim();
		if (clean && !item.hasTag?.(clean)) {
			item.addTag?.(clean, 0);
			changed = true;
		}
	}
	if (patch.removeTag) {
		const clean = patch.removeTag.trim();
		if (clean && item.hasTag?.(clean)) {
			item.removeTag?.(clean);
			changed = true;
		}
	}
	if (!changed) return true;
	await item.saveTx?.();
	return true;
}

export function selectAnnotationInReader(reader: any, annotationKey: string): void {
	if (!reader || !annotationKey) return;
	try {
		reader.navigate?.({ annotationID: annotationKey });
	} catch { /* ignore */ }
}

export function syncMarginToolbarButton(reader: any, enabled: boolean, visible: boolean): void {
	try {
		const btn = getReaderDocument(reader)?.getElementById?.('zbf-margin-comments-toggle') as HTMLElement | null;
		if (!btn) return;
		btn.hidden = !enabled;
		btn.className = enabled && visible ? 'toolbar-button active' : 'toolbar-button';
	} catch { /* ignore */ }
}

/**
 * Resolves Zotero Reader `createAnnotationContextMenu` `params.ids` entries,
 * which are annotation item keys (e.g. "ABCD1234") in Zotero 10 or numeric itemIDs.
 */
export function resolveContextMenuAnnotationItem(rawId: unknown, reader?: any): any | null {
	const zotero = (globalThis as any).Zotero;
	if (!zotero?.Items) return null;
	const rawStr = String(rawId ?? '').trim();
	if (!rawStr) return null;
	if (/^\d+$/.test(rawStr)) {
		const byNum = zotero.Items.get?.(Number(rawStr));
		if (byNum && !byNum.deleted) return byNum;
	}
	const parentAtt = Number(reader?.itemID) > 0 ? zotero.Items.get?.(Number(reader.itemID)) : null;
	const libID = Number(parentAtt?.libraryID || zotero.Libraries?.userLibraryID || 1);
	const byKey = zotero.Items.getByLibraryAndKey?.(libID, rawStr.toUpperCase());
	if (byKey && !byKey.deleted) return byKey;
	return null;
}

export function showHostToast(headline: string, message: string): void {
	try {
		const Zotero = (globalThis as any).Zotero;
		if (typeof Zotero?.ProgressWindow === 'function') {
			const pw = new Zotero.ProgressWindow({ closeOnClick: true });
			pw.changeHeadline(headline);
			pw.addDescription(message);
			pw.show();
			pw.startCloseTimer(4200);
		}
	} catch { /* ignore */ }
}

export { getLiveReaderAnnotationKeys, hasReaderPdfEventBus, installLastOpenedPdfHook, subscribeReaderPdfLifecycle } from './reader-margin-lifecycle.ts';
