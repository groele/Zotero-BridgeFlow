import type { AnnotationLinkEdge, AnnotationLinkIndex } from './annotation-link-index.ts';
import {
	buildZoteroAnnotationUri,
	extractAnnotationLinks,
	type AnnotationLinkRelation,
	type ParsedAnnotationLink,
} from './annotation-link-parser.ts';

export interface AnnotationEvidenceSummary {
	readonly hasLinks: boolean;
	readonly outgoingCount: number;
	readonly backlinkCount: number;
	readonly supportsCount: number;
	readonly contradictsCount: number;
	readonly explainsCount: number;
	readonly outgoingLinks: readonly ParsedAnnotationLink[];
	readonly backlinks: readonly AnnotationLinkEdge[];
}

export interface RelationPillTheme {
	readonly border: string;
	readonly background: string;
	readonly color: string;
	readonly icon: string;
}

const RELATION_THEMES: Readonly<Record<AnnotationLinkRelation, RelationPillTheme>> = {
	supports: {
		border: '1px solid rgba(22,163,74,0.38)',
		background: 'rgba(34,197,94,0.13)',
		color: 'light-dark(#15803d, #86efac)',
		icon: '✓',
	},
	contradicts: {
		border: '1px solid rgba(220,38,38,0.38)',
		background: 'rgba(239,68,68,0.13)',
		color: 'light-dark(#b91c1c, #fca5a5)',
		icon: '⚡',
	},
	explains: {
		border: '1px solid rgba(124,58,237,0.38)',
		background: 'rgba(139,92,246,0.13)',
		color: 'light-dark(#6d28d9, #c4b5fd)',
		icon: '💡',
	},
	related: {
		border: '1px solid rgba(59,99,246,0.34)',
		background: 'rgba(59,99,246,0.12)',
		color: 'light-dark(#2563eb, #93c5fd)',
		icon: '🔗',
	},
};

export function resolveRelationPillTheme(relation: AnnotationLinkRelation): RelationPillTheme {
	return RELATION_THEMES[relation] || RELATION_THEMES.related;
}

export function summarizeAnnotationEvidence(
	comment: string,
	annotationKey?: string,
	index?: AnnotationLinkIndex,
): AnnotationEvidenceSummary {
	const outgoingLinks = extractAnnotationLinks(comment);
	const normalizedKey = String(annotationKey || '').trim().toUpperCase();
	const backlinks = normalizedKey && index ? index.getBacklinks(normalizedKey) : [];

	let supportsCount = 0;
	let contradictsCount = 0;
	let explainsCount = 0;

	const countRelation = (rel: AnnotationLinkRelation) => {
		if (rel === 'supports') supportsCount += 1;
		else if (rel === 'contradicts') contradictsCount += 1;
		else if (rel === 'explains') explainsCount += 1;
	};

	for (const link of outgoingLinks) countRelation(link.relation);
	for (const edge of backlinks) countRelation(edge.relation);

	const outgoingCount = outgoingLinks.length;
	const backlinkCount = backlinks.length;

	return {
		hasLinks: outgoingCount > 0 || backlinkCount > 0,
		outgoingCount,
		backlinkCount,
		supportsCount,
		contradictsCount,
		explainsCount,
		outgoingLinks,
		backlinks,
	};
}

export function formatEvidenceBadgeText(summary: AnnotationEvidenceSummary, zh: boolean): string {
	if (!summary.hasLinks) return '';
	const parts: string[] = [];
	if (summary.supportsCount > 0) {
		parts.push(zh ? `✓ ${summary.supportsCount} 支持` : `✓ ${summary.supportsCount} supports`);
	}
	if (summary.contradictsCount > 0) {
		parts.push(zh ? `⚡ ${summary.contradictsCount} 反驳` : `⚡ ${summary.contradictsCount} contradicts`);
	}
	if (summary.explainsCount > 0) {
		parts.push(zh ? `💡 ${summary.explainsCount} 解释` : `💡 ${summary.explainsCount} explains`);
	}
	if (!parts.length && summary.outgoingCount > 0) {
		parts.push(zh ? `🔗 ${summary.outgoingCount} 关联` : `🔗 ${summary.outgoingCount} linked`);
	}
	if (summary.backlinkCount > 0) {
		parts.push(
			zh
				? `↩ ${summary.backlinkCount} 反链`
				: `↩ ${summary.backlinkCount} ${summary.backlinkCount === 1 ? 'backlink' : 'backlinks'}`,
		);
	}
	return parts.join(' · ');
}

export function formatCompactEvidenceBadgeText(summary: AnnotationEvidenceSummary): string {
	if (!summary.hasLinks) return '';
	const parts: string[] = [];
	if (summary.supportsCount > 0) parts.push(`✓ ${summary.supportsCount}`);
	if (summary.contradictsCount > 0) parts.push(`⚡ ${summary.contradictsCount}`);
	if (summary.explainsCount > 0) parts.push(`💡 ${summary.explainsCount}`);
	if (!parts.length && summary.outgoingCount > 0) parts.push(`🔗 ${summary.outgoingCount}`);
	if (summary.backlinkCount > 0) parts.push(`↩ ${summary.backlinkCount}`);
	return parts.join(' · ');
}

export function buildBacklinkNavigationTarget(edge: AnnotationLinkEdge): ParsedAnnotationLink {
	const parsedPage = Number.parseInt(String(edge.fromPageLabel || ''), 10);
	const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : undefined;
	const itemKey = String(edge.fromAttachmentKey || '').trim().toUpperCase();
	const annotationKey = String(edge.fromKey || '').trim().toUpperCase() || undefined;
	const uri = buildZoteroAnnotationUri({ itemKey, page, annotationKey, kind: 'open-pdf' });
	const label = edge.fromSnippet
		? `${page ? `P.${page} · ` : ''}${edge.fromSnippet.slice(0, 28)}`
		: `${page ? `P.${page} · ` : ''}#${(annotationKey || itemKey).slice(0, 6)}`;
	return {
		raw: uri,
		uri,
		label,
		relation: edge.relation,
		kind: 'open-pdf',
		libraryScope: 'library',
		itemKey,
		page,
		annotationKey,
	};
}
