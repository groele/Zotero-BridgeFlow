import { awaitCrossCompartment, unwrapXray } from '../../services/host/host-queries.ts';
import { formatCreatorYear, safeGetItemField } from '../../services/item-resolution.ts';

export interface PdfTextItemLike {
	readonly str?: string;
	readonly width?: number;
	readonly transform?: readonly number[];
	readonly height?: number;
	readonly hasEOL?: boolean;
}

export interface PdfDocLike {
	getDestination?(dest: string): Promise<unknown[] | null>;
	getPageIndex?(ref: unknown): Promise<number>;
	getPage?(pageNumber: number): Promise<{
		getTextContent?(): Promise<{ items?: readonly PdfTextItemLike[] }>;
	}>;
}

export interface ExtractedLinkTarget {
	readonly kind: 'doi' | 'arxiv' | 'internal' | 'text';
	readonly query: string;
	readonly destName?: string;
}

export interface MatchedItemSummary {
	readonly title: string;
	readonly authorsYear: string;
	readonly venue: string;
	readonly doi: string;
}

const DOI_LINK_RE = /https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/[^\s#?]+)/i;
const ARXIV_LINK_RE = /https?:\/\/arxiv\.org\/(?:abs|pdf)\/([a-z-]+\/\d{7}|\d{4}\.\d{4,5}(?:v\d+)?)/i;
const NEXT_REF_START_RE = /^(?:\[\d{1,4}\]|\d{1,4}\.\s+[A-Z\u4e00-\u9fff])/;
const NON_CITATION_DEST_RE = /^(?:fig(?:ure)?|tab(?:le)?|sec(?:tion)?|subsec(?:tion)?|eq(?:uation)?|alg(?:orithm)?|thm|theorem|lem(?:ma)?|prop(?:osition)?|def(?:inition)?|app(?:endix)?|toc)\b/i;
const NON_CITATION_TEXT_RE = /^(?:fig(?:ure)?|tab(?:le)?|sec(?:tion)?|eq(?:uation)?|alg(?:orithm)?|appendix|图|表|公式|第\s*\d+\s*[章节])\b/i;

export function isLikelyCitationLink(href: string, linkText = ''): boolean {
	const rawHref = String(href || '').trim();
	if (!rawHref) return false;
	if (DOI_LINK_RE.test(rawHref) || ARXIV_LINK_RE.test(rawHref)) return true;
	const hashIdx = rawHref.indexOf('#');
	if (hashIdx < 0) return false;
	let dest = rawHref.slice(hashIdx + 1).trim();
	try { dest = decodeURIComponent(dest); } catch { /* keep raw */ }
	if (NON_CITATION_DEST_RE.test(dest)) return false;
	const cleanText = String(linkText || '').replace(/\s+/g, ' ').trim();
	if (cleanText && NON_CITATION_TEXT_RE.test(cleanText)) return false;
	return true;
}

export function extractReferenceQueryFromLink(href: string, linkText = ''): ExtractedLinkTarget {
	const rawHref = String(href || '').trim();
	const rawText = String(linkText || '').replace(/\s+/g, ' ').trim();

	const doiMatch = rawHref.match(DOI_LINK_RE);
	if (doiMatch) {
		let decoded = doiMatch[1];
		try { decoded = decodeURIComponent(doiMatch[1]); } catch { /* keep raw */ }
		return { kind: 'doi', query: decoded };
	}

	const arxivMatch = rawHref.match(ARXIV_LINK_RE);
	if (arxivMatch) {
		return { kind: 'arxiv', query: `arXiv:${arxivMatch[1]}` };
	}

	const hashIdx = rawHref.indexOf('#');
	if (hashIdx >= 0) {
		const fragment = rawHref.slice(hashIdx + 1).trim();
		if (fragment) {
			let decoded = fragment;
			try { decoded = decodeURIComponent(fragment); } catch { /* keep raw */ }
			return { kind: 'internal', query: rawText, destName: decoded };
		}
	}

	return { kind: 'text', query: rawText || rawHref };
}

function groupTextItemsIntoLines(items: readonly PdfTextItemLike[]): Array<{ y: number; text: string }> {
	const lines: Array<{ y: number; parts: Array<{ x: number; str: string }> }> = [];
	for (const item of items) {
		const str = String(item?.str || '');
		if (!str.trim()) continue;
		const x = Number(item.transform?.[4] ?? 0);
		const y = Number(item.transform?.[5] ?? 0);
		const last = lines[lines.length - 1];
		if (last && Math.abs(last.y - y) <= 4.5) {
			last.parts.push({ x, str });
		} else {
			lines.push({ y, parts: [{ x, str }] });
		}
	}
	return lines.map((line) => {
		line.parts.sort((a, b) => a.x - b.x);
		return {
			y: line.y,
			text: line.parts.map((p) => p.str).join(' ').replace(/\s+/g, ' ').trim(),
		};
	}).filter((l) => l.text.length > 0);
}

export function extractReferenceFromTextItems(
	items: readonly PdfTextItemLike[],
	targetY?: number,
	maxChars = 560,
): string {
	const lines = groupTextItemsIntoLines(items);
	if (!lines.length) return '';

	let startIdx = 0;
	if (typeof targetY === 'number' && Number.isFinite(targetY)) {
		let bestDist = Infinity;
		for (let i = 0; i < lines.length; i++) {
			const dist = Math.abs(lines[i].y - targetY);
			if (dist < bestDist) {
				bestDist = dist;
				startIdx = i;
			}
		}
	}

	const collected: string[] = [];
	let totalLen = 0;
	let prevY = lines[startIdx].y;
	for (let i = startIdx; i < lines.length && i < startIdx + 12; i++) {
		const line = lines[i];
		if (i > startIdx) {
			const gap = Math.abs(prevY - line.y);
			if (gap > 22) break;
			if (NEXT_REF_START_RE.test(line.text) && totalLen >= 24) break;
		}
		collected.push(line.text);
		totalLen += line.text.length;
		prevY = line.y;
		if (totalLen >= maxChars) break;
	}

	const joined = collected
		.join(' ')
		.replace(/-\s+/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	return joined.length > maxChars ? `${joined.slice(0, maxChars - 1).trimEnd()}…` : joined;
}

function parsePageNamedDest(destName: string): { pageIndex?: number; y?: number } | null {
	const pageMatch = /^page=(\d+)/i.exec(destName);
	if (pageMatch) {
		return { pageIndex: Math.max(0, Number(pageMatch[1]) - 1) };
	}
	if (destName.startsWith('[')) {
		try {
			const parsed = JSON.parse(destName);
			if (Array.isArray(parsed) && typeof parsed[0] === 'number') {
				const y = typeof parsed[3] === 'number' ? parsed[3] : undefined;
				return { pageIndex: Math.max(0, parsed[0]), y };
			}
		} catch { /* ignore */ }
	}
	return null;
}

export async function extractReferenceEntryAtDestination(
	rawPdfDoc: PdfDocLike | null | undefined,
	destName: string,
): Promise<string> {
	const pdfDoc = unwrapXray(rawPdfDoc);
	if (!pdfDoc || !destName || typeof pdfDoc.getPage !== 'function') return '';
	try {
		let pageIndex: number | undefined;
		let targetY: number | undefined;

		const direct = parsePageNamedDest(destName);
		if (direct && typeof direct.pageIndex === 'number') {
			pageIndex = direct.pageIndex;
			targetY = direct.y;
		} else if (typeof pdfDoc.getDestination === 'function') {
			const rawDest = await awaitCrossCompartment<unknown>(pdfDoc.getDestination(destName)).catch(() => null);
			const dest = unwrapXray(rawDest);
			if (Array.isArray(dest) && dest.length > 0) {
				if (typeof dest[0] === 'number') {
					pageIndex = dest[0];
				} else if (dest[0] && typeof pdfDoc.getPageIndex === 'function') {
					pageIndex = await awaitCrossCompartment<number>(pdfDoc.getPageIndex(dest[0])).catch(() => undefined);
				}
				const fitSpec = unwrapXray(dest[1]) as { name?: unknown } | null | undefined;
				const fitName = fitSpec?.name;
				const rawY = fitName === 'FitH' || fitName === 'FitBH'
					? dest[2]
					: fitName === 'FitR'
						? dest[5]
						: dest[3];
				if (typeof rawY === 'number') {
					targetY = rawY;
				}
			}
		}

		if (typeof pageIndex !== 'number' || !Number.isFinite(pageIndex) || pageIndex < 0) return '';
		const rawPage = await awaitCrossCompartment<unknown>(pdfDoc.getPage(pageIndex + 1)).catch(() => null);
		const page = unwrapXray(rawPage) as { getTextContent?: () => unknown } | null;
		const rawContent = await awaitCrossCompartment<unknown>(page?.getTextContent?.()).catch(() => null);
		const content = unwrapXray(rawContent) as { items?: readonly PdfTextItemLike[] } | null;
		if (!content?.items?.length) return '';
		const safeItems: PdfTextItemLike[] = [];
		for (const rawItem of content.items) {
			const it = unwrapXray(rawItem);
			safeItems.push({
				str: String(it?.str || ''),
				transform: [0, 0, 0, 0, Number(it?.transform?.[4] ?? 0), Number(it?.transform?.[5] ?? 0)],
			});
		}
		return extractReferenceFromTextItems(safeItems, targetY);
	} catch {
		return '';
	}
}

export function formatMatchedItemSummary(item: unknown): MatchedItemSummary {
	const title = safeGetItemField(item, 'title') || 'Untitled';
	const authorsYear = formatCreatorYear(item);
	const venue = safeGetItemField(item, 'publicationTitle')
		|| safeGetItemField(item, 'proceedingsTitle')
		|| safeGetItemField(item, 'conferenceName')
		|| safeGetItemField(item, 'bookTitle')
		|| '';
	const doi = safeGetItemField(item, 'DOI');
	return { title, authorsYear, venue, doi };
}
