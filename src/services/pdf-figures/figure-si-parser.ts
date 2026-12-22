import type { PdfFigureEntry } from './figure-index-extract.ts';
import { getPdfAttachmentSortRank } from '../pdf-attachment-utils.ts';

export type FigureRefCategory = 'figure' | 'table' | 'scheme' | 'chart' | 'plate' | 'box' | 'algorithm';
export type FigureRefScope = 'main' | 'si' | 'extended' | 'appendix';
export type AttachmentRole = 'main' | 'si' | 'other';

export interface ParsedFigureReference {
	readonly rawText: string;
	readonly matchedText: string;
	readonly kind: 'figure' | 'table';
	readonly category: FigureRefCategory;
	readonly scope: FigureRefScope;
	readonly isSupplementary: boolean;
	readonly numberCore: string;
	readonly fullNumber: string;
	readonly subpanel: string;
	readonly displayLabel: string;
	readonly canonicalKey: string;
}

export interface ParsedFigureCaption {
	readonly kind: 'figure' | 'table';
	readonly category: FigureRefCategory;
	readonly scope: FigureRefScope;
	readonly isSupplementary: boolean;
	readonly numberCore: string;
	readonly fullNumber: string;
	readonly subpanel: string;
}

export interface IndexedAttachmentFigures {
	readonly attachmentID: number;
	readonly libraryID: number;
	readonly ownerItemID: number;
	readonly title: string;
	readonly filename: string;
	readonly role: AttachmentRole;
	readonly entries: readonly PdfFigureEntry[];
	readonly indexed: boolean;
}

export interface FigureMatchCandidate {
	readonly attachmentID: number;
	readonly libraryID: number;
	readonly ownerItemID: number;
	readonly attachmentTitle: string;
	readonly filename: string;
	readonly attachmentRole: AttachmentRole;
	readonly entry: PdfFigureEntry;
	readonly pageNumber: number;
	readonly pageLabel?: string;
	readonly tier: number;
	readonly subpanelFallback: boolean;
}

export type FigureMissingReason = 'no-attachments' | 'no-si-attachment' | 'unindexed-pdf' | 'not-found';

export interface FigureMatchResolution {
	readonly status: 'unique' | 'ambiguous' | 'missing';
	readonly reference: ParsedFigureReference;
	readonly candidates: readonly FigureMatchCandidate[];
	readonly missingReason?: FigureMissingReason;
	readonly scannedAttachmentCount: number;
	readonly unindexedAttachmentCount: number;
}

const MAX_SELECTION_LENGTH = 84;
const VALID_ROMAN_RE = /^X{0,3}(?:IX|IV|V?I{0,3})$/i;
const ROMAN_ONLY_RE = /^[IVX]{1,7}$/i;

const LEAD_PREFIX_RE = /^(?:(?:see\s+also|see|cf\.?|in|from|shown\s+in|refer\s+to|compare\s+with|as\s+in|见|参见|如图|如表)\s+)*/i;

const REF_CORE_RE = /(?:(?<variant>supplementary|supplemental|supporting(?:\s+information)?|extended\s+data|appendix|si|ed\.?|s\.)\s*)?(?<kind>sfigs?\.?|s\.?\s*figs?\.?|figures?|figs?\.?|tables?|tabs?\.?|schemes?|charts?|plates?|boxes?|box|algorithms?|alg\.?|附图|附表|图|表|算法)\s*(?:(?<prefix>[SA])(?:[.\-\s](?=\d))?)?(?<num>\d+(?:[.\-]\d+)*|[IVX]{1,7})(?:\s*\(\s*(?<parenSub>[a-z])\s*\)|(?<inlineSub>[a-z])(?![a-z0-9]))?/gi;

const EXTENDED_ATTACHMENT_RE = /extended[\s_-]*data/i;
const APPENDIX_ATTACHMENT_RE = /(?:\b|_|-)(?:appendix|app\.)(?:\b|_|\.pdf|$)|附录/i;

