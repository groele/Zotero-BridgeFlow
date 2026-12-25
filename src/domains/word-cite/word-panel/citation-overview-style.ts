export const OVERVIEW_CSS = `
.zbf-citation-overview {
	--co-paper:light-dark(#fff,#292a2d);
	--co-bg:light-dark(#f3f4f6,#1f2023);
	--co-text:light-dark(#202733,#f2f3f5);
	--co-sub:light-dark(#616c7a,#b7beca);
	--co-line:light-dark(#dde1e6,#414349);
	--co-hair:light-dark(#e9ecf0,#383b41);
	--co-soft:light-dark(#f7f9fb,#303238);
	--co-blue:light-dark(#255ab3,#a5c9ff);
	--co-tint:light-dark(#eaf2ff,#243e60);
	--co-teal:light-dark(#087568,#7addca);
	--co-mint:light-dark(#e2f5ef,#20433d);
	--co-blue-bar:light-dark(#709ef1,#79a3ec);
	--co-teal-bar:light-dark(#57b6a6,#61bfae);
	color:var(--co-text); background:var(--co-bg); box-sizing:border-box; flex:1 1 auto;
	display:flex; min-width:0; min-height:0; width:100%; overflow:auto; align-items:stretch;
	font:14px/1.5 "Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI",sans-serif;
	font-variant-numeric:tabular-nums; container-type:inline-size;
}
.zbf-citation-overview * { box-sizing:border-box; min-width:0 }
.zbf-citation-overview .co-workspace {
	width:100%; max-width:1520px; margin-inline:auto; padding:18px clamp(16px,3vw,46px) 12px;
	display:flex; flex-direction:column; min-height:100%; flex:none; gap:14px;
}
.zbf-citation-overview .co-workspace > :not(.co-results) { flex:none }
.zbf-citation-overview :is(header,footer,.co-row,.co-tools,.co-switch,.co-heading,.co-file,.co-stat,h3) {
	display:flex; align-items:center; gap:8px;
}
.zbf-citation-overview :is(header,footer,.co-row) { justify-content:space-between }
.zbf-citation-overview :is(.co-tools,footer,.co-selection) { flex-wrap:wrap }
.zbf-citation-overview :is(h2,h3,p) { margin:0; font-family:inherit; line-height:1.45; color:inherit }
.zbf-citation-overview h2 { font-size:21px; font-weight:650; flex:none }
.zbf-citation-overview h3 { font-size:15px; font-weight:600; flex:none }
.zbf-citation-overview :is(small,footer,output) { font-size:12.5px; color:var(--co-sub) }
.zbf-citation-overview .co-icon {
	width:18px; height:18px; color:var(--co-blue); flex:none; fill:none; stroke:currentColor;
	stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round;
}
.zbf-citation-overview .co-icon-overview { color:var(--co-teal) }
.zbf-citation-overview .co-file {
	gap:5px; margin-inline-start:6px; padding-inline-start:14px; border-inline-start:1px solid var(--co-line); color:var(--co-sub);
}
.zbf-citation-overview .co-file .co-icon { width:16px; height:16px }
.zbf-citation-overview .co-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:start }
.zbf-citation-overview button {
	appearance:none; font:inherit; height:auto; min-height:0; max-height:none; white-space:normal; color:inherit;
	background:transparent; margin:0; padding:5px 9px; cursor:pointer; border:0; border-radius:6px; box-shadow:none; text-align:center;
}
.zbf-citation-overview button:hover:enabled { background:var(--co-soft); color:var(--co-blue) }
.zbf-citation-overview button:focus-visible { outline:2px solid var(--co-blue); outline-offset:-2px }
.zbf-citation-overview button:disabled { cursor:default; color:var(--co-sub) }
.zbf-citation-overview .co-switch {
	flex:none; gap:2px; padding:3px; background:light-dark(#e4e7ec,#15171a); border-radius:8px;
}
.zbf-citation-overview .co-switch button { padding:5px 13px; color:var(--co-sub); font-size:13px; font-weight:550 }
.zbf-citation-overview .co-switch button[aria-pressed=true] {
	background:var(--co-paper); color:var(--co-blue); box-shadow:0 1px 3px #121f3324; font-weight:600;
}
.zbf-citation-overview :is(.co-metrics,.co-chart,.co-results,.co-empty) {
	background:var(--co-paper); border:1px solid var(--co-line); border-radius:10px; box-shadow:0 1px 2px rgb(15 23 42 / 4%);
}
.zbf-citation-overview .co-metrics { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); padding-block:16px }
.zbf-citation-overview .co-stat { gap:13px; padding-inline:clamp(16px,2.2vw,36px) }
.zbf-citation-overview .co-stat + .co-stat { border-inline-start:1px solid var(--co-hair) }
.zbf-citation-overview .co-stat .co-icon { width:38px; height:38px; padding:8px; background:var(--co-tint); border-radius:10px }
.zbf-citation-overview .co-stat .co-icon-calendar { color:var(--co-teal); background:var(--co-mint) }
.zbf-citation-overview .co-stat .co-icon-quote { color:light-dark(#6550ba,#c5b5ff); background:light-dark(#f1edfc,#3c3459) }
.zbf-citation-overview .co-stat .co-icon-journal { color:light-dark(#167a9d,#83d7f1); background:light-dark(#e7f6fb,#243e48) }
.zbf-citation-overview .co-stat b { display:block; font-size:24px; font-weight:630; line-height:1.25; white-space:nowrap }
.zbf-citation-overview .co-stat:last-child b { font-size:21px; line-height:30px }
.zbf-citation-overview .co-charts { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.15fr); gap:14px }
.zbf-citation-overview .co-chart { padding:15px 16px 12px }
.zbf-citation-overview .co-chart .co-row { margin:0 2px 12px }
.zbf-citation-overview .co-bars {
	display:flex; flex-direction:column; overflow:auto; height:var(--co-plot); scrollbar-width:thin;
}
.zbf-citation-overview .co-bars:has(> :nth-child(-n+3):last-child) { justify-content:safe center }
.zbf-citation-overview .co-bar {
	display:grid; grid-template-columns:18px minmax(0,1fr) 28% 30px 47px; width:100%; align-items:center;
	gap:6px; text-align:end; padding:0 6px; min-height:31px; flex:1 0 31px; max-height:60px;
}
.zbf-citation-overview .co-rank { color:var(--co-sub); font-size:12px; text-align:start }
.zbf-citation-overview .co-bar b { font-weight:600 }
.zbf-citation-overview .co-track { border-radius:3px; background:light-dark(#eff3fa,#383f4c) }
.zbf-citation-overview .co-bar i { display:block; height:9px; border-radius:3px; background:var(--co-blue-bar); min-width:2px }
.zbf-citation-overview .co-bar[aria-pressed=true] { color:var(--co-blue); background:var(--co-tint); font-weight:600 }
.zbf-citation-overview .co-bar[aria-pressed=true] i { background:light-dark(#386fd2,#a6c6ff) }
.zbf-citation-overview .co-years {
	display:flex; gap:2px; overflow-x:auto; height:var(--co-plot); scrollbar-width:thin;
	background:linear-gradient(to top,var(--co-hair) 1px,transparent 1px) 0 0 / 100% calc((100% - 28px) / 4) repeat-y;
}
.zbf-citation-overview .co-year {
	display:flex; height:100%; align-self:stretch; flex-direction:column; flex:1 0 40px; gap:4px;
	align-items:center; justify-content:flex-end; padding:0 2px 3px; border-radius:6px;
}
.zbf-citation-overview .co-year i {
	display:block; flex:none; width:65%; max-width:54px; border-radius:4px 4px 0 0;
	background:linear-gradient(var(--co-teal-bar),color-mix(in srgb,var(--co-teal-bar) 82%,var(--co-paper)));
}
.zbf-citation-overview .co-year:hover:enabled { background:color-mix(in srgb,var(--co-mint) 54%,transparent); color:var(--co-teal) }
.zbf-citation-overview .co-year[aria-pressed=true] { color:var(--co-teal); background:var(--co-mint) }
.zbf-citation-overview .co-year[aria-pressed=true] i { background:light-dark(#15927f,#8ddcc9) }
.zbf-citation-overview .co-year :is(b,small) { flex:none; white-space:nowrap }
.zbf-citation-overview .co-year b { font-weight:600 }
.zbf-citation-overview .co-year small { line-height:21px; font-size:12px }
.zbf-citation-overview .co-other i { background:light-dark(#a3afbf,#8997aa) }
.zbf-citation-overview .co-results { display:flex; flex-direction:column; min-height:184px; flex:0 1 auto; overflow:hidden }
.zbf-citation-overview .co-selection { padding:12px 18px; flex:none; border-bottom:1px solid var(--co-hair) }
.zbf-citation-overview .co-result-count { margin-inline:4px }
.zbf-citation-overview .co-clear { color:var(--co-blue); padding:4px 6px; font-size:12px }
.zbf-citation-overview .co-clear:hover { text-decoration:underline }
.zbf-citation-overview .co-tag {
	background:var(--co-tint); color:var(--co-blue); max-width:230px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:3px 7px;
}
.zbf-citation-overview .co-tag[data-filter=year] { background:var(--co-mint); color:var(--co-teal) }
.zbf-citation-overview :is(.co-copy,.co-refresh) {
	display:flex; align-items:center; gap:6px; background:var(--co-tint); color:var(--co-blue); font-weight:550;
}
.zbf-citation-overview :is(.co-copy,.co-refresh) .co-icon { width:15px; height:15px; color:inherit }
.zbf-citation-overview .co-controls { flex:none; max-width:100%; gap:12px }
.zbf-citation-overview .co-refresh {
	justify-content:center; min-height:36px; min-width:calc(3em + 40px); padding:6px 12px; border-radius:8px;
	font-size:13px; background:var(--co-paper); box-shadow:inset 0 0 0 1px var(--co-line);
}
.zbf-citation-overview .co-refresh:hover:enabled { background:var(--co-tint) }
.zbf-citation-overview .co-refresh[data-state=done] { color:var(--co-teal); background:var(--co-mint) }
.zbf-citation-overview .co-refresh:disabled { cursor:progress }
.zbf-citation-overview .co-error { text-align:end; margin-top:-6px }
.zbf-citation-overview .co-error:empty { display:none }
@media (prefers-reduced-motion:no-preference) {
	.zbf-citation-overview .co-refresh:disabled .co-icon { animation:zbf-overview-spin .9s linear infinite }
}
@keyframes zbf-overview-spin { to { transform:rotate(360deg) } }
.zbf-citation-overview .co-grid { min-height:0; flex:1 1 auto; overflow:auto; scrollbar-width:thin }
.zbf-citation-overview table { width:100%; min-width:580px; border-collapse:separate; border-spacing:0; font:inherit; color:inherit; table-layout:fixed }
.zbf-citation-overview :is(th,td) { padding:9px 12px; border:0; text-align:start; overflow-wrap:anywhere; vertical-align:middle }
.zbf-citation-overview th { position:sticky; top:0; background:var(--co-soft); color:var(--co-sub); font-size:13px; font-weight:600 }
.zbf-citation-overview :is(td,th):first-child { width:64px; text-align:center; color:var(--co-sub) }
.zbf-citation-overview :is(td,th):nth-child(3) { width:24%; color:var(--co-sub) }
.zbf-citation-overview :is(td,th):nth-child(n+4) { width:92px; text-align:center }
.zbf-citation-overview td { border-top:1px solid var(--co-hair) }
.zbf-citation-overview tr:hover td { background:var(--co-soft) }
.zbf-citation-overview .co-count { display:inline-block; min-width:27px; padding:1px 6px; border-radius:5px; background:var(--co-tint); color:var(--co-blue); font-size:13px; font-weight:600 }
.zbf-citation-overview .co-title { text-align:start; padding:0; line-height:1.45; overflow-wrap:anywhere }
.zbf-citation-overview .co-title:hover { text-decoration:underline }
.zbf-citation-overview footer { padding-inline:2px; gap:5px }
.zbf-citation-overview .co-notice { color:light-dark(#8a5412,#f0c27f) }
.zbf-citation-overview .co-empty { padding:28px 20px; text-align:center; color:var(--co-sub) }
@container (max-width:970px) {
	.zbf-citation-overview .co-stat { gap:8px; padding-inline:12px }
	.zbf-citation-overview .co-stat .co-icon { width:32px; height:32px; padding:6px }
	.zbf-citation-overview .co-stat:last-child b { font-size:18px }
	.zbf-citation-overview .co-chart { padding:12px }
	.zbf-citation-overview .co-bar { grid-template-columns:minmax(0,1fr) 26% 26px 43px }
	.zbf-citation-overview .co-rank { display:none }
}
@container (max-width:790px) {
	.zbf-citation-overview .co-charts { grid-template-columns:1fr }
	.zbf-citation-overview .co-metrics { grid-template-columns:1fr 1fr; row-gap:12px }
	.zbf-citation-overview .co-stat:nth-child(3) { border:0 }
	.zbf-citation-overview .co-bars { height:auto; max-height:var(--co-plot) }
	.zbf-citation-overview .co-heading { flex-direction:column; align-items:start; gap:2px }
	.zbf-citation-overview .co-file { max-width:100%; padding:0; margin:0; border:0 }
	.zbf-citation-overview .co-results { min-height:clamp(184px,35vh,340px) }
}
@container (max-width:540px) {
	.zbf-citation-overview header { flex-wrap:wrap }
	.zbf-citation-overview .co-heading { max-width:100% }
	.zbf-citation-overview .co-controls { gap:6px }
	.zbf-citation-overview .co-switch button { padding-inline:8px }
}
@container (max-width:470px) {
	.zbf-citation-overview .co-stat .co-icon { display:none }
	.zbf-citation-overview .co-bar { grid-template-columns:minmax(0,1fr) 22% 24px 40px; gap:4px }
}
@media (forced-colors:active) {
	.zbf-citation-overview :is(.co-bar,.co-year) i { forced-color-adjust:none; background:ButtonText }
	.zbf-citation-overview [aria-pressed=true] { outline:2px solid Highlight; outline-offset:-2px }
}
`;
