import { openPdfDocumentFromFile, renderPageToCanvas, resolveAttachmentPath } from './pdf-renderer.ts';
import { backgroundPool } from '../../../services/task-pool.ts';

export async function renderEvidencePage(id: number, page: number, canvas: HTMLCanvasElement, signal: AbortSignal) {
	const host = globalThis as unknown as { Zotero: { Items: { get(id: number): unknown } } };
	await backgroundPool.submit(async () => {
		const path = await resolveAttachmentPath(host.Zotero.Items.get(id));
		if (!path || signal.aborted) throw new Error('PDF unavailable');
		const pdf = await openPdfDocumentFromFile(path, canvas.ownerDocument);
		try {
			if (!Number.isInteger(page) || page < 1 || page > pdf.numPages) throw new Error('Invalid PDF page');
			await renderPageToCanvas(pdf,page,canvas,680,1,1,() => signal.aborted,
				cancel => signal.addEventListener('abort', cancel, {once:true}));
		} finally { await pdf.destroy?.(); }
	}, 2, signal);
}
