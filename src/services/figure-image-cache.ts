import { cacheFile, cacheSection } from './cache-directory.ts';

interface IoUtilsLike {
	makeDirectory?(path: string, opts?: { ignoreExisting?: boolean; createAncestors?: boolean }): Promise<void>;
	exists?(path: string): Promise<boolean>;
	read?(path: string): Promise<Uint8Array>;
	write?(path: string, data: Uint8Array, opts?: { tmpPath?: string }): Promise<void>;
	remove?(path: string, opts?: { ignoreAbsent?: boolean }): Promise<void>;
}

interface HostGlobals {
	IOUtils?: IoUtilsLike;
	Zotero?: {
		File?: {
			generateDataURI?(path: string, contentType: string): Promise<string>;
		};
	};
}

export interface LoadedFigureImage {
	readonly url: string;
	readonly revoke?: () => void;
}

const DATA_URI_IMAGE_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
const SAFE_IMAGE_FILE_RE = /^fig-[a-z0-9_-]+\.(?:jpg|png|webp)$/i;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function getIOUtils(): IoUtilsLike | undefined {
	return (globalThis as unknown as HostGlobals).IOUtils;
}

function hashSourceKey(input: string): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x01000193;
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
		h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
	}
	return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function extForMime(mime: string): 'jpg' | 'png' | 'webp' {
	const low = mime.toLowerCase();
	if (low === 'image/png') return 'png';
	if (low === 'image/webp') return 'webp';
	return 'jpg';
}

export function mimeForFilename(filename: string): string {
	const low = filename.toLowerCase();
	if (low.endsWith('.png')) return 'image/png';
	if (low.endsWith('.webp')) return 'image/webp';
	return 'image/jpeg';
}

export function decodeBase64Bytes(base64: string): Uint8Array | null {
	const clean = base64.replace(/\s+/g, '');
	if (!clean) return null;
	if (typeof globalThis.atob === 'function') {
		try {
			const bin = globalThis.atob(clean);
			const out = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
			return out;
		} catch {
			return null;
		}
	}
	return null;
}

export function encodeBase64Bytes(bytes: Uint8Array): string {
	let bin = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return globalThis.btoa(bin);
}

export function parseDataUriImage(dataUrl: string): { mime: string; ext: 'jpg' | 'png' | 'webp'; bytes: Uint8Array } | null {
	const match = DATA_URI_IMAGE_RE.exec(String(dataUrl || '').trim());
	if (!match) return null;
	const mime = match[1].toLowerCase();
	const bytes = decodeBase64Bytes(match[2]);
	if (!bytes || !bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) return null;
	return { mime, ext: extForMime(mime), bytes };
}

export function isValidFigureImageFilename(filename: string): boolean {
	return SAFE_IMAGE_FILE_RE.test(filename);
}

export class FigureImageCache {
	readonly directory: string;

	constructor(root?: string) {
		this.directory = cacheSection('figure-images', root);
	}

	resolvePath(filename: string): string | null {
		if (!isValidFigureImageFilename(filename)) return null;
		return cacheFile(this.directory, filename);
	}

	makeFilename(sourceKey: string, ext: 'jpg' | 'png' | 'webp'): string {
		return `fig-${hashSourceKey(sourceKey)}.${ext}`;
	}

	async saveDataUrl(sourceKey: string, dataUrl: string): Promise<string | null> {
		const parsed = parseDataUriImage(dataUrl);
		if (!parsed) return null;
		const io = getIOUtils();
		if (!io?.write) return null;
		const filename = this.makeFilename(sourceKey, parsed.ext);
		const filePath = this.resolvePath(filename);
		if (!filePath) return null;
		try {
			await io.makeDirectory?.(this.directory, { ignoreExisting: true, createAncestors: true });
			await io.write(filePath, parsed.bytes, { tmpPath: `${filePath}.tmp` });
			return filename;
		} catch {
			return null;
		}
	}

	async copyFromFile(sourceKey: string, sourcePath: string, mime = 'image/png'): Promise<string | null> {
		const io = getIOUtils();
		if (!sourcePath || !io?.read || !io?.write) return null;
		try {
			if (io.exists && !(await io.exists(sourcePath))) return null;
			const raw = await io.read(sourcePath);
			const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
			if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) return null;
			const filename = this.makeFilename(sourceKey, extForMime(mime));
			const destPath = this.resolvePath(filename);
			if (!destPath) return null;
			await io.makeDirectory?.(this.directory, { ignoreExisting: true, createAncestors: true });
			await io.write(destPath, bytes, { tmpPath: `${destPath}.tmp` });
			return filename;
		} catch {
			return null;
		}
	}

	async loadImageUrl(filename: string, win?: Window | null): Promise<LoadedFigureImage | null> {
		const filePath = this.resolvePath(filename);
		if (!filePath) return null;
		const io = getIOUtils();
		const mime = mimeForFilename(filename);
		try {
			if (io?.exists && !(await io.exists(filePath))) return null;
			if (io?.read) {
				const raw = await io.read(filePath);
				const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
				if (!bytes.byteLength) return null;
				const urlHost = (win ?? globalThis) as unknown as {
					Blob?: typeof Blob;
					URL?: { createObjectURL?(blob: Blob): string; revokeObjectURL?(url: string): void };
				};
				if (typeof urlHost.Blob === 'function' && typeof urlHost.URL?.createObjectURL === 'function') {
					const copy = new Uint8Array(bytes.byteLength);
					copy.set(bytes);
					const blobUrl = urlHost.URL.createObjectURL(new urlHost.Blob([copy], { type: mime }));
					return {
						url: blobUrl,
						revoke: () => { try { urlHost.URL?.revokeObjectURL?.(blobUrl); } catch { /* ignore */ } },
					};
				}
				return { url: `data:${mime};base64,${encodeBase64Bytes(bytes)}` };
			}
			const generate = (globalThis as unknown as HostGlobals).Zotero?.File?.generateDataURI;
			if (typeof generate === 'function') {
				const uri = await generate(filePath, mime);
				if (uri) return { url: uri };
			}
		} catch {
			return null;
		}
		return null;
	}

	async exists(filename: string): Promise<boolean> {
		const filePath = this.resolvePath(filename);
		if (!filePath) return false;
		const io = getIOUtils();
		if (!io?.exists) return false;
		try {
			return Boolean(await io.exists(filePath));
		} catch {
			return false;
		}
	}

	async readBytes(filename: string): Promise<Uint8Array | null> {
		const filePath = this.resolvePath(filename);
		if (!filePath) return null;
		const io = getIOUtils();
		if (!io?.read) return null;
		try {
			if (io.exists && !(await io.exists(filePath))) return null;
			const raw = await io.read(filePath);
			const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
			if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) return null;
			return bytes;
		} catch {
			return null;
		}
	}

	async writeBytes(filename: string, bytes: Uint8Array): Promise<boolean> {
		const filePath = this.resolvePath(filename);
		if (!filePath || !bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) return false;
		const io = getIOUtils();
		if (!io?.write) return false;
		try {
			await io.makeDirectory?.(this.directory, { ignoreExisting: true, createAncestors: true });
			await io.write(filePath, bytes, { tmpPath: `${filePath}.tmp` });
			return true;
		} catch {
			return false;
		}
	}

	async remove(filename: string): Promise<void> {
		const filePath = this.resolvePath(filename);
		if (!filePath) return;
		const io = getIOUtils();
		if (!io?.remove) return;
		try {
			await io.remove(filePath, { ignoreAbsent: true });
		} catch { /* ignore */ }
	}
}
