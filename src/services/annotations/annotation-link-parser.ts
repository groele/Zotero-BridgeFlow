export type AnnotationLinkRelation = 'related' | 'supports' | 'contradicts' | 'explains';

export interface ParsedAnnotationLink {
	readonly raw: string;
	readonly uri: string;
	readonly label: string;
	readonly relation: AnnotationLinkRelation;
	readonly kind: 'open-pdf' | 'select';
	readonly libraryScope: 'library' | 'group';
	readonly groupID?: number;
	readonly itemKey: string;
	readonly page?: number;
	readonly annotationKey?: string;
}

export type CommentSegment =
	| { readonly kind: 'text'; readonly text: string }
	| { readonly kind: 'link'; readonly link: ParsedAnnotationLink };

const MD_LINK_RE = /\[([^\]]{1,120})\]\((zotero:\/\/(?:open-pdf|select)\/[^\s)]+)\)/gi;
const BARE_URI_RE = /(zotero:\/\/(?:open-pdf|select)\/[^\s<>"')\]}]+)/gi;

function inferRelationFromLabel(label: string): AnnotationLinkRelation {
	const lower = label.toLowerCase();
	if (/\bcontradict|\brefute|\boppose|反驳|冲突|质疑/.test(lower)) return 'contradicts';
	if (/\bsupport|\bconfirm|\bverify|\bevidence|支持|印证|验证|呼应/.test(lower)) return 'supports';
	if (/\bexplain|\bdetail|\bmethod|\bnote|补充|解释|详述/.test(lower)) return 'explains';
	return 'related';
}

export function parseZoteroUri(uri: string, customLabel?: string): ParsedAnnotationLink | null {
	const clean = String(uri || '').trim();
	const m = /^zotero:\/\/(open-pdf|select)\/(library|groups\/(\d+))\/items\/([A-Z0-9]{4,16})(?:\?([^#\s]+))?$/i.exec(clean);
	if (!m) return null;

	const kind = m[1].toLowerCase() as 'open-pdf' | 'select';
	const libraryScope = m[2].toLowerCase() === 'library' ? 'library' : 'group';
	const groupID = m[3] ? Number(m[3]) : undefined;
	const itemKey = m[4].toUpperCase();
	const queryStr = m[5] || '';

	let page: number | undefined;
	let annotationKey: string | undefined;
	if (queryStr) {
		for (const part of queryStr.split('&')) {
			const eq = part.indexOf('=');
			const k = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase();
			const rawVal = eq >= 0 ? part.slice(eq + 1).trim() : '';
			let v = rawVal;
			if (rawVal) {
				try { v = decodeURIComponent(rawVal); } catch { v = rawVal; }
			}
			if (k === 'page') {
				const n = Number.parseInt(v, 10);
				if (Number.isFinite(n) && n > 0) page = n;
			} else if (k === 'annotation' && /^[A-Z0-9]{4,16}$/i.test(v)) {
				annotationKey = v.toUpperCase();
			}
		}
	}

	const fallbackLabel = annotationKey
		? `${page ? `P.${page} · ` : ''}#${annotationKey.slice(0, 6)}`
		: (page ? `${itemKey} · P.${page}` : itemKey);
	const label = String(customLabel || '').trim() || fallbackLabel;

	return {
		raw: customLabel ? `[${label}](${clean})` : clean,
		uri: clean,
		label,
		relation: inferRelationFromLabel(label),
		kind,
		libraryScope,
		groupID,
		itemKey,
		page,
		annotationKey,
	};
}

export function tokenizeAnnotationComment(comment: string): readonly CommentSegment[] {
	const text = String(comment || '');
	if (!text || !text.includes('zotero://')) {
		return text ? [{ kind: 'text', text }] : [];
	}

	const matches: Array<{ start: number; end: number; link: ParsedAnnotationLink }> = [];
	const occupied = (start: number, end: number) =>
		matches.some((m) => start < m.end && end > m.start);

	for (const m of text.matchAll(MD_LINK_RE)) {
		const start = m.index ?? 0;
		const end = start + m[0].length;
		const parsed = parseZoteroUri(m[2], m[1]);
		if (parsed) matches.push({ start, end, link: parsed });
	}
	for (const m of text.matchAll(BARE_URI_RE)) {
		const start = m.index ?? 0;
		const end = start + m[0].length;
		if (occupied(start, end)) continue;
		const parsed = parseZoteroUri(m[1]);
		if (parsed) matches.push({ start, end, link: parsed });
	}

	if (!matches.length) return [{ kind: 'text', text }];
	matches.sort((a, b) => a.start - b.start);

	const segments: CommentSegment[] = [];
	let cursor = 0;
	for (const hit of matches) {
		if (hit.start > cursor) {
			segments.push({ kind: 'text', text: text.slice(cursor, hit.start) });
		}
		segments.push({ kind: 'link', link: hit.link });
		cursor = hit.end;
	}
	if (cursor < text.length) {
		segments.push({ kind: 'text', text: text.slice(cursor) });
	}
	return segments;
}

export function extractAnnotationLinks(comment: string): readonly ParsedAnnotationLink[] {
	const out: ParsedAnnotationLink[] = [];
	const seen = new Set<string>();
	for (const seg of tokenizeAnnotationComment(comment)) {
		if (seg.kind !== 'link') continue;
		const dedupKey = `${seg.link.itemKey}:${seg.link.annotationKey || ''}:${seg.link.page || 0}`;
		if (seen.has(dedupKey)) continue;
		seen.add(dedupKey);
		out.push(seg.link);
	}
	return out;
}

export function buildZoteroAnnotationUri(opts: {
	readonly itemKey: string;
	readonly page?: number;
	readonly annotationKey?: string;
	readonly groupID?: number;
	readonly kind?: 'open-pdf' | 'select';
}): string {
	const scope = opts.groupID && opts.groupID > 0 ? `groups/${opts.groupID}` : 'library';
	const kind = opts.kind || 'open-pdf';
	const base = `zotero://${kind}/${scope}/items/${String(opts.itemKey || '').trim().toUpperCase()}`;
	if (kind === 'select') return base;
	const params: string[] = [];
	if (opts.page && opts.page > 0) params.push(`page=${Math.floor(opts.page)}`);
	if (opts.annotationKey) params.push(`annotation=${String(opts.annotationKey).trim().toUpperCase()}`);
	return params.length ? `${base}?${params.join('&')}` : base;
}

export function formatAnnotationLinkMarkdown(opts: {
	readonly itemKey: string;
	readonly label: string;
	readonly relation?: AnnotationLinkRelation;
	readonly page?: number;
	readonly annotationKey?: string;
	readonly groupID?: number;
}): string {
	const uri = buildZoteroAnnotationUri(opts);
	const relPrefix = opts.relation === 'supports'
		? 'Supports · '
		: opts.relation === 'contradicts'
			? 'Contradicts · '
			: opts.relation === 'explains'
				? 'Explains · '
				: '';
	const cleanLabel = String(opts.label || '').replace(/[\[\]]/g, '').trim() || opts.itemKey;
	const finalLabel = relPrefix && !cleanLabel.toLowerCase().startsWith(relPrefix.toLowerCase().slice(0, 6))
		? `${relPrefix}${cleanLabel}`
		: cleanLabel;
	return `[${finalLabel}](${uri})`;
}

export function appendLinkToComment(comment: string, linkMarkdown: string): string {
	const trimmed = String(comment || '').trimEnd();
	if (!trimmed) return linkMarkdown;
	if (trimmed.includes(linkMarkdown)) return trimmed;
	return `${trimmed}\n${linkMarkdown}`;
}
