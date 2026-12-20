export const PERCEPTION_CSS = `
.zbf-a1-scope-box{display:contents;font-variant-numeric:tabular-nums}
.zbf-a1-perception-plots{
  --analysis-height:clamp(156px,calc(16vh + 36px),182px);
  display:grid;grid-template-columns:minmax(250px,.94fr) minmax(0,1.12fr);
  column-gap:clamp(20px,4cqi,42px);padding:12px 20px;flex:none;
}
.zbf-a1-perception-plots>div{min-width:0;display:flex;flex-direction:column;gap:7px}
.zbf-a1-scope-box .zbf-a1-sec-head{min-height:22px;gap:8px;font-size:13px}
.zbf-a1-scope-sub,.zbf-a1-wheel-readout{font:500 12px/18px Consolas,monospace;color:var(--zbf-muted);white-space:pre}
.zbf-a1-wheel-readout{margin-inline-start:auto}
.zbf-a1-wheel .zbf-a1-sec-head{justify-content:flex-start;gap:8px;flex-wrap:wrap}
.zbf-a1-wheel .zbf-a1-scope-sub{color:var(--zbf-accent);font-weight:600}
.zbf-a1-scope-svg{display:block;width:100%;height:var(--analysis-height);flex:none}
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
.zbf-a1-light{position:relative;flex:none;height:var(--analysis-height);color:var(--zbf-muted);font-size:12px}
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
.zbf-a1-checks{order:1;display:flex;align-items:stretch;flex-wrap:wrap;gap:12px;padding:0 16px 10px;flex:none}
.zbf-a1-check-row{display:flex;align-items:center;gap:10px;padding:3px 10px;border-radius:7px;background:var(--zbf-subtle-bg);flex:1 1 265px;min-width:0}
.zbf-a1-check-title{font-size:12px;color:var(--zbf-muted)}
.zbf-a1-scope-box .zbf-a1-check{flex:1;gap:7px;color:var(--zbf-ink);white-space:nowrap;min-width:0;padding:5px 0;background:transparent}
.zbf-a1-scope-box .zbf-a1-check[data-warn]{background:transparent;color:var(--zbf-ink)}
.zbf-a1-scope-box .zbf-a1-check:enabled:hover{color:var(--zbf-accent);text-decoration:underline}
.zbf-a1-scope-box .zbf-a1-check:disabled{cursor:default;opacity:1}
.zbf-a1-check strong{font:600 13px Consolas,monospace;margin-inline-start:auto}
.zbf-a1-check[data-warn="true"] strong{color:var(--zbf-warn)}
.zbf-a1-fix-btn{appearance:none;margin:0;padding:3px 6px;border-radius:4px;border:0;background:var(--zbf-accent-soft);color:var(--zbf-accent);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap}
.zbf-a1-fix-btn:hover{box-shadow:inset 0 0 0 1px var(--zbf-accent)}
@container proof (min-width:810px){
  .zbf-a1-light-cr::after{content:":1";font-size:.9em;opacity:.8}
}
@container proof (max-width:680px){
  .zbf-a1-perception-plots{grid-template-columns:minmax(206px,.9fr) minmax(0,1.15fr);gap:18px;padding:12px 16px}
  .zbf-a1-wheel .zbf-a1-sec-head{row-gap:0}
  .zbf-a1-checks{padding-inline:10px;gap:6px}
  .zbf-a1-check-row{flex-wrap:wrap;gap:4px 6px;padding-inline:6px;flex-basis:210px}
  .zbf-a1-check-row:last-child{flex-basis:282px}
  .zbf-a1-check-row .zbf-a1-samples{width:22px}
  .zbf-a1-check-row .zbf-a1-check{min-width:109px}
}
@media (max-height:800px){
  .zbf-a1-perception-plots{padding-block:9px}
  .zbf-a1-perception-plots>div{gap:5px}
}
@container proof (max-width:580px){
  .zbf-a1-checks{padding-inline:8px}
  .zbf-a1-check-row:first-child{flex-basis:202px}
  @media (max-height:740px){
    .zbf-a1-checks{padding-bottom:6px}
    .zbf-a1-perception-plots{padding-block:7px}
  }
  .zbf-a1-perception-plots{padding-inline:12px;gap:12px}
  .zbf-a1-wheel .zbf-a1-sec-head{column-gap:4px}
  .zbf-a1-wheel-readout{letter-spacing:-.4px}
}
@container proof (max-width:480px){
  .zbf-a1-perception-plots{grid-template-columns:minmax(0,1fr);gap:22px;padding:18px}
  .zbf-a1-perception-plots>div{width:100%;max-width:440px;margin-inline:auto}
}
`;
