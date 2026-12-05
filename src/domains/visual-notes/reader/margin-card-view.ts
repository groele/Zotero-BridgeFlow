import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import {
	normalizeHexColor,
	parseEnabledAnnotationColors,
} from '../../../services/annotation-utils.ts';
import type {
	MarginAnnotationItem,
	PositionedMarginCard,
} from '../../../services/annotations/margin-layout.ts';
import {
	buildZoteroAnnotationUri,
	formatAnnotationLinkMarkdown,
	parseZoteroUri,
	tokenizeAnnotationComment,
} from '../../../services/annotations/annotation-link-parser.ts';
import { getAnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import {
	sanitizeMarginDisplayText,
	shouldCollapseMarginComment,
} from '../../../services/annotations/margin-text-sanitize.ts';
import {
	navigateToParsedAnnotationLink,
	resolveGroupIdForLibrary,
	selectAnnotationInReader,
	updateNativeAnnotation,
	type ReaderPdfSurface,
} from '../../../services/host/reader-margin-adapter.ts';
import {
	highlightLeaderForKey,
	renderCommentSegmentsWithLinks,
} from './margin-peek-and-leaders.ts';
import {
	openMarginSlashPicker,
	SLASH_PICKER_ID,
	type MarginLinkCandidate,
} from './margin-link-picker.ts';

export { SLASH_PICKER_ID };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface MarginCardViewContext {
	readonly kernel: PluginKernel;
	readonly reader: any;
	readonly surface: ReaderPdfSurface;
	readonly layer: HTMLElement;
	readonly allItems: readonly MarginAnnotationItem[];
	readonly getLinkCandidates: () => readonly MarginLinkCandidate[];
	readonly editingKey: string | null;
	readonly setEditingKey: (key: string | null) => void;
	readonly scheduleRender: () => void;
	readonly onPinAnnotation?: (item: MarginAnnotationItem) => Promise<boolean> | boolean;
	readonly onCopyAnnotationLink?: (md: string, label: string) => void;
}

function shouldCleanDisplayText(kernel: PluginKernel): boolean {
	try {
		const raw = (kernel.prefs as { get(k: string): unknown }).get('visualNotes.marginComments.cleanDisplayText');
		if (typeof raw === 'boolean') return raw;
	} catch { /* fallback to true when pref key is not yet wired */ }
	return true;
}

export function buildMarginCardElement(
	ctx: MarginCardViewContext,
	positioned: PositionedMarginCard,
): HTMLElement {
	const { surface, layer, kernel } = ctx;
	const doc = surface.primaryDoc;
	const { item } = positioned;
	const card = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	card.className = 'zbf-margin-card';
	card.setAttribute('data-ann-key', item.key);
	card.style.top = `${positioned.top}px`;
	card.style.setProperty('--zbf-card-color', item.color);
	if (surface.scale < 0.8 && ctx.editingKey !== item.key) card.setAttribute('data-compact', 'true');

	card.addEventListener('mouseenter', () => highlightLeaderForKey(layer, item.key));
	card.addEventListener('mouseleave', () => highlightLeaderForKey(layer, null));

	// Header
	const head = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	head.className = 'zbf-mc-head';
	const semBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	semBtn.type = 'button';
	semBtn.className = 'zbf-mc-sem-btn';
	const dot = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
	dot.className = 'zbf-mc-dot';
	const lbl = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
	lbl.textContent = `${item.colorLabel} · P.${item.pageLabel}`;
	semBtn.append(dot, lbl);
	semBtn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		void cycleAnnotationColor(ctx, item);
	});

	const zh = isZhLocale(doc);
	const acts = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	acts.className = 'zbf-mc-actions';
	acts.appendChild(
		makeActionButton(
			doc,
			'🔗',
			zh ? '复制批注互链（zotero://）' : 'Copy annotation link (zotero://)',
			(btn) => {
				const md = formatAnnotationLinkMarkdown({
					itemKey: surface.attachmentKey,
					annotationKey: item.key,
					page: item.pageIndex + 1,
					groupID: resolveGroupIdForLibrary(surface.libraryID),
					label: `P.${item.pageLabel} ${item.colorLabel}`,
				});
				ctx.onCopyAnnotationLink?.(md, item.colorLabel);
				flashButtonDone(btn, '🔗');
			},
		),
	);
	if (ctx.onPinAnnotation && kernel.prefs.get('visualNotes.figurePin.enable')) {
		acts.appendChild(
			makeActionButton(
				doc,
				'📌',
				zh ? '钉住为悬浮对照窗（跨页常驻查看）' : 'Pin as floating reference card',
				(btn) => {
					void Promise.resolve(ctx.onPinAnnotation?.(item)).then((ok) => {
						if (ok) flashButtonDone(btn, '📌');
					});
				},
			),
		);
	}
	head.append(semBtn, acts);
	card.appendChild(head);

	// Body or inline editor
	if (ctx.editingKey === item.key) {
		card.appendChild(buildInlineEditor(ctx, item));
	} else {
		const cleanEnabled = shouldCleanDisplayText(kernel);
		const displayComment = cleanEnabled ? sanitizeMarginDisplayText(item.comment) : item.comment;
		const body = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		body.className = 'zbf-mc-body';
		if (!displayComment) {
			body.setAttribute('data-empty', 'true');
			body.textContent = zh
				? '点击添加页边评注（输入 [[ 插入批注互链）…'
				: 'Click to add a margin comment (type [[ to insert a link)…';
		} else if (kernel.prefs.get('visualNotes.annotationLinks.enable')) {
			renderCommentSegmentsWithLinks({
				doc,
				container: body,
				segments: tokenizeAnnotationComment(displayComment),
				surface,
				onNavigate: (link) => { void navigateToParsedAnnotationLink(link, surface); },
			});
		} else {
			body.textContent = displayComment;
		}
		body.addEventListener('click', (ev) => {
			if ((ev.target as Element)?.closest?.('.zbf-mc-link-pill')) return;
			selectAnnotationInReader(ctx.reader, item.key);
			ctx.setEditingKey(item.key);
			ctx.scheduleRender();
		});
		card.appendChild(body);

		if (displayComment && shouldCollapseMarginComment(displayComment)) {
			body.setAttribute('data-collapsed', 'true');
			const toggleBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			toggleBtn.type = 'button';
			toggleBtn.className = 'zbf-mc-expand-btn';
			const expandLabel = zh ? '展开 ⌄' : 'Expand ⌄';
			const collapseLabel = zh ? '收起 ⌃' : 'Collapse ⌃';
			toggleBtn.textContent = expandLabel;
			toggleBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				const collapsed = body.getAttribute('data-collapsed') === 'true';
				if (collapsed) {
					body.removeAttribute('data-collapsed');
					toggleBtn.textContent = collapseLabel;
				} else {
					body.setAttribute('data-collapsed', 'true');
					toggleBtn.textContent = expandLabel;
				}
			});
			card.appendChild(toggleBtn);
		}
	}

	if (item.tags.length > 0) {
		card.appendChild(buildTagsRow(ctx, item));
	}

	// Backlinks footer
	if (kernel.prefs.get('visualNotes.annotationLinks.enable')) {
		const backlinks = getAnnotationLinkIndex().getBacklinks(item.key);
		if (backlinks.length) {
			const blBox = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			blBox.className = 'zbf-mc-backlinks';
			blBox.textContent = isZhLocale(doc)
				? `↩ ${backlinks.length} 条反向引用`
				: `↩ ${backlinks.length} backlink${backlinks.length === 1 ? '' : 's'}`;
			for (const edge of backlinks.slice(0, 4)) {
				const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
				btn.type = 'button';
				btn.className = 'zbf-mc-bl-item';
				btn.textContent = `P.${edge.fromPageLabel || '?'} · ${edge.fromSnippet || edge.fromKey}`;
				btn.addEventListener('click', (ev) => {
					ev.stopPropagation();
					const parsed = parseZoteroUri(buildZoteroAnnotationUri({
						itemKey: edge.fromAttachmentKey,
						page: Number(edge.fromPageLabel) || 1,
						annotationKey: edge.fromKey,
						groupID: resolveGroupIdForLibrary(edge.fromLibraryID),
					}));
					if (parsed) void navigateToParsedAnnotationLink(parsed, surface);
				});
				blBox.appendChild(btn);
			}
			card.appendChild(blBox);
		}
	}
	return card;
}

