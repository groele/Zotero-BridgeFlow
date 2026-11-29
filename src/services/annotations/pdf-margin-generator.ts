import { DurableCacheFile } from '../durable-cache-file.ts';

export interface PdfMarginRatios {
	/** Extra right margin as percentage of original page width (0-120), default 38 */
	readonly rightPercent: number;
	/** Extra left margin as percentage of original page width (0-120), default 0 */
	readonly leftPercent?: number;
	/** Extra top margin as percentage of original page height (0-60), default 0 */
	readonly topPercent?: number;
	/** Extra bottom margin as percentage of original page height (0-60), default 0 */
	readonly bottomPercent?: number;
}

export interface WidenPdfResult {
	readonly ok: boolean;
	readonly bytes?: Uint8Array;
	readonly pagesModified: number;
	readonly reason?: string;
}

export function isWidenedMarginFilename(filename: string | null | undefined): boolean {
	return /\.margin\.pdf$/i.test(String(filename || '').trim());
}

export function buildMarginPdfFilename(originalName: string): string {
	const clean = String(originalName || 'document.pdf').trim();
	if (isWidenedMarginFilename(clean)) return clean;
	return clean.replace(/\.pdf$/i, '') + '.margin.pdf';
}

function encodeLatin1(str: string): Uint8Array {
	const out = new Uint8Array(str.length);
	for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
	return out;
}

function decodeLatin1(bytes: Uint8Array): string {
	const chunks: string[] = [];
	const step = 32768;
	for (let i = 0; i < bytes.length; i += step) {
		const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
		chunks.push(String.fromCharCode(...slice));
	}
	return chunks.join('');
}

function expandBoxValues(
	box: readonly [number, number, number, number],
	ratios: PdfMarginRatios,
): [number, number, number, number] {
	const [x1, y1, x2, y2] = box;
	const w = Math.max(1, x2 - x1);
	const h = Math.max(1, y2 - y1);
	const rightAdd = w * (Math.max(0, Math.min(120, ratios.rightPercent)) / 100);
	const leftAdd = w * (Math.max(0, Math.min(120, ratios.leftPercent ?? 0)) / 100);
	const topAdd = h * (Math.max(0, Math.min(60, ratios.topPercent ?? 0)) / 100);
	const bottomAdd = h * (Math.max(0, Math.min(60, ratios.bottomPercent ?? 0)) / 100);
	return [
		Number((x1 - leftAdd).toFixed(2)),
		Number((y1 - bottomAdd).toFixed(2)),
		Number((x2 + rightAdd).toFixed(2)),
		Number((y2 + topAdd).toFixed(2)),
	];
}

/**
 * Lossless PDF margin widening via standard PDF incremental update:
 * appends updated page/pages dictionaries expanding MediaBox/CropBox without altering content streams.
 */
