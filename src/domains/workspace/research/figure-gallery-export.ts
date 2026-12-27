import type { FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { resolvePngPayload } from './figure-gallery-clipboard.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

function triggerAnchorDownload(doc: Document, href: string, filename: string): boolean {
	try {
		const link = doc.createElementNS(HTML_NS, 'a') as HTMLAnchorElement;
		link.href = href;
		link.download = filename;
		link.setAttribute?.('href', href);
		link.setAttribute?.('download', filename);
		if (link.style) link.style.display = 'none';
		const host = doc.body ?? doc.documentElement;
		host?.appendChild?.(link);
		try { link.click(); } finally {
			if (typeof link.remove === 'function') link.remove();
			else host?.removeChild?.(link);
		}
		return true;
	} catch { return false; }
}

export function sanitizeFigureFilename(figure: string, title: string, ext = 'png'): string {
	const fig = toPlainTitleText(figure).trim();
	const plainTitle = toPlainTitleText(title).trim();
	const raw = [fig, plainTitle].filter(Boolean).join('_') || 'figure';
	const cleaned = raw
		.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
		.replace(/\s+/g, '_')
		.replace(/_+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 64)
		.replace(/_+$/g, '');
	const cleanExt = String(ext || 'png').trim().replace(/^\.+/, '') || 'png';
	return `${cleaned || 'figure'}.${cleanExt}`;
}

export async function downloadFigureImagePng(
	win: Window | null,
	doc: Document,
	imageUrl: string,
	filename: string,
	imgEl?: HTMLImageElement | null,
): Promise<boolean> {
	const safeName = String(filename || '').trim() || 'figure.png';
	const trimmedUrl = String(imageUrl || '').trim();
	try {
		const { blob } = await resolvePngPayload(win, doc, trimmedUrl, imgEl);
		const urlApi = (win as (Window & { URL?: typeof URL }) | null)?.URL ?? globalThis.URL;
		if (blob && typeof urlApi?.createObjectURL === 'function') {
			const revoke = (u: string) => { try { urlApi.revokeObjectURL?.(u); } catch { /* ignore */ } };
			let objUrl = '';
			try {
				objUrl = urlApi.createObjectURL(blob);
				if (triggerAnchorDownload(doc, objUrl, safeName)) {
					const schedule = win?.setTimeout?.bind(win) ?? globalThis.setTimeout;
					if (typeof schedule === 'function') schedule(() => revoke(objUrl), 1500);
					return true;
				}
				revoke(objUrl);
			} catch { if (objUrl) revoke(objUrl); }
		}
	} catch { /* Fall through to direct data URL download. */ }
	return trimmedUrl.startsWith('data:image/png') ? triggerAnchorDownload(doc, trimmedUrl, safeName) : false;
}

function quoteMarkdownBlock(text: string): string {
	return text
		.split(/\r?\n/)
		.map((line) => `> ${line.trimEnd()}`)
		.join('\n');
}

export function sanitizeAlbumFilename(albumName: string, ext = 'md'): string {
	const base = sanitizeFigureFilename(albumName || 'album', '', ext);
	return base.startsWith('album_') ? base : `album_${base}`;
}

export interface FiguresMarkdownDigestOptions {
	readonly album?: FigureAlbumRecord | null;
	readonly albumNames?: ReadonlyMap<string, string>;
}

export function buildFiguresMarkdownDigest(
	items: readonly VisualFigureItem[],
	opts?: FiguresMarkdownDigestOptions,
): string {
	const sections: string[] = [];
	if (opts?.album) {
		const headerLines: string[] = [`# ${opts.album.name}`];
		if (opts.album.description) headerLines.push(opts.album.description);
		headerLines.push(`- Figures: ${items.length}`);
		sections.push(headerLines.join('\n'));
	}
	for (const item of items) {
		const figure = toPlainTitleText(item.figure).trim() || 'Figure';
		const title = toPlainTitleText(item.title).trim();
		const pageText = String(item.pageLabel || '').trim() || (item.page > 0 ? String(item.page) : '');
		const pageSuffix = pageText ? ` (P.${pageText})` : '';
		const heading = title ? `## ${figure} — ${title}${pageSuffix}` : `## ${figure}${pageSuffix}`;

		const lines: string[] = [heading];
		const category = String(item.category || '').trim();
		if (category) lines.push(`- Category: \`${category}\``);
		if (opts?.albumNames && item.albumIds?.length) {
			const names = item.albumIds
				.map((id) => opts.albumNames?.get(id) || '')
				.filter(Boolean);
			if (names.length) lines.push(`- Albums: ${names.map((n) => `\`${n}\``).join(', ')}`);
		}

		const caption = toPlainTitleText(item.caption).trim();
		const note = toPlainTitleText(item.note).trim();
		if (item.evidence) {
			if (item.evidence.interpretation !== undefined) {
				if (caption) lines.push(quoteMarkdownBlock(caption));
			} else if (item.evidence.figureNote && note) lines.push('**Figure notes**  ' + note);
			else if (note) lines.push('**Legacy mixed excerpt and notes**  [omitted]');
		} else {
			if (caption) lines.push(quoteMarkdownBlock(caption));
			if (note && note !== caption) {
				if (caption) lines.push('');
				lines.push(quoteMarkdownBlock(note));
			}
		}
		sections.push(lines.join('\n'));
	}
	return sections.join('\n\n');
}

export function downloadTextFile(
	win: Window | null,
	doc: Document,
	text: string,
	filename: string,
	mime = 'text/markdown;charset=utf-8',
): boolean {
	const safeName = String(filename || '').trim() || 'figures.md';
	const content = String(text ?? '');
	const BlobCtor = (win as (Window & typeof globalThis) | null)?.Blob ?? globalThis.Blob;
	const urlApi = (win as (Window & { URL?: typeof URL }) | null)?.URL ?? globalThis.URL;
	if (typeof BlobCtor === 'function' && typeof urlApi?.createObjectURL === 'function') {
		const revoke = (u: string) => { try { urlApi.revokeObjectURL?.(u); } catch { /* ignore */ } };
		let objUrl = '';
		try {
			const blob = new BlobCtor([content], { type: mime });
			objUrl = urlApi.createObjectURL(blob);
			if (triggerAnchorDownload(doc, objUrl, safeName)) {
				const schedule = win?.setTimeout?.bind(win) ?? globalThis.setTimeout;
				if (typeof schedule === 'function') schedule(() => revoke(objUrl), 1500);
				return true;
			}
			revoke(objUrl);
		} catch { if (objUrl) revoke(objUrl); }
	}
	try {
		return triggerAnchorDownload(doc, `data:${mime},${encodeURIComponent(content)}`, safeName);
	} catch {
		return false;
	}
}

export async function runSequentialDownloads(
	count: number,
	downloadAt: (index: number) => Promise<boolean>,
	delayMs = 90,
): Promise<number> {
	const total = Math.max(0, Math.floor(count));
	let succeeded = 0;
	for (let i = 0; i < total; i += 1) {
		try {
			if (await downloadAt(i)) succeeded += 1;
		} catch { /* Continue remaining downloads. */ }
		if (delayMs > 0 && i < total - 1) {
			await new Promise<void>((resolve) => {
				globalThis.setTimeout(resolve, delayMs);
			});
		}
	}
	return succeeded;
}
