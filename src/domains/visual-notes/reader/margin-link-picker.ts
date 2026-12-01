import { isChineseLocale } from '../../../kernel/locale.ts';
import {
	normalizeHexColor,
	resolveColorLabel,
} from '../../../services/annotation-utils.ts';
import type { MarginAnnotationItem } from '../../../services/annotations/margin-layout.ts';
import {
	appendLinkToComment,
	formatAnnotationLinkMarkdown,
	type AnnotationLinkRelation,
} from '../../../services/annotations/annotation-link-parser.ts';
import { sanitizeMarginDisplayText } from '../../../services/annotations/margin-text-sanitize.ts';
import {
	getHostReaders,
	isReaderClosedOrUninitialized,
} from '../../../services/host/host-queries.ts';
import {
	extractAnnotationNormalizedRect,
	resolveGroupIdForLibrary,
	updateNativeAnnotation,
	type ReaderPdfSurface,
} from '../../../services/host/reader-margin-adapter.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const SLASH_PICKER_ID = 'zbf-margin-slash-picker';

export type MarginLinkCandidateTier = 'current' | 'sibling' | 'other';

export interface MarginLinkCandidate {
	readonly tier: MarginLinkCandidateTier;
	readonly itemKey: string;
	readonly annotationKey: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly colorLabel: string;
	readonly sourceLabel: string;
	readonly snippet: string;
}

function isZhLocale(doc?: Document | null): boolean {
	return isChineseLocale(doc);
}

function getRelationOptions(doc?: Document | null): ReadonlyArray<{ readonly value: AnnotationLinkRelation; readonly label: string }> {
	const zh = isZhLocale(doc);
	return [
		{ value: 'related', label: zh ? '关联' : 'Related' },
		{ value: 'supports', label: '✓ Supports' },
		{ value: 'contradicts', label: '⚡ Contradicts' },
		{ value: 'explains', label: 'ℹ Explains' },
	];
}

function getTierHeaders(doc?: Document | null): ReadonlyArray<{ readonly tier: MarginLinkCandidateTier; readonly title: string; readonly limit: number }> {
	const zh = isZhLocale(doc);
	return [
		{ tier: 'current', title: zh ? '当前文档' : 'Current PDF', limit: 8 },
		{ tier: 'sibling', title: zh ? '补充材料 (SI)' : 'Sibling / SI', limit: 8 },
		{ tier: 'other', title: zh ? '其他批注' : 'Other open PDFs', limit: 8 },
	];
}

function collectAttachmentAnnotations(
	att: any,
	tier: MarginLinkCandidateTier,
	sourceLabel: string,
	semantics: Readonly<Record<string, string>>,
	limit: number,
): MarginLinkCandidate[] {
	if (!att || att.deleted || typeof att.getAnnotations !== 'function') return [];
	const itemKey = String(att.key || '').trim().toUpperCase();
	if (!itemKey) return [];
	const out: MarginLinkCandidate[] = [];
	for (const ann of att.getAnnotations() || []) {
		if (out.length >= limit) break;
		if (!ann || ann.deleted) continue;
		const key = String(ann.key || '').trim().toUpperCase();
		if (!key) continue;
		const rawBody = String(ann.annotationComment || ann.annotationText || '').trim();
		if (!rawBody) continue;
		const pos = extractAnnotationNormalizedRect(ann);
		const pageIndex = pos?.pageIndex ?? 0;
		const pageLabel = String(ann.annotationPageLabel || pageIndex + 1);
		const color = normalizeHexColor(ann.annotationColor) || '#ffd400';
		out.push({
			tier,
			itemKey,
			annotationKey: key,
			page: pageIndex + 1,
			pageLabel,
			colorLabel: resolveColorLabel(color, semantics),
			sourceLabel,
			snippet: sanitizeMarginDisplayText(rawBody).slice(0, 44),
		});
	}
	return out;
}

