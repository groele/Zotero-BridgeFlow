import { SIDEBAR_CSS } from './sidebar-styles.ts';

export const WORKSPACE_CSS = `
:root {
  --zbf-surface: var(--material-sidepane, light-dark(#f7f8fa, #242528));
  --zbf-card: var(--material-background, light-dark(#ffffff, #2b2c30));
  --zbf-border: var(--material-border, light-dark(rgba(0,0,0,0.09), rgba(255,255,255,0.1)));
  --zbf-text: var(--fill-primary, light-dark(#1f2328, #e6edf3));
  --zbf-muted: var(--fill-secondary, light-dark(#6e7781, #9198a1));
  --zbf-hover: light-dark(rgba(0,0,0,0.05), rgba(255,255,255,0.07));
  --zbf-accent: var(--accent-blue, light-dark(#245ac7, #6ea8fe));
  --zbf-accent-soft: color-mix(in srgb, var(--zbf-accent) 13%, transparent);
}

#tab-bar-container[data-zbf-inline]:not([hidden]) { flex: 1 1 0%; min-width: 0; overflow: hidden; }
#tab-bar-container[data-zbf-inline] > div { min-width: 0; flex: 1 1 0%; }
#tab-bar-container[data-zbf-inline] .tab-bar-inner-container { --zbf-tab-height: 28px; min-width: 0; min-height: var(--tab-min-height, 36px); align-items: center; }
#tab-bar-container[data-zbf-inline] ~ #zotero-tabs-toolbar { flex: 0 0 auto; -moz-window-dragging: no-drag; }
#tab-bar-container[data-zbf-inline] .pinned-tabs { display: block !important; flex: 0 1 auto; min-width: 0; max-width: 42%; padding: 0; -moz-window-dragging: no-drag; }
#tab-bar-container[data-zbf-inline] .pinned-tabs .tabs { padding: 4px 1px; position: static; overflow: visible; }
#tab-bar-container[data-zbf-inline] .pinned-tabs .tab { flex: 0 1 200px; min-width: 0; max-width: 200px; height: var(--zbf-tab-height); -moz-window-dragging: no-drag; }
#tab-bar-container[data-zbf-inline] .tabs-wrapper,
#tab-bar-container[data-zbf-inline] .scroll-start-arrow,
#tab-bar-container[data-zbf-inline] .scroll-end-arrow { display: none !important; }

#zbf-inline, #zbf-inline *, .zbf-pinned-strip, .zbf-pinned-strip *, #zbf-toolbar-actions, #zbf-toolbar-actions *, #zbf-hub-backdrop, #zbf-hub-backdrop *, .zbf-prompt-backdrop, .zbf-prompt-backdrop *, .zbf-popup-menu, .zbf-popup-menu *, #zbf-spotlight-panel, #zbf-spotlight-panel * {
  -moz-window-dragging: no-drag;
}

#zbf-inline {
  display: flex; align-items: center; flex: 1 1 0%; min-width: 0; min-height: var(--tab-min-height, 36px);
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none; gap: 6px; padding: 0 6px; box-sizing: border-box;
  font: 12px system-ui, "Microsoft YaHei UI", sans-serif; color: var(--zbf-text);
}
#zbf-inline[hidden], .zbf-pinned-strip[hidden], .zbf-hheading[hidden], .zbf-hsection-body[hidden] { display: none !important; }

.zbf-pinned-strip {
  display: flex; align-items: center; gap: 4px; max-width: 35%; min-width: 0; min-height: var(--tab-min-height, 36px);
  padding-inline: 4px; border-inline-end: 1px solid var(--zbf-border);
  overflow-x: auto; overflow-y: hidden; scrollbar-width: none; flex: 0 1 auto;
}
.zbf-pinned-chip {
  display: inline-flex; align-items: center; gap: 4px; height: 28px; max-width: 116px; padding: 0 9px;
  border: 0; border-radius: 6px; background: color-mix(in srgb, #f59e0b 12%, transparent);
  color: var(--zbf-text); font: 12px system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; flex: none;
  transition: background-color .14s ease, box-shadow .14s ease, transform .1s ease;
}
.zbf-pinned-chip:active { transform: scale(0.97); }
.zbf-pinned-chip.icon-only { max-width: 28px; padding: 0 7px; }
.zbf-pinned-chip.selected { background: var(--zbf-card); box-shadow: inset 0 -2px var(--zbf-accent),0 0 0 1px var(--zbf-border); font-weight: 600; }
.zbf-pinned-chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-pinned-more {
  appearance: none; -moz-appearance: none; margin: 0; height: 28px; padding: 0 7px; border-radius: 6px; border: 1px solid var(--zbf-border);
  background: var(--zbf-card); color: var(--zbf-muted); font: 600 11px system-ui, sans-serif; cursor: pointer; flex: none;
}

.zbf-hsection { position: relative; display: inline-flex; align-items: center; flex: none; height: 28px; gap: 4px; }
.zbf-hsection-body { display: contents; }
.zbf-hsection[data-grouped="true"]::after {
  content: ""; position: absolute; left: 2px; right: 2px; bottom: -3px; height: 2px; border-radius: 1px;
  background: color-mix(in srgb, var(--zbf-gcolor, var(--zbf-accent)) 72%, transparent); pointer-events: none;
}
.zbf-hheading {
  display: inline-flex; align-items: center; gap: 5px; max-width: 180px; height: 28px; padding: 0 9px;
  border: 0; border-radius: 6px; background: transparent; color: var(--zbf-text);
  font: 600 12px/1 system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; white-space: nowrap; flex: none;
  overflow: hidden; text-overflow: ellipsis;
}
.zbf-hheading:hover { background: var(--zbf-hover); }
.zbf-htab {
  display: inline-flex; align-items: center; gap: 4px; height: 28px; max-width: 185px; padding-inline: 10px 6px;
  border: 0; border-radius: 6px; background: transparent; color: var(--zbf-muted);
  font: 12px system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; flex: none; transition: background-color .12s ease, color .12s ease, transform .1s ease;
}
.zbf-htab:hover { background: var(--zbf-hover); color: var(--zbf-text); }
.zbf-htab:active { transform: scale(0.98); }
.zbf-htab:focus-visible, .zbf-vtab-row:focus-visible { outline: 2px solid var(--zbf-accent); outline-offset: -2px; }
.zbf-htab.selected { background: var(--zbf-card); color: var(--zbf-text); box-shadow: inset 0 -2px var(--zbf-accent),0 0 0 1px var(--zbf-border); font-weight: 600; }
.zbf-htab.sleeping { opacity: 0.65; }
.zbf-htab.virtual { opacity: 0.62; box-shadow: inset 0 0 0 1px var(--zbf-border); }
.zbf-htab[data-zbf-drop="stack"] { outline: 2px solid var(--zbf-accent); outline-offset: -2px; }
.zbf-htab.zbf-chip-collapsed { min-width: 30px; max-width: 36px; padding-inline: 8px; justify-content: center; background: color-mix(in srgb, currentColor 5%, transparent); }
.zbf-htab.zbf-chip-collapsed .zbf-htab-close { display: none; }
.zbf-htab-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-tb-icon { flex: none; display: inline-block; vertical-align: middle; pointer-events: none; }
.zbf-htab-close {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; min-width: 0; margin: 0; padding: 0; box-sizing: border-box;
  border: 0; border-radius: 4px; background: transparent; color: var(--zbf-muted); cursor: pointer; opacity: 0; flex: none;
}
.zbf-htab:hover .zbf-htab-close, .zbf-htab.selected .zbf-htab-close { opacity: 1; }
.zbf-htab-close:hover { background: var(--zbf-hover); color: var(--zbf-text); }
.zbf-add-group {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; min-width: 0; margin: 0; padding: 0; box-sizing: border-box;
  border: 0; border-radius: 6px; background: transparent; color: var(--zbf-muted); cursor: pointer; flex: none;
}
.zbf-add-group:hover { background: var(--zbf-hover); color: var(--zbf-text); }
.zbf-inline-edit {
  appearance: none; -moz-appearance: none; margin: 0; flex: none; height: 28px; min-width: 84px; max-width: 180px; padding: 0 8px; box-sizing: border-box;
  border: 1.5px solid var(--zbf-accent); border-radius: 6px; background: var(--zbf-card); color: var(--zbf-text);
  font: 12px system-ui, "Microsoft YaHei UI", sans-serif; outline: none;
}

#zbf-toolbar-actions {
  display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto;
  margin-inline: 4px 6px; padding-inline-start: 5px; border-inline-start: 1px solid var(--zbf-border);
}
#zbf-toolbar-actions[hidden], .zbf-tb-count[hidden], .zbf-tb-icon-only .zbf-tb-label { display: none !important; }
#zbf-toolbar-actions .zbf-tb-btn {
  appearance: none; position: relative; display: inline-flex; align-items: center; justify-content: center;
  flex: none; gap: 4px; height: 28px; min-width: 28px; margin: 0; box-sizing: border-box; padding: 0 6px;
  border: 1px solid transparent; border-radius: 4px; background: transparent; color: var(--zbf-text);
  font: 12px/1 system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; white-space: nowrap;
}
#zbf-toolbar-actions .zbf-tb-btn:hover { background: var(--zbf-hover); }
#zbf-toolbar-actions .zbf-tb-btn:active { background: color-mix(in srgb, var(--zbf-text) 11%, transparent); }
#zbf-toolbar-actions .zbf-tb-btn:focus-visible { outline: 1px solid currentColor; outline-offset: -2px; }
.zbf-tb-btn > svg { flex: none; color: var(--zbf-muted); }
.zbf-tb-btn[aria-pressed="true"] > svg, .zbf-tb-btn:hover > svg { color: var(--zbf-text); }
.zbf-tb-btn[aria-pressed="true"]::after {
  content: ""; position: absolute; inset-inline: 8px; bottom: 2px;
  height: 1px; background: currentColor; opacity: .65; pointer-events: none;
}
.zbf-tb-count {
  min-width: 13px; padding: 1px 3px; box-sizing: border-box; border: 1px solid var(--zbf-border);
  border-radius: 4px; color: var(--zbf-muted); text-align: center;
  font-size: 10px; font-variant-numeric: tabular-nums; line-height: 1;
}
.zbf-tb-attention .zbf-tb-count { color: var(--zbf-text); font-weight: 600; }
@media (max-width: 820px) {
  #zbf-toolbar-actions .zbf-tb-btn:not([data-action="workspace"]) .zbf-tb-label { display: none; }
  #zbf-toolbar-actions .zbf-tb-btn { padding-inline: 4px; }
}
@media (max-width: 620px) {
  #zbf-toolbar-actions .zbf-tb-label { display: none; }
}

${SIDEBAR_CSS}

.zbf-hover-card {
  position: fixed; z-index: 2147483647; width: 320px; padding: 11px 13px; border-radius: 10px;
  border: 1px solid var(--zbf-border); background: var(--zbf-card); color: var(--zbf-text);
  box-shadow: 0 12px 30px rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.06); pointer-events: none; font: 12px/1.5 system-ui, sans-serif;
}
.zbf-hc-title { font-weight: 600; margin-bottom: 3px; line-height: 1.4; overflow-wrap: anywhere; }
.zbf-hc-meta { font-size: 11px; color: var(--zbf-muted); overflow-wrap: anywhere; }
.zbf-hc-note { margin-top: 5px; padding: 4px 7px; border-radius: 5px; background: var(--zbf-accent-soft); color: var(--zbf-accent); font-size: 11px; }

#zbf-page-comparison {
  position: fixed; top: 64px; right: 16px; width: min(410px,calc(100vw - 32px)); max-height: calc(100vh - 84px); overflow: auto;
  box-sizing: border-box; z-index: 2147483646; padding: 14px 16px; color: var(--fill-primary,CanvasText);
  background: var(--color-background,Canvas); border: 1px solid var(--color-border,GrayText); border-radius: 9px;
  box-shadow: 0 6px 22px light-dark(#0002,#0006); font: 14px/1.5 system-ui, sans-serif;
}
#zbf-page-comparison > div:first-child { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px }
#zbf-page-comparison p { font-size:13px; margin:2px 0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
#zbf-page-comparison button { appearance:none; margin:0; border:none; color:var(--accent-blue,LinkText); background:transparent; cursor:pointer; font:13px system-ui }
#zbf-page-comparison .zbf-compare-groups { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; margin:14px 0 10px }
#zbf-page-comparison .zbf-compare-groups button { display:flex; flex-direction:column; justify-content:center; align-items:center; gap:3px; line-height:1.35;
  height:auto; min-height:66px; max-height:none; padding:8px 4px; border-radius:6px; background:var(--fill-quinary,ButtonFace); color:inherit }
#zbf-page-comparison .zbf-compare-groups button:enabled:is(:hover,:focus-visible) { background:var(--accent-blue10,Highlight); color:var(--accent-blue,HighlightText) }
#zbf-page-comparison button:disabled { opacity:.5; cursor:default }
#zbf-page-comparison strong { font-weight:600 }
#zbf-page-comparison button strong { font-size:19px; display:block; font-variant-numeric:tabular-nums }
#zbf-page-comparison small { font-size:13px; color:var(--fill-secondary,GrayText) }
#zbf-spotlight-panel {
  z-index: 2147483647;
  position: fixed; width: 520px; max-width: calc(100vw - 24px); padding: 8px 9px 7px; box-sizing: border-box;
  border-radius: 9px; background: var(--color-background, var(--zbf-card)); color: var(--zbf-text);
  border: 1px solid var(--zbf-border); box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001;
  font: 13px/1.4 system-ui, "Microsoft YaHei UI", sans-serif; display: flex; flex-direction: column; gap: 4px;
}
.zbf-spot-input-wrap {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 6px; background: var(--fill-quinary, var(--zbf-hover)); color: var(--zbf-muted);
}
#zbf-spotlight-input {
  appearance: none; -moz-appearance: none; flex: 1; min-width: 0; width: 100%; box-sizing: border-box; padding: 0; border: 0;
  background: transparent; color: var(--zbf-text); font: 14px/1.4 system-ui, sans-serif; outline: none;
}
.zbf-spot-clear { appearance: none; border: 0; border-radius: 4px; width: 20px; height: 20px; background: transparent; color: var(--zbf-muted); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.zbf-spot-clear:hover { background: var(--zbf-hover); color: var(--zbf-text); }
.zbf-spot-clear[hidden] { display: none !important; }
.zbf-spot-footer { padding: 8px 10px 2px; border-top: 1px solid var(--zbf-border); font-size: 12px; color: var(--zbf-muted); text-align: start; }
#zbf-spotlight-list { max-height: 440px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; padding-right: 2px; }
.zbf-spot-sec-head {
  display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 4px; margin-top: 2px;
  color: var(--zbf-muted); font-size: 12px; font-weight: 600; cursor: pointer; user-select: none;
}
.zbf-spot-sec-head:hover { color: var(--zbf-accent); }
.zbf-spot-sec-arrow { font-size: 11px; opacity: 0.75; }
.zbf-spot-row {
  display: flex; flex-direction: column; gap: 2px; padding: 7px 10px; border-radius: 5px; flex: none;
  border: 0; background: transparent; color: var(--zbf-text); cursor: pointer;
}
.zbf-spot-row:hover { background: var(--zbf-hover); }
.zbf-spot-row.active { background: var(--accent-blue10, var(--zbf-accent-soft)); }
.zbf-spot-row-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.zbf-spot-row-top > svg { flex: none; color: var(--zbf-muted); opacity: 0.85; }
.zbf-spot-main { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--zbf-text); }
.zbf-spot-row.active .zbf-spot-main { font-weight: 600; }
.zbf-spot-sub { padding-inline-start: 21px; font-size: 12px; color: var(--zbf-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-spot-badge { font-size: 12px; color: var(--zbf-muted); font-weight: 500; flex: none; }
.zbf-spotlight-empty { padding: 14px; text-align: center; font-size: 12px; color: var(--zbf-muted); }

#zbf-spotlight-panel #zbf-spotlight-input:focus-visible { outline: none; }
.zbf-spot-input-wrap:focus-within { box-shadow: inset 0 0 0 1.5px var(--zbf-accent); }
.zbf-spot-row.active svg, .zbf-spot-row.active .zbf-spot-badge { color: var(--zbf-accent); }
#zbf-spotlight-panel { max-height: calc(100vh - 20px); }
#zbf-spotlight-list { min-height: 0; scrollbar-width: thin; }
@media (forced-colors: active) {
  .zbf-spot-row.active, .zbf-spot-input-wrap:focus-within { outline: 2px solid Highlight; outline-offset: -2px; }
}
#zbf-hub-backdrop, .zbf-prompt-backdrop { position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: flex-start; justify-content: center; padding-top: 68px; background: transparent; }
.zbf-hub-box {
  width: 520px; max-width: calc(100vw - 24px); max-height: calc(100vh - 72px); overflow: hidden; padding: 14px 16px; box-sizing: border-box;
  border-radius: 9px; background: var(--zbf-card); color: var(--zbf-text); border: 1px solid var(--zbf-border);
  box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001; font: 13px/1.5 system-ui, "Microsoft YaHei UI", sans-serif; display: flex; flex-direction: column; gap: 10px;
}
.zbf-hub-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex: none; }
.zbf-hub-title { font-size: 14px; font-weight: 600; }
.zbf-hub-input {
  appearance: none; -moz-appearance: none; flex: none; width: 100%; box-sizing: border-box; min-height: 32px; height: 32px;
  margin: 0; padding: 0 10px; border: 1px solid var(--zbf-border); border-radius: 6px; background: var(--zbf-surface);
  color: var(--zbf-text); font: 12.5px/1.4 system-ui, "Microsoft YaHei UI", sans-serif; outline: none; transition: border-color .12s, box-shadow .12s;
}
.zbf-hub-input:focus { border-color: var(--zbf-accent); background: var(--zbf-card); box-shadow: 0 0 0 2px color-mix(in srgb, var(--zbf-accent) 20%, transparent); }
.zbf-hub-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; flex: none; }
.zbf-hub-card { display: flex; flex-direction: column; gap: 6px; padding: 9px 11px; border-radius: 8px; border: 1px solid var(--zbf-border); background: var(--zbf-surface); }
.zbf-hub-card-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; }
.zbf-hub-card-info { min-width: 0; flex: 1; }
.zbf-hub-card-name { font-weight: 600; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-hub-card-meta { font-size: 11px; color: var(--zbf-muted); }
.zbf-hub-card-actions { display: inline-flex; gap: 5px; flex: none; flex-wrap: wrap; }
.zbf-hub-items { display: flex; flex-direction: column; gap: 2px; padding-top: 5px; border-top: 1px dashed var(--zbf-border); }
.zbf-hub-item-row { appearance: none; display: flex; align-items: center; width: 100%; padding: 3px 6px; border: 0; border-radius: 4px; background: transparent; color: var(--zbf-text); font: 11.5px/1.35 system-ui, sans-serif; text-align: left; cursor: pointer; }
.zbf-hub-item-row:hover { background: var(--zbf-hover); color: var(--zbf-accent); }
.zbf-hub-item-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 100%; }
.zbf-hub-section { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
.zbf-hub-section-title { font-size: 12px; font-weight: 600; color: var(--zbf-muted); }
.zbf-hub-empty, .zbf-hub-status { font-size: 12px; color: var(--zbf-muted); flex: none; }
.zbf-hub-status:empty { display: none; }
.zbf-hub-lists { display: flex; flex-direction: column; gap: 10px; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 2px; }
.zbf-hub-close { appearance: none; -moz-appearance: none; flex: none; border: 0; background: transparent; color: var(--zbf-muted); cursor: pointer; font-size: 14px; padding: 3px 7px; border-radius: 5px; }
.zbf-hub-close:hover { background: var(--zbf-hover); color: var(--zbf-text); }
.zbf-hub-btn {
  appearance: none; -moz-appearance: none; flex: none; display: inline-flex; align-items: center; justify-content: center;
  height: 28px; padding: 0 11px; border: 1px solid var(--zbf-border); border-radius: 6px; background: var(--zbf-surface);
  color: var(--zbf-text); font: 500 12px/1 system-ui, "Microsoft YaHei UI", sans-serif; cursor: pointer; transition: background .12s, border-color .12s;
}
.zbf-hub-btn:hover:not(:disabled) { background: var(--zbf-hover); border-color: color-mix(in srgb, var(--zbf-text) 24%, var(--zbf-border)); }
.zbf-hub-btn.primary { background: var(--zbf-accent); border-color: var(--zbf-accent); color: #fff; font-weight: 600; }
.zbf-hub-btn.primary:hover:not(:disabled) { filter: brightness(0.94); }

.zbf-popup-menu {
  position: fixed; z-index: 2147483647; display: flex; flex-direction: column; gap: 2px; padding: 6px; max-height: calc(100vh - 16px); overflow-y: auto; box-sizing: border-box;
  border-radius: 9px; border: 1px solid var(--zbf-border); background: var(--zbf-card); color: var(--zbf-text);
  box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001; font: 12.5px/1.4 system-ui, "Microsoft YaHei UI", sans-serif;
}
.zbf-popup-item {
  appearance: none; flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 29px; text-align: left; padding: 5px 10px; border: 0; border-radius: 6px;
  background: transparent; color: var(--zbf-text); font: inherit; cursor: pointer; transition: background .12s, color .12s;
}
.zbf-popup-item-main { display: inline-flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }
.zbf-popup-item-main > svg { flex: none; color: var(--zbf-muted); opacity: 0.9; transition: color .12s; }
.zbf-popup-item-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-popup-item-badge { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--zbf-accent-soft); color: var(--zbf-accent); font: 600 11px/1.3 system-ui, sans-serif; }
.zbf-popup-color-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; box-shadow: 0 0 0 1px rgba(0,0,0,0.14); }
.zbf-popup-item:hover:not(:disabled) { background: var(--zbf-accent-soft); color: var(--zbf-accent); }
.zbf-popup-item:hover:not(:disabled) .zbf-popup-item-main > svg { color: var(--zbf-accent); opacity: 1; }
.zbf-popup-item:disabled { opacity: 0.42; cursor: default; }
.zbf-popup-item.danger { color: light-dark(#c62828, #f87171); }
.zbf-popup-item.danger .zbf-popup-item-main > svg { color: light-dark(#d32f2f, #f87171); }
.zbf-popup-item.danger:hover:not(:disabled) { background: color-mix(in srgb, #dc2626 11%, transparent); color: light-dark(#b71c1c, #fca5a5); }
.zbf-popup-submenu-wrap { display: flex; flex-direction: column; }
.zbf-popup-submenu-arrow { font-size: 11px; color: var(--zbf-muted); flex: none; }
.zbf-popup-submenu-body { display: flex; flex-direction: column; gap: 1px; margin: 2px 0 3px 16px; padding-left: 8px; border-left: 1.5px solid var(--zbf-border); }
.zbf-popup-submenu-body[hidden] { display: none !important; }
.zbf-popup-sep { height: 1px; margin: 4px 5px; background: var(--zbf-border); }
.zbf-popup-header { padding: 4px 9px 2px; font-weight: 600; font-size: 11px; color: var(--zbf-muted); }
.zbf-popup-empty { padding: 10px 8px; font-size: 11.5px; color: var(--zbf-muted); }
.zbf-color-row { display: flex; align-items: center; gap: 5px; padding: 4px 8px; }
.zbf-color-swatch { appearance: none; width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid rgba(0,0,0,0.12); cursor: pointer; padding: 0; transition: transform .12s; }
.zbf-color-swatch:hover { transform: scale(1.15); }
.zbf-color-swatch.active { border-color: var(--zbf-text); box-shadow: 0 0 0 1.5px var(--zbf-card), 0 0 0 3px var(--zbf-accent); }
.zbf-stale-row { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 5px; }
.zbf-stale-row:hover { background: var(--zbf-hover); }
.zbf-stale-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.zbf-stale-footer { display: flex; justify-content: flex-end; gap: 6px; padding: 4px 6px; }
.zbf-mini-btn { appearance: none; -moz-appearance: none; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--zbf-border); background: var(--zbf-surface); color: var(--zbf-text); font: 11px system-ui, sans-serif; cursor: pointer; flex: none; }
.zbf-mini-btn.danger { color: light-dark(#c62828, #f87171); }
.zbf-hc-heatbar { display: grid; grid-template-columns: repeat(16, 1fr); gap: 2px; margin-top: 6px; padding: 2px; height: 6px; border-radius: 5px; background: var(--zbf-surface); border: 1px solid var(--zbf-border); }
.zbf-hc-heatcell { display: block; border-radius: 2px; background: var(--zbf-muted); }
.zbf-hc-heatcell[data-active="true"] { background: var(--zbf-heat-accent, var(--zbf-accent)); }
.zbf-spot-mark { padding: 0 2px; border-radius: 3px; background: var(--accent-highlight, light-dark(#fff1ad, #70612a)); color: inherit; font-weight: 600; }
:is(#zbf-inline,#zbf-sidebar,.zbf-popup-menu,#zbf-spotlight-panel,.zbf-hub-box,.zbf-prompt-backdrop) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(#zbf-inline,#zbf-sidebar,.zbf-popup-menu,#zbf-spotlight-panel,.zbf-hub-box,.zbf-prompt-backdrop), :is(#zbf-inline,#zbf-sidebar,.zbf-popup-menu,#zbf-spotlight-panel,.zbf-hub-box,.zbf-prompt-backdrop) * { transition-duration: 0s; animation-duration: 0s; }
}
`;
