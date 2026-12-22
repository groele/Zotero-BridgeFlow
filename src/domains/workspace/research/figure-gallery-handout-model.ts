import type { VisualFigureItem } from './figure-gallery-model.ts';
import { sanitizeFigureFilename } from './figure-gallery-export.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';
import type { Paper, Sources } from './sources.ts';

export type HandoutImageState = 'embedded' | 'missing' | 'budget-exceeded';

export interface HandoutMemoryBudget {
	readonly maxTotalBytes: number;
	readonly maxSingleImageBytes: number;
}

export const DEFAULT_HANDOUT_MAX_TOTAL_BYTES = 48 * 1024 * 1024;
export const DEFAULT_HANDOUT_MAX_SINGLE_IMAGE_BYTES = 12 * 1024 * 1024;

export interface HandoutSourceMeta {
	readonly title: string;
	readonly authors: string;
	readonly year: string;
	readonly venue: string;
	readonly doi: string;
	readonly doiUrl: string;
}

export interface HandoutFigureEntry {
	readonly index: number;
	readonly total: number;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly isSubfigure: boolean;
	readonly parentFigure: string;
	readonly pageText: string;
	readonly category: string;
	readonly source: HandoutSourceMeta;
	readonly caption: string;
	readonly personalNote: string;
	readonly imageState: HandoutImageState;
	readonly imageDataUrl: string;
	readonly imageBytes: number;
	readonly width: number;
	readonly height: number;
}

interface CreatorLike {
	readonly firstName?: string;
	readonly lastName?: string;
	readonly name?: string;
}

interface PaperWithMeta extends Paper {
	getCreators?(): readonly CreatorLike[];
}