export function widenPdfBytes(pdfBytes: Uint8Array, ratios: PdfMarginRatios): WidenPdfResult {
	if (!pdfBytes || pdfBytes.length < 32) {
		return { ok: false, pagesModified: 0, reason: 'Empty or invalid PDF buffer' };
	}
	const text = decodeLatin1(pdfBytes);
	if (!text.startsWith('%PDF-')) {
		return { ok: false, pagesModified: 0, reason: 'Missing %PDF- header' };
	}

	const startXrefMatch = text.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
	const prevXref = startXrefMatch ? Number(startXrefMatch[1]) : -1;
	const rootMatches = [...text.matchAll(/\/Root\s+(\d+\s+\d+\s+R)/g)];
	const rootMatch = rootMatches.length ? rootMatches[rootMatches.length - 1] : null;
	let maxObjNum = 0;
	for (const sm of text.matchAll(/\/Size\s+(\d+)/g)) {
		const candidate = Number(sm[1]) - 1;
		if (candidate > maxObjNum) maxObjNum = candidate;
	}

	// Locate objects containing /MediaBox or /CropBox [x1 y1 x2 y2]
	const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)endobj/g;
	const boxRe = /\/(MediaBox|CropBox)\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/g;
	const updatedObjects: Array<{ objNum: number; genNum: number; body: string }> = [];

	const pageLike: Array<{ objNum: number; genNum: number; body: string }> = [];
	const boxOnly: Array<{ objNum: number; genNum: number; body: string }> = [];
	for (const m of text.matchAll(objRe)) {
		const objNum = Number(m[1]);
		const genNum = Number(m[2]);
		if (objNum > maxObjNum) maxObjNum = objNum;
		const body = m[3];
		if ((!body.includes('/MediaBox') && !body.includes('/CropBox')) || /stream[\r\n]/.test(body)) continue;
		const entry = { objNum, genNum, body };
		if (/\/Type\s*\/Page\b|\/Type\s*\/Pages\b|\/Contents\b|\/Parent\b/.test(body)) pageLike.push(entry);
		else boxOnly.push(entry);
	}
	for (const entry of (pageLike.length ? pageLike : boxOnly)) {
		let touched = false;
		const nextBody = entry.body.replace(boxRe, (_all, boxName, sx1, sy1, sx2, sy2) => {
			touched = true;
			const expanded = expandBoxValues([Number(sx1), Number(sy1), Number(sx2), Number(sy2)], ratios);
			return `/${boxName} [${expanded.join(' ')}]`;
		});
		if (touched) updatedObjects.push({ objNum: entry.objNum, genNum: entry.genNum, body: nextBody });
	}

	if (!updatedObjects.length) {
		const hasObjStm = /\/ObjStm\b|\/Type\s*\/XRef\b/.test(text);
		return {
			ok: false,
			pagesModified: 0,
			reason: hasObjStm
				? 'This PDF uses compressed object streams (/ObjStm); please re-save or linearize without object streams before widening margins.'
				: 'No uncompressed /MediaBox or /CropBox page dictionary found.',
		};
	}

	let appendStr = '\n';
	const offsets: Array<{ objNum: number; genNum: number; offset: number }> = [];
	const baseLen = pdfBytes.length;

	for (const u of updatedObjects) {
		offsets.push({ objNum: u.objNum, genNum: u.genNum, offset: baseLen + appendStr.length });
		appendStr += `${u.objNum} ${u.genNum} obj${u.body}endobj\n`;
	}

	const xrefOffset = baseLen + appendStr.length;
	appendStr += 'xref\n';
	for (const o of offsets) {
		const offPad = String(o.offset).padStart(10, '0');
		const genPad = String(o.genNum).padStart(5, '0');
		appendStr += `${o.objNum} 1\n${offPad} ${genPad} n \n`;
	}

	const trailerParts = [`/Size ${maxObjNum + 1}`];
	if (rootMatch) trailerParts.push(`/Root ${rootMatch[1]}`);
	if (prevXref >= 0) trailerParts.push(`/Prev ${prevXref}`);
	appendStr += `trailer\n<< ${trailerParts.join(' ')} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

	const tailBytes = encodeLatin1(appendStr);
	const merged = new Uint8Array(pdfBytes.length + tailBytes.length);
	merged.set(pdfBytes, 0);
	merged.set(tailBytes, pdfBytes.length);
	return { ok: true, bytes: merged, pagesModified: updatedObjects.length };
}

export async function createWidenedMarginAttachment(
	attachmentItem: any,
	ratios: PdfMarginRatios,
	copyAnnotations = true,
): Promise<{ ok: boolean; newAttachmentID?: number; filename?: string; reason?: string }> {
	const zotero = (globalThis as any).Zotero;
	const io = (globalThis as any).IOUtils;
	const pathUtils = (globalThis as any).PathUtils;
	if (!attachmentItem || !io?.read || !io?.write || !zotero?.Attachments?.importFromFile) {
		return { ok: false, reason: 'Zotero file I/O APIs unavailable' };
	}

	const srcPath = await attachmentItem.getFilePathAsync?.();
	if (!srcPath) return { ok: false, reason: 'Attachment file path not found' };

	const srcBytes: Uint8Array = await io.read(srcPath);
	const widened = widenPdfBytes(srcBytes, ratios);
	if (!widened.ok || !widened.bytes) {
		return { ok: false, reason: widened.reason || 'Failed to widen PDF margins' };
	}

	const origName = String(pathUtils?.filename?.(srcPath) || attachmentItem.attachmentFilename || 'paper.pdf');
	const outName = buildMarginPdfFilename(origName);
	const tmpDir = zotero.getTempDirectory?.()?.path || pathUtils?.parent?.(srcPath);
	const outPath = pathUtils?.join ? pathUtils.join(tmpDir, outName) : `${tmpDir}/${outName}`;
	await io.write(outPath, widened.bytes);

	const parentItemID = Number(attachmentItem.parentItemID || 0) || undefined;
	const imported = await zotero.Attachments.importFromFile({
		file: outPath,
		parentItemID,
		libraryID: attachmentItem.libraryID,
	});
	try { await io.remove?.(outPath, { ignoreAbsent: true }); } catch { /* ignore */ }

	if (!imported?.id) return { ok: false, reason: 'Failed to import widened margin PDF' };

	if (copyAnnotations && typeof attachmentItem.getAnnotations === 'function') {
		try {
			const anns = attachmentItem.getAnnotations() || [];
			for (const ann of anns) {
				if (!ann || ann.deleted) continue;
				const clone = new zotero.Item('annotation');
				clone.libraryID = imported.libraryID;
				clone.parentID = imported.id;
				clone.annotationType = ann.annotationType;
				clone.annotationColor = ann.annotationColor;
				clone.annotationText = ann.annotationText || '';
				clone.annotationComment = ann.annotationComment || '';
				clone.annotationPageLabel = ann.annotationPageLabel || '';
				clone.annotationSortIndex = ann.annotationSortIndex || '';
				clone.annotationPosition = ann.annotationPosition || '';
				if (typeof ann.getTags === 'function') {
					for (const t of ann.getTags() || []) {
						if (t?.tag) clone.addTag(t.tag, t.type ?? 0);
					}
				}
				await clone.saveTx?.();
			}
		} catch { /* keep widened PDF even if annotation cloning partially fails */ }
	}

	return { ok: true, newAttachmentID: Number(imported.id), filename: outName };
}

/**
 * Remembers the last opened PDF attachment per parent item (inspired by Zotero-margin-notes)
 * in BridgeFlow's isolated cache so multi-PDF items reopen the preferred version (e.g. *.margin.pdf).
 */
export class LastOpenedAttachmentStore {
	private readonly file: DurableCacheFile;
	private readonly map = new Map<string, number>();
	private loaded = false;

	constructor(cacheRoot?: string) {
		this.file = new DurableCacheFile('reading', 'last-opened-pdfs', cacheRoot);
	}

	async load(): Promise<void> {
		if (this.loaded) return;
		this.loaded = true;
		const parsed = await this.file.load<Record<string, number>>((text) => JSON.parse(text));
		if (parsed && typeof parsed === 'object') {
			for (const [k, v] of Object.entries(parsed)) {
				if (Number.isInteger(v) && v > 0) this.map.set(k, v);
			}
		}
	}

	record(parentItemID: number, attachmentID: number): void {
		if (!(parentItemID > 0) || !(attachmentID > 0)) return;
		const key = String(parentItemID);
		if (this.map.get(key) === attachmentID) return;
		this.map.set(key, attachmentID);
		void this.file.write(() => JSON.stringify(Object.fromEntries(this.map), null, 2), 60_000, false);
	}

	getPreferredAttachmentID(parentItemID: number): number | null {
		const id = this.map.get(String(parentItemID));
		return typeof id === 'number' && id > 0 ? id : null;
	}
}

let sharedLastOpened: LastOpenedAttachmentStore | null = null;
export function getLastOpenedAttachmentStore(): LastOpenedAttachmentStore {
	if (!sharedLastOpened) sharedLastOpened = new LastOpenedAttachmentStore();
	return sharedLastOpened;
}
