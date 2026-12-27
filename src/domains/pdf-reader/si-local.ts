import { locateAttachmentPdf } from '../../services/pdf-cover-service.ts';
import { getSharedPdfJsSync, PDFJS_CMAP_URL, PDFJS_FONT_URL } from '../../services/pdfjs-loader.ts';
import { extractPdfFiguresIndex, type PdfIndexDocLike } from '../../services/pdf-figures/figure-index-extract.ts';
import { classifyAttachmentRole, type IndexedAttachmentFigures } from '../../services/pdf-figures/figure-si-parser.ts';
import { resolveAllPdfAttachments } from './preview/pdf-renderer.ts';

export interface Paper {
	parentItemID: number;
	libraryID: number;
}

export interface SiAttachment extends Paper {
	id: number;
	deleted?: boolean;
	isTrashed?(): boolean;
	isPDFAttachment?(): boolean;
	attachmentFilename?: string;
	getField(key: string): string;
}

export type LocalFile = NonNullable<Awaited<ReturnType<typeof locateAttachmentPdf>>>;
interface FileReaderHost {
	IOUtils?: { read(path: string, options: { maxBytes: number }): Promise<Uint8Array> };
}

export const LOCAL_FILE_LIMIT = 8;
const MAX_PDF_BYTES = 80 * 1024 * 1024;

export function samePaper(a: SiAttachment | null | undefined, paper: Paper): a is SiAttachment {
	return Boolean(a && !a.deleted && !a.isTrashed?.() && a.isPDFAttachment?.() !== false &&
		a.parentItemID === paper.parentItemID && a.libraryID === paper.libraryID);
}

export async function unopenedSiblings(owner: object, paper: Paper, known: ReadonlySet<number>): Promise<SiAttachment[]> {
	const siblings = await resolveAllPdfAttachments(owner);
	return siblings.map(entry => entry.attachment as SiAttachment)
		.filter(a => samePaper(a, paper) && !known.has(a.id));
}

export async function scanFigures(
	attachment: SiAttachment, pdf: PdfIndexDocLike, signal: AbortSignal, local = false,
): Promise<IndexedAttachmentFigures> {
	const title = attachment.getField('title') || '';
	const filename = attachment.attachmentFilename || '';
	// A fresh one-shot document must not evict a reader's cached index. Embedded
	// images without numbered captions (including scans) cannot prove a match.
	const all = await extractPdfFiguresIndex(local ? 0 : attachment.id, pdf, signal);
	const entries = all.filter(entry => entry.caption.trim().length > 0);
	return {
		attachmentID: attachment.id, ownerItemID: attachment.parentItemID, libraryID: attachment.libraryID,
		role: classifyAttachmentRole(title, filename), title, filename, entries, indexed: true,
	};
}

export async function stillLocal(id: number, file: LocalFile): Promise<boolean> {
	const current = await locateAttachmentPdf(id, 0);
	return current?.path === file.path && current.stamp === file.stamp && current.key === file.key;
}

export async function scanLocalPdf(
	win: Window, attachment: SiAttachment, signal: AbortSignal, active: () => boolean = () => true,
): Promise<{ file: LocalFile; source: IndexedAttachmentFigures; limited: boolean } | null> {
	const file = await locateAttachmentPdf(attachment.id, 0);
	const io = (globalThis as FileReaderHost).IOUtils || (win as FileReaderHost).IOUtils;
	if (!file || !io?.read || signal.aborted || !active() || file.size <= 0 || file.size > MAX_PDF_BYTES) return null;
	const pdfjs = getSharedPdfJsSync(win);
	if (!pdfjs) return null;
	const data = await io.read(file.path, { maxBytes: file.size + 1 });
	if (signal.aborted || !active() || data.byteLength !== file.size) return null;
	// Supplying bytes only prevents a network fetch or an on-demand Zotero download.
	const task = pdfjs.getDocument({
		data: data instanceof Uint8Array ? data : new Uint8Array(data),
		ownerDocument: win.document, isEvalSupported: false, useWorkerFetch: false,
		cMapUrl: PDFJS_CMAP_URL, cMapPacked: true, standardFontDataUrl: PDFJS_FONT_URL,
	});
	let doc: (PdfIndexDocLike & { destroy?(): Promise<void> | void }) | undefined;
	let teardown: Promise<void> | undefined;
	const release = () => teardown ??= Promise.resolve().then(async () => {
		if (task.destroy) await task.destroy();
		else await doc?.destroy?.();
	}).catch(() => {});
	// A PDF.js loading task may stay pending after destroy() during worker startup.
	let stop: () => void;
	const cancelled = new Promise<null>(resolve => { stop = () => resolve(null); });
	const cancel = () => { stop(); void release(); };
	signal.addEventListener('abort', cancel, { once: true });
	try {
		doc = await Promise.race([task.promise, cancelled]);
		if (!doc || signal.aborted || !active() || !doc.numPages) return null;
		const source = await Promise.race([scanFigures(attachment, doc, signal, true), cancelled]);
		if (!source || signal.aborted || !active() || !await stillLocal(attachment.id, file)) return null;
		return { file, source, limited: doc.numPages > 200 };
	} finally {
		await Promise.race([release(), cancelled]);
		signal.removeEventListener('abort', cancel);
	}
}
