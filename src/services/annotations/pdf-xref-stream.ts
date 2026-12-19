export interface PdfObjectEntry {
	readonly objNum: number;
	readonly genNum: number;
	readonly body: string;
}

export interface PdfOffsetEntry {
	readonly objNum: number;
	readonly genNum: number;
	readonly offset: number;
}

export function encodeLatin1(str: string): Uint8Array {
	const out = new Uint8Array(str.length);
	for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
	return out;
}

export function decodeLatin1(bytes: Uint8Array): string {
	const chunks: string[] = [];
	const step = 32768;
	for (let i = 0; i < bytes.length; i += step) {
		const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
		chunks.push(String.fromCharCode(...slice));
	}
	return chunks.join('');
}

const MAX_FLATEDECODE_BYTES = 16 * 1024 * 1024;
const MAX_CUMULATIVE_OBJSTM_BYTES = 64 * 1024 * 1024;
const MAX_OBJSTM_COUNT = 500;

function isPdfDigit(code: number): boolean {
	return code >= 48 && code <= 57;
}

function isPdfWhitespace(code: number): boolean {
	return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 0;
}

function isPdfWordChar(code: number): boolean {
	return isPdfDigit(code) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

/**
 * Single-pass O(N) indexOf-based scanner for PDF indirect object headers (`N G obj`).
 * Replaces cross-file lazy regexes to eliminate quadratic backtracking DoS.
 */
export function scanPdfObjectHeader(text: string, from: number): {
	readonly objNum: number;
	readonly genNum: number;
	readonly bodyStart: number;
} | null {
	let cursor = from;
	const len = text.length;
	while (cursor < len) {
		const objIdx = text.indexOf('obj', cursor);
		if (objIdx === -1) return null;
		const afterObj = objIdx + 3;
		cursor = afterObj;
		if (afterObj < len && isPdfWordChar(text.charCodeAt(afterObj))) continue;
		if (objIdx === 0 || !isPdfWhitespace(text.charCodeAt(objIdx - 1))) continue;

		let p = objIdx - 1;
		while (p >= 0 && isPdfWhitespace(text.charCodeAt(p))) p--;
		const genEnd = p + 1;
		while (p >= 0 && isPdfDigit(text.charCodeAt(p))) p--;
		const genStart = p + 1;
		if (genStart === genEnd || p < 0 || !isPdfWhitespace(text.charCodeAt(p))) continue;

		while (p >= 0 && isPdfWhitespace(text.charCodeAt(p))) p--;
		const numEnd = p + 1;
		while (p >= 0 && isPdfDigit(text.charCodeAt(p))) p--;
		const numStart = p + 1;
		if (numStart === numEnd) continue;
		if (p >= 0 && isPdfWordChar(text.charCodeAt(p))) continue;

		return {
			objNum: Number(text.slice(numStart, numEnd)),
			genNum: Number(text.slice(genStart, genEnd)),
			bodyStart: afterObj,
		};
	}
	return null;
}

async function inflateFlateBytes(
	compressed: Uint8Array,
	maxBytes = MAX_FLATEDECODE_BYTES,
): Promise<Uint8Array | null> {
	const Ds = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
	if (!Ds) return null;
	const ds = new Ds('deflate');
	const writer = ds.writable.getWriter();
	const reader = ds.readable.getReader();
	const copy = new Uint8Array(compressed.byteLength);
	copy.set(compressed);
	const writePromise = writer.write(copy).then(() => writer.close()).catch(() => {});

	const chunks: Uint8Array[] = [];
	let total = 0;
	let exceeded = false;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || !value.byteLength) continue;
			total += value.byteLength;
			if (total > maxBytes) {
				exceeded = true;
				await reader.cancel('Decompressed stream exceeded limit').catch(() => {});
				await writePromise;
				throw new Error(`FlateDecode stream exceeded ${maxBytes} byte limit`);
			}
			chunks.push(value);
		}
		await writePromise;
	} catch (error) {
		if (exceeded) throw error;
		await reader.cancel().catch(() => {});
		await writePromise;
		return null;
	}

	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return out;
}

function findStreamDataStart(text: string, from: number, limit: number): number {
	const streamIdx = text.indexOf('stream', from);
	if (streamIdx === -1 || (limit !== -1 && streamIdx >= limit)) return -1;
	const after = streamIdx + 6;
	if (text.charCodeAt(after) === 13 && text.charCodeAt(after + 1) === 10) return after + 2;
	if (text.charCodeAt(after) === 13 || text.charCodeAt(after) === 10) return after + 1;
	return -1;
}

/**
 * Extracts decompressed page-like object dictionaries from PDF 1.5+ /ObjStm streams.
 */
