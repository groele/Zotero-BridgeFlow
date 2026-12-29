import { markedGraphic, normalizeTocDoi, pmcGraphic, pmcMatch, publisherPage, type TocPaper, type TocResult } from './toc-sources.ts';
import { runFlowNetwork } from './flowNetwork.ts';

type WindowHost = Window & typeof globalThis;
interface Item {
	libraryID: number;
	key: string;
	deleted?: boolean;
	getField?(field: string): unknown;
	getAttachments?(): number[];
	attachmentContentType?: string;
	getFilePathAsync?(): Promise<string | false>;
}
type LocalHost = {
	Zotero?: { Items?: { get(id: number): Item | undefined } };
	IOUtils?: { stat(path: string): Promise<{size:number}>; readUTF8(path: string): Promise<string> };
};
const api = () => globalThis as LocalHost;
const EPMC = 'https://www.ebi.ac.uk/europepmc/webservices/rest/';
const MAX_BYTES = 4 * 1024 * 1024;

export function tocPaper(id: number, snapshots = true): TocPaper | undefined {
	try {
		const item = api().Zotero?.Items?.get(id);
		if (!item?.libraryID || item.deleted || !/^[a-z0-9]+$/i.test(item.key)) return;
		const url = String(item.getField?.('url') || '');
		const doi = normalizeTocDoi(String(item.getField?.('DOI') || '')) || normalizeTocDoi(url);
		const files = snapshots ? (item.getAttachments?.() || []).filter(n => {
			const child = api().Zotero?.Items?.get(n);
			return child && !child.deleted && child.attachmentContentType === 'text/html';
		}) : [];
		if (doi || files.length) return {id, doi, url, key:item.key, libraryID:item.libraryID, snapshots:files};
	} catch { /* Missing or unloaded item. */ }
	return;
}

const pauses = new Map<string, number>();

// A window closing can strand fetch(), stream.read() and even cancel().
// Stop waiting inside the shared network permit, not only at the UI boundary.
export function waitTocOperation<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		const abort = () => reject(Error('Cancelled'));
		if (signal.aborted) { abort(); return; }
		signal.addEventListener('abort', abort, { once: true });
		const cleanup = () => {
			try { signal.removeEventListener('abort', abort); }
			catch { /* The owning window may already be gone. Settle the operation anyway. */ }
		};
		try {
			operation().then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
		} catch (error) { cleanup(); reject(error); }
	});
}

async function download(win: WindowHost, url: string, signal: AbortSignal, limit: number) {
	const origin = new win.URL(url).origin;
	return runFlowNetwork(origin, signal, Date.now() + 15_000, defer => readDownload(win, url, signal, limit, defer));
}
async function readDownload(win: WindowHost, url: string, signal: AbortSignal, limit: number, defer: (status: number, ms: number) => void) {
	const host = new win.URL(url).hostname;
	if (signal.aborted || Date.now() < (pauses.get(host) ?? 0)) throw Error('Paused');
	pauses.delete(host);
	const response = await waitTocOperation(signal, () => win.fetch(url, {
		method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
		cache: 'no-store', signal,
	}));
	if (signal.aborted) throw Error('Cancelled');
	if (response.status === 403) pauses.set(host, Date.now() + 15 * 60_000);
	if (response.status === 429 || response.status === 503) {
		const header = response.headers.get('retry-after')?.trim();
		const ms = header && /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header ?? '') - Date.now();
		const delay = Number.isFinite(ms) && ms >= 0 ? ms : 1000;
		defer(response.status, delay);
		if (response.status === 429) {
			const localDelay = Number.isFinite(ms) && ms >= 0 ? ms : 15 * 60_000;
			pauses.set(host, Math.max(pauses.get(host) ?? 0, Date.now() + localDelay));
		}
	}
	const stream = response.body?.getReader();
	if (!stream) throw Error('Unavailable');
	const chunks: Uint8Array[] = [];
	let length = 0;
	try {
		if (!response.ok || Number(response.headers.get('content-length')) > limit) throw Error('Unavailable');
		while (!signal.aborted) {
			const result = await waitTocOperation<ReadableStreamReadResult<Uint8Array>>(signal, () => stream.read());
			if (result.done) break;
			length += result.value.length;
			if (length > limit) throw Error('Oversize');
			chunks.push(result.value);
		}
	} finally {
		try { void stream.cancel().catch(() => {}); } catch { /* The reader may already be detached. */ }
	}
	if (signal.aborted || !length) throw Error('Cancelled');
	const bytes = new win.Uint8Array(length);
	let at = 0;
	for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
	return bytes;
}

