const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SAFE_INLINE_TAG_RE = /<(\/?)(sub|sup|i|em|b|strong|span)(?:\s[^<>]*)?(\/?)>/gi;
const MAX_NESTING_DEPTH = 4;

function normalizeInlineTag(rawTag: string): 'sub' | 'sup' | 'i' | 'b' | 'span' {
	const lower = rawTag.toLowerCase();
	if (lower === 'em') return 'i';
	if (lower === 'strong') return 'b';
	if (lower === 'sub' || lower === 'sup' || lower === 'i' || lower === 'b') return lower;
	return 'span';
}

/**
 * Strips allowlisted inline academic formatting tags (such as <sub>, <sup>, <i>, <b>, <span>)
 * while leaving all other text intact and never executing or parsing arbitrary HTML.
 */
export function toPlainTitleText(raw: string): string {
	const text = String(raw || '');
	if (!text.includes('<')) return text;
	return text.replace(SAFE_INLINE_TAG_RE, '');
}

/**
 * Truncates text that may contain allowlisted inline markup by visible character count,
 * never cutting inside a tag and always closing open allowlisted tags cleanly.
 */
export function truncateSafeInlineMarkup(raw: string, maxChars: number): string {
	const text = String(raw || '');
	if (maxChars <= 0) return '';
	const plain = toPlainTitleText(text);
	if (plain.length <= maxChars) return text;
	const keepChars = Math.max(1, maxChars - 2);
	if (!text.includes('<')) return `${text.slice(0, keepChars).trimEnd()}…`;

	let out = '';
	let visibleCount = 0;
	let lastIdx = 0;
	const openTags: Array<'sub' | 'sup' | 'i' | 'b'> = [];

	const appendTextChunk = (chunk: string): boolean => {
		if (!chunk) return false;
		const remaining = keepChars - visibleCount;
		if (chunk.length <= remaining) {
			out += chunk;
			visibleCount += chunk.length;
			return false;
		}
		out += chunk.slice(0, remaining).trimEnd();
		visibleCount = keepChars;
		return true;
	};

	let truncated = false;
	for (const match of text.matchAll(SAFE_INLINE_TAG_RE)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx && appendTextChunk(text.slice(lastIdx, idx))) {
			truncated = true;
			break;
		}
		const isClose = match[1] === '/';
		const isSelfClosing = match[3] === '/';
		const tag = normalizeInlineTag(match[2]);
		if (!isSelfClosing && tag !== 'span') {
			if (!isClose) {
				if (openTags.length < MAX_NESTING_DEPTH) {
					openTags.push(tag);
					out += `<${tag}>`;
				}
			} else {
				const foundIdx = openTags.lastIndexOf(tag);
				if (foundIdx >= 0) {
					while (openTags.length > foundIdx) {
						out += `</${openTags.pop()}>`;
					}
				}
			}
		}
		lastIdx = idx + match[0].length;
	}
	if (!truncated && lastIdx < text.length) {
		truncated = appendTextChunk(text.slice(lastIdx));
	}
	while (openTags.length > 0) {
		out += `</${openTags.pop()}>`;
	}
	return truncated ? `${out}…` : out;
}

/**
 * Safely appends academic titles containing allowlisted inline tags (e.g. MoS<sub>2</sub>)
 * into a DOM container without innerHTML or copying untrusted attributes.
 */
export function appendSafeInlineTitle(doc: Document, container: HTMLElement, raw: string): void {
	const text = String(raw || '');
	if (!text) return;
	if (!text.includes('<')) {
		if (typeof doc.createTextNode === 'function') container.appendChild(doc.createTextNode(text));
		else container.textContent = `${container.textContent || ''}${text}`;
		return;
	}
	if (typeof doc.createTextNode !== 'function') {
		container.textContent = `${container.textContent || ''}${toPlainTitleText(text)}`;
		return;
	}

	const stack: Array<{ tag: string; node: HTMLElement }> = [{ tag: '', node: container }];
	let lastIdx = 0;
	for (const match of text.matchAll(SAFE_INLINE_TAG_RE)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx) {
			stack[stack.length - 1].node.appendChild(doc.createTextNode(text.slice(lastIdx, idx)));
		}
		const isClose = match[1] === '/';
		const isSelfClosing = match[3] === '/';
		const tag = normalizeInlineTag(match[2]);
		if (!isSelfClosing && tag !== 'span') {
			if (!isClose) {
				if (stack.length - 1 < MAX_NESTING_DEPTH) {
					const el = doc.createElementNS(HTML_NS, tag) as HTMLElement;
					stack[stack.length - 1].node.appendChild(el);
					stack.push({ tag, node: el });
				}
			} else {
				let foundIdx = -1;
				for (let i = stack.length - 1; i >= 1; i--) {
					if (stack[i].tag === tag) {
						foundIdx = i;
						break;
					}
				}
				if (foundIdx >= 1) stack.length = foundIdx;
			}
		}
		lastIdx = idx + match[0].length;
	}
	if (lastIdx < text.length) {
		stack[stack.length - 1].node.appendChild(doc.createTextNode(text.slice(lastIdx)));
	}
}

export function renderSafeInlineTitle(doc: Document, container: HTMLElement, raw: string): void {
	if (typeof container.replaceChildren === 'function') container.replaceChildren();
	else container.textContent = '';
	appendSafeInlineTitle(doc, container, raw);
}
