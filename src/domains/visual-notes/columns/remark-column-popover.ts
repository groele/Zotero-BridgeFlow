import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { BRIEF_NOTE_QUICK_TAGS, formatBriefNoteInlineSummary, MAX_BRIEF_NOTE_LENGTH, parseBriefNoteSegments, type BriefNoteSegment } from '../../../services/brief-note-codec.ts';
import { getSharedBriefNoteUndoBuffer } from '../../../services/brief-note-migration.ts';
import { stripItemTitleMarkup } from '../../../services/item-resolution.ts';
import { readItemRemarkWithFallback, resolveParentItemID, writeItemRemarkWithSync, type VisualNotesDataSource } from '../data-source.ts';
import { closeVisualColumnPopover, ensureVisualColumnStyles, isVisualColumnPopoverOpenFor, mountAnchoredPopover, vcEl } from './column-popover-styles.ts';

const REMARK_STYLE_ID = 'zbf-remark-col-style';
const SEGMENT_CACHE_LIMIT = 2000;
const segmentCache = new Map<string, { summary: string; lineCount: number; segments: BriefNoteSegment[] }>();

const REMARK_COL_CSS = `
.zbf-rem-cell { display: flex; align-items: center; gap: 4px; width: 100%; height: 100%; min-width: 0; overflow: hidden; position: relative; padding-inline-end: 2px; }
.zbf-rem-body { display: inline-flex; align-items: center; gap: 4px; flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.zbf-rem-pill { flex: none; display: inline-flex; align-items: center; padding: 0.5px 5px; border-radius: 4px; font-size: 10.5px; font-weight: 600; line-height: 1.35; border: 1px solid color-mix(in srgb, var(--zbf-tag-c, #475569) 28%, transparent); background: color-mix(in srgb, var(--zbf-tag-c, #475569) 13%, transparent); color: var(--zbf-tag-c, #475569); }
.zbf-rem-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.zbf-rem-lines { flex: none; padding: 0 4px; border-radius: 4px; font-size: 10px; font-weight: 600; opacity: 0.68; background: light-dark(rgba(15,23,42,0.06), rgba(148,163,184,0.16)); font-variant-numeric: tabular-nums; }
.zbf-rem-edit-btn { appearance: none; -moz-appearance: none; flex: none; margin: 0; margin-inline-start: auto; border: 0; border-radius: 5px; width: 19px; height: 19px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: transparent; color: inherit; opacity: 0; font-size: 11px; cursor: pointer; transition: opacity 0.12s, background-color 0.12s; }
.zbf-rem-cell:hover .zbf-rem-edit-btn, .zbf-rem-edit-btn:focus-visible { opacity: 0.78; }
.zbf-rem-edit-btn:hover { opacity: 1 !important; background: light-dark(rgba(15,23,42,0.08), rgba(255,255,255,0.16)); }
.virtualized-table:focus-within .row.selected .zbf-rem-pill { background: rgba(255,255,255,0.22); border-color: rgba(255,255,255,0.38); color: #ffffff; }
.virtualized-table:focus-within .row.selected .zbf-rem-lines { background: rgba(255,255,255,0.2); color: #ffffff; opacity: 0.9; }
.zbf-rem-pop { width: 336px; }
.zbf-rem-chips { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.zbf-rem-qchip { appearance: none; -moz-appearance: none; margin: 0; padding: 2px 7px; border-radius: 999px; border: 1px solid light-dark(rgba(15,23,42,0.10), rgba(148,163,184,0.22)); background: light-dark(#f8fafc, rgba(30,41,59,0.7)); color: inherit; font: 600 11px/1.3 system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; transition: border-color 0.12s, background-color 0.12s; }
.zbf-rem-qchip:hover { border-color: var(--zbf-tag-c, #2563eb); background: color-mix(in srgb, var(--zbf-tag-c, #2563eb) 12%, transparent); }
.zbf-rem-qchip[data-active="true"] { border-color: var(--zbf-tag-c, #2563eb); background: color-mix(in srgb, var(--zbf-tag-c, #2563eb) 16%, transparent); color: var(--zbf-tag-c, #2563eb); }
.zbf-rem-ta { appearance: none; -moz-appearance: none; box-sizing: border-box; width: 100%; min-height: 78px; max-height: 190px; resize: vertical; margin: 0; padding: 7px 9px; border-radius: 8px; border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.26)); background: light-dark(#ffffff, #0f172a); color: inherit; font: 12.5px/1.5 system-ui, "Microsoft YaHei UI", sans-serif; }
.zbf-rem-ta:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,0.14); }
.zbf-rem-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 10.5px; opacity: 0.72; font-variant-numeric: tabular-nums; }
`;

