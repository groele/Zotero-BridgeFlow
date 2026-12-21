const HTML_NS = 'http://www.w3.org/1999/xhtml';

interface XpcomClipboardHost {
	Cc?: Record<string, { createInstance?(iface: unknown): unknown; getService?(iface: unknown): unknown }>;
	Ci?: { nsITransferable?: unknown; nsIStringInputStream?: unknown; nsIClipboard?: { kGlobalClipboard?: number } };
}

interface XpcomTransferable {
	init?(ctx: unknown): void;
	addDataFlavor(flavor: string): void;
	setTransferData(flavor: string, data: unknown, len?: number): void;
}

interface XpcomStringInputStream {
	setByteStringData?(data: string): void;
	setData?(data: string, len: number): void;
}

interface XpcomClipboard {
	setData(transferable: unknown, owner: unknown, whichClipboard: number): void;
}

interface ZoteroClipboardHost {
	Zotero?: { Utilities?: { Internal?: { copyTextToClipboard?(text: string): void } } };
}

function decodeBase64ToBytes(base64: string): Uint8Array | null {
	try {
		const bin = globalThis.atob(base64);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	} catch { return null; }
}

function bytesToByteString(bytes: Uint8Array): string {
	const chunks: string[] = [];
	const step = 0x8000;
	for (let i = 0; i < bytes.length; i += step) {
		const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
		chunks.push(String.fromCharCode(...slice));
	}
	return chunks.join('');
}

function parseDataUrl(url: string): { mime: string; bytes: Uint8Array } | null {
	const match = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(url);
	if (!match) return null;
	const mime = (match[1] || 'application/octet-stream').toLowerCase();
	const isBase64 = Boolean(match[2]);
	const payload = match[3] || '';
	if (isBase64) {
		const bytes = decodeBase64ToBytes(payload);
		return bytes ? { mime, bytes } : null;
	}
	try {
		const decoded = decodeURIComponent(payload);
		const bytes = new Uint8Array(decoded.length);
		for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i) & 0xff;
		return { mime, bytes };
	} catch { return null; }
}

async function rasterizeImageToPng(
	doc: Document,
	imgEl: HTMLImageElement | null | undefined,
	url: string,
): Promise<{ blob: Blob | null; bytes: Uint8Array | null }> {
	const resolveLoadedImg = async (): Promise<HTMLImageElement | null> => {
		if (imgEl && imgEl.complete && (imgEl.naturalWidth > 0 || imgEl.width > 0)) return imgEl;
		if (!url) return null;
		const win = doc.defaultView as (Window & { Image?: new () => HTMLImageElement }) | null;
		const ImgCtor = win?.Image ?? (globalThis as { Image?: new () => HTMLImageElement }).Image;
		if (typeof ImgCtor !== 'function') return null;
		return await new Promise<HTMLImageElement | null>((resolve) => {
			const img = new ImgCtor();
			img.onload = () => resolve(img);
			img.onerror = () => resolve(null);
			img.src = url;
		});
	};

	const loaded = await resolveLoadedImg();
	if (!loaded) return { blob: null, bytes: null };
	const w = Number(loaded.naturalWidth || loaded.width || 0);
	const h = Number(loaded.naturalHeight || loaded.height || 0);
	if (w <= 0 || h <= 0) return { blob: null, bytes: null };

	const canvas = doc.createElementNS(HTML_NS, 'canvas') as HTMLCanvasElement;
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext?.('2d');
	if (!ctx) return { blob: null, bytes: null };
	try {
		ctx.drawImage(loaded, 0, 0, w, h);
	} catch {
		return { blob: null, bytes: null };
	}

	const blob = await new Promise<Blob | null>((resolve) => {
		if (typeof canvas.toBlob === 'function') canvas.toBlob((b) => resolve(b), 'image/png');
		else resolve(null);
	});
	if (blob) {
		try {
			const buf = await blob.arrayBuffer();
			return { blob, bytes: new Uint8Array(buf) };
		} catch {
			return { blob, bytes: null };
		}
	}
	if (typeof canvas.toDataURL === 'function') {
		try {
			const parsed = parseDataUrl(canvas.toDataURL('image/png'));
			if (parsed) {
				const BlobCtor = (doc.defaultView as (Window & typeof globalThis) | null)?.Blob ?? globalThis.Blob;
				const fallbackBlob = typeof BlobCtor === 'function' ? new BlobCtor([parsed.bytes as BlobPart], { type: 'image/png' }) : null;
				return { blob: fallbackBlob, bytes: parsed.bytes };
			}
		} catch { /* ignore */ }
	}
	return { blob: null, bytes: null };
}

