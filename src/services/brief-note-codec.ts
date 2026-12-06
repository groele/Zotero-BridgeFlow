import { extractFourDigitYear } from './annotation-utils.ts';

export const MAX_BRIEF_NOTE_LENGTH = 1000;
const EXTRA_NEWLINE_GLYPH = '⏎';

export type BriefNoteTagCategory = 'idea' | 'method' | 'result' | 'limit' | 'compare' | 'todo' | 'custom';

export interface BriefNoteQuickTagPreset {
	readonly category: Exclude<BriefNoteTagCategory, 'custom'>;
	readonly zhLabel: string;
	readonly enLabel: string;
	readonly icon: string;
	readonly color: string;
}

export const BRIEF_NOTE_QUICK_TAGS: readonly BriefNoteQuickTagPreset[] = [
	{ category: 'idea', zhLabel: '创新', enLabel: 'Idea', icon: '💡', color: '#0284c7' },
	{ category: 'method', zhLabel: '方法', enLabel: 'Method', icon: '🧪', color: '#4f46e5' },
	{ category: 'result', zhLabel: '数据', enLabel: 'Result', icon: '📊', color: '#059669' },
	{ category: 'limit', zhLabel: '局限', enLabel: 'Limit', icon: '⚠️', color: '#d97706' },
	{ category: 'compare', zhLabel: '对比', enLabel: 'Baseline', icon: '🔗', color: '#7c3aed' },
	{ category: 'todo', zhLabel: '待办', enLabel: 'TODO', icon: '📌', color: '#e11d48' },
] as const;

const TAG_SYNONYMS: Readonly<Record<string, { category: BriefNoteTagCategory; color: string }>> = {
	'创新': { category: 'idea', color: '#0284c7' },
	'创新点': { category: 'idea', color: '#0284c7' },
	'核心': { category: 'idea', color: '#0284c7' },
	idea: { category: 'idea', color: '#0284c7' },
	novelty: { category: 'idea', color: '#0284c7' },
	'方法': { category: 'method', color: '#4f46e5' },
	'机制': { category: 'method', color: '#4f46e5' },
	method: { category: 'method', color: '#4f46e5' },
	'数据': { category: 'result', color: '#059669' },
	'指标': { category: 'result', color: '#059669' },
	'结论': { category: 'result', color: '#059669' },
	result: { category: 'result', color: '#059669' },
	metric: { category: 'result', color: '#059669' },
	'局限': { category: 'limit', color: '#d97706' },
	'问题': { category: 'limit', color: '#d97706' },
	'不足': { category: 'limit', color: '#d97706' },
	limit: { category: 'limit', color: '#d97706' },
	caveat: { category: 'limit', color: '#d97706' },
	'对比': { category: 'compare', color: '#7c3aed' },
	'基线': { category: 'compare', color: '#7c3aed' },
	'借鉴': { category: 'compare', color: '#7c3aed' },
	baseline: { category: 'compare', color: '#7c3aed' },
	compare: { category: 'compare', color: '#7c3aed' },
	'待办': { category: 'todo', color: '#e11d48' },
	'待读': { category: 'todo', color: '#e11d48' },
	'复现': { category: 'todo', color: '#e11d48' },
	todo: { category: 'todo', color: '#e11d48' },
};

export type BriefNoteSegment =
	| { readonly kind: 'tag'; readonly raw: string; readonly label: string; readonly category: BriefNoteTagCategory; readonly color: string }
	| { readonly kind: 'text'; readonly text: string };

export interface BriefNoteItemIdentity {
	readonly uid: string;
	readonly itemID: number;
	readonly libraryID: number;
	readonly groupID?: number;
	readonly itemKey?: string;
	readonly doi?: string;
	readonly titleYear?: string;
}

export function normalizeBriefNoteText(raw: string | null | undefined, maxLen = MAX_BRIEF_NOTE_LENGTH): string {
	const text = String(raw ?? '').replace(/\r\n?/g, '\n');
	if (!text.trim()) return '';
	const lines = text.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
	while (lines.length && !lines[0].trim()) lines.shift();
	while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
	const collapsed: string[] = [];
	let blankStreak = 0;
	for (const line of lines) {
		if (!line.trim()) {
			blankStreak += 1;
			if (blankStreak <= 1) collapsed.push('');
		} else {
			blankStreak = 0;
			collapsed.push(line);
		}
	}
	const joined = collapsed.join('\n');
	return joined.length > maxLen ? joined.slice(0, maxLen).replace(/[ \t]+$/g, '') : joined;
}

export function formatBriefNoteInlineSummary(raw: string | null | undefined): { summary: string; lineCount: number } {
	const norm = normalizeBriefNoteText(raw);
	if (!norm) return { summary: '', lineCount: 0 };
	const nonEmptyLines = norm.split('\n').map((l) => l.trim()).filter(Boolean);
	return {
		summary: nonEmptyLines.join(' · '),
		lineCount: nonEmptyLines.length,
	};
}

export function encodeRemarkForExtra(remark: string | null | undefined): string {
	const norm = normalizeBriefNoteText(remark);
	if (!norm) return '';
	const lines = norm.split('\n').map((line) =>
		line.replace(/\\(?=\\*⏎)/g, '\\\\').replace(/⏎/g, '\\⏎'),
	);
	return lines.join(` ${EXTRA_NEWLINE_GLYPH} `);
}

