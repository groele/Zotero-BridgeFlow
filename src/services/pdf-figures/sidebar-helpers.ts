import type { FigureThumbnail, FigureThumbnailTarget } from '../host/reader-figure-thumbnail.ts';

export type FigureThumbnailRenderer = (target: FigureThumbnailTarget, signal: AbortSignal) => Promise<FigureThumbnail | null>;

export function summarizeCaptionLead(raw: string): string {
	let text = String(raw || '').replace(/\s+/g, ' ').trim();
	if (!text) return '';
	text = text.replace(/^(?:\([a-zA-Z0-9,\s-]{1,5}\)|[a-zA-Z]\))\s*/, '');
	const subIdx = text.search(/\s+\([a-zA-Z0-9]\)\s+/);
	if (subIdx >= 8) text = text.slice(0, subIdx).replace(/[.;:,\s]+$/, '');
	const dotMatch = /^(.{8,96}?)[.。](?:\s|$)/.exec(text);
	if (dotMatch) return dotMatch[1].trim();
	return text;
}

export function findReaderSidebarTablist(chromeDoc: Document): Element | null {
	return chromeDoc.getElementById?.('viewOutline')?.parentElement
		|| chromeDoc.getElementById?.('viewThumbnail')?.parentElement
		|| chromeDoc.querySelector?.('.start[role="tablist"]')
		|| null;
}