const styledRemarkDocs = new WeakMap<Document, HTMLElement>();

function ensureRemarkCellStyles(doc: Document): void {
	ensureVisualColumnStyles(doc);
	const tracked = styledRemarkDocs.get(doc);
	if (tracked && tracked.parentNode) return;
	const existing = doc.getElementById(REMARK_STYLE_ID);
	if (existing) {
		if (existing.textContent !== REMARK_COL_CSS) existing.textContent = REMARK_COL_CSS;
		styledRemarkDocs.set(doc, existing);
		return;
	}
	const style = vcEl(doc, 'style');
	style.id = REMARK_STYLE_ID;
	style.textContent = REMARK_COL_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
	styledRemarkDocs.set(doc, style);
}

function getCachedRemarkPresentation(raw: string): { summary: string; lineCount: number; segments: BriefNoteSegment[] } {
	const hit = segmentCache.get(raw);
	if (hit) { segmentCache.delete(raw); segmentCache.set(raw, hit); return hit; }
	const { summary, lineCount } = formatBriefNoteInlineSummary(raw);
	const entry = { summary, lineCount, segments: parseBriefNoteSegments(summary) };
	if (segmentCache.size >= SEGMENT_CACHE_LIMIT) {
		const oldest = segmentCache.keys().next().value;
		if (oldest !== undefined) segmentCache.delete(oldest);
	}
	segmentCache.set(raw, entry);
	return entry;
}

export function appendBriefNoteSegments(
	doc: Document,
	container: HTMLElement,
	segments: readonly BriefNoteSegment[],
	pillClass = 'zbf-rem-pill',
	textClass = 'zbf-rem-txt',
): void {
	let tagShown = 0;
	let plainBuf = '';
	const flushPlain = () => {
		const trimmed = plainBuf.replace(/^\s+/, '');
		plainBuf = '';
		if (!trimmed) return;
		const span = vcEl(doc, 'span');
		span.className = textClass;
		span.textContent = trimmed;
		container.appendChild(span);
	};
	for (const seg of segments) {
		if (seg.kind === 'tag' && tagShown < 3) {
			flushPlain();
			const pill = vcEl(doc, 'span');
			pill.className = pillClass;
			pill.style.setProperty('--zbf-tag-c', seg.color);
			pill.textContent = seg.label;
			container.appendChild(pill);
			tagShown += 1;
		} else {
			plainBuf += seg.kind === 'tag' ? seg.raw : seg.text;
		}
	}
	flushPlain();
}

export function buildRemarkCell(opts: {
	readonly win: Window | null; readonly doc: Document; readonly item: unknown;
	readonly rawRemark: string; readonly className?: string; readonly zh: boolean;
	readonly kernel: PluginKernel; readonly dataSource?: VisualNotesDataSource;
	readonly onMutated: (itemID: number, liveTyping: boolean) => void;
}): HTMLElement {
	const { win, doc, item, rawRemark, className, zh, kernel, dataSource, onMutated } = opts;
	ensureRemarkCellStyles(doc);
	const cell = vcEl(doc, 'span');
	cell.className = ['cell', className || '', 'zbf-rem-cell'].filter(Boolean).join(' ');

	const typedItem = item as { id?: number; deleted?: boolean; isRegularItem?: () => boolean; getField?: (f: string) => unknown } | null;
	if (!typedItem || typedItem.deleted || (typeof typedItem.isRegularItem === 'function' && !typedItem.isRegularItem())) {
		return cell;
	}

	if (rawRemark) {
		cell.title = rawRemark;
		const { lineCount, segments } = getCachedRemarkPresentation(rawRemark);
		const body = vcEl(doc, 'span');
		body.className = 'zbf-rem-body';
		appendBriefNoteSegments(doc, body, segments);
		cell.appendChild(body);
		if (lineCount > 1) {
			const linesBadge = vcEl(doc, 'span');
			linesBadge.className = 'zbf-rem-lines';
			linesBadge.textContent = `+${lineCount - 1}`;
			cell.appendChild(linesBadge);
		}
	}

	if (win) {
		const editBtn = vcEl(doc, 'button');
		editBtn.type = 'button';
		editBtn.className = 'zbf-rem-edit-btn';
		editBtn.textContent = '✎';
		editBtn.title = tLocale('快速编辑简记（支持多行与语义微标签）', 'Quick edit brief note (multiline & tags)', doc);
		const triggerOpen = (ev: Event) => {
			ev.preventDefault();
			ev.stopPropagation();
			openRemarkQuickPopover({ win, anchor: cell, item: typedItem, zh, kernel, dataSource, onMutated });
		};
		editBtn.addEventListener('click', triggerOpen);
		cell.addEventListener('dblclick', triggerOpen);
	}
	return cell;
}