export function imageKind(bytes: Uint8Array): string | undefined {
	if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
	if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'image/png';
	if (String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP') return 'image/webp';
	return;
}

async function thumbnail(win: WindowHost, bytes: Uint8Array, signal: AbortSignal) {
	const type = imageKind(bytes);
	if (!type || signal.aborted || bytes.length > MAX_BYTES) return;
	const blob = new win.Blob([new win.Uint8Array(bytes)], {type});
	const img = new win.Image();
	const src = win.URL.createObjectURL(blob);
	try {
		img.src = src;
		await waitTocOperation(signal, () => img.decode());
		const w = img.naturalWidth, h = img.naturalHeight;
		if (signal.aborted || w < 100 || h < 48 || w * h > 24_000_000 || w / h > 9 || h / w > 5) return;
		const scale = Math.min(1, 720 / Math.max(w,h));
		const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas') as HTMLCanvasElement;
		canvas.width = Math.round(w * scale);
		canvas.height = Math.round(h * scale);
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.fillStyle = 'white';
		ctx.fillRect(0,0,canvas.width,canvas.height);
		ctx.drawImage(img,0,0,canvas.width,canvas.height);
		return canvas.toDataURL('image/jpeg', 0.9);
	} finally { win.URL.revokeObjectURL(src); }
}

export async function snapshotGraphic(doc: Document, paper: TocPaper, signal: AbortSignal, unavailable?: () => void): Promise<TocResult | undefined> {
	const win = doc.defaultView;
	const io = api().IOUtils || (win as LocalHost | null)?.IOUtils;
	if (!win || !io) { unavailable?.(); return; }
	for (const id of paper.snapshots.slice(0,3)) {
		if (signal.aborted) return;
		try {
			const path = await api().Zotero?.Items?.get(id)?.getFilePathAsync?.();
			if (!path) { unavailable?.(); continue; }
			if ((await io.stat(path)).size > 12 * 1024 * 1024 || signal.aborted) continue;
			const html = await io.readUTF8(path);
			if (signal.aborted) return;
			const src = markedGraphic(html, paper.doi);
			if (!src) continue;
			const bytes = win.Uint8Array.from(win.atob(src.slice(src.indexOf(',')+1)), c => c.charCodeAt(0));
			const url = await thumbnail(win, bytes, signal);
			if (url) return { source:'snapshot', url };
		} catch { unavailable?.(); }
	}
	return;
}

export async function fetchGraphic(doc: Document, paper: TocPaper, signal: AbortSignal, publisher: boolean, unavailable?: () => void): Promise<TocResult | undefined> {
	const win = doc.defaultView;
	const { doi } = paper;
	if (!win || signal.aborted) { unavailable?.(); return; }
	if (!doi || normalizeTocDoi(doi) !== doi) return;
	const text = async (url: string, limit = MAX_BYTES) => new win.TextDecoder().decode(await download(win, url, signal, limit));
	const image = async (url: string) => {
		const result = await thumbnail(win, await download(win, url, signal, MAX_BYTES), signal);
		if (!result) unavailable?.();
		return result;
	};
	try {
		const q = EPMC + 'search?query=' + encodeURIComponent('DOI:' + doi) + '&format=json&pageSize=3';
		const id = pmcMatch(await text(q, 128 * 1024), doi);
		if (id && !signal.aborted) {
			const src = pmcGraphic(await text(EPMC + id + '/fullTextXML'), id, doi, new win.DOMParser());
			const url = src && await image(src);
			if (url) return {source:'pmc', url};
		}
	} catch { unavailable?.(); }
	if (!publisher || signal.aborted) return;
	const page = publisherPage(paper, win.URL);
	if (!page) return;
	try {
		const src = markedGraphic(await text(page), doi, page, win.URL);
		const url = src && await image(src);
		if (url) return {source:'publisher', url};
	} catch { unavailable?.(); }
	return;
}
