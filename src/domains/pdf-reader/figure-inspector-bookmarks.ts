import type { FigureBookmarkToggleResult } from '../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { unwrapXray } from '../../services/host/host-queries.ts';
import { getReaderPdfSurface } from '../../services/host/reader-margin-adapter.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';
import { createReaderFigureThumbnailRenderer, type FigureThumbnail } from '../../services/host/reader-figure-thumbnail.ts';
import { buildThumbnailRendererOptions, readFigureExtractConfig } from '../../services/pdf-figures/figure-extract-config.ts';
import { extractPdfFiguresIndex, type PdfFigureEntry, type PdfIndexDocLike } from '../../services/pdf-figures/figure-index-extract.ts';

export interface PdfViewerAppWindow extends Window {
	PDFViewerApplication?: { pdfDocument?: PdfIndexDocLike };
}

export interface InspectorPdfContext {
	readonly attachmentID: number;
	readonly viewWin: PdfViewerAppWindow | null;
	readonly pdfDoc: PdfIndexDocLike | null;
}

export function resolveReaderPdfContext(reader: object): InspectorPdfContext {
	const surface = getReaderPdfSurface(reader);
	if (!surface) return { attachmentID: 0, viewWin: null, pdfDoc: null };
	const viewWin = unwrapXray(surface.primaryWin as PdfViewerAppWindow);
	const rawApp = unwrapXray(viewWin?.PDFViewerApplication);
	const pdfDoc = unwrapXray(rawApp?.pdfDocument ?? null);
	return { attachmentID: surface.attachmentID, viewWin, pdfDoc };
}

export async function waitForReaderPdfContext(reader: object, signal: AbortSignal): Promise<InspectorPdfContext> {
	for (let i = 0; i < 40; i++) {
		if (signal.aborted) return { attachmentID: 0, viewWin: null, pdfDoc: null };
		const ctx = resolveReaderPdfContext(reader);
		if (ctx.pdfDoc) return ctx;
		await new Promise<void>((resolve) => setTimeout(resolve, 100));
	}
	return resolveReaderPdfContext(reader);
}

export function canUseFigureLibrary(kernel: PluginKernel): boolean {
	return Boolean(
		kernel.prefs.get('modules.images.enable')
		&& kernel.prefs.get('workspace.research.figures')
		&& kernel.ports?.get?.('images')?.openFigureLibrary,
	);
}

export function createInspectorPreviewRenderer(
	kernel: PluginKernel,
	viewWin: Window | null,
	pdfDoc: PdfIndexDocLike | null,
) {
	if (!viewWin || !pdfDoc) return undefined;
	const cfg = readFigureExtractConfig(kernel.prefs);
	return createReaderFigureThumbnailRenderer(viewWin, pdfDoc, buildThumbnailRendererOptions(cfg, 'thumbnail'));
}

export function extractInspectorFigures(
	kernel: PluginKernel,
	attachmentID: number,
	pdfDoc: PdfIndexDocLike | null,
	signal: AbortSignal,
	onPreview?: (entries: readonly PdfFigureEntry[]) => void,
) {
	const cfg = readFigureExtractConfig(kernel.prefs);
	return extractPdfFiguresIndex(attachmentID, pdfDoc, signal, undefined, onPreview, { scope: cfg.scope });
}

export async function toggleInspectorFigureBookmark(
	kernel: PluginKernel,
	entry: PdfFigureEntry,
	ctx: {
		readonly attachmentID: number;
		readonly viewWin: Window | null;
		readonly pdfDoc: PdfIndexDocLike | null;
		readonly cachedThumb?: FigureThumbnail;
		readonly chromeDoc: Document;
	},
): Promise<FigureBookmarkToggleResult> {
	const port = kernel.ports?.get?.('images');
	if (!port?.toggleFigureBookmark || !canUseFigureLibrary(kernel) || !ctx.attachmentID) {
		return { ok: false, saved: false, error: 'Figure library unavailable' };
	}
	const already = Boolean(port.isFigureBookmarked?.({
		attachmentID: ctx.attachmentID,
		page: entry.pageNumber,
		figure: entry.label,
	}));
	let snap = ctx.cachedThumb;
	if (!already && ctx.viewWin && ctx.pdfDoc) {
		try {
			const cfg = readFigureExtractConfig(kernel.prefs);
			const hiRes = createReaderFigureThumbnailRenderer(
				ctx.viewWin,
				ctx.pdfDoc,
				buildThumbnailRendererOptions(cfg, 'snapshot'),
			);
			const rendered = await hiRes(entry, makeAbortController(ctx.chromeDoc.defaultView).signal);
			if (rendered?.url) snap = rendered;
			else if (cfg.autoCrop && !cfg.fallbackFullPage) snap = undefined;
		} catch { /* Fall back to cached thumbnail if high-res render fails. */ }
	}
	return port.toggleFigureBookmark({
		attachmentID: ctx.attachmentID,
		page: entry.pageNumber,
		pageLabel: entry.pageLabel,
		figure: entry.label,
		kind: entry.kind,
		caption: entry.caption,
		thumbnailDataUrl: snap?.url,
		width: snap?.width,
		height: snap?.height,
		anchor: {
			kind: entry.kind,
			pageNumber: entry.pageNumber,
			pageLabel: entry.pageLabel,
			rect: entry.rect,
			x: entry.x,
			endX: entry.endX,
			y: entry.y,
			bottomY: entry.bottomY,
		},
	});
}
