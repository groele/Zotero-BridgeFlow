export { createWordCiteSvgIcon, type WordCiteIconName } from './word-cite-icons.ts';

export const WORD_CITE_SCHEME_C_CSS = `
item-details:not([pinnedPane]:not([pinnedPane=""])) .zotero-view-item:has(> :nth-last-child(1 of [data-pane]:not([hidden])) .zbf-word-cite-wrap)::before { height: 0; }
.zbf-word-cite-wrap {
	--zbf-num-font: "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
	--zbf-wc-fg: var(--fill-primary, light-dark(#1a2230, #e8ecf2));
	--zbf-wc-fg-sec: var(--fill-secondary,light-dark(#58616c,#bcc1cb));
	--zbf-wc-fg-muted: light-dark(#6c7888, #848f9e);

	--zbf-wc-card: var(--material-background,light-dark(#fff,#28292c));
	--zbf-wc-card-hi: light-dark(#ffffff, #343842);

	--zbf-wc-well: light-dark(#ebeef3, #1e2126);
	--zbf-wc-well-soft: light-dark(rgba(20, 34, 56, 0.055), rgba(255, 255, 255, 0.07));
	--zbf-wc-line: color-mix(in srgb, var(--fill-primary, light-dark(#222, #eee)) 12%, transparent);
	--zbf-wc-line-strong: color-mix(in srgb, var(--fill-primary, light-dark(#222, #eee)) 22%, transparent);

	--zbf-wc-pill-bg: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent);
	--zbf-wc-pill-fg: light-dark(#1d4fa3, #8cc0ff);
	--zbf-wc-warn-bg: light-dark(#fff4de, rgba(245, 158, 11, 0.17));

	--zbf-wc-warn-fg: light-dark(#a65108, #fcd34d);
	--zbf-wc-ok-bg: light-dark(#ebf8f1, rgba(34, 197, 94, 0.15));
	--zbf-wc-ok-fg: light-dark(#13794b, #4ade80);
	--zbf-w-b1: light-dark(#fbbf24, #fcd34d);
	--zbf-w-b2: light-dark(#f59e0b, #fbbf24);
	--zbf-w-b3: light-dark(#d97706, #f59e0b);
	--zbf-w-b4: light-dark(#b45309, #d97706);
	--zbf-w-shield: light-dark(#b45309, #d97706);
	--zbf-w-shadow: light-dark(rgba(120, 53, 15, 0.22), rgba(0, 0, 0, 0.36));
	box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px;
	inline-size: 100%; max-inline-size: 100%; min-inline-size: 0; contain: inline-size; overflow: hidden;
	padding: 6px 12px 10px; background: transparent; container-type: inline-size;
	font: 12px/1.45 system-ui, "Microsoft YaHei UI", sans-serif;
	color: var(--zbf-wc-fg);
}
.zbf-word-cite-wrap [hidden] { display: none !important; }
.zbf-wc-main-view { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; min-width: 0; }
.zbf-wc-svg { width: 12px; height: 12px; flex: none; display: block; pointer-events: none; }
.zbf-wc-word-svg { width: 22px; height: 22px; flex: none; display: block; pointer-events: none; }

.zbf-wc-overview, .zbf-wc-card, .zbf-wc-stat-cell, .zbf-wc-actions button, .zbf-wc-rem-card, .zbf-wc-acc {
	box-sizing: border-box; min-width: 0; max-width: 100%;
	background: var(--zbf-wc-card); border: 1px solid var(--zbf-wc-line); border-radius: 8px;
	box-shadow: 0 1px 2px rgba(15, 23, 42, .03);
}
.zbf-wc-card { padding: 8px 10px; }

.zbf-versions { padding: 0; font-size: 13px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.zbf-versions > summary { padding: 8px 10px; font-weight: 600; cursor: pointer; color: var(--zbf-wc-pill-fg); }
.zbf-versions[open] { padding-bottom: 8px; }
.zbf-versions > :not(summary) { margin-inline: 10px; }
.zbf-versions :is(button,select) { font: inherit; color: inherit; min-width: 0; max-width: 100%; border: 1px solid var(--zbf-wc-line-strong);
	background: var(--zbf-wc-card); border-radius: 6px; line-height: 1.4; padding: 4px 7px; margin: 0; }
.zbf-versions button { white-space: normal; cursor: pointer; }
.zbf-versions button:hover:not(:disabled) { border-color: var(--zbf-wc-pill-fg); }
.zbf-versions :disabled { opacity: .56; cursor: default; }
.zbf-versions button:is([data-action="compare"],[aria-pressed="true"]) { background: var(--zbf-wc-pill-bg); color: var(--zbf-wc-pill-fg); font-weight: 600; }
.zbf-version-warning,.zbf-version-change[data-kind="review"] strong { color: var(--zbf-wc-warn-fg); }
.zbf-version-change[data-kind="added"] strong { color: var(--zbf-wc-ok-fg); }
.zbf-version-change[data-kind="removed"] strong { color: light-dark(#a1263a,#ff9eac); }
.zbf-version-head, .zbf-version-bar, .zbf-version-filters { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.zbf-version-head, .zbf-version-bar { justify-content: space-between; }
.zbf-version-bar:not(:empty), .zbf-version-filters { margin-block: 7px 2px; }
.zbf-version-filters button { font-size: 12px; padding: 3px 6px; }
.zbf-version-selects label { display: grid; grid-template-columns: 3.5em minmax(0,1fr); align-items: center; margin-top: 6px; }
.zbf-version-selects select { width: 100%; text-overflow: ellipsis; }
.zbf-version-notice:not(:empty), .zbf-version-meta { color: var(--zbf-wc-fg-sec); margin-top: 4px; }
.zbf-version-results:not(:empty), .zbf-version-change { border-top: 1px solid var(--zbf-wc-line); padding-top: 7px; margin-top: 7px; }
.zbf-version-totals { font-weight: 600; margin-bottom: 4px; }
.zbf-version-change[data-required] { border-inline-start: 2px solid var(--zbf-wc-warn-fg); padding-inline-start: 7px; }
.zbf-version-selects + .zbf-version-warning:not(:empty) { margin-top: 5px; }
.zbf-version-title { line-height: 1.4; margin-top: 3px; }
.zbf-version-meta { font-size: 12px; }

/* Connection state lives in the Word icon, document name and status dot. */
.zbf-wc-doc-card.is-live {
	--zbf-w-b1: #41a5ee;
	--zbf-w-b2: #2b7cd3;
	--zbf-w-b3: #185abd;
	--zbf-w-b4: #103f91;
	--zbf-w-shield: #185abd;
	--zbf-w-shadow: rgba(11, 37, 89, 0.26);
}
.zbf-wc-doc-row { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 32px; }
.zbf-wc-w { width: 22px; height: 22px; flex: none; display: grid; place-items: center; }
.zbf-wc-doc-meta { min-width: 0; flex: 1 1 0; display: grid; gap: 1.5px; }
.zbf-wc-docname {
	display: flex; align-items: baseline; font-size: 12.5px; font-weight: 600; line-height: 1.3;
	color: var(--zbf-wc-fg); min-width: 0; overflow: hidden; white-space: nowrap;
}
.zbf-wc-doc-card.is-live .zbf-wc-docname { color: var(--zbf-wc-pill-fg); }
.zbf-wc-doc-stem { overflow: hidden; text-overflow: ellipsis; }
.zbf-wc-doc-ext { flex: none; font-size: 11px; font-weight: 450; color: var(--zbf-wc-fg-sec); }
.zbf-wc-doc-sub {
	display: flex; align-items: center; gap: 4.5px; font-size: 11.5px; font-weight: 400;
	color: var(--zbf-wc-fg-sec); min-width: 0; overflow: hidden; white-space: nowrap;
}
.zbf-wc-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: #d97706; }
.zbf-wc-dot.is-live { background: #1ea866; box-shadow: 0 0 0 2.5px var(--zbf-wc-ok-bg); }
.zbf-wc-dot.is-delayed { background: #d97706; box-shadow: 0 0 0 2.5px light-dark(rgba(217, 119, 6, 0.16), rgba(251, 191, 36, 0.2)); }
.zbf-wc-doc-status { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-wc-doc-status.is-delayed { color: light-dark(#b45309, #fbbf24); font-weight: 600; }
.zbf-wc-inline-sep { opacity: 0.48; flex: none; }
.zbf-wc-col-inline {
	appearance: none; border: 0; background: transparent; padding: 0 3px; border-radius: 4px;
	font-family: inherit; font-size: 11.5px; font-weight: 500; line-height: 1.3; color: var(--zbf-wc-pill-fg); cursor: pointer;
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}
.zbf-wc-col-inline:hover { text-decoration: underline; background: var(--zbf-wc-pill-bg); }
.zbf-wc-doc-switch {
	appearance: none; height: 22px; padding: 0 6px; gap: 3.5px; border-radius: 5.5px;
	border: 1px solid var(--zbf-wc-line);
	background: light-dark(rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.08));
	color: var(--zbf-wc-fg-sec); font-family: var(--zbf-num-font); font-size: 10px; font-weight: 550; line-height: 1;
	font-variant-numeric: tabular-nums; cursor: pointer; flex: none; display: inline-flex; align-items: center; justify-content: center;
	transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
}
.zbf-wc-doc-switch .zbf-wc-svg { width: 11px; height: 11px; }
.zbf-wc-doc-switch:hover:not(:disabled) { border-color: var(--zbf-wc-line-strong); color: var(--zbf-wc-pill-fg); background: var(--zbf-wc-pill-bg); }
@container (max-width: 245px) { .zbf-wc-doc-row { gap: 4px; } }
/* Aligned document counts */
.zbf-wc-stat-strip {
	display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; min-width: 0;
}
.zbf-wc-stat-cell { padding: 6px 9px; text-align: start; }
.zbf-wc-stat-val {
	display: block; font-family: var(--zbf-num-font); font-size: 16px; font-weight: 500; line-height: 1.15;
	letter-spacing: -0.015em; font-variant-numeric: tabular-nums;
	color: color-mix(in srgb, var(--zbf-wc-fg-muted) 70%, transparent);
}
.zbf-wc-stat-lbl {
	display: block; font-size: 11px; color: var(--zbf-wc-fg-sec); margin-top: 2px;
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.zbf-wc-stat-strip.is-live .zbf-wc-stat-val { font-weight: 650; color: var(--zbf-wc-fg); }
.zbf-wc-stat-strip.is-live .zbf-wc-stat-cell:first-child .zbf-wc-stat-val { color: var(--zbf-wc-pill-fg); }
.zbf-wc-stat-cell.is-interactive { cursor: pointer; }
.zbf-wc-stat-strip.is-live .zbf-wc-stat-cell.is-warn .zbf-wc-stat-val,
.zbf-wc-stat-cell.is-warn .zbf-wc-stat-lbl { color: var(--zbf-wc-warn-fg); }

/* Selected item and keywords */
.zbf-wc-cite-card {
	overflow: hidden;
	--zbf-wc-line: light-dark(#ded5ee, #574968);
	--zbf-wc-fg-sec: light-dark(#61586e, #cdc4db);
	--zbf-wc-well-soft: light-dark(#e8dff4, #4b405c);
	background: light-dark(#f5effc, #352e42);
	border-color: var(--zbf-wc-line);
}
.zbf-wc-cite-head {
	display: flex; justify-content: space-between; align-items: center; gap: 6px;
	margin-bottom: 3px; min-height: 17px; color: var(--zbf-wc-fg-sec); font-size: 11.5px;
}
.zbf-wc-cite-head:not(:has(> :not([hidden]))), .zbf-wc-cite-foot:not(:has(> :not([hidden]))) { display: none; }
.zbf-wc-cite-kicker {
	color: light-dark(#684596, #d4b7ff); font-weight: 600;
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.zbf-wc-cite-freq {
	flex: none; padding: 1px 6px; border-radius: 5px; font-size: 11px; line-height: 1.4;
	font-variant-numeric: tabular-nums; color: var(--zbf-wc-pill-fg);
	background: var(--zbf-wc-pill-bg);
}
.zbf-wc-cite-freq.is-uncited { color: var(--zbf-wc-fg-sec); background: light-dark(#ffffffc9, #ffffff14); }
.zbf-wc-cite-title-row {
	font-size: 12.5px; font-weight: 600; line-height: 1.42; color: var(--zbf-wc-fg);
	display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere;
}
.zbf-wc-cite-sub {
	margin-top: 3px; font-size: 11.5px; color: var(--zbf-wc-fg-sec);
	white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.zbf-wc-cite-foot {
	display: flex; align-items: center; flex-wrap: wrap; gap: 5px 4px;
	margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--zbf-wc-line);
}
.zbf-wc-kw-root { display: flex; flex: 1 1 50%; align-items: center; flex-wrap: wrap; gap: 4px; min-width: 0; }
.zbf-wc-kw-chips, .zbf-wc-kw-root:has(.zbf-wc-kw-more:not([hidden])) { display: contents; }
.zbf-wc-kw-root:has(.zbf-wc-kw-more[aria-expanded="true"]) .zbf-wc-kw-chip {
	white-space: normal; overflow-wrap: anywhere;
}
.zbf-wc-kw-root button, .zbf-wc-kw-chip {
	box-sizing: border-box; appearance: none; margin: 0; padding: 2px 6px; min-width: 0; max-width: 100%; border: 0;
	font: inherit; font-size: 11.5px; line-height: 1.4; border-radius: 5px; background: var(--zbf-wc-well-soft);
	color: var(--zbf-wc-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.zbf-word-cite-wrap :is(.zbf-wc-kw-root button,.zbf-wc-link,.zbf-wc-col-inline) {
	min-width: 0; min-height: 0; height: auto; margin: 0; box-shadow: none;
}
.zbf-wc-kw-root button { color: var(--zbf-wc-pill-fg); cursor: pointer; background: transparent; }
.zbf-wc-kw-root .zbf-wc-kw-more { padding-inline: 4px; background: var(--zbf-wc-well-soft); }
.zbf-wc-kw-root .zbf-wc-kw-open { padding-inline: 0 3px; }
.zbf-wc-kw-root:has(.zbf-wc-kw-chip) .zbf-wc-kw-open {
	padding: 0; width: 21px; height: 21px; background: var(--zbf-wc-pill-bg); font-size: 14px;
}
.zbf-wc-kw-root button:hover, .zbf-wc-kw-root .zbf-wc-kw-save { background: var(--zbf-wc-pill-bg); }
.zbf-wc-kw-root:has(.zbf-wc-kw-edit:not([hidden])) { flex-basis: 165px; }
.zbf-wc-kw-edit { display: flex; gap: 5px; align-items: stretch; flex: 1 0 100%; min-width: 0; }
.zbf-wc-kw-edit .zbf-wc-kw-input {
	appearance: none; margin: 0; box-sizing: border-box; min-width: 0; width: 0; flex: 1 1 auto; padding: 4px 6px;
	font: inherit; font-size: 11.5px; border-radius: 5px; border: 1px solid var(--zbf-wc-line-strong);
	background: var(--zbf-wc-card); color: inherit;
}
.zbf-wc-kw-status { font-size: 11.5px; color: var(--zbf-wc-warn-fg); }
.zbf-wc-synergy { display: flex; align-self: flex-end; align-items: center; flex-wrap: wrap; gap: 5px 8px; min-width: 0; max-width: 100%; margin-inline-start: auto; }
.zbf-wc-synergy:has(.zbf-word-group-action:not([hidden])) { flex-basis: 100%; }
.zbf-word-cite-wrap .zbf-wc-synergy .zbf-word-open-ws-action { margin-inline-start: auto; }
.zbf-wc-link {
	appearance: none; min-width: 0; max-width: 100%; background: transparent; border: 0; padding: 2px 0;
	font-family: inherit; font-size: 11.5px; font-weight: 450; line-height: 1.4; color: var(--zbf-wc-pill-fg); cursor: pointer;
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: start;
}
.zbf-wc-link:hover:not(:disabled) { text-decoration: underline; }
.zbf-wc-link:disabled { opacity: .45; cursor: default; }

/* Keep action colors independent of the selected paper. */
.zbf-wc-actions { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 1fr); gap: 7px; min-width: 0; }
.zbf-word-cite-action { --zbf-action-tone: light-dark(#3275eb, #85baff); }
.zbf-word-refresh-action { --zbf-action-tone: light-dark(#109d7e, #69dbb7); }
.zbf-word-cite-wrap .zbf-wc-actions button {
	appearance: none; display: flex; align-items: center; gap: 8px;
	box-sizing: border-box; width: 100%; min-width: 0; height: auto; min-height: 0; max-height: none;
	margin: 0; padding: 8px 10px; cursor: pointer; font: inherit; text-align: start;
	background: color-mix(in srgb, var(--zbf-action-tone) var(--zbf-action-tint, 9%), var(--zbf-wc-card)) padding-box;
	color: var(--zbf-wc-fg); transition: background-color 120ms ease;
}
.zbf-word-cite-wrap .zbf-wc-actions .zbf-word-refresh-action { justify-content: center; padding-inline: 3px; gap: 3px; }
.zbf-word-cite-wrap .zbf-wc-overview {
	appearance: none; display: flex; align-items: center; justify-content: center; gap: 6px;
	width: 100%; min-height: 31px; height: auto; max-height: none; margin: 0; padding: 5px 10px;
	font: inherit; font-weight: 550; color: var(--zbf-wc-pill-fg); cursor: pointer;
}
.zbf-wc-overview::before {
	content: ""; width: 13px; height: 13px;
	background: currentColor;
	clip-path: polygon(0 13px, 0 7px, 3px 7px, 3px 13px, 5px 13px, 5px 1px,
		8px 1px, 8px 13px, 10px 13px, 10px 4px, 13px 4px, 13px 13px);
}
.zbf-word-cite-wrap .zbf-wc-overview:hover { background: color-mix(in srgb,var(--zbf-wc-pill-fg) 8%,var(--zbf-wc-card)); }
.zbf-wc-overview:focus-visible { outline: 2px solid var(--zbf-wc-pill-fg); outline-offset: -2px; }
.zbf-wc-stat-cell.is-interactive:hover {
	background: color-mix(in srgb, var(--zbf-wc-card) 95%, var(--zbf-wc-fg) 5%);
	border-color: var(--zbf-wc-line-strong);
}
.zbf-wc-actions button:hover:enabled { --zbf-action-tint: 15%; }
.zbf-wc-actions button:active:enabled { --zbf-action-tint: 19%; transform: translateY(.5px); }
.zbf-wc-actions button:disabled { --zbf-action-tint: 0%; opacity: .6; cursor: default; }
@media (forced-colors: active) {
	.zbf-word-cite-wrap .zbf-wc-actions button { background: ButtonFace; color: ButtonText; }
}
.zbf-wc-tile-icon { display: grid; place-items: center; width: 26px; height: 26px; flex: none; color: light-dark(#316ad0, #93c4ff); }
.zbf-wc-tile-icon > svg { grid-area: 1 / 1; }
.zbf-wc-tile-icon .zbf-wc-svg { width: 14px; height: 14px; }
.zbf-word-refresh-action .zbf-wc-tile-icon { color: light-dark(#087e66, #6ddbbb); }
.zbf-wc-tile-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.zbf-wc-tile-text > span { line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zbf-wc-tile-label { font-size: 12.5px; font-weight: 600; }
.zbf-word-cite-action .zbf-wc-tile-label { color: var(--zbf-wc-pill-fg); }
.zbf-wc-tile-hint { font-size: 11px; color: var(--zbf-wc-fg-sec); }
.zbf-word-refresh-action .zbf-wc-tile-label { font-size: 11.5px; font-weight: 500; }
@container (max-width: 340px) {
	.zbf-word-refresh-action:lang(en) .zbf-wc-tile-text { display: none; }
}
@container (max-width: 248px) {
	.zbf-wc-stat-cell { padding-inline: 5px; }
	.zbf-word-refresh-action .zbf-wc-tile-text { display: none; }
}
.zbf-word-refresh-action .zbf-wc-svg.is-spinning { animation: zbf-wc-spin 420ms ease; }
@keyframes zbf-wc-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

.zbf-wc-acc { overflow: hidden; }
.zbf-wc-acc-head {
	appearance: none; width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 6px;
	padding: 6.5px 9px; border: 0; background: transparent; color: var(--zbf-wc-warn-fg);
	text-align: left; cursor: pointer; font-family: inherit; font-size: 11px; font-weight: 600; line-height: 1.35; min-width: 0;
}
.zbf-wc-badge {
	display: inline-flex; align-items: center; justify-content: center;
	min-width: 16px; height: 16px; padding: 0 4.5px; border-radius: 999px;
	background: var(--zbf-wc-well-soft); color: var(--zbf-wc-fg-sec);
	font-family: var(--zbf-num-font); font-size: 9.5px; font-weight: 650; flex: none; font-variant-numeric: tabular-nums;
}
.zbf-wc-badge.is-warn { background: rgba(217, 119, 6, 0.2); color: var(--zbf-wc-warn-fg); }
.zbf-wc-badge.is-ok { background: var(--zbf-wc-ok-bg); color: var(--zbf-wc-ok-fg); }
.zbf-wc-acc-title { min-width: 0; flex: 1 1 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-wc-acc-arrow { flex: none; color: var(--zbf-wc-warn-fg); display: inline-flex; align-items: center; justify-content: center; transition: transform 140ms ease; }
.zbf-wc-acc.is-closed .zbf-wc-acc-arrow { transform: rotate(-90deg); }
.zbf-wc-acc-body {
	box-sizing: border-box; padding: 6px 8px 8px; border-top: 1px solid var(--zbf-wc-line);
	display: grid; gap: 6px; min-width: 0; max-width: 100%; overflow: hidden;
}
.zbf-wc-sec-btn {
	appearance: none; box-sizing: border-box; height: 24px; padding: 0 9px; border-radius: 5px;
	border: 1px solid var(--zbf-wc-line); background: var(--zbf-wc-warn-bg);
	color: var(--zbf-wc-warn-fg); font-family: inherit; font-size: 11.5px; font-weight: 600; line-height: 1; cursor: pointer; white-space: nowrap;
}
.zbf-wc-sec-btn:hover:not(:disabled) { filter: brightness(0.97); }
.zbf-wc-sec-btn:disabled { opacity: 0.45; cursor: default; }
.zbf-wc-doc-switch:focus-visible, .zbf-word-cite-action:focus-visible, .zbf-word-refresh-action:focus-visible, .zbf-wc-link:focus-visible, .zbf-wc-col-inline:focus-visible, .zbf-wc-acc-head:focus-visible, .zbf-wc-rem-entry:focus-visible, .zbf-wc-sec-btn:focus-visible, .zbf-wc-rcp-btn:focus-visible, .zbf-wc-rem-row:focus-visible { outline: 2px solid var(--accent-blue, #3a76d2); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) { .zbf-word-refresh-action .zbf-wc-svg.is-spinning { animation: none; } }
:is(.zbf-word-cite-wrap) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(.zbf-word-cite-wrap), :is(.zbf-word-cite-wrap) * { transition-duration: 0s; animation-duration: 0s; }
}
`;
