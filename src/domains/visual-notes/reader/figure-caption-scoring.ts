export interface GroupedPdfLine {
	readonly x: number;
	readonly endX: number;
	readonly y: number;
	readonly text: string;
	readonly fontSize: number;
	readonly firstFont: string;
	readonly hasFontSwitch: boolean;
}

const INLINE_PREDICATE_RE = /^(?:shows?|showed|shown|illustrates?|illustrated|depicts?|depicted|presents?|presented|displays?|displayed|demonstrates?|demonstrated|reveals?|revealed|indicates?|indicated|confirms?|confirmed|compares?|compared|summarizes?|summarized|lists?|listed|plots?|plotted|gives?|given|provides?|provided|highlights?|highlighted|describes?|described|represents?|represented|corresponds?|exhibits?|exhibited|suggests?|suggested|implies?|proves?|verifies?|verified|is|are|was|were|has|have|had|can|could|may|might|will|would|should|and|or|nor|but|as|in|on|at|to|for|from|with|by|of|vs\.?|versus|where|which|that)\b/i;

const CJK_PREDICATE_RE = /^(?:显示|表明|所示|给出|展示|说明|可见|可以|描述|表示|对比|比较|列出|为|是|中|的|和|与|及|在|从|并)/;
const LEADING_SUBPANEL_RE = /^(?:\([a-z0-9,\s–—\-~]{1,9}\)|[a-z]\))\s*/i;
const SUBPANEL_RANGE_RE = /^\([a-z]\s*[–—\-~,]\s*[a-z]\)/i;
const PREV_LINE_CONNECTOR_RE = /(?:[,;—\-]|\b(?:in|of|from|see|as|at|with|by|to|and|or|the|a|an|into|on|for|than|that|shown|plotted|listed|given|depicted|illustrated|presented|summarized|reported|using|via|through|between|after|before|during|under))\s*$/i;
const EXPLICIT_DELIM_RE = /[:：.|—\-]/;
const BOLD_FONT_RE = /bold|bd|medi|demi|black|heavy|-b\b/i;

export function findPrevSameColumnLine(
	lines: readonly GroupedPdfLine[],
	index: number,
): GroupedPdfLine | null {
	const cur = lines[index];
	for (let j = index - 1; j >= 0; j--) {
		const prev = lines[j];
		const dy = prev.y - cur.y;
		if (dy > 32) break;
		if (dy >= 4 && Math.abs(prev.x - cur.x) <= 28) return prev;
	}
	return null;
}

export function scoreCaptionCandidate(params: {
	readonly line: GroupedPdfLine;
	readonly rawNum: string;
	readonly delimiter: string;
	readonly caption: string;
	readonly standaloneHeader?: boolean;
	readonly prevSameCol: GroupedPdfLine | null;
	readonly medianFontSize: number;
}): number {
	const { line, rawNum, delimiter, caption, standaloneHeader, prevSameCol, medianFontSize } = params;
	const hasExplicitDelim = EXPLICIT_DELIM_RE.test(delimiter);
	const trimmed = caption.trim();

	// 1. Require either non-empty caption text or an explicit colon
	if (!trimmed && !/[:：]/.test(delimiter)) return -1;

	// 2. Reject immediate closing punctuation or inline predicate verbs (e.g. "Fig. 1(a-c) shows...", "Table 1 lists...")
	if (/^[),.;\]\}]/.test(trimmed)) return -1;
	const afterSubpanel = trimmed.replace(LEADING_SUBPANEL_RE, '').trim();
	if (INLINE_PREDICATE_RE.test(trimmed) || (afterSubpanel && INLINE_PREDICATE_RE.test(afterSubpanel))) {
		return -1;
	}
	if (CJK_PREDICATE_RE.test(trimmed) || (afterSubpanel && CJK_PREDICATE_RE.test(afterSubpanel))) return -1;

	// 3. Without explicit punctuation (".", ":", "|", "-"), reject subfigure suffixes/ranges ("Fig. 1a ...", "Fig. 1(a-c) ...")
	const cjkLead = /^[图表算]/.test(line.text);
	if (!hasExplicitDelim && !standaloneHeader) {
		// Space-delimited captions ("Figure 1 Title", "图 1 标题") need a styling cue to differ from prose
		if (!(line.hasFontSwitch || BOLD_FONT_RE.test(line.firstFont) || cjkLead)) return -1;
		if (/\d[a-z]$/i.test(rawNum)) return -1;
		if (SUBPANEL_RANGE_RE.test(trimmed)) return -1;
	}

	// 4. Reject mid-paragraph wrapped sentence continuations ("...as shown in\nFig. 1. The device...")
	if (prevSameCol) {
		const dy = prevSameCol.y - line.y;
		if (dy <= 15.5 && PREV_LINE_CONNECTOR_RE.test(prevSameCol.text)) {
			return -1;
		}
		if (!hasExplicitDelim && dy <= 14.5) {
			return -1;
		}
	}

	let score = 0;
	if (hasExplicitDelim) score += 45;
	else if (standaloneHeader) score += 32;
	if (line.hasFontSwitch) score += 20;
	if (BOLD_FONT_RE.test(line.firstFont)) score += 18;
	if (cjkLead) score += 12;
	if (!prevSameCol || prevSameCol.y - line.y > 16.5) score += 24;
	if (medianFontSize > 0 && line.fontSize > 0 && line.fontSize < medianFontSize - 0.25) score += 12;
	if (/\([a-b]\)/i.test(trimmed)) score += 8;

	return score >= 30 ? score : -1;
}