function normalizeCategory(rawKind: string): { category: FigureRefCategory; kind: 'figure' | 'table'; impliedScope: FigureRefScope } {
	const low = rawKind.trim().toLowerCase().replace(/\s+/g, '');
	if (low === '附表') return { category: 'table', kind: 'table', impliedScope: 'si' };
	if (low === '表' || low.startsWith('tab')) return { category: 'table', kind: 'table', impliedScope: 'main' };
	if (low === '附图' || low.startsWith('sfig') || low.startsWith('s.fig')) {
		return { category: 'figure', kind: 'figure', impliedScope: 'si' };
	}
	if (low.startsWith('scheme')) return { category: 'scheme', kind: 'figure', impliedScope: 'main' };
	if (low.startsWith('chart')) return { category: 'chart', kind: 'figure', impliedScope: 'main' };
	if (low.startsWith('plate')) return { category: 'plate', kind: 'figure', impliedScope: 'main' };
	if (low.startsWith('box')) return { category: 'box', kind: 'figure', impliedScope: 'main' };
	if (low.startsWith('alg') || low === '算法') return { category: 'algorithm', kind: 'figure', impliedScope: 'main' };
	return { category: 'figure', kind: 'figure', impliedScope: 'main' };
}

function resolveScope(variant: string, prefix: string, impliedScope: FigureRefScope): FigureRefScope {
	const v = variant.trim().toLowerCase();
	if (/^extended\s+data$|^ed\.?$/.test(v)) return 'extended';
	if (v === 'appendix' || prefix.toUpperCase() === 'A') return 'appendix';
	if (v || prefix.toUpperCase() === 'S' || impliedScope === 'si') return 'si';
	return 'main';
}

function formatCategoryLabel(category: FigureRefCategory, scope: FigureRefScope, fullNumber: string, subpanel: string): string {
	const suffix = `${fullNumber}${subpanel}`;
	const headMap: Record<FigureRefCategory, string> = {
		figure: 'Fig.',
		table: 'Table',
		scheme: 'Scheme',
		chart: 'Chart',
		plate: 'Plate',
		box: 'Box',
		algorithm: 'Algorithm',
	};
	const head = headMap[category];
	if (scope === 'extended') return `Extended Data ${head} ${suffix}`;
	if (scope === 'appendix') return `Appendix ${head} ${suffix}`;
	return `${head} ${suffix}`;
}

function parseMatchedGroups(
	rawText: string,
	matchedText: string,
	groups: Record<string, string | undefined>,
): ParsedFigureReference | null {
	const variant = String(groups.variant || '').trim();
	const rawKind = String(groups.kind || '').trim();
	const rawPrefix = String(groups.prefix || '').trim().toUpperCase();
	const rawNum = String(groups.num || '').trim();
	const subpanel = String(groups.parenSub || groups.inlineSub || '').trim().toLowerCase();
	if (!rawKind || !rawNum) return null;

	const { category, kind, impliedScope } = normalizeCategory(rawKind);
	if (ROMAN_ONLY_RE.test(rawNum)) {
		if (!VALID_ROMAN_RE.test(rawNum)) return null;
		if (rawNum.toUpperCase() === 'I' && category === 'figure' && !variant && !rawPrefix && !/\./.test(rawKind)) {
			return null;
		}
	}

	const scope = resolveScope(variant, rawPrefix, impliedScope);
	const numberCore = ROMAN_ONLY_RE.test(rawNum) ? rawNum.toUpperCase() : rawNum.replace(/-/g, '.');
	const numPrefix = scope === 'si' ? 'S' : scope === 'appendix' ? 'A' : '';
	const fullNumber = `${numPrefix}${numberCore}`;
	const displayLabel = formatCategoryLabel(category, scope, fullNumber, subpanel);
	const canonicalKey = `${category}:${scope}:${numberCore.toLowerCase()}`;

	return {
		rawText,
		matchedText,
		kind,
		category,
		scope,
		isSupplementary: scope !== 'main',
		numberCore,
		fullNumber,
		subpanel,
		displayLabel,
		canonicalKey,
	};
}

