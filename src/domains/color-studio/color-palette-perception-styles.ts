export const PERCEPTION_CSS = `
.zbf-a1-scope-box{
  --wheel:clamp(164px,14cqi,192px);
  display:grid;grid-template-columns:clamp(170px,17cqi,240px) minmax(0,1.35fr) minmax(259px,1.06fr) minmax(190px,.78fr);
  gap:clamp(18px,2.2cqi,34px);padding:18px 20px;flex:none;font-variant-numeric:tabular-nums;
}
.zbf-a1-scope-box>div{min-width:0;display:flex;flex-direction:column;gap:10px}
.zbf-a1-scope-box .zbf-a1-sec-head{min-height:22px;gap:8px;font-size:12.5px}
.zbf-a1-scope-sub,.zbf-a1-wheel-readout{font:500 11.5px/18px Consolas,monospace;color:var(--zbf-muted);white-space:pre}
.zbf-a1-wheel-readout{text-align:center}
.zbf-a1-wheel .zbf-a1-sec-head{justify-content:flex-start;gap:10px}
.zbf-a1-wheel .zbf-a1-scope-sub{color:var(--zbf-accent);font-weight:600}
.zbf-a1-scope-svg{display:block;width:100%;height:var(--wheel);flex:none;min-height:0}
.zbf-a1-scope-svg g[role=button]{cursor:pointer}
.zbf-a1-scope-svg g[data-drag]{cursor:grab;touch-action:none}
.zbf-a1-scope-svg .halo{fill:transparent;stroke:transparent;stroke-width:1.8px}
.zbf-a1-scope-svg g[role=button] :is(text,rect){cursor:pointer}
.zbf-a1-scope-svg .label-bg{fill:var(--zbf-card-bg)}
.zbf-a1-scope-svg g[aria-pressed=true] .label-bg{fill:color-mix(in srgb,var(--zbf-accent) 13%,var(--zbf-card-bg))}
.zbf-a1-scope-svg text{fill:var(--zbf-muted);font:600 13px Consolas,monospace}
.zbf-a1-scope-svg g:is([aria-pressed=true],[data-paired=true],[role=button]:hover) .halo{stroke:var(--zbf-accent)}
.zbf-a1-scope-svg g[aria-pressed=false]:is([data-paired=true],:hover) .halo{stroke-dasharray:3 2}
.zbf-a1-scope-svg g:is([aria-pressed=true],[data-paired=true],[role=button]:hover) text{fill:var(--zbf-accent);font-weight:700}
.zbf-a1-scope-svg g.clustered .label-bg{fill:var(--sample);stroke:var(--zbf-line-strong)}
.zbf-a1-scope-svg g.clustered:is([aria-pressed=true],[data-paired=true],:hover) .label-bg{stroke:var(--zbf-accent);stroke-width:1.6px}
.zbf-a1-scope-svg g.clustered[data-pos] text{fill:var(--ink)}
.zbf-a1-light{position:relative;flex:1;min-height:176px;color:var(--zbf-muted);font-size:clamp(11px,.95cqi,12px)}
.zbf-a1-light-plot{position:absolute;inset:14px 0 53px 32px;display:flex;background:linear-gradient(var(--zbf-line) 1px,transparent 1px) 0 0/100% 25%;box-shadow:0 1px var(--zbf-line)}
.zbf-a1-light-plot svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.zbf-a1-tick{position:absolute;right:calc(100% + 8px);transform:translateY(-50%);white-space:nowrap}
.zbf-a1-light-key{position:absolute;inset-block:0;min-width:0;overflow:visible;text-align:center}
.zbf-a1-light-key[role=button]{cursor:pointer}
.zbf-a1-light-key:focus-visible{outline:2px solid var(--zbf-accent);outline-offset:2px;border-radius:4px}
.zbf-a1-light-key[data-drag] .zbf-a1-light-dot{cursor:ns-resize;touch-action:none}
.zbf-a1-light-key>span{position:absolute;left:50%;transform:translate(-50%,-50%);text-align:center}
.zbf-a1-light-dot{display:grid;place-items:center;width:14px;height:14px;border-radius:50%;background:var(--sample);box-shadow:inset 0 0 0 1px #17273e35,0 0 0 2px var(--zbf-card-bg)}
.zbf-a1-light-value{position:absolute;bottom:calc(100% + 5px);font-weight:500;color:var(--zbf-ink);text-shadow:0 0 3px var(--zbf-card-bg)}
.zbf-a1-light-value.below{top:calc(100% + 5px);bottom:auto}
.zbf-a1-light-id{top:calc(100% + 24px);min-width:23px;padding:1px 3px;border-radius:4px;font-weight:600}
.zbf-a1-light-cr{top:calc(100% + 44px)}
.zbf-a1-light-cr[data-low=true]{color:var(--zbf-warn);font-weight:600}
.zbf-a1-light-key:is([aria-pressed=true],[data-paired=true],[role=button]:hover,:focus-visible) .zbf-a1-light-id{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-light-key:is([aria-pressed=true],[data-paired=true],[role=button]:hover,:focus-visible) .zbf-a1-light-dot{outline:1.7px solid var(--zbf-accent);outline-offset:2px}
.zbf-a1-light-key[aria-pressed=false]:is([data-paired=true],:hover) .zbf-a1-light-dot{outline-style:dashed}
.zbf-a1-light-key[aria-pressed=false]:is([data-paired=true],:hover) .zbf-a1-light-id{background:none}
.zbf-a1-de-matrix{display:grid;gap:3px;flex:1;align-content:center;grid-auto-rows:clamp(18px,1.55cqi,21px)}
.zbf-a1-dm-hd{display:inline-flex;align-items:center;justify-content:center;gap:3px;font:500 11px/1 Consolas,monospace;color:var(--zbf-muted);border-radius:4px}
.zbf-a1-dm-hd[data-active=true]{color:var(--zbf-accent);background:var(--zbf-accent-soft);font-weight:bold}
.zbf-a1-dm-hd[data-axis=true]{color:var(--zbf-ink);background:var(--zbf-accent-soft);box-shadow:inset 0 0 0 1px var(--zbf-accent)}
.zbf-a1-dm-dot{width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px #17273e28}
.zbf-a1-dm-cell{appearance:none;margin:0;padding:0;min-width:0;border-radius:4px;border:0;font:500 12px/1 Consolas,monospace;cursor:pointer}
.zbf-a1-dm-cell:disabled{opacity:1;cursor:default}
.zbf-a1-dm-cell:enabled:is(:hover,:focus-visible){box-shadow:inset 0 0 0 1px var(--zbf-accent)}
.zbf-a1-dm-cell.is-ok,.zbf-a1-dm-sw.is-ok{background:var(--zbf-canvas);color:var(--zbf-muted)}
.zbf-a1-dm-cell.is-warn,.zbf-a1-dm-sw.is-warn{background:color-mix(in srgb,var(--zbf-warn) 12%,transparent);color:var(--zbf-warn);font-weight:600}
.zbf-a1-dm-cell.is-bad,.zbf-a1-dm-sw.is-bad{background:#de404021;color:light-dark(#a52828,#ffaaab);font-weight:600}
.zbf-a1-dm-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10.5px;color:var(--zbf-muted);min-height:20px;padding-top:2px}
.zbf-a1-dm-leg{display:inline-flex;align-items:center;gap:3px}.zbf-a1-dm-sw{width:9px;height:9px;border-radius:2px}
.zbf-a1-check-row{display:grid;grid-template-columns:1fr auto;align-items:center;align-content:center;gap:6px;padding:10px 12px;border-radius:7px;background:var(--zbf-subtle-bg);flex:1;min-width:0}
.zbf-a1-check-title{font-size:11.5px;color:var(--zbf-muted)}
.zbf-a1-scope-box .zbf-a1-check{grid-column:1/-1;grid-row:2;gap:7px;color:var(--zbf-ink);white-space:nowrap;min-width:0;padding:5px 0;background:transparent}
.zbf-a1-scope-box .zbf-a1-check[data-warn]{background:transparent;color:var(--zbf-ink)}
.zbf-a1-scope-box .zbf-a1-check:enabled:hover{color:var(--zbf-accent);text-decoration:underline}
.zbf-a1-scope-box .zbf-a1-check:disabled{cursor:default;opacity:1}
.zbf-a1-check strong{font:600 13px Consolas,monospace;margin-inline-start:auto}
.zbf-a1-check[data-warn="true"] strong{color:var(--zbf-warn)}
.zbf-a1-fix-btn{appearance:none;grid-area:1/2;margin:0;padding:3px 6px;border-radius:4px;border:0;background:var(--zbf-accent-soft);color:var(--zbf-accent);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap}
.zbf-a1-fix-btn:hover{box-shadow:inset 0 0 0 1px var(--zbf-accent)}
@container proof (min-width:1140px){
  .zbf-a1-light-cr::after{content:":1";font-size:.9em;opacity:.8}
}
@container proof (max-width:1020px){
  .zbf-a1-scope-box{grid-template-columns:clamp(156px,21cqi,202px) minmax(0,1fr) minmax(243px,.83fr);gap:18px;padding:18px 16px}
  .zbf-a1-scope-box .zbf-a1-checks{grid-column:1/-1;flex-direction:row;align-items:center;gap:14px}
  .zbf-a1-check-row{padding:8px 12px;display:flex;gap:12px}
  .zbf-a1-scope-box .zbf-a1-check{flex:1}
}
@container proof (min-width:831px) and (max-width:1020px){
  .zbf-a1-scope-box{column-gap:26px;padding-inline:20px}
  .zbf-a1-de-matrix{gap:4px}
}
@container proof (max-width:830px){
  .zbf-a1-scope-box .zbf-a1-checks>.zbf-a1-sec-head{display:none}
  .zbf-a1-dm-cell{font-size:11px}
}
@container proof (max-width:690px){
  .zbf-a1-scope-box{grid-template-columns:minmax(0,1.25fr) minmax(182px,1fr)}
  .zbf-a1-wheel{grid-area:1/1;width:164px}
  .zbf-a1-light-box{grid-area:1/1/2/3;margin-inline-start:176px}
  .zbf-a1-scope-box .zbf-a1-checks{grid-column:2;flex-direction:column;align-items:stretch;gap:8px}
  .zbf-a1-scope-box .zbf-a1-checks>.zbf-a1-sec-head{display:flex}
  .zbf-a1-check-row{display:grid}
}
@container proof (min-width:691px){
  .zbf-a1-scope-box[data-compact]{grid-template-columns:minmax(165px,.68fr) minmax(0,1.4fr) minmax(200px,.85fr)}
  .zbf-a1-scope-box[data-compact] .zbf-a1-checks{grid-area:auto;flex-direction:column;align-items:stretch;gap:8px}
  .zbf-a1-scope-box[data-compact] .zbf-a1-checks>.zbf-a1-sec-head{display:flex}
  .zbf-a1-scope-box[data-compact] .zbf-a1-check-row{display:grid;padding:10px 12px;gap:6px}
}
@container proof (min-width:454px) and (max-width:690px){
  .zbf-a1-scope-box[data-compact] .zbf-a1-checks{grid-column:1/-1;flex-direction:row}
  .zbf-a1-scope-box[data-compact] .zbf-a1-checks>.zbf-a1-sec-head{display:none}
}
@container proof (max-width:453px){
  .zbf-a1-scope-box{grid-template-columns:minmax(0,1fr)}
  .zbf-a1-wheel{width:100%}
  .zbf-a1-light-box,.zbf-a1-scope-box .zbf-a1-checks{grid-area:auto;margin:0}
}
`;