const FILE_URI_RE = /\b(?:file|zotero|chrome|resource):\/\/[^\s"'<>)\]，。；、！？]+/gi;
const WIN_BS_PATH_RE = /(?<![A-Za-z0-9_])[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\s"'<>)\]，。；、！？]+/g;
const WIN_FS_PATH_RE = /(?<![A-Za-z0-9_])[A-Za-z]:\/[^\s"'<>)\]，。；、！？]+/g;
const UNC_PATH_RE = /\\\\[A-Za-z0-9._-]+\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\s"'<>)\]，。；、！？]+/g;
const UNIX_ABS_PATH_RE = /(?<![A-Za-z0-9._/:~-])\/(?:Users|home|Volumes|mnt|media|private|var|tmp|etc|opt|srv|root|storage)\/[^\s"'<>)\]，。；、！？]+/g;
const STRICT_DOI_RE = /^10\.\d{4,9}\/[^\s"'<>\\`]+$/i;
const EXTRA_DOI_LINE_RE = /^\s*doi\s*:\s*(.+)$/im;
const YEAR_RE = /\b(19|20)\d{2}\b/;

export function escapeHtml(raw: string): string {
	return String(raw ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function stripLocalPaths(raw: string): string {
	const text = String(raw ?? '');
	if (!text) return '';
	return text
		.replace(FILE_URI_RE, '')
		.replace(UNC_PATH_RE, '')
		.replace(WIN_BS_PATH_RE, '')
		.replace(WIN_FS_PATH_RE, '')
		.replace(UNIX_ABS_PATH_RE, '')
		.replace(/[ \t]{2,}/g, ' ')
		.trim();
}

export function sanitizeHandoutText(raw: string): string {
	return stripLocalPaths(toPlainTitleText(String(raw ?? ''))).replace(/\u0000/g, '').trim();
}

export function normalizeDoi(raw: string): { readonly doi: string; readonly url: string } | null {
	let text = String(raw ?? '').trim();
	if (!text) return null;
	text = text
		.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
		.replace(/^doi\s*:\s*/i, '')
		.trim();
	if (!text || /[\x00-\x1f\s"'<>\\`]/.test(text)) return null;
	if (/^(?:javascript|data|vbscript|file):/i.test(text)) return null;
	if (!STRICT_DOI_RE.test(text)) return null;
	const encodedPath = text
		.split('/')
		.map((segment) => encodeURIComponent(segment))
		.join('/');
	return { doi: text, url: `https://doi.org/${encodedPath}` };
}

function readPaperField(paper: PaperWithMeta | undefined, field: string): string {
	if (!paper?.getField) return '';
	try {
		return String(paper.getField(field) || '').trim();
	} catch {
		return '';
	}
}

function formatCreators(paper: PaperWithMeta | undefined): string {
	if (!paper) return '';
	try {
		const creators = typeof paper.getCreators === 'function' ? paper.getCreators() : [];
		if (Array.isArray(creators) && creators.length > 0) {
			const names = creators
				.map((c) => {
					const single = sanitizeHandoutText(c.name || '');
					if (single) return single;
					const last = sanitizeHandoutText(c.lastName || '');
					const first = sanitizeHandoutText(c.firstName || '');
					if (last && first) return `${last}, ${first}`;
					return last || first;
				})
				.filter(Boolean);
			if (names.length > 3) return `${names[0]} et al.`;
			if (names.length > 0) return names.join('; ');
		}
	} catch { /* fall back to firstCreator field */ }
	return sanitizeHandoutText(readPaperField(paper, 'firstCreator'));
}

function resolveCanonicalPaper(item: VisualFigureItem, api?: Sources): PaperWithMeta | undefined {
	if (!api) return undefined;
	for (const ref of [item.item, item.attachment, item.annotation]) {
		if (!ref) continue;
		let cur = api.find(ref);
		if (!cur || cur.deleted) continue;
		let hops = 0;
		while (cur.parentItemID && hops < 3) {
			const parent = api.byId(cur.parentItemID);
			if (!parent || parent.deleted || parent.id === cur.id) break;
			cur = parent;
			hops += 1;
		}
		if (!cur.deleted) return cur as PaperWithMeta;
	}
	return undefined;
}

export function extractFigureHandoutSource(item: VisualFigureItem, api?: Sources): HandoutSourceMeta {
	const paper = resolveCanonicalPaper(item, api);
	const rawTitle = readPaperField(paper, 'title') || item.title || '';
	const title = sanitizeHandoutText(rawTitle);
	const authors = formatCreators(paper);
	const rawDate = readPaperField(paper, 'year') || readPaperField(paper, 'date');
	const yearMatch = YEAR_RE.exec(rawDate);
	const year = yearMatch ? yearMatch[0] : '';
	const venue = sanitizeHandoutText(
		readPaperField(paper, 'publicationTitle')
		|| readPaperField(paper, 'journalAbbreviation')
		|| readPaperField(paper, 'proceedingsTitle')
		|| readPaperField(paper, 'bookTitle')
		|| readPaperField(paper, 'repository'),
	);
	let rawDoi = readPaperField(paper, 'DOI');
	if (!rawDoi) {
		const extra = readPaperField(paper, 'extra');
		const extraMatch = EXTRA_DOI_LINE_RE.exec(extra);
		if (extraMatch) rawDoi = extraMatch[1].trim();
	}
	const parsedDoi = normalizeDoi(rawDoi);
	return {
		title,
		authors,
		year,
		venue,
		doi: parsedDoi?.doi ?? '',
		doiUrl: parsedDoi?.url ?? '',
	};
}

export function formatHandoutPageText(item: VisualFigureItem, isZh: boolean): string {
	const label = sanitizeHandoutText(item.pageLabel);
	const page = Number.isFinite(item.page) && item.page > 0 ? Math.floor(item.page) : 0;
	if (label && page > 0 && label !== String(page)) {
		return isZh ? `第 ${page} 页（${label}）` : `p. ${page} (${label})`;
	}
	if (page > 0) return isZh ? `第 ${page} 页` : `p. ${page}`;
	if (label) return label;
	return '';
}

export function formatHandoutByteSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeHandoutFilename(baseName: string): string {
	const clean = sanitizeHandoutText(baseName);
	const raw = clean ? sanitizeFigureFilename(clean, 'handout', 'html') : 'zotero-figure-handout.html';
	return raw.toLowerCase().endsWith('.html') ? raw : `${raw}.html`;
}
