import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { ParsedAnnotationLink } from '../../../services/annotations/annotation-link-parser.ts';
import {
	buildBacklinkNavigationTarget,
	formatCompactEvidenceBadgeText,
	formatEvidenceBadgeText,
	resolveRelationPillTheme,
	type AnnotationEvidenceSummary,
} from '../../../services/annotations/evidence-chain-summary.ts';
import { navigateToParsedAnnotationLink } from '../../../services/host/reader-margin-adapter.ts';

const MATRIX_STYLE_ID = 'zbf-matrix-modal-style';

export const MATRIX_CSS = `
.zbf-matrix-backdrop { position: fixed; left: 0; top: 0; right: 0; bottom: 0; width: 100vw; height: 100vh; box-sizing: border-box; z-index: 2147483646; background: light-dark(#15192238,#0007); backdrop-filter: none; display: flex; align-items: center; justify-content: center; padding: 20px; }
.zbf-matrix-dialog { width: min(1040px, 94vw); max-height: 86vh; display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 10px; background: var(--material-background,light-dark(#fff,#28292c)); color: var(--fill-primary,light-dark(#20242a,#ededf0)); border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.24)); box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001; font: 12.5px/1.45 system-ui, "Microsoft YaHei UI", sans-serif; }
.zbf-matrix-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex: none; }
.zbf-matrix-title { font-size: 15px; font-weight: 600; }
.zbf-matrix-close { appearance: none; -moz-appearance: none; margin: 0; width: 26px; height: 26px; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; font-size: 14px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.zbf-matrix-close:hover { background: light-dark(rgba(15,23,42,0.08), rgba(255,255,255,0.1)); }
.zbf-matrix-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex: none; }
.zbf-matrix-search-wrap { position: relative; flex: 1 1 230px; min-width: 180px; display: flex; align-items: center; }
.zbf-matrix-input { appearance: none; -moz-appearance: none; margin: 0; width: 100%; height: 29px; padding: 0 26px 0 9px; border-radius: 6px; border: 1px solid var(--material-border,light-dark(#0000001c,#ffffff24)); background: var(--material-sidepane,light-dark(#f5f6f8,#212225)); color: inherit; font: inherit; box-sizing: border-box; }
.zbf-matrix-input:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 2px rgba(37,99,235,0.16); }
.zbf-matrix-clear { appearance: none; -moz-appearance: none; margin: 0; position: absolute; right: 4px; width: 20px; height: 20px; border: 0; border-radius: 4px; background: transparent; color: inherit; opacity: 0.6; cursor: pointer; display: none; align-items: center; justify-content: center; }
.zbf-matrix-clear:hover { opacity: 1; background: rgba(128,128,128,0.16); }
.zbf-matrix-chip { appearance: none; -moz-appearance: none; margin: 0; display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; border: 1px solid light-dark(rgba(15,23,42,0.16), rgba(148,163,184,0.28)); background: transparent; color: inherit; cursor: pointer; font-size: 11.5px; transition: background-color 0.12s, border-color 0.12s; }
.zbf-matrix-chip:hover { background: light-dark(rgba(15,23,42,0.05), rgba(255,255,255,0.06)); }
.zbf-matrix-chip[data-active="true"] { background: #2563eb; border-color: #2563eb; color: #fff; font-weight: 600; }
.zbf-matrix-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; border: 1px solid rgba(0,0,0,0.18); }
.zbf-matrix-empty { padding: 32px 16px; text-align: center; font-size: 13px; opacity: 0.72; }
.zbf-matrix-scroll { flex: 1 1 auto; overflow: auto; border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.22)); border-radius: 8px; }
.zbf-matrix-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.zbf-matrix-table th, .zbf-matrix-table td { border-bottom: 1px solid light-dark(rgba(15,23,42,0.1), rgba(148,163,184,0.16)); border-right: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.14)); padding: 7px 9px; vertical-align: top; text-align: left; overflow-wrap: anywhere; }
.zbf-matrix-table th { position: sticky; top: 0; background: light-dark(#f8fafc, #0f172a); font-weight: 600; z-index: 1; }
.zbf-matrix-table tbody tr:hover td { background: light-dark(rgba(15,23,42,0.015), rgba(255,255,255,0.02)); }
.zbf-matrix-item-link { border: 0; padding: 0; background: transparent; color: light-dark(#2563eb, #60a5fa); font: inherit; font-weight: 600; text-align: left; cursor: pointer; }
.zbf-matrix-item-link sub, .zbf-matrix-item-link sup { font-size: 0.74em; line-height: 0; }
.zbf-matrix-item-link:hover { text-decoration: underline; }
.zbf-matrix-ann { position: relative; margin-bottom: 6px; padding: 4px 6px; border-radius: 4px; border-left: 3px solid transparent; background: light-dark(rgba(15,23,42,0.03), rgba(255,255,255,0.04)); cursor: pointer; transition: background-color 0.12s ease; }
.zbf-matrix-ann:hover { background: light-dark(rgba(37,99,235,0.09), rgba(96,165,250,0.15)); }
.zbf-matrix-ann-tools { position: absolute; top: 3px; right: 4px; display: inline-flex; gap: 3px; opacity: 0; pointer-events: none; transition: opacity 0.12s ease; }
.zbf-matrix-ann:hover .zbf-matrix-ann-tools, .zbf-matrix-ann:focus-within .zbf-matrix-ann-tools { opacity: 1; pointer-events: auto; }
.zbf-matrix-mini-btn { appearance: none; -moz-appearance: none; margin: 0; padding: 1px 5px; border-radius: 4px; border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.26)); background: light-dark(rgba(255,255,255,0.95), rgba(15,23,42,0.95)); color: inherit; font-size: 11px; line-height: 1.3; cursor: pointer; }
.zbf-matrix-mini-btn:hover { border-color: #2563eb; color: light-dark(#1d4ed8, #93c5fd); }
.zbf-matrix-word-badge { display: inline-flex; align-items: center; margin-inline-start: 5px; padding: 0 5px; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: light-dark(rgba(37,99,235,0.12), rgba(96,165,250,0.22)); color: light-dark(#1d4ed8, #93c5fd); vertical-align: middle; }
.zbf-hub-inline-editor { margin-top: 6px; display: flex; flex-direction: column; gap: 6px; }
.zbf-hub-inline-ta { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; border: 1px solid #3b82f6; background: light-dark(#ffffff, #0f172a); color: inherit; font: inherit; resize: vertical; }
.zbf-hub-inline-bar { display: flex; gap: 6px; justify-content: flex-end; }
.zbf-matrix-ann:last-child { margin-bottom: 0; }
.zbf-matrix-mark { padding: 0 2px; border-radius: 2px; background: light-dark(#fef08a, rgba(250, 204, 21, 0.34)); color: inherit; font-weight: 600; }
.zbf-matrix-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; flex: none; }
.zbf-matrix-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.zbf-matrix-btn { appearance: none; -moz-appearance: none; margin: 0; padding: 5px 11px; border-radius: 6px; border: 1px solid light-dark(rgba(15,23,42,0.18), rgba(148,163,184,0.28)); background: light-dark(#f8fafc, #0f172a); color: inherit; font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1.2; cursor: pointer; }
.zbf-matrix-btn:hover { background: light-dark(#e2e8f0, #334155); }
.zbf-matrix-btn.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
.zbf-matrix-btn.primary:hover { background: #1d4ed8; }
.zbf-matrix-status { font-size: 12px; opacity: 0.85; }
.zbf-evidence-bar { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 4px; padding-top: 4px; border-top: 1px dashed light-dark(rgba(15,23,42,0.1), rgba(148,163,184,0.18)); font-size: 11px; }
.zbf-evidence-badge { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 600; background: light-dark(rgba(15,23,42,0.06), rgba(148,163,184,0.16)); color: light-dark(#334155, #cbd5e1); }
.zbf-evidence-pill { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 4px; font-family: inherit; font-size: 10.8px; font-weight: 500; line-height: 1.35; cursor: pointer; }
.zbf-backlink-btn { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 4px; border: 1px solid light-dark(rgba(99,102,241,0.34), rgba(129,140,248,0.38)); background: light-dark(rgba(99,102,241,0.09), rgba(129,140,248,0.16)); color: light-dark(#4338ca, #c7d2fe); font-family: inherit; font-size: 10.8px; font-weight: 500; line-height: 1.35; cursor: pointer; }
:is(.zbf-matrix-dialog) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(.zbf-matrix-dialog), :is(.zbf-matrix-dialog) * { transition-duration: 0s; animation-duration: 0s; }
}
`;