export async function resolvePngPayload(
	win: Window | null,
	doc: Document,
	imageUrl: string,
	imgEl?: HTMLImageElement | null,
): Promise<{ blob: Blob | null; bytes: Uint8Array | null }> {
	const url = String(imageUrl || '').trim();
	const BlobCtor = (win as (Window & typeof globalThis) | null)?.Blob ?? globalThis.Blob;

	if (url.startsWith('data:')) {
		const parsed = parseDataUrl(url);
		if (parsed && parsed.mime === 'image/png') {
			const blob = typeof BlobCtor === 'function' ? new BlobCtor([parsed.bytes as BlobPart], { type: 'image/png' }) : null;
			return { blob, bytes: parsed.bytes };
		}
		const raster = await rasterizeImageToPng(doc, imgEl, url);
		if (raster.blob || raster.bytes) return raster;
	}

	const fetchFn = (win as (Window & typeof globalThis) | null)?.fetch ?? globalThis.fetch;
	if (url && typeof fetchFn === 'function') {
		try {
			const res = await fetchFn(url);
			if (res && res.ok !== false && typeof res.blob === 'function') {
				const fetched = await res.blob();
				if (fetched && (!fetched.type || fetched.type === 'image/png')) {
					const bytes = typeof fetched.arrayBuffer === 'function'
						? new Uint8Array(await fetched.arrayBuffer())
						: null;
					const pngBlob = fetched.type === 'image/png'
						? fetched
						: (bytes && typeof BlobCtor === 'function' ? new BlobCtor([bytes as BlobPart], { type: 'image/png' }) : fetched);
					return { blob: pngBlob, bytes };
				}
			}
		} catch { /* Fall through to canvas rasterization. */ }
	}

	return rasterizeImageToPng(doc, imgEl, url);
}

function writePngViaXpcom(win: Window | null, bytes: Uint8Array): boolean {
	if (!bytes.length) return false;
	const host = ((win as unknown as XpcomClipboardHost)?.Cc ? (win as unknown as XpcomClipboardHost) : (globalThis as unknown as XpcomClipboardHost));
	const Cc = host?.Cc;
	const Ci = host?.Ci;
	if (!Cc || !Ci?.nsITransferable || !Ci?.nsIStringInputStream || !Ci?.nsIClipboard) return false;
	try {
		const transferable = Cc['@mozilla.org/widget/transferable;1']?.createInstance?.(Ci.nsITransferable) as XpcomTransferable | undefined;
		const stream = Cc['@mozilla.org/io/string-input-stream;1']?.createInstance?.(Ci.nsIStringInputStream) as XpcomStringInputStream | undefined;
		const clipboard = Cc['@mozilla.org/widget/clipboard;1']?.getService?.(Ci.nsIClipboard) as XpcomClipboard | undefined;
		if (!transferable || !stream || !clipboard) return false;
		transferable.init?.(null);
		const binary = bytesToByteString(bytes);
		if (typeof stream.setByteStringData === 'function') stream.setByteStringData(binary);
		else if (typeof stream.setData === 'function') stream.setData(binary, bytes.length);
		else return false;
		transferable.addDataFlavor('image/png');
		transferable.setTransferData('image/png', stream);
		clipboard.setData(transferable, null, Ci.nsIClipboard.kGlobalClipboard ?? 1);
		return true;
	} catch { return false; }
}

