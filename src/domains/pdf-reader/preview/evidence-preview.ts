import type { FigureBookmarkAnchor } from '../../../kernel/domain-ports.ts';
import { getHostReaders, isReaderClosedOrUninitialized, openAttachmentReaderTab } from '../../../services/host/host-queries.ts';
import { createFigureNavigation } from '../../../services/host/reader-figure-navigation.ts';
import {
	createReaderFigureThumbnailRenderer,
	type FigureThumbnailRendererOptions,
} from '../../../services/host/reader-figure-thumbnail.ts';
import { backgroundPool } from '../../../services/task-pool.ts';
import { openPdfDocumentFromFile, renderPageToCanvas, resolveAttachmentPath } from './pdf-renderer.ts';

interface HostItemsGlobal {
	Zotero?: {
		Items?: { get?(id: number): unknown };
		getMainWindow?(): Window | null;
	};
}

export async function renderEvidencePage(id: number, page: number, canvas: HTMLCanvasElement, signal: AbortSignal) {
	const host = globalThis as unknown as HostItemsGlobal;
	await backgroundPool.submit(async () => {
		const path = await resolveAttachmentPath(host.Zotero?.Items?.get?.(id));
		if (!path || signal.aborted) throw new Error('PDF unavailable');
		const pdf = await openPdfDocumentFromFile(path, canvas.ownerDocument);
		try {
			if (!Number.isInteger(page) || page < 1 || page > pdf.numPages) throw new Error('Invalid PDF page');
			await renderPageToCanvas(pdf, page, canvas, 680, 1, 1, () => signal.aborted,
				(cancel) => signal.addEventListener('abort', cancel, { once: true }));
		} finally { await pdf.destroy?.(); }
	}, 2, signal);
}

export async function renderFigureSnapshot(
	attachmentID: number,
	target: FigureBookmarkAnchor,
	signal: AbortSignal,
	options?: FigureThumbnailRendererOptions,
): Promise<{ readonly url: string; readonly cropped: boolean; readonly width?: number; readonly height?: number } | null> {
	const host = globalThis as unknown as HostItemsGlobal;
	const win = host.Zotero?.getMainWindow?.();
	if (!win || !attachmentID || !Number.isInteger(target.pageNumber) || target.pageNumber < 1 || signal.aborted) return null;
	return backgroundPool.submit(async () => {
		const path = await resolveAttachmentPath(host.Zotero?.Items?.get?.(attachmentID));
		if (!path || signal.aborted) return null;
		const pdf = await openPdfDocumentFromFile(path, win.document);
		try {
			if (signal.aborted || target.pageNumber > pdf.numPages) return null;
			const renderer = createReaderFigureThumbnailRenderer(win, pdf, {
				maxSide: 880,
				...options,
			});
			const snap = await renderer({
				kind: target.kind === 'table' ? 'table' : 'figure',
				pageNumber: target.pageNumber,
				rect: target.rect ? [target.rect[0], target.rect[1], target.rect[2], target.rect[3]] : undefined,
				x: target.x,
				endX: target.endX,
				y: target.y,
				bottomY: target.bottomY,
			}, signal);
			if (!snap || signal.aborted) return null;
			return { url: snap.url, cropped: snap.cropped, width: snap.width, height: snap.height };
		} finally {
			await pdf.destroy?.();
		}
	}, 2, signal);
}

export async function navigateReaderToFigure(
	attachmentID: number,
	target: FigureBookmarkAnchor,
): Promise<boolean> {
	if (!attachmentID || !Number.isInteger(target.pageNumber) || target.pageNumber < 1) return false;
	const opened = await openAttachmentReaderTab(attachmentID, { pageIndex: target.pageNumber - 1 });
	if (!opened) return false;
	if (!target.rect && target.y === undefined) return true;
	const reader = getHostReaders().find((r) => Number(r?.itemID) === Number(attachmentID) && !isReaderClosedOrUninitialized(r));
	if (!reader) return true;
	try {
		createFigureNavigation(reader).jump({
			kind: target.kind === 'table' ? 'table' : 'figure',
			pageNumber: target.pageNumber,
			rect: target.rect ? [target.rect[0], target.rect[1], target.rect[2], target.rect[3]] : undefined,
			x: target.x,
			endX: target.endX,
			y: target.y,
			bottomY: target.bottomY,
		});
	} catch { /* Page-level jump already succeeded. */ }
	return true;
}