function isZhLocale(doc?: Document | null): boolean {
	return isChineseLocale(doc);
}

function buildTagsRow(ctx: MarginCardViewContext, item: MarginAnnotationItem): HTMLElement {
	const doc = ctx.surface.primaryDoc;
	const row = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	row.className = 'zbf-mc-tags';
	for (const tag of item.tags) {
		const chip = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		chip.className = 'zbf-mc-tag';
		chip.textContent = `#${tag}`;
		const rm = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		rm.type = 'button';
		rm.className = 'zbf-mc-tag-rm';
		rm.textContent = '×';
		rm.addEventListener('click', (ev) => {
			ev.stopPropagation();
			void updateNativeAnnotation(item.id, { removeTag: tag }).then(() => ctx.scheduleRender());
		});
		chip.appendChild(rm);
		row.appendChild(chip);
	}
	return row;
}

function buildInlineEditor(ctx: MarginCardViewContext, item: MarginAnnotationItem): HTMLElement {
	const doc = ctx.surface.primaryDoc;
	const ta = doc.createElementNS(HTML_NS, 'textarea') as HTMLTextAreaElement;
	ta.className = 'zbf-mc-editor';
	ta.value = item.comment;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let cancelled = false;
	let closed = false;

	const commit = (closeAfter: boolean) => {
		if (cancelled || closed) return;
		if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
		const nextVal = ta.value;
		if (closeAfter) {
			closed = true;
			ctx.setEditingKey(null);
			doc.getElementById(SLASH_PICKER_ID)?.remove();
		}
		void updateNativeAnnotation(item.id, { comment: nextVal }).then(() => {
			if (closeAfter) ctx.scheduleRender();
		});
	};

	ta.addEventListener('input', () => {
		if (cancelled || closed) return;
		if (saveTimer !== null) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => commit(false), 700);
		if (ta.value.endsWith('[[') && ctx.kernel.prefs.get('visualNotes.annotationLinks.enable')) {
			openMarginSlashPicker({
				surface: ctx.surface,
				ta,
				source: item,
				candidates: ctx.getLinkCandidates(),
				setEditingKey: ctx.setEditingKey,
				scheduleRender: ctx.scheduleRender,
			});
		} else {
			doc.getElementById(SLASH_PICKER_ID)?.remove();
		}
	});
	ta.addEventListener('keydown', (ev) => {
		if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); commit(true); }
		else if (ev.key === 'Escape') {
			ev.preventDefault();
			cancelled = true;
			if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
			ctx.setEditingKey(null);
			doc.getElementById(SLASH_PICKER_ID)?.remove();
			ctx.scheduleRender();
		}
	});
	ta.addEventListener('blur', () => {
		setTimeout(() => {
			if (cancelled || closed || !ta.isConnected || doc.getElementById(SLASH_PICKER_ID)) return;
			commit(true);
		}, 150);
	});
	setTimeout(() => {
		if (!ta.isConnected) return;
		ta.focus();
		ta.setSelectionRange(ta.value.length, ta.value.length);
	}, 0);
	return ta;
}

async function cycleAnnotationColor(ctx: MarginCardViewContext, item: MarginAnnotationItem): Promise<void> {
	const palette = [...parseEnabledAnnotationColors(String(ctx.kernel.prefs.get('inspector.annotations.enabledColors') || ''))];
	if (!palette.length) return;
	const idx = palette.indexOf(normalizeHexColor(item.color));
	const nextColor = palette[(idx + 1) % palette.length];
	await updateNativeAnnotation(item.id, { color: nextColor });
	ctx.scheduleRender();
}

function flashButtonDone(btn: HTMLButtonElement, restoreIcon: string): void {
	btn.textContent = '✓';
	btn.style.color = '#16a34a';
	setTimeout(() => {
		if (!btn.isConnected) return;
		btn.textContent = restoreIcon;
		btn.style.color = '';
	}, 1200);
}

function makeActionButton(
	doc: Document,
	icon: string,
	title: string,
	onClick: (btn: HTMLButtonElement) => void,
): HTMLButtonElement {
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-mc-act-btn';
	btn.title = title;
	btn.textContent = icon;
	btn.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(btn); });
	return btn;
}
