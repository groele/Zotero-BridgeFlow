import { isChineseLocale } from '../../kernel/locale.ts';
import {
	normalizeHexColor,
	resolveColorLabel,
} from '../../services/annotation-utils.ts';
import type { MarginAnnotationItem } from '../../services/annotations/margin-layout.ts';
import {
	formatAnnotationLinkMarkdown,
	type AnnotationLinkRelation,
} from '../../services/annotations/annotation-link-parser.ts';
import { sanitizeMarginDisplayText } from '../../services/annotations/margin-text-sanitize.ts';
import {
	getHostReaders,
	isReaderClosedOrUninitialized,
} from '../../services/host/host-queries.ts';
import {
	extractAnnotationNormalizedRect,
	resolveGroupIdForLibrary,
	updateNativeAnnotation,
	type ReaderPdfSurface,
} from '../../services/host/reader-margin-adapter.ts';
import {
	filterLinkCandidates,
	replaceWikiLinkToken,
	type ActiveWikiLinkQuery,
} from './margin-link-query.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const SLASH_PICKER_ID = 'zbf-margin-slash-picker';

export type MarginLinkCandidateTier = 'current' | 'sibling' | 'other';

export interface MarginLinkCandidate {
	readonly tier: MarginLinkCandidateTier;
	readonly itemKey: string;
	readonly libraryID?: number;
	readonly annotationKey: string;
	readonly page: number;
	readonly pageLabel: string;
	readonly colorLabel: string;
	readonly sourceLabel: string;
	readonly snippet: string;
}

export interface MarginLinkPickerSession {
	update(token: ActiveWikiLinkQuery): void;
	handleKeydown(ev: KeyboardEvent): boolean;
	close(): void;
}