export function collectThreeTierLinkCandidates(
	surface: ReaderPdfSurface,
	currentItems: readonly MarginAnnotationItem[],
	semantics: Readonly<Record<string, string>>,
): readonly MarginLinkCandidate[] {
	const zotero = (globalThis as any).Zotero;
	const out: MarginLinkCandidate[] = [];
	const seenAttachmentIDs = new Set<number>([surface.attachmentID]);

	// Tier 1: current PDF annotations
	for (const item of currentItems) {
		out.push({
			tier: 'current',
			itemKey: surface.attachmentKey,
			annotationKey: item.key,
			page: item.pageIndex + 1,
			pageLabel: item.pageLabel,
			colorLabel: item.colorLabel,
			sourceLabel: '',
			snippet: sanitizeMarginDisplayText(item.comment || item.text).slice(0, 44),
		});
	}

	// Tier 2: sibling attachments under the same parent item (e.g. SI / widened margin PDF)
	if (surface.parentItemID > 0 && zotero?.Items?.get) {
		const parentItem = zotero.Items.get(surface.parentItemID);
		const siblingIDs: number[] = typeof parentItem?.getAttachments === 'function'
			? (parentItem.getAttachments() || [])
			: [];
		for (const rawID of siblingIDs) {
			const attID = Number(rawID || 0);
			if (!attID || seenAttachmentIDs.has(attID)) continue;
			seenAttachmentIDs.add(attID);
			const sibAtt = zotero.Items.get(attID);
			const sibName = String(sibAtt?.attachmentFilename || sibAtt?.getField?.('title') || 'SI')
				.replace(/\.pdf$/i, '')
				.slice(0, 20);
			out.push(...collectAttachmentAnnotations(sibAtt, 'sibling', sibName, semantics, 8));
		}
	}

	// Tier 3: annotations from other open Reader tabs (via host-queries fence + public Zotero.Items)
	if (zotero?.Items?.get) {
		let otherAdded = 0;
		for (const reader of getHostReaders()) {
			if (otherAdded >= 12) break;
			if (isReaderClosedOrUninitialized(reader)) continue;
			const attID = Number(reader.itemID || 0);
			if (!attID || seenAttachmentIDs.has(attID)) continue;
			seenAttachmentIDs.add(attID);
			const otherAtt = zotero.Items.get(attID);
			if (!otherAtt || otherAtt.deleted) continue;
			const parentID = Number(otherAtt.parentItemID || 0);
			const parentTitle = parentID > 0 ? String(zotero.Items.get(parentID)?.getField?.('title') || '') : '';
			const label = (parentTitle || String(otherAtt.attachmentFilename || 'PDF')).replace(/\.pdf$/i, '').slice(0, 20);
			const found = collectAttachmentAnnotations(otherAtt, 'other', label, semantics, 6);
			out.push(...found);
			otherAdded += found.length;
		}
	}

	return out;
}

export function openMarginSlashPicker(opts: {
	readonly surface: ReaderPdfSurface;
	readonly ta: HTMLTextAreaElement;
	readonly source: MarginAnnotationItem;
	readonly candidates: readonly MarginLinkCandidate[];
	readonly setEditingKey: (key: string | null) => void;
	readonly scheduleRender: () => void;
}): void {
	const { surface, ta, source, candidates, setEditingKey, scheduleRender } = opts;
	const doc = surface.primaryDoc;
	doc.getElementById(SLASH_PICKER_ID)?.remove();

	const filtered = candidates.filter((c) => !(c.tier === 'current' && c.annotationKey === source.key));
	if (!filtered.length) return;

	const pop = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	pop.id = SLASH_PICKER_ID;
	pop.className = 'zbf-slash-picker';
	const rect = ta.getBoundingClientRect();
	const viewW = doc.defaultView?.innerWidth || 1000;
	const viewH = doc.defaultView?.innerHeight || 720;
	const left = Math.max(10, Math.min(rect.left, viewW - 306));
	const top = rect.bottom + 230 <= viewH
		? rect.bottom + 4
		: Math.max(10, rect.top - 224);
	pop.style.left = `${Math.round(left)}px`;
	pop.style.top = `${Math.round(top)}px`;

	let selectedRelation: AnnotationLinkRelation = 'related';
	const relBar = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	relBar.className = 'zbf-slash-rels';
	const relButtons: HTMLButtonElement[] = [];

	for (const relOpt of getRelationOptions(doc)) {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-slash-rel-pill';
		btn.setAttribute('data-rel', relOpt.value);
		if (relOpt.value === selectedRelation) btn.setAttribute('data-active', 'true');
		btn.textContent = relOpt.label;
		btn.addEventListener('mousedown', (ev) => {
			ev.preventDefault();
			selectedRelation = relOpt.value;
			for (const other of relButtons) {
				if (other === btn) other.setAttribute('data-active', 'true');
				else other.removeAttribute('data-active');
			}
		});
		relButtons.push(btn);
		relBar.appendChild(btn);
	}
	pop.appendChild(relBar);

	for (const group of getTierHeaders(doc)) {
		const items = filtered.filter((c) => c.tier === group.tier).slice(0, group.limit);
		if (!items.length) continue;
		const hdr = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		hdr.className = 'zbf-slash-group';
		hdr.textContent = group.title;
		pop.appendChild(hdr);

		for (const target of items) {
			const opt = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			opt.type = 'button';
			opt.className = 'zbf-slash-opt';
			const prefix = target.sourceLabel
				? `[${target.sourceLabel}] P.${target.pageLabel}`
				: `P.${target.pageLabel} ${target.colorLabel}`;
			opt.textContent = `${prefix} · ${target.snippet || target.annotationKey}`;
			opt.addEventListener('mousedown', (ev) => {
				ev.preventDefault();
				const labelBase = target.sourceLabel
					? `${target.sourceLabel} P.${target.pageLabel}`
					: `P.${target.pageLabel} ${target.colorLabel}`;
				const md = formatAnnotationLinkMarkdown({
					itemKey: target.itemKey,
					annotationKey: target.annotationKey,
					page: target.page,
					groupID: resolveGroupIdForLibrary(surface.libraryID),
					relation: selectedRelation,
					label: labelBase,
				});
				ta.value = appendLinkToComment(ta.value.slice(0, -2), md);
				pop.remove();
				setEditingKey(null);
				void updateNativeAnnotation(source.id, { comment: ta.value }).then(() => scheduleRender());
			});
			pop.appendChild(opt);
		}
	}

	(doc.body || doc.documentElement)?.appendChild(pop);
}