export function parseFigureReference(rawText: string): ParsedFigureReference | null {
	const normalized = String(rawText || '')
		.normalize('NFKC')
		.replace(/[\u00a0\s]+/g, ' ')
		.trim();
	if (!normalized || normalized.length > MAX_SELECTION_LENGTH) return null;

	const stripped = normalized
		.replace(/^[\(\[【（'"“‘\s]+/, '')
		.replace(/[\)\]】）'"”’.,;:!?。，；：！？\s]+$/, '')
		.replace(LEAD_PREFIX_RE, '')
		.trim();
	if (!stripped || stripped.length > 64) return null;

	REF_CORE_RE.lastIndex = 0;
	const matches: Array<{ text: string; start: number; end: number; groups: Record<string, string | undefined> }> = [];
	let m: RegExpExecArray | null;
	while ((m = REF_CORE_RE.exec(stripped)) !== null) {
		matches.push({
			text: m[0],
			start: m.index,
			end: m.index + m[0].length,
			groups: (m.groups ?? {}) as Record<string, string | undefined>,
		});
		if (matches.length > 1) return null;
	}
	if (matches.length !== 1) return null;

	const hit = matches[0];
	const before = stripped.slice(0, hit.start).trim();
	const after = stripped.slice(hit.end).trim();
	if (before.length > 14 || after.length > 18) return null;
	// Reject ranges like "Fig. S1-S3" or "Fig. 1 and 2" to avoid ambiguous single jumps
	if (/^(?:[-–—~]|to\b|and\b|&|,|、|和|至)\s*[SA]?\d/i.test(after)) return null;

	return parseMatchedGroups(normalized, hit.text.trim(), hit.groups);
}

export function parseCaptionLabel(label: string, fallbackKind: 'figure' | 'table' = 'figure'): ParsedFigureCaption | null {
	const parsed = parseFigureReference(label);
	if (!parsed) return null;
	return {
		kind: parsed.kind || fallbackKind,
		category: parsed.category,
		scope: parsed.scope,
		isSupplementary: parsed.isSupplementary,
		numberCore: parsed.numberCore,
		fullNumber: parsed.fullNumber,
		subpanel: parsed.subpanel,
	};
}

export function classifyAttachmentRole(rawTitle: string, filename: string, isBest = false): AttachmentRole {
	const rank = getPdfAttachmentSortRank(rawTitle, filename, isBest);
	if (rank <= 2) return 'main';
	if (rank === 3) return 'si';
	return 'other';
}

function evaluateCandidateTier(
	ref: ParsedFigureReference,
	cap: ParsedFigureCaption,
	source: IndexedAttachmentFigures,
): { tier: number; subpanelFallback: boolean } | null {
	if (cap.category !== ref.category) return null;
	if (cap.numberCore.toLowerCase() !== ref.numberCore.toLowerCase()) return null;

	let subpanelFallback = false;
	if (ref.subpanel) {
		if (cap.subpanel && cap.subpanel !== ref.subpanel) return null;
		if (!cap.subpanel) subpanelFallback = true;
	} else if (cap.subpanel) {
		return null;
	}

	const probe = `${source.title} ${source.filename}`;
	const subPenalty = subpanelFallback ? 1 : 0;

	if (ref.scope === 'extended') {
		if (cap.scope === 'extended') return { tier: 1 + subPenalty, subpanelFallback };
		if (EXTENDED_ATTACHMENT_RE.test(probe) && cap.scope === 'main') return { tier: 3 + subPenalty, subpanelFallback };
		return null;
	}

	if (ref.scope === 'appendix') {
		if (cap.scope === 'appendix') return { tier: 1 + subPenalty, subpanelFallback };
		if ((source.role === 'si' || APPENDIX_ATTACHMENT_RE.test(probe)) && cap.scope === 'main') {
			return { tier: 3 + subPenalty, subpanelFallback };
		}
		return null;
	}

	if (ref.scope === 'si') {
		if (cap.scope === 'si') return { tier: 1 + subPenalty, subpanelFallback };
		// Plain "Fig. 2" inside a dedicated SI PDF matches "Fig. S2" as tier 3; never match plain Fig. 2 in Main PDF!
		if (source.role === 'si' && cap.scope === 'main') return { tier: 3 + subPenalty, subpanelFallback };
		return null;
	}

	// Main reference (e.g. "Figure 3", "Table 1")
	if (cap.scope !== 'main') return null;
	if (source.role === 'main') return { tier: 1 + subPenalty, subpanelFallback };
	if (source.role === 'other') return { tier: 2 + subPenalty, subpanelFallback };
	// Plain "Fig. 3" inside an SI PDF when searching "Figure 3": keep at tier 2 so if Main PDF has Fig. 3 (tier 1) it wins,
	// while if Main PDF lacks it or two SI PDFs have plain Fig. 3, it stays discoverable without silent wrong jumps.
	return { tier: 2 + subPenalty, subpanelFallback };
}

export function matchReferenceToEntries(
	ref: ParsedFigureReference,
	sources: readonly IndexedAttachmentFigures[],
	currentAttachmentID?: number,
): FigureMatchResolution {
	const scannedAttachmentCount = sources.length;
	const unindexedAttachmentCount = sources.filter((s) => !s.indexed || s.entries.length === 0).length;
	if (!sources.length) {
		return {
			status: 'missing',
			reference: ref,
			candidates: [],
			missingReason: 'no-attachments',
			scannedAttachmentCount: 0,
			unindexedAttachmentCount: 0,
		};
	}

	const rawMatches: FigureMatchCandidate[] = [];
	const seen = new Set<string>();
	for (const source of sources) {
		for (const entry of source.entries) {
			if (!Number.isInteger(entry.pageNumber) || entry.pageNumber < 1) continue;
			const cap = parseCaptionLabel(entry.label, entry.kind);
			if (!cap) continue;
			const judged = evaluateCandidateTier(ref, cap, source);
			if (!judged) continue;
			const dedupKey = `${source.attachmentID}:${entry.pageNumber}:${entry.id}`;
			if (seen.has(dedupKey)) continue;
			seen.add(dedupKey);
			rawMatches.push({
				attachmentID: source.attachmentID,
				libraryID: source.libraryID,
				ownerItemID: source.ownerItemID,
				attachmentTitle: source.title,
				filename: source.filename,
				attachmentRole: source.role,
				entry,
				pageNumber: entry.pageNumber,
				pageLabel: entry.pageLabel,
				tier: judged.tier,
				subpanelFallback: judged.subpanelFallback,
			});
		}
	}

	if (!rawMatches.length) {
		const hasSiSource = sources.some((s) => s.role === 'si');
		let missingReason: FigureMissingReason = 'not-found';
		if (ref.isSupplementary && !hasSiSource) {
			missingReason = 'no-si-attachment';
		} else if (ref.isSupplementary && sources.some((s) => s.role === 'si' && (!s.indexed || s.entries.length === 0))) {
			missingReason = 'unindexed-pdf';
		} else if (unindexedAttachmentCount > 0 && unindexedAttachmentCount === scannedAttachmentCount) {
			missingReason = 'unindexed-pdf';
		}
		return {
			status: 'missing',
			reference: ref,
			candidates: [],
			missingReason,
			scannedAttachmentCount,
			unindexedAttachmentCount,
		};
	}

	const bestTier = Math.min(...rawMatches.map((c) => c.tier));
	const best = rawMatches.filter((c) => c.tier === bestTier);
	best.sort((a, b) => {
		const aCross = currentAttachmentID && a.attachmentID !== currentAttachmentID ? 0 : 1;
		const bCross = currentAttachmentID && b.attachmentID !== currentAttachmentID ? 0 : 1;
		if (ref.isSupplementary && a.attachmentRole !== b.attachmentRole) {
			if (a.attachmentRole === 'si') return -1;
			if (b.attachmentRole === 'si') return 1;
		}
		if (!ref.isSupplementary && a.attachmentRole !== b.attachmentRole) {
			if (a.attachmentRole === 'main') return -1;
			if (b.attachmentRole === 'main') return 1;
		}
		return (aCross - bCross) || (a.attachmentID - b.attachmentID) || (a.pageNumber - b.pageNumber);
	});

	return {
		status: best.length === 1 ? 'unique' : 'ambiguous',
		reference: ref,
		candidates: best,
		scannedAttachmentCount,
		unindexedAttachmentCount,
	};
}