export function matrixEl(doc: Document, tag: string): HTMLElement {
	return doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
}

export function ensureMatrixStyles(doc: Document): void {
	if (!doc) return;
	const existing = doc.getElementById(MATRIX_STYLE_ID);
	if (existing) {
		if (existing.textContent !== MATRIX_CSS) existing.textContent = MATRIX_CSS;
		return;
	}
	const style = matrixEl(doc, 'style') as HTMLStyleElement;
	style.id = MATRIX_STYLE_ID;
	style.textContent = MATRIX_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
}

export function writeMatrixClipboard(text: string, clipboard?: UnifiedClipboardService): boolean {
	if (clipboard?.writePayload('', text, true)) return true;
	try {
		const cb = (globalThis as any).Zotero?.Utilities?.Internal?.copyTextToClipboard;
		if (typeof cb === 'function') { cb(text); return true; }
	} catch { /* ignore */ }
	return false;
}

export function extractQueryTerms(rawQuery: string): string[] {
	return String(rawQuery || '')
		.split(/(?:\|\||&&)/)
		.map((s) => s.trim().toLowerCase())
		.filter((s) => s.length >= 2 || /[\u4e00-\u9fff]/.test(s))
		.sort((a, b) => b.length - a.length);
}

export function renderHighlightedSnippet(doc: Document, container: HTMLElement, text: string, terms: readonly string[]): void {
	if (!terms.length || !doc.createTextNode) {
		container.textContent = text;
		return;
	}
	const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	const re = new RegExp(`(${escaped.join('|')})`, 'gi');
	let last = 0;
	for (const match of text.matchAll(re)) {
		const idx = match.index ?? 0;
		if (idx > last) container.appendChild(doc.createTextNode(text.slice(last, idx)));
		const mark = matrixEl(doc, 'mark');
		mark.className = 'zbf-matrix-mark';
		mark.textContent = match[0];
		container.appendChild(mark);
		last = idx + match[0].length;
	}
	if (last < text.length) container.appendChild(doc.createTextNode(text.slice(last)));
}

