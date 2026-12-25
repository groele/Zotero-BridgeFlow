import { galleryToneCss } from './gallery-tones.ts';
const GALLERY_STYLE_ID = 'zbf-gallery-board-style';

export const GALLERY_BOARD_CSS = `
@keyframes zbfGalFadeIn { from { opacity: 0.9; transform: translateY(3px); } to { opacity: 1; transform: translateY(0); } }
@keyframes zbfCoverReveal { from { opacity: 0.25; transform: scale(1.015); } to { opacity: 1; transform: scale(1); } }

.zbf-items-tb-group { display: inline-flex; align-items: center; gap: 3px; margin-inline: 3px; }
.zbf-items-tb-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: light-dark(#475569, #cbd5e1); cursor: pointer; transition: background-color 0.16s cubic-bezier(0.22,1,0.36,1), color 0.16s ease, transform 0.14s cubic-bezier(0.22,1,0.36,1); }
.zbf-items-tb-icon:hover { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); color: var(--accent-blue,light-dark(#245eb7,#85baff)); }
.zbf-items-tb-icon:active { transform: scale(0.93); }
.zbf-items-tb-icon[aria-pressed="true"] { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); color: var(--accent-blue,light-dark(#245eb7,#85baff)); box-shadow: none; }

:is(#zotero-items-pane,.zotero-items-pane)[data-zbf-gallery] { position:relative }
:is(#zotero-items-pane,.zotero-items-pane)[data-zbf-gallery] > :not(#zbf-gallery-panel) { visibility:hidden !important; pointer-events:none !important; }
:is(#zotero-items-pane,.zotero-items-pane)[data-zbf-gallery] > #zbf-gallery-panel { position:absolute; inset:0; z-index:20; width:auto; height:auto; animation: zbfGalFadeIn 0.18s cubic-bezier(0.22,1,0.36,1); }
.zbf-gallery-panel * { box-sizing:border-box }
.zbf-gallery-panel { container-type:inline-size; flex: 1 1 auto; width: 100%; height: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--material-sidepane,light-dark(#f5f6f8,#212225)); color: var(--fill-primary,light-dark(#20242a,#ededf0)); font: 12.5px/1.45 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif; overflow: hidden; }

/* Minimal Single-Row Editorial Top Bar */
.zbf-gal-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 38px; padding: 5px 12px; border-bottom: 1px solid var(--material-border,light-dark(#0000001c,#ffffff24)); background: var(--material-background,light-dark(#fff,#28292c)); backdrop-filter: none; flex-wrap: wrap; flex: none; }
.zbf-gal-bar-left, .zbf-gal-bar-right { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.zbf-gal-tabs { display: inline-flex; align-items: center; gap: 16px; margin-right: 4px; }
.zbf-gal-tab { appearance: none; -moz-appearance: none; position: relative; border: 0; padding: 6px 2px; background: transparent; color: light-dark(#64748b, #94a3b8); font: 500 13px/1.2 system-ui; cursor: pointer; transition: color 0.16s ease; }
.zbf-gal-tab:hover { color: light-dark(#0f172a, #f1f5f9); }
.zbf-gal-tab::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px; background: linear-gradient(90deg, #635bd9, #169a99); transform: scaleX(0); opacity: 0; transition: transform 0.2s cubic-bezier(0.22,1,0.36,1), opacity 0.16s ease; }
.zbf-gal-tab[data-active="true"] { color: light-dark(#0f172a, #ffffff); font-weight: 650; }
.zbf-gal-tab[data-active="true"]::after { transform: scaleX(1); opacity: 1; }
.zbf-gal-count { font-size: 11.5px; padding: 1px 7px; border-radius: 999px; background: light-dark(rgba(15,23,42,0.05), rgba(255,255,255,0.08)); color: light-dark(#64748b, #94a3b8); font-variant-numeric: tabular-nums; }

.zbf-gal-search-box { position: relative; display: inline-flex; align-items: center; }
.zbf-gal-search-icon { position: absolute; left: 8px; color: light-dark(#94a3b8, #64748b); pointer-events: none; display: inline-flex; transition: color 0.15s ease; }
.zbf-gal-search-box:focus-within .zbf-gal-search-icon { color: light-dark(#4f46e5, #818cf8); }
.zbf-gal-search { appearance: none; -moz-appearance: none; margin: 0; width: clamp(96px,17cqi,164px); height: 28px; padding: 0 10px 0 27px; border-radius: 8px; border: 1px solid light-dark(rgba(15,23,42,0.07), rgba(148,163,184,0.16)); background: light-dark(#f1f5f9, #1e293b); color: inherit; font: 12px/1.2 system-ui; transition: width 0.2s cubic-bezier(0.22,1,0.36,1), background-color 0.16s, border-color 0.16s, box-shadow 0.16s; }
.zbf-gal-search:focus { outline: none; width: clamp(128px,21cqi,208px); background: light-dark(#ffffff, #0f172a); border-color: light-dark(rgba(79,70,229,0.5), rgba(129,140,248,0.55)); box-shadow: 0 0 0 3px light-dark(rgba(79,70,229,0.12), rgba(129,140,248,0.16)); }

.zbf-gal-select { appearance: none; -moz-appearance: none; margin: 0; height: 28px; padding: 0 8px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: light-dark(#475569, #cbd5e1); font: 500 12px/1.2 system-ui; cursor: pointer; transition: background-color 0.15s, color 0.15s, border-color 0.15s; }
.zbf-gal-select:hover { background: light-dark(#f1f5f9, #1e293b); color: light-dark(#0f172a, #ffffff); }
.zbf-gal-select:focus { outline: none; border-color: light-dark(rgba(79,70,229,0.35), rgba(129,140,248,0.45)); }

.zbf-gal-seg { display: inline-flex; padding: 3px; border-radius: 9px; background: light-dark(#edf1f7, #1e293b); gap: 2px; }
.zbf-gal-seg-btn { display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 6.5px; padding: 4px 10px; background: transparent; color: light-dark(#64748b, #94a3b8); font: 500 12px/1.2 system-ui; cursor: pointer; transition: background-color 0.18s cubic-bezier(0.22,1,0.36,1), color 0.16s, box-shadow 0.18s, transform 0.12s; }
.zbf-gal-seg-btn:hover { color: light-dark(#0f172a, #f8fafc); }
.zbf-gal-seg-btn:active { transform: scale(0.96); }
.zbf-gal-seg-btn[data-active="true"] { background: var(--material-background,light-dark(#fff,#28292c)); color: var(--fill-primary,light-dark(#20242a,#ededf0)); font-weight: 600; box-shadow: 0 1px 2px #0002; }

/* Viewport, Virtualized Masonry Grid & Soft Pastel Kanban Swimlanes */
.zbf-gal-status:not(:empty) { padding: 4px 12px; }
.zbf-gal-cover [hidden], .zbf-cover-tools [hidden], .zbf-cover-dialog [hidden] { display:none !important; }
.zbf-cover-tools,.zbf-cover-dialog {
  --cover-ink:light-dark(#202937,#ecf1f8); --cover-muted:light-dark(#566575,#b1bece);
  --cover-accent:light-dark(#185cb9,#90bfff); --cover-paper:light-dark(#fff,#26282e);
  --cover-stroke:light-dark(#d9dfe8,#464d59); --cover-wash:light-dark(#f4f6f9,#1c1e23);
  color:var(--cover-ink); font:14px/1.5 system-ui,"Microsoft YaHei UI",sans-serif;
}
.zbf-cover-tools {
  position:absolute; inset:auto 5px 5px auto; z-index:3; display:flex; align-items:center; padding:1px;
  background:var(--cover-paper); border-radius:7px; border:1px solid var(--cover-stroke);
  box-shadow:0 1px 5px #101c3024; opacity:0; pointer-events:none;
}
.zbf-gal-card:hover .zbf-cover-tools,.zbf-cover-tools:focus-within {opacity:1; pointer-events:auto}
@media (hover:none) { .zbf-cover-tools {opacity:1; pointer-events:auto} }
.zbf-cover-tools button,.zbf-cover-dialog button {
  appearance:none; box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; gap:5px;
  border:none; border-radius:5px; min-width:0; min-height:0; height:auto; max-height:none;
  background:transparent; font:inherit; color:inherit; cursor:pointer; margin:0; padding:5px 8px;
}
.zbf-cover-tools button {font-size:12px; padding:3px 6px; line-height:18px; color:var(--cover-ink)}
.zbf-cover-tools .zbf-cover-quick-reset {border-inline-start:1px solid var(--cover-stroke); border-start-start-radius:0; border-end-start-radius:0}
.zbf-cover-tools button:hover,.zbf-cover-dialog button:hover {background:var(--cover-wash);color:var(--cover-accent)}
.zbf-cover-tools button:focus-visible,.zbf-cover-dialog :is(button,input):focus-visible {outline:2px solid var(--cover-accent); outline-offset:1px}
.zbf-cover-dialog {
  width:min(660px,92vw); max-width:92vw; max-height:85vh; padding:0; border:1px solid var(--cover-stroke);
  border-radius:14px; box-sizing:border-box; overflow:hidden; background:var(--cover-paper); box-shadow:0 18px 68px #081d3840;
}
.zbf-cover-dialog[open] {display:flex;flex-direction:column}
.zbf-cover-dialog::backdrop {background:rgba(12,24,42,.34)}
.zbf-cover-dialog header,.zbf-cover-dialog footer {display:flex; align-items:center; gap:10px; flex:none; padding:13px 18px}
.zbf-cover-dialog header {padding-bottom:5px}
.zbf-cover-dialog strong {font-weight:600; font-size:17px; flex:none}
.zbf-cover-dialog .zbf-cover-close {padding:6px; margin-inline-start:auto; color:var(--cover-muted)}
.zbf-cover-dialog .zbf-cover-source-label {font-size:12px; font-weight:600; padding:2px 8px; color:var(--cover-accent); background:color-mix(in srgb,var(--cover-accent) 9%,transparent); border-radius:5px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis}
.zbf-cover-paper {font-size:13px; color:var(--cover-muted); white-space:nowrap; text-overflow:ellipsis; overflow:hidden; margin:0 18px 14px; flex:none}
.zbf-cover-paper:empty {margin-bottom:8px}
.zbf-cover-dialog .zbf-cover-search {flex:none; padding:6px 10px; font:inherit; color:inherit; background:var(--cover-paper); margin:0 18px 12px; border:1px solid var(--cover-stroke); border-radius:6px}
.zbf-cover-tiles {display:grid; grid-auto-rows:max-content; align-content:start; position:relative; gap:12px; grid-template-columns:repeat(auto-fit,minmax(min(100%,176px),1fr)); padding:16px 18px; overflow:auto; min-height:0; background:var(--cover-wash); border-block:1px solid var(--cover-stroke)}
.zbf-cover-dialog .zbf-cover-tile {
  display:flex; position:relative; flex-direction:column; gap:0; padding:0; margin:0; width:100%; min-width:0;
  min-height:calc(clamp(110px,20vh,148px) + 39px); height:auto !important; max-height:none !important; overflow:hidden; border-radius:9px; background:var(--cover-paper);
  border:1px solid var(--cover-stroke); color:var(--cover-ink); box-shadow:0 1px 2px #10203809;
}
.zbf-cover-dialog .zbf-cover-tile:hover {border-color:var(--cover-accent); background:var(--cover-paper); box-shadow:0 3px 10px #10203812}
.zbf-cover-dialog .zbf-cover-tile[aria-pressed=true] {border-color:var(--cover-accent);outline:1px solid var(--cover-accent);color:var(--cover-accent)}
.zbf-cover-dialog .zbf-cover-tile:focus-visible {outline:2px solid var(--cover-accent);outline-offset:2px}
.zbf-cover-tile img {display:block; width:100%; box-sizing:border-box; padding:7px; object-fit:contain; height:clamp(110px,20vh,148px); flex:none; background:white; border:none}
.zbf-cover-tile > span:last-child {border-top:1px solid var(--cover-stroke); display:flex; flex:none; align-items:center; gap:6px; box-sizing:border-box; padding:8px 11px; width:100%; color:var(--cover-muted); font-size:12px; white-space:nowrap; line-height:20px}
.zbf-cover-tile b {font-weight:600; color:var(--cover-ink); font-size:14px; margin-inline-end:auto; overflow:hidden; text-overflow:ellipsis}
.zbf-cover-selected {position:absolute; top:7px; right:7px; padding:3px 7px; font-size:12px; background:#195ab5; color:white; border-radius:5px; display:flex; gap:3px; align-items:center}
.zbf-cover-empty {display:flex; flex-direction:column; align-items:center; padding:28px 10px; gap:10px; color:var(--cover-muted)}
.zbf-cover-dialog footer {font-size:13px; color:var(--cover-muted); min-height:30px; padding-block:10px}
.zbf-cover-dialog .zbf-cover-reset {flex:none; margin-inline-start:auto; color:var(--cover-accent); font-size:14px}
@media (max-width:460px) { .zbf-cover-tiles {grid-template-columns:repeat(2,minmax(0,1fr)); padding:10px; gap:8px} .zbf-cover-tile > span:last-child {padding:7px} }
.zbf-toc-image { position:absolute; z-index:1; inset:0; width:100%; height:100%; object-fit:contain; background:white; pointer-events:none; }
.zbf-toc-batch,.zbf-toc-retry {
  appearance:none; border:1px solid light-dark(#cddbea,#4c596d); border-radius:7px; padding:4px 9px;
  font:500 13px/1.45 system-ui,"Microsoft YaHei UI",sans-serif; cursor:pointer;
  color:light-dark(#1a548b,#b4d9ff); background:light-dark(#f5faff,#242e39);
}
.zbf-toc-retry { position:absolute; z-index:3; bottom:5px; left:5px; padding:3px 6px; opacity:0; pointer-events:none; }
.zbf-gal-card:is(:hover,:focus-within) .zbf-toc-retry { opacity:1; pointer-events:auto; }
.zbf-toc-batch:hover,.zbf-toc-retry:hover { border-color:currentColor; }
.zbf-gal-cover-img[hidden] { display: none; }
.zbf-gal-viewport { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 12px 12px 18px; overflow-anchor: none; }
.zbf-gal-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--zbf-card-width, 220px)), 1fr)); gap: 11px; align-items: start; align-content: start; animation: zbfGalFadeIn 0.2s cubic-bezier(0.22,1,0.36,1); }
.zbf-gal-masonry-col { display: flex; flex-direction: column; gap: 11px; min-width: 0; }
.zbf-gallery-panel[data-density="compact"] .zbf-gal-grid, .zbf-gallery-panel[data-density="compact"] .zbf-gal-masonry-col { gap: 8px; }
.zbf-gal-virtual-spacer { flex: none; pointer-events: none; width: 100%; }

.zbf-gal-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 240px; padding: 36px 20px; text-align: center; color: light-dark(#64748b, #94a3b8); animation: zbfGalFadeIn 0.2s ease; }
.zbf-gal-empty p { margin: 0; font-size: 13.5px; font-weight: 500; }

.zbf-gal-board { display: flex; align-items: flex-start; gap: 13px; min-height: 100%; overflow-x: auto; padding-bottom: 10px; animation: zbfGalFadeIn 0.2s cubic-bezier(0.22,1,0.36,1); }
.zbf-gal-col { flex: 0 0 clamp(248px, calc(var(--zbf-card-width, 220px) + 56px), 440px); max-height: calc(100vh - 150px); display: flex; flex-direction: column; border-radius: 14px; background: var(--zbf-col-surface, rgba(100,116,139,0.045)); border: 1px solid light-dark(rgba(15,23,42,0.055), rgba(148,163,184,0.12)); overflow: hidden; transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s cubic-bezier(0.22,1,0.36,1), background-color 0.18s ease; }
.zbf-gallery-panel[data-density="compact"] .zbf-gal-col { flex: 0 0 clamp(220px, calc(var(--zbf-card-width, 220px) + 28px), 400px); }
.zbf-gal-col[data-drop-over="true"], .zbf-gal-col[data-col-drag-over="true"] { border-color: #4f46e5; box-shadow: 0 0 0 2.5px rgba(79,70,229,0.2), 0 8px 20px rgba(79,70,229,0.08); transform: scale(1.006); }
.zbf-gal-col-head { display: flex; align-items: center; gap: 8px; padding: 11px 12px 8px; flex: none; cursor: grab; user-select: none; }
.zbf-gal-col-head:active { cursor: grabbing; }
.zbf-gal-col-pill { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 6px; font-size: 12px; font-weight: 600; line-height: 1.4; max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-gal-col-count { font-size: 11.5px; font-weight: 600; color: light-dark(#64748b, #94a3b8); font-variant-numeric: tabular-nums; }
.zbf-gal-col-body { flex: 1 1 auto; overflow-y: auto; padding: 4px 10px 12px; display: flex; flex-direction: column; gap: 10px; }

/* Editorial Literature Card */
.zbf-gal-card { position: relative; display: flex; flex-direction: column; min-width: 0; gap: 6px; padding: 8px; border-radius: 7px; background: var(--material-background,light-dark(#fff,#28292c)); border: 1px solid var(--material-border,light-dark(#0000001c,#ffffff24)); box-shadow: 0 1px 2px rgba(15,23,42,0.035); cursor: pointer; transition: border-color .12s,box-shadow .12s; }
.zbf-gallery-panel[data-density="compact"] .zbf-gal-card { padding: 6px; gap: 4px; border-radius: 7px; }
.zbf-gal-card:hover { transform: none; box-shadow: 0 1px 4px #0001; border-color: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 40%,transparent); }
.zbf-gal-card:active { transform: translateY(0) scale(0.992); }
.zbf-gal-card[data-selected="true"] { border-color: var(--accent-blue,light-dark(#245eb7,#85baff)); box-shadow: 0 0 0 2px color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); }
.zbf-gal-card:focus-visible { outline: 2px solid light-dark(#4f46e5, #818cf8); outline-offset: 2px; }

/* Card Top Cover (PDF First Page / Abstract Excerpt / Clean Fallback) */
.zbf-gal-cover { position: relative; width: 100%; box-sizing: border-box; aspect-ratio: var(--zbf-cover-aspect, 1.95); height: var(--zbf-cover-height, auto); border-radius: 6px; overflow: hidden; background: light-dark(linear-gradient(135deg, #f4f6fa 0%, #eef2f8 100%), linear-gradient(135deg, #0f172a 0%, #152035 100%)); border: 1px solid light-dark(rgba(15,23,42,0.055), rgba(148,163,184,0.12)); flex: none; display: flex; align-items: center; justify-content: center; }
.zbf-gal-cover-img { width: 100%; height: 100%; object-fit: cover; object-position: top center; background: #ffffff; display: block; animation: zbfCoverReveal 0.24s cubic-bezier(0.22,1,0.36,1); transition: transform 0.3s cubic-bezier(0.22,1,0.36,1); }
.zbf-gal-card:hover .zbf-gal-cover-img { transform: scale(1.018); }
.zbf-gal-cover-abstract { width: 100%; height: 100%; padding: 9px 11px 14px; box-sizing: border-box; font-size: 11px; line-height: 1.56; color: light-dark(#4b5563, #94a3b8); overflow: hidden; align-self: flex-start; mask-image: linear-gradient(to bottom, #000 calc(100% - 22px), transparent 100%); -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 22px), transparent 100%); transition: padding-top 0.16s ease; }
.zbf-gal-cover:has(.zbf-gal-rate-float[data-has-rating="true"]) .zbf-gal-cover-abstract { padding-top: 28px; }
.zbf-gal-cover-fallback { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: light-dark(#94a3b8, #64748b); font-size: 11.5px; }

/* Hover-Reveal Floating Star Rater */
.zbf-gal-rate-float { position: absolute; top: 6px; right: 6px; z-index: 2; display: inline-flex; align-items: center; gap: 1px; padding: 2px 6px; border-radius: 999px; background: light-dark(rgba(255,255,255,0.92), rgba(15,23,42,0.88)); backdrop-filter: blur(6px); border: 1px solid rgba(15,23,42,0.08); box-shadow: 0 2px 8px rgba(0,0,0,0.09); opacity: 0; transform: translateY(-2px); transition: opacity 0.18s ease, transform 0.18s cubic-bezier(0.22,1,0.36,1); }
.zbf-gal-rate-float[data-has-rating="true"], .zbf-gal-card:hover .zbf-gal-rate-float { opacity: 1; transform: translateY(0); }
.zbf-gal-star { display: inline-block; font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", system-ui, sans-serif; font-size: 11px; line-height: 1; filter: grayscale(1) opacity(0.28); padding: 0.5px; cursor: pointer; transition: transform 0.14s cubic-bezier(0.34,1.56,0.64,1), filter 0.12s, opacity 0.12s; }
.zbf-gal-star[data-lit="true"] { filter: none; opacity: 1; }
.zbf-gal-rate-float[data-hover] .zbf-gal-star { filter: grayscale(1) opacity(0.22); }
.zbf-gal-rate-float[data-hover="1"] .zbf-gal-star:nth-child(-n+1),
.zbf-gal-rate-float[data-hover="2"] .zbf-gal-star:nth-child(-n+2),
.zbf-gal-rate-float[data-hover="3"] .zbf-gal-star:nth-child(-n+3),
.zbf-gal-rate-float[data-hover="4"] .zbf-gal-star:nth-child(-n+4),
.zbf-gal-rate-float[data-hover="5"] .zbf-gal-star:nth-child(-n+5) { filter: drop-shadow(0 1px 2px rgba(245,158,11,0.38)); opacity: 1; }
.zbf-gal-rate-float[data-clear-hint="true"] .zbf-gal-star[data-lit="true"] { opacity: 0.72; }
.zbf-gal-star:hover { transform: scale(1.22); }

/* Card Body Typography & Icon Metadata Rows */
.zbf-gal-title-row { display: flex; align-items: flex-start; gap: 6px; color: light-dark(#111827, #f1f5f9); }
.zbf-gal-title-icon { margin-top: 2px; color: light-dark(#94a3b8, #64748b); display: inline-flex; flex: none; transition: color 0.16s ease; }
.zbf-gal-card:hover .zbf-gal-title-icon { color: light-dark(#635bd9, #818cf8); }
.zbf-gal-title { font-weight: 600; font-size: 13px; line-height: 1.42; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.zbf-gal-title sub, .zbf-gal-title sup { font-size: 0.74em; line-height: 0; }

.zbf-gal-meta-stack { display: flex; flex-direction: column; gap: 4px; }
.zbf-gal-meta-row { display: flex; align-items: center; gap: 6px; font-size: 11.8px; line-height: 1.35; color: light-dark(#64748b, #94a3b8); min-width: 0; }
.zbf-gal-grid .zbf-gal-title-icon { display:none; }
.zbf-gal-grid .zbf-gal-title-row { margin:2px 2px 0; }
.zbf-gallery-panel[data-density="comfortable"] .zbf-gal-grid .zbf-gal-title { font-size:14px; line-height:1.4; }
.zbf-gal-grid .zbf-gal-meta-stack { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 10px; margin:0 2px 2px; }
.zbf-gal-grid .zbf-gal-meta-row { font-size:12px; }
.zbf-gal-grid .zbf-gal-meta-row svg { flex:none; opacity:.78; }
.zbf-gal-grid .zbf-gal-meta-row[data-field="calendar"] { font-variant-numeric:tabular-nums; }
.zbf-gal-grid .zbf-gal-meta-row:is([data-field="book"],[data-field="clock"]) { grid-column:1/-1; }
.zbf-gal-grid .zbf-gal-meta-row[data-field="book"] { font-weight:500; }
.zbf-gal-grid .zbf-gal-cover-abstract { font-size:12px; line-height:1.5; }
.zbf-gal-meta-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.zbf-gal-brief { font-size: 11.4px; line-height: 1.48; padding: 5px 8px; border-radius: 6px; background: light-dark(linear-gradient(90deg, #f0fdfa, #ecfdf5), rgba(20,184,166,0.12)); color: light-dark(#0f766e, #5eead4); border-left: 2.5px solid #14b8a6; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-line; }
.zbf-gal-brief-pill { display: inline-block; margin-inline-end: 4px; padding: 0 5px; border-radius: 4px; font-size: 10.5px; font-weight: 600; line-height: 1.35; border: 1px solid color-mix(in srgb, var(--zbf-tag-c, #0f766e) 32%, transparent); background: color-mix(in srgb, var(--zbf-tag-c, #0f766e) 14%, transparent); color: var(--zbf-tag-c, #0f766e); }

.zbf-gal-tags-row { display: flex; align-items: center; gap: 5px; flex-wrap: nowrap; overflow: hidden; margin-top: auto; padding-top: 1px; }
.zbf-gal-tag-pill { display: inline-flex; align-items: center; max-width: 116px; padding: 1.5px 7px; border-radius: 5px; font-size: 11px; font-weight: 500; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; transition: filter 0.14s ease; }
.zbf-gal-tag-pill:hover { filter: brightness(0.96); }
.zbf-gal-tag-more { display: inline-flex; align-items: center; padding: 1.5px 6px; border-radius: 5px; font-size: 10.5px; font-weight: 600; background: light-dark(#e0f2fe, rgba(56,189,248,0.18)); color: light-dark(#0369a1, #7dd3fc); flex: none; }

/* Inline Notes & Annotations Feed Cards inside Gallery */
.zbf-gal-feed-grid { display:block; height:100%; }
.zbf-gal-more { margin: 14px auto 4px; padding: 6px 18px; border-radius: 8px; border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.24)); background: light-dark(#ffffff, #1e293b); color: inherit; font: 500 12px/1.2 system-ui; cursor: pointer; display: block; transition: background-color 0.16s, border-color 0.16s, transform 0.12s, box-shadow 0.16s; }
.zbf-gal-more:hover { background: light-dark(#f8fafc, #334155); border-color: light-dark(rgba(79,70,229,0.35), rgba(129,140,248,0.4)); box-shadow: 0 2px 8px rgba(15,23,42,0.06); }
.zbf-gal-more:active { transform: scale(0.97); }
.zbf-gal-word-badge { position: absolute; top: 6px; left: 6px; z-index: 2; padding: 1.5px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: light-dark(rgba(37,99,235,0.92), rgba(59,130,246,0.92)); color: #ffffff; box-shadow: 0 2px 6px rgba(37,99,235,0.28); pointer-events: none; }
.zbf-gal-sel-bar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 30; display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 7px; max-width: calc(100% - 20px); padding: 6px 12px; border-radius: 16px; background: light-dark(rgba(15,23,42,0.92), rgba(30,41,59,0.96)); color: #f8fafc; box-shadow: 0 10px 28px rgba(15,23,42,0.28); backdrop-filter: blur(10px); }
.zbf-gal-sel-count { font-size: 12px; font-weight: 600; padding-inline-end: 4px; }
.zbf-gal-sel-btn { appearance: none; border: 1px solid rgba(255,255,255,0.18); border-radius: 999px; padding: 3px 10px; background: rgba(255,255,255,0.09); color: #f8fafc; font-size: 11.5px; font-weight: 500; cursor: pointer; }
.zbf-gal-sel-btn:hover { background: rgba(255,255,255,0.2); }
.zbf-gal-sel-btn.primary { background: #2563eb; border-color: #2563eb; color: #ffffff; font-weight: 600; }
.zbf-gal-sel-btn.primary:hover { background: #1d4ed8; }

${galleryToneCss}
@media (prefers-reduced-motion: reduce) {
  :is(#zotero-items-pane,.zotero-items-pane)[data-zbf-gallery] > #zbf-gallery-panel, .zbf-gal-grid, .zbf-gal-board, .zbf-gal-cover-img, .zbf-gal-empty { animation: none !important; }
  .zbf-gal-card, .zbf-gal-cover-img, .zbf-gal-col, .zbf-gal-tab::after, .zbf-gal-rate-float, .zbf-gal-star { transition: none !important; }
}
:is(.zbf-gallery-panel,.zbf-items-tb-group) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(.zbf-gallery-panel,.zbf-items-tb-group), :is(.zbf-gallery-panel,.zbf-items-tb-group) * { transition-duration: 0s; animation-duration: 0s; }
}
`;

export function galEl<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K): HTMLElementTagNameMap[K] {
	return doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
}

export function ensureGalleryStyles(doc: Document): void {
	if (!doc) return;
	const existing = doc.getElementById(GALLERY_STYLE_ID);
	if (existing) {
		if (existing.textContent !== GALLERY_BOARD_CSS) existing.textContent = GALLERY_BOARD_CSS;
		return;
	}
	const style = galEl(doc, 'style');
	style.id = GALLERY_STYLE_ID;
	style.textContent = GALLERY_BOARD_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
}