export function decodeRemarkFromExtra(encoded: string | null | undefined): string {
	const raw = String(encoded ?? '').trim();
	if (!raw) return '';
	if (!raw.includes(EXTRA_NEWLINE_GLYPH)) return normalizeBriefNoteText(raw);
	let out = '';
	let i = 0;
	while (i < raw.length) {
		if (raw[i] === '\\') {
			let slashes = 0;
			let j = i;
			while (j < raw.length && raw[j] === '\\') { slashes += 1; j += 1; }
			if (raw[j] === EXTRA_NEWLINE_GLYPH) {
				out += '\\'.repeat(Math.floor(slashes / 2));
				if (slashes % 2 === 1) {
					out += EXTRA_NEWLINE_GLYPH;
					i = j + 1;
					continue;
				}
				i = j;
				continue;
			}
		}
		if (raw[i] === ' ' && raw[i + 1] === EXTRA_NEWLINE_GLYPH && raw[i + 2] === ' ') {
			out += '\n';
			i += 3;
			continue;
		}
		if (raw[i] === EXTRA_NEWLINE_GLYPH) {
			out += '\n';
			i += 1;
			continue;
		}
		out += raw[i];
		i += 1;
	}
	return normalizeBriefNoteText(out);
}

export function parseBriefNoteSegments(text: string): BriefNoteSegment[] {
	if (!text) return [];
	const segments: BriefNoteSegment[] = [];
	const tagRe = /\[([^\[\]\r\n]{1,10})\]/g;
	let lastIdx = 0;
	let match: RegExpExecArray | null;
	while ((match = tagRe.exec(text)) !== null) {
		const inner = match[1].trim();
		// Avoid mistaking numeric citations like [1] or [1, 2] as semantic tags
		if (!inner || /^\d+(?:\s*[-,–]\s*\d+)*$/.test(inner)) continue;
		if (match.index > lastIdx) {
			segments.push({ kind: 'text', text: text.slice(lastIdx, match.index) });
		}
		const preset = TAG_SYNONYMS[inner.toLowerCase()] ?? TAG_SYNONYMS[inner];
		segments.push({
			kind: 'tag',
			raw: match[0],
			label: inner,
			category: preset?.category ?? 'custom',
			color: preset?.color ?? '#475569',
		});
		lastIdx = match.index + match[0].length;
	}
	if (lastIdx < text.length) {
		segments.push({ kind: 'text', text: text.slice(lastIdx) });
	}
	return segments;
}

export function normalizeDoiAnchor(raw: unknown): string {
	const s = String(raw ?? '').trim().toLowerCase()
		.replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
		.replace(/^doi:\s*/, '')
		.trim();
	return /^10\.\d{4,9}\/\S+$/.test(s) ? s : '';
}

export function normalizeTitleYearAnchor(title: unknown, date: unknown): string {
	const cleanTitle = String(title ?? '')
		.replace(/<[^>]+>/g, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, '')
		.slice(0, 80);
	if (cleanTitle.length < 6) return '';
	const year = extractFourDigitYear(String(date ?? ''));
	return year ? `${cleanTitle}|${year}` : cleanTitle;
}

export function buildBriefNoteItemIdentity(item: any, fallbackItemID = 0): BriefNoteItemIdentity {
	const itemID = Number(item?.id || fallbackItemID || 0);
	const libraryID = Number(item?.libraryID || 1);
	const itemKey = typeof item?.key === 'string' && /^[A-Za-z0-9]{4,16}$/.test(item.key.trim())
		? item.key.trim()
		: undefined;
	let groupID: number | undefined;
	if (libraryID > 1) {
		try {
			const gid = Number((globalThis as any).Zotero?.Groups?.getGroupIDFromLibraryID?.(libraryID) || 0);
			if (gid > 0) groupID = gid;
		} catch { /* offline or user library */ }
	}
	const uid = itemKey
		? (groupID ? `g${groupID}:${itemKey}` : libraryID === 1 ? `u:${itemKey}` : `l${libraryID}:${itemKey}`)
		: `item:${itemID}`;
	let doi: string | undefined;
	let titleYear: string | undefined;
	if (item && typeof item.getField === 'function') {
		try {
			const d = normalizeDoiAnchor(item.getField('DOI'));
			if (d) doi = d;
		} catch { /* field may not apply */ }
		try {
			const ty = normalizeTitleYearAnchor(item.getField('title'), item.getField('date'));
			if (ty) titleYear = ty;
		} catch { /* ignore */ }
	}
	return { uid, itemID, libraryID, groupID, itemKey, doi, titleYear };
}

export function extractReplacedItemKeys(item: any): string[] {
	if (!item || typeof item.getRelations !== 'function') return [];
	try {
		const rels = item.getRelations();
		const raw = rels?.['dc:replaces'];
		const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
		const keys: string[] = [];
		for (const uri of list) {
			const m = /\/items\/([A-Za-z0-9]{4,16})(?:$|[/?#])/.exec(String(uri || ''));
			if (m && !keys.includes(m[1])) keys.push(m[1]);
		}
		return keys;
	} catch {
		return [];
	}
}