export function createEvidenceLinkPill(doc: Document, link: ParsedAnnotationLink): HTMLButtonElement {
	const theme = resolveRelationPillTheme(link.relation);
	const pill = matrixEl(doc, 'button') as HTMLButtonElement;
	pill.type = 'button';
	pill.className = 'zbf-evidence-pill';
	pill.style.border = theme.border;
	pill.style.background = theme.background;
	pill.style.color = theme.color;
	pill.textContent = `${theme.icon} ${link.label}`;
	pill.title = link.uri;
	pill.addEventListener('click', (ev) => {
		ev.stopPropagation();
		void navigateToParsedAnnotationLink(link);
	});
	return pill;
}

export function renderHubEvidenceFooter(
	doc: Document,
	parent: HTMLElement,
	summary: AnnotationEvidenceSummary,
	zh: boolean,
): void {
	if (!summary.hasLinks) return;
	const bar = matrixEl(doc, 'div');
	bar.className = 'zbf-evidence-bar';
	const badgeText = formatEvidenceBadgeText(summary, zh);
	if (badgeText) {
		const badge = matrixEl(doc, 'span');
		badge.className = 'zbf-evidence-badge';
		badge.textContent = badgeText;
		bar.appendChild(badge);
	}
	if (summary.backlinkCount > 0) {
		const backBtn = matrixEl(doc, 'button') as HTMLButtonElement;
		backBtn.type = 'button';
		backBtn.className = 'zbf-backlink-btn';
		backBtn.textContent = zh
			? `↩ 被 ${summary.backlinkCount} 条批注引用`
			: `↩ Referenced by ${summary.backlinkCount} ${summary.backlinkCount === 1 ? 'annotation' : 'annotations'}`;
		backBtn.title = zh ? '点击跳至源批注 PDF' : 'Click to jump to source annotation PDF';
		backBtn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			void navigateToParsedAnnotationLink(buildBacklinkNavigationTarget(summary.backlinks[0]));
		});
		bar.appendChild(backBtn);
		if (summary.backlinkCount > 1) {
			for (const edge of summary.backlinks.slice(0, 3)) {
				const target = buildBacklinkNavigationTarget(edge);
				const srcBtn = createEvidenceLinkPill(doc, target);
				srcBtn.textContent = `↩ ${edge.fromPageLabel ? `P.${edge.fromPageLabel} ` : ''}#${edge.fromKey.slice(0, 6)}`;
				bar.appendChild(srcBtn);
			}
		}
	}
	parent.appendChild(bar);
}

export function renderMatrixEvidenceFooter(
	doc: Document,
	parent: HTMLElement,
	summary: AnnotationEvidenceSummary,
): void {
	if (!summary.hasLinks) return;
	const bar = matrixEl(doc, 'div');
	bar.className = 'zbf-evidence-bar';
	const compact = formatCompactEvidenceBadgeText(summary);
	if (compact) {
		const badge = matrixEl(doc, 'span');
		badge.className = 'zbf-evidence-badge';
		badge.textContent = compact;
		bar.appendChild(badge);
	}
	for (const link of summary.outgoingLinks) {
		bar.appendChild(createEvidenceLinkPill(doc, link));
	}
	for (const edge of summary.backlinks.slice(0, 3)) {
		const target = buildBacklinkNavigationTarget(edge);
		const backPill = createEvidenceLinkPill(doc, target);
		backPill.textContent = `↩ ${edge.fromPageLabel ? `P.${edge.fromPageLabel} ` : ''}#${edge.fromKey.slice(0, 6)}`;
		bar.appendChild(backPill);
	}
	parent.appendChild(bar);
}
