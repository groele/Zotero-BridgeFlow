export interface ActiveWikiLinkQuery {
	readonly startIndex: number;
	readonly cursorPos: number;
	readonly query: string;
}

export interface SearchableLinkCandidate {
	readonly tier: 'current' | 'sibling' | 'other';
	readonly itemKey: string;
	readonly annotationKey: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly colorLabel: string;
	readonly sourceLabel: string;
	readonly snippet: string;
}

/**
 * Finds an open `[[query` token ending right at the caret position without
 * crossing newlines or an already-closed `]]`.
 */
export function extractActiveWikiLinkQuery(value: string, rawCursorPos: number): ActiveWikiLinkQuery | null {
	const text = String(value || '');
	const cursorPos = Math.max(0, Math.min(text.length, Number.isFinite(rawCursorPos) ? Math.floor(rawCursorPos) : text.length));
	const before = text.slice(0, cursorPos);
	const startIndex = before.lastIndexOf('[[');
	if (startIndex < 0) return null;
	const afterOpen = before.slice(startIndex + 2);
	if (/[\r\n]/.test(afterOpen) || afterOpen.includes(']]') || afterOpen.includes('[')) return null;
	if (afterOpen.length > 64) return null;
	return { startIndex, cursorPos, query: afterOpen };
}

export function filterLinkCandidates<T extends SearchableLinkCandidate>(
	candidates: readonly T[],
	rawQuery: string,
	excludeCurrentKey?: string,
): T[] {
	const exclude = String(excludeCurrentKey || '').trim().toUpperCase();
	const tokens = String(rawQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
	const out: T[] = [];
	for (const cand of candidates) {
		if (exclude && cand.tier === 'current' && cand.annotationKey.toUpperCase() === exclude) continue;
		if (tokens.length) {
			const hay = `${cand.sourceLabel} p.${cand.pageLabel} ${cand.page} ${cand.colorLabel} ${cand.snippet} ${cand.annotationKey}`.toLowerCase();
			if (!tokens.every((tok) => hay.includes(tok))) continue;
		}
		out.push(cand);
	}
	return out;
}

export function replaceWikiLinkToken(
	value: string,
	startIndex: number,
	cursorPos: number,
	linkMd: string,
): { readonly nextValue: string; readonly nextCursor: number } {
	const text = String(value || '');
	const safeStart = Math.max(0, Math.min(text.length, startIndex));
	const safeEnd = Math.max(safeStart, Math.min(text.length, cursorPos));
	const before = text.slice(0, safeStart);
	const after = text.slice(safeEnd);
	const needsLeadingSpace = before.length > 0 && !/[\s(（[【]$/.test(before);
	const needsTrailingSpace = after.length > 0 && !/^[\s,.;:!?，。；：！？)）\]】]/.test(after);
	const insertion = `${needsLeadingSpace ? ' ' : ''}${linkMd.trim()}${needsTrailingSpace ? ' ' : ''}`;
	const nextValue = `${before}${insertion}${after}`;
	return { nextValue, nextCursor: before.length + insertion.length };
}