export async function extractObjStmPageObjects(pdfBytes: Uint8Array, text: string): Promise<{
	readonly objects: PdfObjectEntry[];
	readonly maxObjNum: number;
}> {
	const objects: PdfObjectEntry[] = [];
	let maxObjNum = 0;
	let cumulativeBytes = 0;
	let objStmCount = 0;
	let cursor = 0;

	while (cursor < text.length) {
		const header = scanPdfObjectHeader(text, cursor);
		if (!header) break;
		if (header.objNum > maxObjNum) maxObjNum = header.objNum;

		const endObjIdx = text.indexOf('endobj', header.bodyStart);
		const streamStart = findStreamDataStart(text, header.bodyStart, endObjIdx);
		if (streamStart === -1) {
			if (endObjIdx === -1) break;
			cursor = endObjIdx + 6;
			continue;
		}
		const dict = text.slice(header.bodyStart, streamStart - 1);
		cursor = endObjIdx === -1 ? streamStart : endObjIdx + 6;
		if (!/\/Type\s*\/ObjStm\b/.test(dict)) continue;

		if (++objStmCount > MAX_OBJSTM_COUNT) break;

		const firstMatch = dict.match(/\/First\s+(\d+)/);
		const nMatch = dict.match(/\/N\s+(\d+)/);
		const lenMatch = dict.match(/\/Length\s+(\d+)/);
		if (!firstMatch || !nMatch) continue;
		const first = Number(firstMatch[1]);
		const count = Number(nMatch[1]);
		let streamEnd = lenMatch ? streamStart + Number(lenMatch[1]) : text.indexOf('endstream', streamStart);
		if (streamEnd <= streamStart || streamEnd > pdfBytes.length) {
			streamEnd = text.indexOf('endstream', streamStart);
		}
		if (streamEnd <= streamStart) continue;
		if (streamEnd > cursor) {
			const nextEndObj = text.indexOf('endobj', streamEnd);
			cursor = nextEndObj === -1 ? streamEnd : nextEndObj + 6;
		}

		let rawSlice = pdfBytes.subarray(streamStart, streamEnd);
		const hasFilter = /\/Filter\b/.test(dict);
		if (hasFilter) {
			if (!/\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict)) continue;
			const inflated = await inflateFlateBytes(rawSlice, MAX_FLATEDECODE_BYTES);
			if (!inflated) continue;
			rawSlice = inflated;
		}
		cumulativeBytes += rawSlice.byteLength;
		if (cumulativeBytes > MAX_CUMULATIVE_OBJSTM_BYTES) {
			throw new Error(`Cumulative /ObjStm decompressed size exceeded ${MAX_CUMULATIVE_OBJSTM_BYTES} byte limit`);
		}
		const decoded = decodeLatin1(rawSlice);
		if (first > decoded.length) continue;

		const headerTokens = decoded.slice(0, first).trim().split(/\s+/).map(Number);
		const pairs: Array<{ objNum: number; relOffset: number }> = [];
		for (let i = 0; i + 1 < headerTokens.length && pairs.length < count; i += 2) {
			const objNum = headerTokens[i];
			const relOffset = headerTokens[i + 1];
			if (Number.isInteger(objNum) && Number.isInteger(relOffset)) {
				pairs.push({ objNum, relOffset });
				if (objNum > maxObjNum) maxObjNum = objNum;
			}
		}
		for (let i = 0; i < pairs.length; i++) {
			const start = first + pairs[i].relOffset;
			const end = i + 1 < pairs.length ? first + pairs[i + 1].relOffset : decoded.length;
			if (start < first || end <= start || end > decoded.length) continue;
			const body = decoded.slice(start, end).trim();
			if ((!body.includes('/MediaBox') && !body.includes('/CropBox')) || /stream[\r\n]/.test(body)) continue;
			if (/\/Type\s*\/Page\b|\/Type\s*\/Pages\b|\/Contents\b|\/Parent\b/.test(body)) {
				objects.push({ objNum: pairs[i].objNum, genNum: 0, body: ` ${body} ` });
			}
		}
	}
	return { objects, maxObjNum };
}

/**
 * Collects top-level uncompressed page-like object dictionaries using the single-pass scanner.
 */
export function collectTopLevelPageObjects(text: string, initialMaxObjNum: number): {
	readonly candidates: PdfObjectEntry[];
	readonly maxObjNum: number;
} {
	const pageLikeMap = new Map<number, PdfObjectEntry>();
	const boxOnlyMap = new Map<number, PdfObjectEntry>();
	let maxObjNum = initialMaxObjNum;
	let cursor = 0;
	while (cursor < text.length) {
		const header = scanPdfObjectHeader(text, cursor);
		if (!header) break;
		if (header.objNum > maxObjNum) maxObjNum = header.objNum;
		const endObjIdx = text.indexOf('endobj', header.bodyStart);
		if (endObjIdx === -1) break;
		cursor = endObjIdx + 6;
		const body = text.slice(header.bodyStart, endObjIdx);
		if ((!body.includes('/MediaBox') && !body.includes('/CropBox')) || /stream[\r\n]/.test(body)) continue;
		const entry = { objNum: header.objNum, genNum: header.genNum, body };
		if (/\/Type\s*\/Page\b|\/Type\s*\/Pages\b|\/Contents\b|\/Parent\b/.test(body)) pageLikeMap.set(header.objNum, entry);
		else boxOnlyMap.set(header.objNum, entry);
	}
	return { candidates: pageLikeMap.size ? [...pageLikeMap.values()] : [...boxOnlyMap.values()], maxObjNum };
}