const RELATION_CYCLE: readonly AnnotationLinkRelation[] = ['related', 'supports', 'contradicts', 'explains'];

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
		const libraryID = Number(att?.libraryID || 0) || undefined;
		out.push({
			tier, itemKey, libraryID, annotationKey: key, page: pageIndex + 1, pageLabel,
			colorLabel: resolveColorLabel(color, semantics), sourceLabel,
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
	const zotero = (globalThis as { Zotero?: { Items?: { get?: (id: number) => any } } }).Zotero;
	const out: MarginLinkCandidate[] = [];
	const seenAttachmentIDs = new Set<number>([surface.attachmentID]);

	for (const item of currentItems) {
		out.push({
			tier: 'current', itemKey: surface.attachmentKey, annotationKey: item.key,
			page: item.pageIndex + 1, pageLabel: item.pageLabel, colorLabel: item.colorLabel,
			sourceLabel: '', snippet: sanitizeMarginDisplayText(item.comment || item.text).slice(0, 44),
		});
	}

	if (surface.parentItemID > 0 && zotero?.Items?.get) {
		const parentItem = zotero.Items.get(surface.parentItemID);
		const siblingIDs: number[] = typeof parentItem?.getAttachments === 'function'
			? (parentItem.getAttachments() || []) : [];
		for (const rawID of siblingIDs) {
			const attID = Number(rawID || 0);
			if (!attID || seenAttachmentIDs.has(attID)) continue;
			seenAttachmentIDs.add(attID);
			const sibAtt = zotero.Items.get(attID);
			const sibName = String(sibAtt?.attachmentFilename || sibAtt?.getField?.('title') || 'SI')
				.replace(/\.pdf$/i, '').slice(0, 20);
			out.push(...collectAttachmentAnnotations(sibAtt, 'sibling', sibName, semantics, 8));
		}
	}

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
	readonly token?: ActiveWikiLinkQuery;
	readonly setEditingKey: (key: string | null) => void;
	readonly scheduleRender: () => void;
	readonly onLinkInserted?: (nextValue: string) => void;
}): MarginLinkPickerSession | null {
	const { surface, ta, source, candidates } = opts;
	const doc = surface.primaryDoc;
	doc.getElementById(SLASH_PICKER_ID)?.remove();

	const basePool = filterLinkCandidates(candidates, '', source.key);
	if (!basePool.length) return null;

	const pop = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	pop.id = SLASH_PICKER_ID;
	pop.className = 'zbf-slash-picker';
	const rect = ta.getBoundingClientRect();
	const viewW = doc.defaultView?.innerWidth || 1000;
	const viewH = doc.defaultView?.innerHeight || 720;
	pop.style.left = `${Math.round(Math.max(10, Math.min(rect.left, viewW - 324)))}px`;
	pop.style.top = `${Math.round(rect.bottom + 240 <= viewH ? rect.bottom + 4 : Math.max(10, rect.top - 234))}px`;

	let selectedRelation: AnnotationLinkRelation = 'related';
	let activeToken: ActiveWikiLinkQuery = opts.token ?? {
		startIndex: Math.max(0, ta.value.length - 2),
		cursorPos: ta.value.length,
		query: '',
	};
	let visibleItems: MarginLinkCandidate[] = [];
	let optionButtons: HTMLButtonElement[] = [];
	let activeIdx = 0;

	const relBar = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	relBar.className = 'zbf-slash-rels';
	const relButtons: HTMLButtonElement[] = [];

	const syncRelButtons = () => {
		for (const btn of relButtons) {
			if (btn.getAttribute('data-rel') === selectedRelation) btn.setAttribute('data-active', 'true');
			else btn.removeAttribute('data-active');
		}
	};

	for (const relOpt of getRelationOptions(doc)) {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-slash-rel-pill';
		btn.setAttribute('data-rel', relOpt.value);
		btn.textContent = relOpt.label;
		btn.addEventListener('mousedown', (ev) => {
			ev.preventDefault();
			selectedRelation = relOpt.value;
			syncRelButtons();
		});
		relButtons.push(btn);
		relBar.appendChild(btn);
	}
	syncRelButtons();

	const listWrap = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	listWrap.className = 'zbf-slash-list';
	const hint = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	hint.className = 'zbf-slash-hint';
	hint.textContent = isZhLocale(doc)
		? '继续输入筛选 · ↑↓ 选择 · Tab 切关系 · Enter 插入'
		: 'Type to filter · ↑↓ Pick · Tab Relation · Enter Insert';

	pop.append(relBar, listWrap, hint);

	const setActiveIdx = (next: number) => {
		if (!optionButtons.length) { activeIdx = 0; return; }
		const clamped = (next + optionButtons.length) % optionButtons.length;
		optionButtons[activeIdx]?.removeAttribute('data-active');
		activeIdx = clamped;
		optionButtons[activeIdx]?.setAttribute('data-active', 'true');
		optionButtons[activeIdx]?.scrollIntoView?.({ block: 'nearest' });
	};

	const commitCandidate = (target: MarginLinkCandidate) => {
		const labelBase = target.sourceLabel
			? `${target.sourceLabel} P.${target.pageLabel}`
			: `P.${target.pageLabel} ${target.colorLabel}`;
		const md = formatAnnotationLinkMarkdown({
			itemKey: target.itemKey,
			annotationKey: target.annotationKey,
			page: target.page,
			groupID: resolveGroupIdForLibrary(target.libraryID || surface.libraryID),
			relation: selectedRelation,
			label: labelBase,
		});
		const replaced = replaceWikiLinkToken(ta.value, activeToken.startIndex, activeToken.cursorPos, md);
		ta.value = replaced.nextValue;
		ta.focus?.();
		ta.setSelectionRange?.(replaced.nextCursor, replaced.nextCursor);
		close();
		opts.onLinkInserted?.(replaced.nextValue);
		void updateNativeAnnotation(source.id, { comment: replaced.nextValue });
	};

	const renderCandidates = () => {
		listWrap.textContent = '';
		visibleItems = [];
		optionButtons = [];
		const matched = filterLinkCandidates(basePool, activeToken.query);
		if (!matched.length) {
			const empty = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			empty.className = 'zbf-slash-empty';
			empty.textContent = isZhLocale(doc) ? '无匹配批注，请调整关键词' : 'No matching annotations';
			listWrap.appendChild(empty);
			activeIdx = 0;
			return;
		}
		for (const group of getTierHeaders(doc)) {
			const items = matched.filter((c) => c.tier === group.tier).slice(0, group.limit);
			if (!items.length) continue;
			const hdr = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			hdr.className = 'zbf-slash-group';
			hdr.textContent = group.title;
			listWrap.appendChild(hdr);
			for (const target of items) {
				const idx = visibleItems.length;
				visibleItems.push(target);
				const opt = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
				opt.type = 'button';
				opt.className = 'zbf-slash-opt';
				const prefix = target.sourceLabel
					? `[${target.sourceLabel}] P.${target.pageLabel}`
					: `P.${target.pageLabel} ${target.colorLabel}`;
				opt.textContent = `${prefix} · ${target.snippet || target.annotationKey}`;
				opt.addEventListener('mouseenter', () => setActiveIdx(idx));
				opt.addEventListener('mousedown', (ev) => {
					ev.preventDefault();
					commitCandidate(target);
				});
				optionButtons.push(opt);
				listWrap.appendChild(opt);
			}
		}
		activeIdx = 0;
		if (optionButtons.length) optionButtons[0].setAttribute('data-active', 'true');
	};

	const close = () => { pop.remove(); };
	renderCandidates();
	(doc.body || doc.documentElement)?.appendChild(pop);

	return {
		update(nextToken: ActiveWikiLinkQuery) {
			activeToken = nextToken;
			if (!pop.isConnected) (doc.body || doc.documentElement)?.appendChild(pop);
			renderCandidates();
		},
		handleKeydown(ev: KeyboardEvent): boolean {
			if (!pop.isConnected) return false;
			if (ev.key === 'ArrowDown') { ev.preventDefault(); setActiveIdx(activeIdx + 1); return true; }
			if (ev.key === 'ArrowUp') { ev.preventDefault(); setActiveIdx(activeIdx - 1); return true; }
			if (ev.key === 'Tab') {
				ev.preventDefault();
				const idx = RELATION_CYCLE.indexOf(selectedRelation);
				selectedRelation = RELATION_CYCLE[(idx + 1) % RELATION_CYCLE.length];
				syncRelButtons();
				return true;
			}
			if (ev.key === 'Enter' && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
				const picked = visibleItems[activeIdx];
				if (picked) { ev.preventDefault(); commitCandidate(picked); return true; }
			}
			if (ev.key === 'Escape') { ev.preventDefault(); close(); return true; }
			return false;
		},
		close,
	};
}
