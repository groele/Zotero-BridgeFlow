const PUA_AND_ZERO_WIDTH_RE = /[\uE000-\uF8FF\u200B-\u200D\uFEFF\uFFFC]/g;
const TRANSLATE_PLACEHOLDER_RE = /\u{1F524}/gu;
const TRAILING_SPACES_RE = /[ \t]+$/gm;
const EXCESS_BLANK_LINES_RE = /\n{3,}/g;

/**
 * Pure display-time sanitization for PDF margin comments.
 * Never mutates stored Zotero annotation data.
 */
export function sanitizeMarginDisplayText(raw: string): string {
	const input = String(raw ?? '');
	if (!input) return '';
	return input
		.replace(/\r\n?/g, '\n')
		.replace(PUA_AND_ZERO_WIDTH_RE, '')
		.replace(TRANSLATE_PLACEHOLDER_RE, '')
		.replace(TRAILING_SPACES_RE, '')
		.replace(EXCESS_BLANK_LINES_RE, '\n\n')
		.trim();
}

/**
 * Suggests default 4-line collapse when comment is longer than 110 chars or spans > 4 lines.
 */
export function shouldCollapseMarginComment(text: string): boolean {
	const clean = String(text ?? '').trim();
	if (!clean) return false;
	if (clean.length > 110) return true;
	return clean.split(/\r?\n/).length > 4;
}