/**
 * Builds an incremental update with a classic xref table and trailer.
 */
export function buildClassicXrefIncrementalUpdate(
	baseLen: number,
	updatedObjects: readonly PdfObjectEntry[],
	maxObjNum: number,
	rootRef: string,
	prevXref: number,
	extraTrailer?: { readonly infoRef?: string; readonly idEntry?: string },
): Uint8Array {
	let appendStr = '\n';
	const offsets: PdfOffsetEntry[] = [];
	for (const u of updatedObjects) {
		offsets.push({ objNum: u.objNum, genNum: u.genNum, offset: baseLen + appendStr.length });
		appendStr += `${u.objNum} ${u.genNum} obj${u.body}endobj\n`;
	}
	const xrefOffset = baseLen + appendStr.length;
	appendStr += 'xref\n';
	for (const o of offsets) {
		appendStr += `${o.objNum} 1\n${String(o.offset).padStart(10, '0')} ${String(o.genNum).padStart(5, '0')} n \n`;
	}
	const trailerParts = [`/Size ${maxObjNum + 1}`, `/Root ${rootRef}`, `/Prev ${prevXref}`];
	if (extraTrailer?.infoRef) trailerParts.push(`/Info ${extraTrailer.infoRef}`);
	if (extraTrailer?.idEntry) trailerParts.push(`/ID ${extraTrailer.idEntry}`);
	appendStr += `trailer\n<< ${trailerParts.join(' ')} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
	return encodeLatin1(appendStr);
}

/**
 * Builds an ISO 32000-1 compliant incremental update with an uncompressed /Type /XRef stream
 * so PDF 1.5+ files whose previous startxref points to an XRef stream remain valid.
 */
export function buildXrefStreamIncrementalUpdate(
	baseLen: number,
	updatedObjects: readonly PdfObjectEntry[],
	maxObjNum: number,
	rootRef: string,
	prevXref: number,
	extraTrailer?: { readonly infoRef?: string; readonly idEntry?: string },
): Uint8Array {
	const chunks: Uint8Array[] = [encodeLatin1('\n')];
	let cursor = baseLen + 1;
	const offsets: PdfOffsetEntry[] = [];

	for (const u of updatedObjects) {
		const chunk = encodeLatin1(`${u.objNum} ${u.genNum} obj${u.body}endobj\n`);
		offsets.push({ objNum: u.objNum, genNum: u.genNum, offset: cursor });
		chunks.push(chunk);
		cursor += chunk.length;
	}

	const xrefObjNum = maxObjNum + 1;
	const xrefOffset = cursor;
	offsets.push({ objNum: xrefObjNum, genNum: 0, offset: xrefOffset });
	offsets.sort((a, b) => a.objNum - b.objNum);

	const indexParts: number[] = [];
	for (const o of offsets) indexParts.push(o.objNum, 1);

	const streamBytes = new Uint8Array(offsets.length * 7);
	const view = new DataView(streamBytes.buffer);
	for (let i = 0; i < offsets.length; i++) {
		const pos = i * 7;
		streamBytes[pos] = 1;
		view.setUint32(pos + 1, offsets[i].offset, false);
		view.setUint16(pos + 5, offsets[i].genNum & 0xffff, false);
	}

	const extraParts: string[] = [];
	if (extraTrailer?.infoRef) extraParts.push(`/Info ${extraTrailer.infoRef}`);
	if (extraTrailer?.idEntry) extraParts.push(`/ID ${extraTrailer.idEntry}`);
	const extraStr = extraParts.length ? ` ${extraParts.join(' ')}` : '';
	const dictHead = encodeLatin1(
		`${xrefObjNum} 0 obj << /Type /XRef /Size ${xrefObjNum + 1} /Root ${rootRef} /Prev ${prevXref}${extraStr} /W [1 4 2] /Index [${indexParts.join(' ')}] /Length ${streamBytes.length} >>\nstream\n`,
	);
	const dictTail = encodeLatin1(`\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF\n`);
	chunks.push(dictHead, streamBytes, dictTail);

	const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
	const out = new Uint8Array(totalLen);
	let pos = 0;
	for (const c of chunks) {
		out.set(c, pos);
		pos += c.length;
	}
	return out;
}