export function openRemarkQuickPopover(opts: {
	readonly win: Window;
	readonly anchor: HTMLElement;
	readonly item: { id?: number; getField?: (f: string) => unknown };
	readonly zh: boolean;
	readonly kernel: PluginKernel;
	readonly dataSource?: VisualNotesDataSource;
	readonly onMutated: (itemID: number, liveTyping: boolean) => void;
}): void {
	const { win, anchor, item, zh, kernel, dataSource, onMutated } = opts;
	const doc = win.document;
	const targetID = resolveParentItemID(item);
	if (targetID <= 0) return;
	const popKey = `remark:${targetID}`;
	if (isVisualColumnPopoverOpenFor(doc, popKey)) {
		closeVisualColumnPopover(doc);
		return;
	}
	ensureRemarkCellStyles(doc);

	const initialText = readItemRemarkWithFallback(item, dataSource);
	const syncExtra = !dataSource || Boolean(kernel.prefs.get('workspace.syncRemarkToExtra'));

	const pop = vcEl(doc, 'div');
	pop.id = 'zbf-visual-col-popover';
	pop.className = 'zbf-vc-pop zbf-rem-pop';

	const head = vcEl(doc, 'div');
	head.className = 'zbf-vc-head';
	const titleEl = vcEl(doc, 'div');
	titleEl.className = 'zbf-vc-title';
	let rawTitle = '';
	try { rawTitle = String(item.getField?.('title') || ''); } catch { /* ignore */ }
	titleEl.textContent = stripItemTitleMarkup(rawTitle) || `#${targetID}`;
	const modeBadge = vcEl(doc, 'span');
	modeBadge.className = 'zbf-vc-badge';
	modeBadge.textContent = syncExtra
		? tLocale('缓存 + Extra', 'Cache + Extra', doc)
		: tLocale('纯本地缓存', 'Local Cache Only', doc);
	head.append(titleEl, modeBadge);

	const chipsRow = vcEl(doc, 'div');
	chipsRow.className = 'zbf-rem-chips';
	const ta = vcEl(doc, 'textarea');
	ta.className = 'zbf-rem-ta';
	ta.maxLength = MAX_BRIEF_NOTE_LENGTH;
	ta.value = initialText;
	ta.placeholder = tLocale(
		'输入多行简记… 可点选上方标签，Ctrl+Enter 完成，Esc 取消回滚',
		'Type multiline brief note… Click tags above, Ctrl+Enter to save, Esc to cancel',
		doc,
	);

	const syncChipActiveStates = () => {
		const val = ta.value;
		for (const btn of Array.from(chipsRow.querySelectorAll('.zbf-rem-qchip'))) {
			const token = btn.getAttribute('data-token') || '';
			if (token && val.includes(token)) btn.setAttribute('data-active', 'true');
			else btn.removeAttribute('data-active');
		}
	};

	for (const preset of BRIEF_NOTE_QUICK_TAGS) {
		const token = `[${zh ? preset.zhLabel : preset.enLabel}]`;
		const chip = vcEl(doc, 'button');
		chip.type = 'button';
		chip.className = 'zbf-rem-qchip';
		chip.setAttribute('data-token', token);
		chip.style.setProperty('--zbf-tag-c', preset.color);
		chip.textContent = `${preset.icon} ${zh ? preset.zhLabel : preset.enLabel}`;
		chip.addEventListener('click', () => {
			if (ta.value.includes(token)) {
				ta.value = ta.value.replace(new RegExp(`\\s*\\[${zh ? preset.zhLabel : preset.enLabel}\\]\\s*`, 'g'), ' ').replace(/^[ \t]+/gm, '');
			} else {
				const prefix = ta.value && !ta.value.startsWith('\n') ? `${token} ` : token;
				ta.value = `${prefix}${ta.value}`;
			}
			ta.dispatchEvent(new (win as unknown as { Event: typeof Event }).Event('input'));
			ta.focus();
		});
		chipsRow.appendChild(chip);
	}

	const metaRow = vcEl(doc, 'div');
	metaRow.className = 'zbf-rem-meta';
	const hintSpan = vcEl(doc, 'span');
	hintSpan.textContent = tLocale('Enter 换行 · Ctrl+Enter 保存', 'Enter newline · Ctrl+Enter save', doc);
	const countSpan = vcEl(doc, 'span');
	const updateCounter = () => { countSpan.textContent = `${ta.value.length} / ${MAX_BRIEF_NOTE_LENGTH}`; syncChipActiveStates(); };
	updateCounter();
	metaRow.append(hintSpan, countSpan);

	const actions = vcEl(doc, 'div');
	actions.className = 'zbf-vc-actions';

	let composing = false;
	let cancelled = false;
	let finalized = false;
	let liveWritten = false;
	let liveTimer: ReturnType<typeof setTimeout> | null = null;

	const clearLiveTimer = () => { if (liveTimer !== null) { clearTimeout(liveTimer); liveTimer = null; } };
	const flushLive = () => {
		if (cancelled || finalized || !dataSource) return;
		writeItemRemarkWithSync(item, ta.value, false, dataSource);
		liveWritten = true;
		onMutated(targetID, true);
	};

	let observer: MutationObserver | null = null;
	const finalizeAndClose = (revert: boolean, closeFn: () => void) => {
		if (finalized) return;
		finalized = true;
		clearLiveTimer();
		observer?.disconnect();
		if (revert) {
			if (liveWritten && dataSource) {
				writeItemRemarkWithSync(item, initialText, false, dataSource);
				onMutated(targetID, false);
			}
		} else {
			writeItemRemarkWithSync(item, ta.value, syncExtra, dataSource);
			void dataSource?.persistRemarks?.().catch(() => false);
			onMutated(targetID, false);
		}
		closeFn();
	};

	const undoEntry = getSharedBriefNoteUndoBuffer().peekForItem(targetID);
	if (undoEntry) {
		const undoBtn = vcEl(doc, 'button');
		undoBtn.type = 'button';
		undoBtn.className = 'zbf-vc-btn';
		undoBtn.textContent = tLocale('↶ 撤销上次', '↶ Undo Last', doc);
		undoBtn.addEventListener('click', () => {
			const popped = getSharedBriefNoteUndoBuffer().popForItem(targetID);
			if (popped) {
				ta.value = popped.previousText;
				updateCounter();
				flushLive();
			}
			undoBtn.remove();
		});
		actions.appendChild(undoBtn);
	}

	const clearBtn = vcEl(doc, 'button');
	clearBtn.type = 'button';
	clearBtn.className = 'zbf-vc-btn';
	clearBtn.textContent = tLocale('清空', 'Clear', doc);
	const saveBtn = vcEl(doc, 'button');
	saveBtn.type = 'button';
	saveBtn.className = 'zbf-vc-btn zbf-vc-btn-primary';
	saveBtn.textContent = tLocale('保存', 'Save', doc);
	actions.append(clearBtn, saveBtn);

	pop.append(head, chipsRow, ta, metaRow, actions);
	const rawClose = mountAnchoredPopover(win, anchor, pop, popKey);

	// Commit automatically if user clicks outside the popover (unless Escape cancelled)
	const ObsCtor = (win as unknown as { MutationObserver?: typeof MutationObserver }).MutationObserver;
	const observeRoot = pop.parentElement || doc.body || doc.documentElement;
	observer = ObsCtor ? new ObsCtor(() => {
		if (!pop.isConnected && !finalized) {
			finalizeAndClose(cancelled, () => {});
		}
	}) : null;
	if (observer && observeRoot) observer.observe(observeRoot, { childList: true });

	clearBtn.addEventListener('click', () => { ta.value = ''; updateCounter(); finalizeAndClose(false, rawClose); });
	saveBtn.addEventListener('click', () => finalizeAndClose(false, rawClose));
	ta.addEventListener('compositionstart', () => { composing = true; });
	ta.addEventListener('compositionend', () => {
		composing = false;
		updateCounter();
		clearLiveTimer();
		liveTimer = setTimeout(() => { liveTimer = null; flushLive(); }, 80);
	});
	ta.addEventListener('input', (ev) => {
		updateCounter();
		if (composing || (ev as { isComposing?: boolean }).isComposing) return;
		clearLiveTimer();
		liveTimer = setTimeout(() => { liveTimer = null; flushLive(); }, 80);
	});
	ta.addEventListener('keydown', (ev) => {
		if (composing || ev.isComposing) return;
		if (ev.key === 'Escape') {
			ev.preventDefault();
			ev.stopPropagation();
			cancelled = true;
			finalizeAndClose(true, rawClose);
			return;
		}
		if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
			ev.preventDefault();
			finalizeAndClose(false, rawClose);
		}
	});
	ta.focus?.();
	try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* ignore */ }
}
