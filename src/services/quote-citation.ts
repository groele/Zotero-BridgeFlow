import type { UnifiedClipboardService } from './clipboard-service.ts';
import type { CslFormattingEngine } from './csl-engine.ts';
import { getCachedPrimaryItemFields, normalizeToRegularItemAsync } from './item-resolution.ts';

export interface FormatQuoteCitationInput {
	readonly quoteText?: string;
	readonly commentText?: string;
	readonly citationText?: string;
	readonly pageLabel?: string;
	readonly markdownMode?: boolean;
}

export interface FormattedQuoteCitation {
	readonly text: string;
	readonly html: string;
}

function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function appendPageToInTextCitation(rawCitation: string, rawPage?: string): string {
	const cite = String(rawCitation || '').trim();
	const page = String(rawPage || '').replace(/^p\.?\s*/i, '').trim();
	if (!cite) return page ? `(p. ${page})` : '';
	if (!page) return cite;
	if (/\bp{1,2}\.?\s*\d/i.test(cite)) return cite;
	if (cite.startsWith('(') && cite.endsWith(')')) {
		return `${cite.slice(0, -1)}, p. ${page})`;
	}
	if (cite.startsWith('[') && cite.endsWith(']')) {
		return `${cite.slice(0, -1)}, p. ${page}]`;
	}
	return `${cite}, p. ${page}`;
}

export function buildQuoteWithCitation(input: FormatQuoteCitationInput): FormattedQuoteCitation {
	const quote = String(input.quoteText || '').replace(/\s+/g, ' ').trim();
	const comment = String(input.commentText || '').replace(/\s+/g, ' ').trim();
	const body = quote || comment;
	const cite = appendPageToInTextCitation(input.citationText || '', input.pageLabel);
	if (!body) {
		return { text: cite, html: cite ? `<span>${escapeHtml(cite)}</span>` : '' };
	}

	const hasSeparateComment = Boolean(quote && comment);
	if (input.markdownMode) {
		const lines = [`> ${body}${cite ? ` ${cite}` : ''}`];
		if (hasSeparateComment) lines.push(`> — ${comment}`);
		const text = lines.join('\n');
		return { text, html: '' };
	}

	const quotedText = quote ? `“${quote}”` : comment;
	const mainLine = cite ? `${quotedText} ${cite}` : quotedText;
	const text = hasSeparateComment ? `${mainLine}\n${comment}` : mainLine;
	const htmlMain = quote
		? `<blockquote>${escapeHtml(quote)}${cite ? ` <span>${escapeHtml(cite)}</span>` : ''}</blockquote>`
		: `<p>${escapeHtml(comment)}${cite ? ` <span>${escapeHtml(cite)}</span>` : ''}</p>`;
	const html = hasSeparateComment ? `${htmlMain}<p>${escapeHtml(comment)}</p>` : htmlMain;
	return { text, html };
}

export interface CopyQuoteWithCitationOptions {
	readonly itemOrID: unknown;
	readonly quoteText?: string;
	readonly commentText?: string;
	readonly pageLabel?: string;
	readonly markdownMode?: boolean;
	readonly csl?: CslFormattingEngine;
	readonly clipboard?: UnifiedClipboardService;
}

export async function copyQuoteWithCitation(opts: CopyQuoteWithCitationOptions): Promise<{
	readonly ok: boolean;
	readonly text: string;
}> {
	const zotero = (globalThis as { Zotero?: { Items?: { get?: (id: number) => unknown; getAsync?: (id: number) => Promise<unknown> }; Utilities?: { Internal?: { copyTextToClipboard?: (t: string) => void } } } }).Zotero;
	let rawItem = opts.itemOrID;
	if (typeof rawItem === 'number' && rawItem > 0) {
		rawItem = zotero?.Items?.get?.(rawItem)
			?? (zotero?.Items?.getAsync ? await zotero.Items.getAsync(rawItem).catch(() => null) : null);
	}
	const regularItem = rawItem ? ((await normalizeToRegularItemAsync(rawItem).catch(() => null)) || rawItem) : null;

	let citationText = '';
	if (regularItem && opts.csl) {
		try {
			const res = await opts.csl.formatItems([regularItem], { asCitation: true });
			citationText = String(res.text || '').trim();
		} catch { /* fallback below */ }
	}
	if (!citationText && regularItem) {
		const fields = getCachedPrimaryItemFields(regularItem);
		if (fields.creatorYear) citationText = `(${fields.creatorYear})`;
	}

	const formatted = buildQuoteWithCitation({
		quoteText: opts.quoteText,
		commentText: opts.commentText,
		citationText,
		pageLabel: opts.pageLabel,
		markdownMode: opts.markdownMode,
	});
	if (!formatted.text) return { ok: false, text: '' };

	if (opts.clipboard?.writePayload(formatted.html, formatted.text, Boolean(opts.markdownMode))) {
		return { ok: true, text: formatted.text };
	}
	try {
		const fallbackCopy = zotero?.Utilities?.Internal?.copyTextToClipboard;
		if (typeof fallbackCopy === 'function') {
			fallbackCopy(formatted.text);
			return { ok: true, text: formatted.text };
		}
	} catch { /* ignore */ }
	return { ok: false, text: formatted.text };
}