export async function copyFigureImageToClipboard(
	win: Window | null,
	doc: Document,
	imageUrl: string,
	imgEl?: HTMLImageElement | null,
): Promise<boolean> {
	const { blob, bytes } = await resolvePngPayload(win, doc, imageUrl, imgEl);
	if (!blob && !bytes) return false;

	const ClipboardItemCtor = (win as (Window & { ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem }) | null)?.ClipboardItem
		?? (globalThis as { ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem }).ClipboardItem;
	const navClip = win?.navigator?.clipboard ?? globalThis.navigator?.clipboard;
	if (blob && ClipboardItemCtor && typeof navClip?.write === 'function') {
		try {
			await navClip.write([new ClipboardItemCtor({ 'image/png': blob })]);
			return true;
		} catch { /* Fall through to Gecko XPCOM clipboard. */ }
	}

	const rawBytes = bytes ?? (blob && typeof blob.arrayBuffer === 'function' ? new Uint8Array(await blob.arrayBuffer()) : null);
	if (rawBytes) return writePngViaXpcom(win, rawBytes);
	return false;
}

export { downloadFigureImagePng } from './figure-gallery-export.ts';

export async function copyFigureCaptionText(win: Window | null, text: string): Promise<boolean> {
	const clean = String(text || '').trim();
	if (!clean) return false;
	const navClip = win?.navigator?.clipboard ?? globalThis.navigator?.clipboard;
	if (typeof navClip?.writeText === 'function') {
		try { await navClip.writeText(clean); return true; } catch { /* Fall through to Zotero clipboard helper. */ }
	}
	const host = ((win as unknown as ZoteroClipboardHost)?.Zotero ? win : globalThis) as unknown as ZoteroClipboardHost;
	const internal = host?.Zotero?.Utilities?.Internal;
	if (typeof internal?.copyTextToClipboard === 'function') {
		try { internal.copyTextToClipboard(clean); return true; } catch { return false; }
	}
	return false;
}

export interface CopyButtonController {
	readonly trigger: () => Promise<void>;
	readonly reset: () => void;
	readonly dispose: () => void;
}

export function bindFigureCopyButton(opts: {
	readonly btn: HTMLButtonElement;
	readonly defaultLabel: string;
	readonly copiedLabel: string;
	readonly failedLabel: string;
	readonly copiedStatus: string;
	readonly failedStatus: string;
	readonly statusEl: HTMLElement;
	readonly isClosed: () => boolean;
	readonly performCopy: () => Promise<boolean>;
}): CopyButtonController {
	let timer: ReturnType<typeof setTimeout> | null = null;
	const clearTimer = () => {
		if (timer !== null) { clearTimeout(timer); timer = null; }
	};
	const reset = () => {
		clearTimer();
		opts.btn.textContent = opts.defaultLabel;
		opts.btn.removeAttribute('data-copied');
	};
	const trigger = async () => {
		if (opts.btn.disabled || opts.isClosed()) return;
		clearTimer();
		opts.btn.disabled = true;
		opts.btn.removeAttribute('data-copied');
		try {
			const ok = await opts.performCopy();
			if (opts.isClosed()) return;
			if (ok) {
				opts.btn.textContent = opts.copiedLabel;
				opts.btn.setAttribute('data-copied', 'true');
				opts.statusEl.textContent = opts.copiedStatus;
			} else {
				opts.btn.textContent = opts.failedLabel;
				opts.statusEl.textContent = opts.failedStatus;
			}
			timer = setTimeout(() => {
				timer = null;
				if (!opts.isClosed()) reset();
			}, 1600);
		} finally {
			if (!opts.isClosed()) opts.btn.disabled = false;
		}
	};
	opts.btn.addEventListener('click', () => { void trigger(); });
	return { trigger, reset, dispose: clearTimer };
}
