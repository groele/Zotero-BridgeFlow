export const MARGIN_STYLE_ID = 'zbf-reader-margin-comments-style';

export const MARGIN_COMMENTS_CSS = `
/* Keep the first rail reachable even if a zoomed page is wider than the viewport. */
.pdfViewer[data-zbf-margin-side="left"] { --zbf-left-gap: 264px; --zbf-right-gap: 8px; }
.pdfViewer[data-zbf-margin-side="right"] { --zbf-left-gap: 8px; --zbf-right-gap: 264px; }
.pdfViewer[data-zbf-margin-side="both"] { --zbf-left-gap: 180px; --zbf-right-gap: 180px; }
.pdfViewer[data-zbf-margin-side]:not(.scrollHorizontal,.scrollWrapped):not(:has(> .spread)) {
  padding-left: var(--zbf-left-gap) !important; padding-right: var(--zbf-right-gap) !important;
}
.pdfViewer[data-zbf-margin-side="left"]:not(.scrollHorizontal,.scrollWrapped) > .page { margin-right: 0 !important; }
.pdfViewer[data-zbf-margin-side="right"]:not(.scrollHorizontal,.scrollWrapped) > .page { margin-left: 0 !important; }
.pdfViewer[data-zbf-margin-side]:is(.scrollHorizontal,.scrollWrapped) > .page,
.pdfViewer[data-zbf-margin-side] > .spread > .page {
  margin-left: var(--zbf-left-gap) !important; margin-right: var(--zbf-right-gap) !important;
}
/* Between adjacent pages each card must fit inside its own 180px gutter (18px leader + 6px clearance). */
.pdfViewer[data-zbf-margin-side="both"]:is(.scrollHorizontal,.scrollWrapped) > .page .zbf-margin-rail,
.pdfViewer[data-zbf-margin-side="both"] > .spread > .page .zbf-margin-rail { max-width: 156px; }
.page[data-zbf-margins="active"] { overflow: visible !important; }
.zbf-margin-layer {
  position: absolute; inset: 0; pointer-events: none; z-index: 6; overflow: visible;
}
.zbf-margin-svg {
  position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none;
}
.zbf-margin-leader {
  fill: none; stroke-width: 1.65; stroke-linecap: round; stroke-linejoin: round; opacity: 0.92;
  transition: opacity 0.18s ease, stroke-width 0.18s ease, filter 0.18s ease;
}
.zbf-margin-leader[data-active="true"] {
  opacity: 1; stroke-width: 2.45; filter: drop-shadow(0 1px 4px rgba(15, 23, 42, 0.2));
}
.zbf-margin-halo { opacity: 0.18; transition: r 0.16s ease, opacity 0.16s ease; }
.zbf-margin-dot { opacity: 0.9; transition: r 0.15s ease, opacity 0.15s ease; }
.zbf-margin-dot-end {
  fill: light-dark(#ffffff, #181f2c); stroke-width: 1.8; opacity: 0.96;
  transition: r 0.15s ease, opacity 0.15s ease;
}
.zbf-margin-rail {
  position: absolute; top: 0; bottom: 0; width: 236px; pointer-events: none;
}
.zbf-margin-rail[data-side="left"] { right: calc(100% + 18px); }
.zbf-margin-rail[data-side="right"] { left: calc(100% + 18px); }
.zbf-margin-rail[data-scroll="true"] {
  overflow-y: auto; pointer-events: auto; padding-inline: 2px;
}
.zbf-margin-card {
  position: absolute; left: 0; right: 0; pointer-events: auto; box-sizing: border-box;
  border-radius: 7px; padding: 9px 11px;
  border: 1px solid light-dark(rgba(15,23,42,0.09), rgba(148,163,184,0.2));
  background: var(--material-background,light-dark(#fff,#28292c));
  color: light-dark(#18202c, #e5ecf6);
  box-shadow: 0 1px 2px light-dark(rgba(15,23,42,0.04), rgba(0,0,0,0.24)), 0 6px 18px light-dark(rgba(15,23,42,0.07), rgba(0,0,0,0.34));
  font-family: system-ui, -apple-system, "Microsoft YaHei UI", sans-serif;
  font-size: 12.5px; line-height: 1.52;
  transition: box-shadow 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}
.zbf-margin-rail[data-side="left"] .zbf-margin-card { border-right: 3px solid var(--zbf-card-color, #e5a800); }
.zbf-margin-rail[data-side="right"] .zbf-margin-card { border-left: 3px solid var(--zbf-card-color, #e5a800); }
.zbf-margin-card:hover,
.zbf-margin-card[data-active="true"] {
  box-shadow: 0 2px 6px light-dark(rgba(15,23,42,0.06), rgba(0,0,0,0.32)), 0 12px 26px light-dark(rgba(15,23,42,0.12), rgba(0,0,0,0.48));
  border-color: var(--zbf-card-color, #3b63f6); transform: translateY(-1px); z-index: 10;
}
.zbf-margin-card[data-compact="true"] .zbf-mc-body {
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.zbf-margin-card[data-compact="true"] .zbf-mc-tags,
.zbf-margin-card[data-compact="true"] .zbf-mc-backlinks,
.zbf-margin-card[data-compact="true"] .zbf-mc-expand-btn { display: none; }
.zbf-mc-head {
  display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 5px;
}
.zbf-mc-sem-btn {
  display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px; border-radius: 999px;
  border: 1px solid transparent;
  background: light-dark(rgba(15,23,42,0.055), rgba(255,255,255,0.08));
  color: inherit; font-size: 11px; font-weight: 600; cursor: pointer;
}
.zbf-mc-sem-btn:hover { border-color: var(--zbf-card-color, #3b63f6); }
.zbf-mc-dot {
  width: 8px; height: 8px; border-radius: 50%; background: var(--zbf-card-color, #ffd400); flex: none;
}
.zbf-mc-actions {
  display: inline-flex; align-items: center; gap: 2px; opacity: 0.34; filter: grayscale(1);
  transition: opacity 0.16s ease, filter 0.16s ease;
}
.zbf-margin-card:hover .zbf-mc-actions,
.zbf-margin-card[data-active="true"] .zbf-mc-actions { opacity: 0.92; filter: none; }
.zbf-mc-act-btn {
  width: 22px; height: 22px; border: 0; border-radius: 5px; background: transparent;
  color: light-dark(#64748b, #94a3b8); font-size: 11.5px; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
}
.zbf-mc-act-btn:hover {
  background: light-dark(rgba(59,99,246,0.1), rgba(108,142,255,0.18));
  color: light-dark(#2563eb, #93c5fd);
}
.zbf-mc-body {
  cursor: text; white-space: pre-wrap; word-break: break-word; min-height: 18px;
}
.zbf-mc-body[data-collapsed="true"] {
  display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
}
.zbf-mc-body[data-empty="true"] {
  color: light-dark(#94a3b8, #64748b); font-style: italic;
}
.zbf-mc-expand-btn {
  display: inline-flex; align-items: center; gap: 3px; margin-top: 4px; padding: 1px 6px;
  border: 0; border-radius: 4px;
  background: light-dark(rgba(15,23,42,0.045), rgba(255,255,255,0.07));
  color: light-dark(#475569, #94a3b8); font-size: 10.5px; font-weight: 500; cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
.zbf-mc-expand-btn:hover {
  background: light-dark(rgba(59,99,246,0.12), rgba(108,142,255,0.2));
  color: light-dark(#2563eb, #93c5fd);
}
.zbf-mc-editor {
  width: 100%; min-height: 60px; box-sizing: border-box;
  border: 1.5px solid #3b63f6; border-radius: 6px; padding: 5px 7px;
  background: light-dark(#ffffff, #0f172a); color: inherit;
  font-family: inherit; font-size: 12.5px; line-height: 1.45; resize: vertical; outline: none;
}
.zbf-mc-link-pill {
  display: inline-flex; align-items: center; gap: 3px; padding: 1px 7px; margin: 2px 3px 2px 0;
  border-radius: 999px; border: 1px solid rgba(59,99,246,0.34); background: rgba(59,99,246,0.11);
  color: light-dark(#2563eb, #93c5fd); font-size: 11px; font-weight: 600;
  cursor: pointer; vertical-align: baseline;
}
.zbf-mc-link-pill:hover { background: #2563eb; color: #ffffff; }
.zbf-mc-link-pill[data-rel="supports"] {
  border-color: rgba(22,163,74,0.36); background: rgba(22,163,74,0.12);
  color: light-dark(#15803d, #86efac);
}
.zbf-mc-link-pill[data-rel="contradicts"] {
  border-color: rgba(220,38,38,0.36); background: rgba(220,38,38,0.12);
  color: light-dark(#b91c1c, #fca5a5);
}
.zbf-mc-link-pill[data-rel="explains"] {
  border-color: rgba(217,119,6,0.36); background: rgba(217,119,6,0.12);
  color: light-dark(#b45309, #fcd34d);
}
.zbf-mc-tags {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 6px;
}
.zbf-mc-tag {
  display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 4px;
  background: light-dark(#eef2ff, rgba(99,102,241,0.18));
  color: light-dark(#4338ca, #c7d2fe); font-size: 10.5px; font-weight: 500;
}
.zbf-mc-tag-rm {
  border: 0; padding: 0; background: transparent; color: inherit;
  cursor: pointer; opacity: 0.7; font-size: 10px;
}
.zbf-mc-backlinks {
  margin-top: 6px; padding-top: 5px;
  border-top: 1px dashed light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.2));
  font-size: 11px; color: light-dark(#64748b, #94a3b8);
}
.zbf-mc-bl-item {
  display: block; width: 100%; text-align: left; border: 0; border-radius: 4px;
  padding: 2px 5px; margin-top: 3px;
  background: light-dark(rgba(15,23,42,0.04), rgba(255,255,255,0.05));
  color: inherit; font-size: 11px; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.zbf-mc-bl-item:hover { background: rgba(59,99,246,0.12); color: light-dark(#2563eb, #93c5fd); }
.zbf-link-peek {
  position: fixed; z-index: 2147483640; width: 300px; max-width: 82vw; padding: 10px 12px;
  border-radius: 7px;
  border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.28));
  background: light-dark(#ffffff, #18202e); color: light-dark(#18202c, #e5ecf6);
  box-shadow: 0 14px 36px rgba(0,0,0,0.24);
  font-family: system-ui, -apple-system, "Microsoft YaHei UI", sans-serif;
  font-size: 12px; line-height: 1.48; pointer-events: none;
}
.zbf-link-peek-title {
  font-weight: 700; font-size: 11.5px; color: light-dark(#2563eb, #93c5fd); margin-bottom: 4px;
}
.zbf-link-peek-quote {
  font-style: italic; color: light-dark(#64748b, #94a3b8);
  border-inline-start: 2.5px solid #3b63f6; padding-inline-start: 7px; margin-bottom: 5px;
}
.zbf-slash-picker {
  position: fixed; z-index: 2147483642; width: 316px; max-height: 280px; overflow-y: auto;
  padding: 6px; border-radius: 9px;
  border: 1px solid light-dark(rgba(15,23,42,0.16), rgba(148,163,184,0.28));
  background: light-dark(#ffffff, #18202e); color: light-dark(#18202c, #e5ecf6);
  box-shadow: 0 12px 32px rgba(0,0,0,0.26);
  font-family: system-ui, -apple-system, "Microsoft YaHei UI", sans-serif; font-size: 12px;
}
.zbf-slash-rels {
  display: flex; flex-wrap: wrap; gap: 4px; padding-bottom: 6px; margin-bottom: 4px;
  border-bottom: 1px solid light-dark(rgba(15,23,42,0.1), rgba(148,163,184,0.2));
}
.zbf-slash-rel-pill {
  padding: 2px 7px; border-radius: 999px;
  border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.24));
  background: transparent; color: light-dark(#475569, #cbd5e1);
  font-size: 10.5px; font-weight: 600; cursor: pointer;
}
.zbf-slash-rel-pill[data-active="true"] {
  border-color: #3b63f6; background: #3b63f6; color: #ffffff;
}
.zbf-slash-rel-pill[data-rel="supports"][data-active="true"] { border-color: #16a34a; background: #16a34a; }
.zbf-slash-rel-pill[data-rel="contradicts"][data-active="true"] { border-color: #dc2626; background: #dc2626; }
.zbf-slash-rel-pill[data-rel="explains"][data-active="true"] { border-color: #d97706; background: #d97706; }
.zbf-slash-group {
  padding: 4px 6px 2px; font-size: 10.5px; font-weight: 700;
  color: light-dark(#64748b, #94a3b8); letter-spacing: 0.02em;
}
.zbf-slash-opt {
  display: block; width: 100%; text-align: left; border: 0; border-radius: 6px;
  padding: 5px 7px; background: transparent; color: inherit; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.zbf-slash-opt:hover,
.zbf-slash-opt[data-active="true"] { background: rgba(59,99,246,0.14); color: light-dark(#1d4ed8, #93c5fd); }
.zbf-slash-empty { padding: 10px 8px; text-align: center; font-size: 11.5px; color: light-dark(#64748b, #94a3b8); }
.zbf-slash-hint {
  margin-top: 5px; padding-top: 4px;
  border-top: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.16));
  font-size: 10.5px; color: light-dark(#64748b, #94a3b8); text-align: center;
}
`;

