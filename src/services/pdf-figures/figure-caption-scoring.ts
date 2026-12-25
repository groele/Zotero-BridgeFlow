export interface GroupedPdfLine {
	readonly x: number;
	readonly endX: number;
	readonly y: number;
	readonly text: string;
	readonly fontSize: number;
	readonly firstFont: string;
	readonly hasFontSwitch: boolean;
	readonly rotated?: boolean;
}

const INLINE_PREDICATE_RE = /^(?:shows?|showed|shown|illustrates?|illustrated|depicts?|depicted|presents?|presented|displays?|displayed|demonstrates?|demonstrated|reveals?|revealed|indicates?|indicated|confirms?|confirmed|compares?|compared|summarizes?|summarized|summarises?|summarised|lists?|listed|plots?|plotted|gives?|given|provides?|provided|highlights?|highlighted|describes?|described|represents?|represented|corresponds?|exhibits?|exhibited|suggests?|suggested|implies?|proves?|verifies?|verified|visualizes?|visualized|characterizes?|characterized|quantifies?|quantified|captures?|captured|is|are|was|were|has|have|had|can|could|may|might|will|would|should|and|or|nor|but|as|in|on|at|to|for|from|with|by|of|vs\.?|versus|where|which|that)\b/i;

const CJK_PREDICATE_RE = /^(?:显示|表明|所示|给出|展示|说明了|可见|可以|描述了|表示|对比了|比较了|列出|给出了|展示了|反映了|体现了|呈现了|汇总了|统计了|相关数据|为|是|的|及|并|中(?:[，,、。的所给显表可列描展]|能够)|[幅个张项处篇页种条](?:[，,。、\s]|$))/;
const LEADING_SUBPANEL_RE = /^(?:\([a-z0-9,\s–—\-~]{1,9}\)|[a-z]\))\s*/i;
// Treat "(a) and (c)" as one lead. Only consume a conjunction between actual panel labels.
const PANEL = String.raw`[（(]\s*(?:[a-z]|\d{1,2}|[ivx]{2,4})\s*[）)]`;
const PANEL_LIST_RE = new RegExp(
	String.raw`^${PANEL}(?:\s*(?:[,，、]\s*(?:and|和|与|及)?|and|和|与|及|&|[–—-])\s*${PANEL}){1,12}\s*[:：.—-]?\s*`, 'i',
);

export function stripCoordinatedPanels(text: string): string {
	return text.replace(PANEL_LIST_RE, '');
}

const SUBPANEL_RANGE_RE = /^\([a-z]\s*[–—\-~,]\s*[a-z]\)/i;
const PREV_LINE_CONNECTOR_RE = /(?:[,;—\-]|\b(?:in|of|from|see|as|at|with|by|to|and|or|the|a|an|into|on|for|than|that|shown|plotted|listed|given|depicted|illustrated|presented|summarized|reported|using|via|through|between|after|before|during|under|supplementary|supplemental|supporting|extended|data|appendix|section|sec\.?|eq\.?|ref\.?|refs\.?|cf\.?))\s*$/i;
const EXPLICIT_DELIM_RE = /[:：.|—\-]/;
const BOLD_FONT_RE = /bold|bd|medi|demi|black|heavy|-b\b/i;

export function findPrevSameColumnLine(
	lines: readonly GroupedPdfLine[],
	index: number,
): GroupedPdfLine | null {
	const cur = lines[index];
	for (let j = index - 1; j >= 0; j--) {
		const prev = lines[j];
		if (Boolean(prev.rotated) !== Boolean(cur.rotated)) continue;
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
	readonly dominantFont?: string;
}): number {
	const { line, rawNum, delimiter, caption, standaloneHeader, prevSameCol, medianFontSize, dominantFont } = params;
	const hasExplicitDelim = EXPLICIT_DELIM_RE.test(delimiter);
	const trimmed = caption.trim();

	// 1. Require either non-empty caption text or an explicit colon
	if (!trimmed && !/[:：]/.test(delimiter)) return -1;

	// 2. Reject immediate closing punctuation or inline predicate verbs (e.g. "Fig. 1(a-c) shows...", "Table 1 lists...")
	if (/^[),.;\]\}]/.test(trimmed)) return -1;
	const body = stripCoordinatedPanels(trimmed);
	// Without a heading boundary "Figure 2(a) and (b)" is usually a prose reference.
	if (body !== trimmed && (!body || (!hasExplicitDelim && !standaloneHeader))) return -1;
	const afterSubpanel = body === trimmed ? trimmed.replace(LEADING_SUBPANEL_RE, '').trim() : body;
	if (INLINE_PREDICATE_RE.test(trimmed) || (afterSubpanel && INLINE_PREDICATE_RE.test(afterSubpanel))) {
		return -1;
	}
	if (CJK_PREDICATE_RE.test(trimmed) || (afterSubpanel && CJK_PREDICATE_RE.test(afterSubpanel))) return -1;

	const cjkLead = /^(?:附?[图表]|算法)/.test(line.text);
	const hasDistinctFont = Boolean(dominantFont && line.firstFont && line.firstFont !== dominantFont);
	const isSmallerFont = medianFontSize > 0 && line.fontSize > 0 && line.fontSize < medianFontSize - 0.25;
	const hasFontCue = line.hasFontSwitch || BOLD_FONT_RE.test(line.firstFont) || hasDistinctFont;
	const isSubpanelNum = /\d[a-z]$/.test(rawNum);

	// 3. Subfigure suffixes ("Fig. 1a", "Fig. 2a. Scale bar...") and unpunctuated space-delimited captions
	if (isSubpanelNum && (!hasFontCue || (prevSameCol && prevSameCol.y - line.y <= Math.max(16, line.fontSize * 1.9)))) {
		return -1;
	}
	if (!hasExplicitDelim && !standaloneHeader) {
		const isolatedSmaller = isSmallerFont && (!prevSameCol || prevSameCol.y - line.y > 16.5);
		if (!(hasFontCue || isolatedSmaller || cjkLead)) return -1;
		if (/\d[a-z]$/i.test(rawNum)) return -1;
		if (SUBPANEL_RANGE_RE.test(trimmed)) return -1;
	}

	// 4. Reject mid-paragraph wrapped sentence continuations ("...as shown in\nFig. 1. The device...")
	if (prevSameCol) {
		const dy = prevSameCol.y - line.y;
		const wrapped = dy <= Math.max(15.5, line.fontSize * 2.5) && /\d[a-z]$/i.test(rawNum);
		if ((dy <= 15.5 || wrapped) && PREV_LINE_CONNECTOR_RE.test(prevSameCol.text)) {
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
	else if (hasDistinctFont) score += 14;
	if (cjkLead) score += 12;
	if (!prevSameCol || prevSameCol.y - line.y > 16.5) score += 24;
	if (isSmallerFont) score += 12;
	if (/\([a-b]\)/i.test(trimmed)) score += 8;

	return score >= 30 ? score : -1;
}
