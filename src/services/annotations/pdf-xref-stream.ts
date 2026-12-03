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

async function inflateFlateBytes(compressed: Uint8Array): Promise<Uint8Array | null> {
	const Ds = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
	if (!Ds) return null;
	try {
		const ds = new Ds('deflate');
		const writer = ds.writable.getWriter();
		const copy = new Uint8Array(compressed.byteLength);
		copy.set(compressed);
		await writer.write(copy);
		await writer.close();
		const buf = await new Response(ds.readable).arrayBuffer();
		return new Uint8Array(buf);
	} catch {
		return null;
	}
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
	const objStmRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)stream(?:\r\n|\r|\n)/g;
	for (const m of text.matchAll(objStmRe)) {
		const stmObjNum = Number(m[1]);
		if (stmObjNum > maxObjNum) maxObjNum = stmObjNum;
		const dict = m[3];
		if (!/\/Type\s*\/ObjStm\b/.test(dict)) continue;

		const firstMatch = dict.match(/\/First\s+(\d+)/);
		const nMatch = dict.match(/\/N\s+(\d+)/);
		const lenMatch = dict.match(/\/Length\s+(\d+)/);
		if (!firstMatch || !nMatch) continue;
		const first = Number(firstMatch[1]);
		const count = Number(nMatch[1]);
		const streamStart = (m.index ?? 0) + m[0].length;
		let streamEnd = lenMatch ? streamStart + Number(lenMatch[1]) : text.indexOf('endstream', streamStart);
		if (streamEnd <= streamStart || streamEnd > pdfBytes.length) {
			streamEnd = text.indexOf('endstream', streamStart);
		}
		if (streamEnd <= streamStart) continue;

		let rawSlice = pdfBytes.subarray(streamStart, streamEnd);
		const hasFilter = /\/Filter\b/.test(dict);
		if (hasFilter) {
			if (!/\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(dict)) continue;
			const inflated = await inflateFlateBytes(rawSlice);
			if (!inflated) continue;
			rawSlice = inflated;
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
 * Builds an ISO 32000-1 compliant incremental update with an uncompressed /Type /XRef stream
 * so PDF 1.5+ files whose previous startxref points to an XRef stream remain valid.
 */
export function buildXrefStreamIncrementalUpdate(
	baseLen: number,
	updatedObjects: readonly PdfObjectEntry[],
	maxObjNum: number,
	rootRef: string,
	prevXref: number,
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

	const dictHead = encodeLatin1(
		`${xrefObjNum} 0 obj << /Type /XRef /Size ${xrefObjNum + 1} /Root ${rootRef} /Prev ${prevXref} /W [1 4 2] /Index [${indexParts.join(' ')}] /Length ${streamBytes.length} >>\nstream\n`,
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