export function ensureMarginStyles(doc: Document): void {
	if (!doc) return;
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const existing = doc.getElementById(MARGIN_STYLE_ID);
	if (existing) {
		if (existing.textContent !== MARGIN_COMMENTS_CSS) existing.textContent = MARGIN_COMMENTS_CSS;
		return;
	}
	const el = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
	el.id = MARGIN_STYLE_ID;
	el.textContent = MARGIN_COMMENTS_CSS;
	head.appendChild(el);
}

export function removeMarginStyles(doc: Document): void {
	doc?.getElementById?.(MARGIN_STYLE_ID)?.remove?.();
}

export function buildMarginToolbarButton(
	doc: Document,
	active: boolean,
	tooltip: string,
	onClick: (btn: HTMLButtonElement) => void,
): HTMLButtonElement {
	const btn = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.id = 'zbf-margin-comments-toggle';
	btn.className = active ? 'toolbar-button active' : 'toolbar-button';
	btn.tabIndex = -1;
	btn.title = tooltip;
	const svgNs = 'http://www.w3.org/2000/svg';
	const svg = doc.createElementNS(svgNs, 'svg');
	svg.setAttribute('width', '16');
	svg.setAttribute('height', '16');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '1.4');
	for (const [x, y, w, h, rx] of [[1.8, 2.2, 7.2, 11.6, 1.2], [10.8, 3.2, 3.6, 4.4, 0.9], [10.8, 9.2, 3.6, 3.6, 0.9]]) {
		const r = doc.createElementNS(svgNs, 'rect');
		r.setAttribute('x', String(x));
		r.setAttribute('y', String(y));
		r.setAttribute('width', String(w));
		r.setAttribute('height', String(h));
		r.setAttribute('rx', String(rx));
		svg.appendChild(r);
	}
	const p = doc.createElementNS(svgNs, 'path');
	p.setAttribute('d', 'M9 5.4h1.8');
	svg.appendChild(p);
	btn.appendChild(svg);
	btn.addEventListener('click', () => onClick(btn));
	return btn;
}
