import type { AnnotationLinkRelation } from '../../../services/annotations/annotation-link-parser.ts';
import type { CollectedAnnotation } from '../../../services/annotation-utils.ts';
import { BRIEF_NOTE_QUICK_TAGS, normalizeBriefNoteText } from '../../../services/brief-note-codec.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import type { AnnotationEvidenceSummary } from '../../../services/annotations/evidence-chain-summary.ts';
import { updateNativeAnnotation } from '../../../services/host/reader-margin-adapter.ts';
import { copyQuoteWithCitation } from '../../../services/quote-citation.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export const COLLECTION_HUB_CSS = `
.zbf-notebook-backdrop { display: flex; flex: 1 1 auto; width: 100%; max-width: 100%; height: 100%; min-height: 0; min-width: 0; overflow: hidden; }
.zbf-notebook-dialog { box-sizing: border-box; width: 100%; max-width: 100%; height: 100%; min-height: 0; min-width: 0; overflow: hidden; display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; background: light-dark(#ffffff, #131c2e); color: light-dark(#0f172a, #e2e8f0); font: 13px/1.48 system-ui, "Microsoft YaHei UI", sans-serif; }
.zbf-notebook-top { display: flex; align-items: center; justify-content: space-between; gap: 10px 12px; flex-wrap: wrap; min-width: 0; max-width: 100%; padding-bottom: 4px; flex: none; }
.zbf-notebook-title-wrap { display: flex; align-items: center; gap: 10px 12px; flex-wrap: wrap; min-width: 0; max-width: 100%; }
.zbf-notebook-title { font-size: 15.5px; font-weight: 650; letter-spacing: -0.01em; }
.zbf-notebook-seg { display: inline-flex; flex-wrap: wrap; max-width: 100%; padding: 3px; border-radius: 9px; background: light-dark(#f1f5f9, #1e293b); gap: 2px; }
.zbf-notebook-seg-btn { appearance: none; -moz-appearance: none; margin: 0; border: 0; border-radius: 6px; padding: 4px 11px; background: transparent; color: light-dark(#64748b, #94a3b8); font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1.25; cursor: pointer; transition: background-color 0.14s, color 0.14s, box-shadow 0.14s; }
.zbf-notebook-seg-btn:hover { color: light-dark(#0f172a, #f8fafc); }
.zbf-notebook-seg-btn[data-active="true"] { background: light-dark(#ffffff, #334155); color: light-dark(#0f172a, #ffffff); font-weight: 600; box-shadow: 0 1px 3px rgba(15,23,42,0.08); }
.zbf-notebook-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; flex: none; min-width: 0; max-width: 100%; }
.zbf-notebook-search { appearance: none; -moz-appearance: none; margin: 0; flex: 1 1 240px; min-width: 160px; max-width: 100%; height: 32px; padding: 0 12px; border-radius: 8px; border: 1px solid light-dark(rgba(15,23,42,0.1), rgba(148,163,184,0.22)); background: light-dark(#f8fafc, #0f172a); color: inherit; font: inherit; transition: border-color 0.14s, background-color 0.14s; }
.zbf-notebook-search:focus { outline: none; background: light-dark(#ffffff, #0f172a); border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59,130,246,0.12); }
.zbf-notebook-toggles { display: inline-flex; align-items: center; gap: 12px; flex-wrap: wrap; min-width: 0; max-width: 100%; font-size: 12px; color: light-dark(#475569, #cbd5e1); }
.zbf-notebook-check { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; cursor: pointer; user-select: none; }
.zbf-notebook-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.zbf-notebook-scroll { flex: 1 1 auto; overflow-y: auto; border: 1px solid light-dark(rgba(15,23,42,0.065), rgba(148,163,184,0.14)); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; background: light-dark(#fafafa, #0d1320); }
.zbf-notebook-card { padding: 12px 14px; border-radius: 12px; background: light-dark(#ffffff, #162032); border: 1px solid light-dark(rgba(15,23,42,0.07), rgba(148,163,184,0.14)); box-shadow: 0 1px 2px rgba(15,23,42,0.025); display: flex; flex-direction: column; gap: 8px; transition: box-shadow 0.14s ease; }
.zbf-notebook-card:hover { box-shadow: 0 6px 18px rgba(15,23,42,0.05); }
.zbf-notebook-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.zbf-notebook-item-btn { appearance: none; -moz-appearance: none; margin: 0; display: inline-flex; align-items: flex-start; gap: 6px; border: 0; padding: 0; background: transparent; color: light-dark(#0f172a, #f1f5f9); font-family: inherit; font-size: 13.2px; font-weight: 600; line-height: 1.4; text-align: left; cursor: pointer; }
.zbf-notebook-item-btn:hover { color: light-dark(#2563eb, #60a5fa); }
.zbf-notebook-item-btn sub, .zbf-notebook-item-btn sup { font-size: 0.74em; line-height: 0; }
.zbf-notebook-meta { font-size: 11.5px; color: light-dark(#94a3b8, #64748b); flex: none; white-space: nowrap; }
.zbf-notebook-ann-row { padding: 7px 10px; border-radius: 7px; border-left: 3px solid #3b82f6; background: light-dark(#f8fafc, rgba(255,255,255,0.035)); cursor: pointer; display: flex; flex-direction: column; gap: 4px; font-size: 12.4px; line-height: 1.5; transition: background-color 0.12s; }
.zbf-notebook-ann-row:hover { background: light-dark(#eff6ff, rgba(96,165,250,0.12)); }
.zbf-notebook-ann-tags { display: inline-flex; gap: 5px; flex-wrap: wrap; }
.zbf-notebook-ann-tag { padding: 1px 6px; border-radius: 4px; font-size: 10.8px; font-weight: 500; }
.zbf-notebook-brief-row { display: flex; flex-direction: column; gap: 5px; min-width: 0; max-width: 100%; }
.zbf-notebook-brief-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; max-width: 100%; }
.zbf-notebook-brief-lbl { padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 600; background: light-dark(#dcfce7, rgba(34,197,94,0.18)); color: light-dark(#166534, #86efac); flex: none; }
.zbf-notebook-brief-qchip { appearance: none; -moz-appearance: none; margin: 0; padding: 1.5px 6px; border-radius: 999px; border: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.18)); background: transparent; color: light-dark(#475569, #cbd5e1); font: 500 10.8px/1.3 system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; }
.zbf-notebook-brief-qchip:hover { border-color: #10b981; color: light-dark(#047857, #6ee7b7); }
.zbf-notebook-brief-input { appearance: none; -moz-appearance: none; box-sizing: border-box; margin: 0; width: 100%; max-width: 100%; min-width: 0; min-height: 30px; max-height: 124px; resize: vertical; padding: 5px 9px; border-radius: 7px; border: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.18)); background: light-dark(#f8fafc, #0f172a); color: inherit; font-family: inherit; font-size: 12.2px; line-height: 1.45; transition: border-color 0.14s, background-color 0.14s; }
.zbf-notebook-brief-input:focus { outline: none; background: light-dark(#ffffff, #0f172a); border-color: #10b981; box-shadow: 0 0 0 3px rgba(16,185,129,0.12); }
.zbf-notebook-note-box { min-width: 0; max-width: 100%; overflow: hidden; word-break: break-word; overflow-wrap: anywhere; padding: 8px 10px; border-radius: 8px; background: light-dark(#f8fafc, rgba(255,255,255,0.035)); border: 1px solid light-dark(rgba(15,23,42,0.06), rgba(148,163,184,0.12)); font-size: 12.2px; line-height: 1.52; color: light-dark(#334155, #cbd5e1); }
.zbf-notebook-matrix-trigger { height: 28px; padding: 0 11px; border-radius: 8px; font-size: 12px; font-weight: 600; flex: none; }
.zbf-notebook-matrix-trigger:disabled { opacity: 0.45; cursor: not-allowed; }
.zbf-notebook-foot { display: flex; align-items: center; justify-content: flex-start; min-height: 18px; padding-top: 1px; flex: none; font-size: 11.5px; }
`;

export type HubRelationFilter = '' | AnnotationLinkRelation;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K): HTMLElementTagNameMap[K] {
	return doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
}

export function matchesEvidenceRelation(
	summary: AnnotationEvidenceSummary,
	relationFilter: HubRelationFilter,
): boolean {
	if (!summary.hasLinks) return false;
	if (!relationFilter) return true;
	return summary.outgoingLinks.some((l) => l.relation === relationFilter)
		|| summary.backlinks.some((b) => b.relation === relationFilter);
}

export function renderHubRelationFilterBar(opts: {
	readonly doc: Document;
	readonly container: HTMLElement;
	readonly activeRelation: HubRelationFilter;
	readonly zh: boolean;
	readonly onSelect: (rel: HubRelationFilter) => void;
}): void {
	const { doc, container, activeRelation, zh, onSelect } = opts;
	const defs: ReadonlyArray<readonly [HubRelationFilter, string]> = [
		['', zh ? '全部互链' : 'All Links'],
		['supports', '✓ Supports'],
		['contradicts', '⚡ Contradicts'],
		['explains', 'ℹ Explains'],
		['related', zh ? '关联' : 'Related'],
	];
	for (const [val, label] of defs) {
		const btn = el(doc, 'button');
		btn.type = 'button';
		btn.className = 'zbf-matrix-chip';
		if (activeRelation === val) btn.setAttribute('data-active', 'true');
		btn.textContent = label;
		btn.addEventListener('click', () => onSelect(val));
		container.appendChild(btn);
	}
}

export function mountHubAnnotationExtraButtons(opts: {
	readonly doc: Document;
	readonly refActs: HTMLElement;
	readonly row: HTMLElement;
	readonly ann: CollectedAnnotation;
	readonly itemID: number;
	readonly zh: boolean;
	readonly csl?: CslFormattingEngine;
	readonly clipboard?: UnifiedClipboardService;
	readonly onStatus: (msg: string) => void;
	readonly onAnnotationMutated?: () => void;
}): void {
	const { doc, refActs, row, ann, itemID, zh, csl, clipboard, onStatus, onAnnotationMutated } = opts;

	const quoteBtn = el(doc, 'button');
	quoteBtn.type = 'button';
	quoteBtn.textContent = zh ? '带引文复制' : 'Cite Quote';
	quoteBtn.title = zh
		? '复制摘录并自动附加当前 CSL 文内引文与页码（Shift+点击复制 Markdown）'
		: 'Copy quote with in-text citation and page (Shift+Click for Markdown)';
	quoteBtn.addEventListener('click', (ev) => {
		ev.stopPropagation();
		void copyQuoteWithCitation({
			itemOrID: itemID,
			quoteText: ann.text,
			commentText: ann.comment,
			pageLabel: ann.pageLabel,
			markdownMode: Boolean((ev as MouseEvent).shiftKey),
			csl,
			clipboard,
		}).then((res) => {
			onStatus(res.ok
				? (zh ? '✓ 已带引文复制摘录' : '✓ Copied quote with citation')
				: (zh ? '✕ 复制失败' : '✕ Copy failed'));
		});
	});
	refActs.appendChild(quoteBtn);

	if (ann.annotationID > 0) {
		const editBtn = el(doc, 'button');
		editBtn.type = 'button';
		editBtn.textContent = zh ? '编评' : 'Edit';
		editBtn.title = zh ? '在此原地编辑这条标注的评注' : 'Edit annotation comment inline';
		editBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			openInlineAnnotationCommentEditor({ doc, row, ann, zh, onStatus, onAnnotationMutated });
		});
		refActs.appendChild(editBtn);
	}
}

function openInlineAnnotationCommentEditor(opts: {
	readonly doc: Document;
	readonly row: HTMLElement;
	readonly ann: CollectedAnnotation;
	readonly zh: boolean;
	readonly onStatus: (msg: string) => void;
	readonly onAnnotationMutated?: () => void;
}): void {
	const { doc, row, ann, zh, onStatus, onAnnotationMutated } = opts;
	const existing = row.querySelector('.zbf-hub-inline-editor');
	if (existing) {
		(existing.querySelector('textarea') as HTMLTextAreaElement | null)?.focus?.();
		return;
	}
	const box = el(doc, 'div');
	box.className = 'zbf-hub-inline-editor';
	const ta = el(doc, 'textarea');
	ta.className = 'zbf-hub-inline-ta';
	ta.rows = 2;
	ta.value = ann.comment;
	ta.placeholder = zh ? '输入标注评注（Ctrl+Enter 保存，Esc 取消）…' : 'Edit comment (Ctrl+Enter save, Esc cancel)…';

	const bar = el(doc, 'div');
	bar.className = 'zbf-hub-inline-bar';
	const saveBtn = el(doc, 'button');
	saveBtn.type = 'button';
	saveBtn.className = 'zbf-matrix-btn primary';
	saveBtn.textContent = zh ? '保存评注' : 'Save';
	const cancelBtn = el(doc, 'button');
	cancelBtn.type = 'button';
	cancelBtn.className = 'zbf-matrix-btn';
	cancelBtn.textContent = zh ? '取消' : 'Cancel';

	let saving = false;
	const commit = async () => {
		if (saving) return;
		saving = true;
		const nextComment = ta.value.trim();
		const ok = await updateNativeAnnotation(ann.annotationID, { comment: nextComment });
		saving = false;
		box.remove();
		if (ok) {
			onStatus(zh ? '✓ 标注评注已更新' : '✓ Annotation comment updated');
			onAnnotationMutated?.();
		} else {
			onStatus(zh ? '✕ 保存标注评注失败' : '✕ Failed to save comment');
		}
	};

	saveBtn.addEventListener('click', () => { void commit(); });
	cancelBtn.addEventListener('click', () => { box.remove(); });
	ta.addEventListener('keydown', (ev) => {
		const ke = ev as KeyboardEvent;
		if ((ke.ctrlKey || ke.metaKey) && ke.key === 'Enter') { ke.preventDefault(); void commit(); }
		else if (ke.key === 'Escape') { ke.preventDefault(); ke.stopPropagation(); box.remove(); }
	});

	bar.append(saveBtn, cancelBtn);
	box.append(ta, bar);
	row.appendChild(box);
	ta.focus?.();
}

export function renderHubBriefQuickTags(
	doc: Document,
	topBar: HTMLElement,
	input: HTMLInputElement | HTMLTextAreaElement,
	zh: boolean,
): void {
	for (const preset of BRIEF_NOTE_QUICK_TAGS) {
		const label = zh ? preset.zhLabel : preset.enLabel;
		const token = `[${label}]`;
		const btn = el(doc, 'button');
		btn.type = 'button';
		btn.className = 'zbf-notebook-brief-qchip';
		btn.textContent = `${preset.icon} ${label}`;
		btn.addEventListener('click', () => {
			input.value = input.value.includes(token)
				? input.value.replace(new RegExp(`\\s*\\[${label}\\]\\s*`, 'g'), ' ').replace(/^[ \t]+/gm, '')
				: `${token} ${input.value}`.trimEnd();
			const EvCtor = doc.defaultView?.Event;
			if (EvCtor) input.dispatchEvent(new EvCtor('input'));
			input.focus?.();
		});
		topBar.appendChild(btn);
	}
}

export function bindLiveBriefNoteInput(opts: {
	readonly input: HTMLInputElement | HTMLTextAreaElement;
	readonly initialValue: string;
	readonly readCurrent: () => string;
	readonly writeLive: (val: string) => void;
	readonly writeFinal: (val: string) => void;
	readonly persistDisk?: () => Promise<boolean>;
	readonly onStatus: (msg: string) => void;
	readonly zh: boolean;
}): void {
	const { input, readCurrent, writeLive, writeFinal, persistDisk, onStatus, zh } = opts;
	let composing = false;
	let cancelled = false;
	let liveWritten = false;
	let liveTimer: ReturnType<typeof setTimeout> | null = null;
	let sessionOriginal = normalizeBriefNoteText(opts.initialValue);
	let lastSynced = sessionOriginal;
	const isMultiline = String((input as { tagName?: string }).tagName || '').toUpperCase() === 'TEXTAREA';

	const autoGrow = () => {
		if (!isMultiline || !input.style) return;
		input.style.height = 'auto';
		const sh = Number((input as { scrollHeight?: number }).scrollHeight || 0);
		if (sh > 0) input.style.height = `${Math.min(124, Math.max(30, sh))}px`;
	};
	autoGrow();

	const clearTimers = () => { if (liveTimer !== null) { clearTimeout(liveTimer); liveTimer = null; } };

	const flushLive = () => {
		if (cancelled) return;
		const nextVal = normalizeBriefNoteText(input.value);
		if (nextVal === lastSynced) return;
		lastSynced = nextVal;
		liveWritten = true;
		writeLive(nextVal);
	};

	const commitFinal = async (showSavedStatus: boolean) => {
		clearTimers();
		if (cancelled) {
			cancelled = false;
			if (liveWritten) {
				liveWritten = false;
				lastSynced = sessionOriginal;
				writeLive(sessionOriginal);
			}
			return;
		}
		const nextVal = normalizeBriefNoteText(input.value);
		if (nextVal === readCurrent() && nextVal === lastSynced && !liveWritten) return;
		lastSynced = nextVal;
		sessionOriginal = nextVal;
		liveWritten = false;
		writeFinal(nextVal);
		if (!showSavedStatus) return;
		const saved = await persistDisk?.().catch(() => false);
		onStatus(saved
			? (zh ? '✓ 简记已保存至 brief-notes.json' : '✓ Brief note saved')
			: (zh ? '简记未能确认写入磁盘。' : 'Brief note could not be confirmed on disk.'));
	};

	const scheduleLive = () => {
		cancelled = false;
		autoGrow();
		if (liveTimer !== null) clearTimeout(liveTimer);
		liveTimer = setTimeout(() => { liveTimer = null; flushLive(); }, 100);
	};

	input.addEventListener('focus', () => {
		sessionOriginal = normalizeBriefNoteText(readCurrent());
		lastSynced = sessionOriginal;
		cancelled = false;
		liveWritten = false;
		autoGrow();
	});
	input.addEventListener('compositionstart', () => { composing = true; });
	input.addEventListener('compositionend', () => { composing = false; scheduleLive(); });
	input.addEventListener('input', (ev) => {
		if (composing || (ev as { isComposing?: boolean }).isComposing) return;
		scheduleLive();
	});
	input.addEventListener('blur', () => { composing = false; void commitFinal(true); });
	input.addEventListener('keydown', (ev) => {
		const e = ev as KeyboardEvent;
		if (composing || e.isComposing) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			cancelled = true;
			clearTimers();
			input.value = sessionOriginal;
			autoGrow();
			input.blur();
			return;
		}
		if (e.key === 'Enter' && (!isMultiline || e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			input.blur();
		}
	});
}
