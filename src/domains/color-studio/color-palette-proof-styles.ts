export const PROOF_CSS = `
/* 8. Right Publication Proofing Lab & Smart Transfers (Full-Bleed Charts) */
.zbf-a1-proof{container:proof / inline-size;align-self:stretch;--chart-height:clamp(164px,calc(25vh - 16px),216px)}
.zbf-a1-proof>.zbf-a1-lab-body{padding:6px 12px;flex:1 0 auto}
.zbf-a1-charts{display:grid;flex:1 0 auto;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.zbf-a1-chart-slot{border:0;border-radius:6px;padding:8px;background:#fff;color:#222935;display:flex;flex-direction:column;gap:8px;min-width:0;transition:background 0.15s,color 0.15s}
.zbf-a1-chart-slot[data-dark-plot="true"]{--zbf-plot-paper:#111622;background:#111622;color:#e5e7eb}
.zbf-a1-chart-slot[data-dark-plot="true"] .zbf-a1-chart-cap{color:#f3f4f6}
.zbf-a1-chart-slot[data-dark-plot="true"] .zbf-a1-chart-meta{color:#9ca3af}
.zbf-a1-chart-cap{font-size:14px;font-weight:600;color:inherit;display:flex;justify-content:space-between;align-items:center;padding:0 2px;flex-shrink:0}
.zbf-a1-chart-meta{font-size:12px;font-weight:400;color:#626b79}
.zbf-a1-svg-box{position:relative;flex:1 0 auto;min-height:var(--chart-height);width:100%;overflow:hidden}
.zbf-a1-chart-svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.zbf-a1-insp-group{border-top:1px solid var(--zbf-line);padding-top:8px;display:grid;gap:5px}
.zbf-a1-swatch-values{container:values / inline-size;grid-template-columns:minmax(0,1fr)}
.zbf-a1-nearest{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--zbf-ink);font-variant-numeric:tabular-nums}
.zbf-a1-nearest-sample{width:16px;height:16px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--zbf-line-strong)}
.zbf-a1-swatch-values .zbf-a1-sec-head{display:grid;grid-template-columns:auto auto var(--distance-width);gap:var(--distance-gap);justify-content:space-between;align-items:center}
.zbf-a1-swatch-values{--distance-width:min(46cqi,calc(100% - 190px));--distance-gap:14px}
.zbf-a1-swatch-values .zbf-a1-sec-head>span:first-child{min-width:0}
.zbf-a1-swatch-values .zbf-a1-de-val{text-align:center;white-space:nowrap}
.zbf-a1-de-val{font:600 14px/1.25 Consolas,monospace;color:var(--zbf-ink)}
.zbf-a1-de-val[data-warn=true]{color:var(--zbf-warn)}
.zbf-a1-values-body{display:grid;grid-template-columns:minmax(0,1fr) var(--distance-width);gap:var(--distance-gap);align-items:stretch;padding-block:4px}
.zbf-a1-insp-meta{display:grid;grid-template-rows:repeat(3,1fr);gap:4px;min-width:0}
.zbf-a1-channel-row{appearance:none;margin:0;padding:0;border:0;background:transparent;cursor:copy;display:grid;grid-template-columns:5ch 5ch 6ch 6ch;justify-content:space-between;align-items:center;text-align:end;min-width:0;min-height:22px;font:12px/1.4 Consolas,monospace;color:var(--zbf-ink);border-radius:4px}
#zbf-palette-lib-page .zbf-a1-channel-row{font-family:Consolas,monospace}
.zbf-a1-channel-row>span:first-child{text-align:start;font-weight:500;color:var(--zbf-muted)}
.zbf-a1-channel-row:is(:hover,:focus-visible){background:var(--zbf-hover);color:var(--zbf-accent)}
.zbf-a1-de-grid{display:flex;align-items:stretch;justify-content:space-evenly;min-width:0}
.zbf-a1-de-pill{appearance:none;display:flex;flex:1;max-width:48px;max-height:none;min-width:0;flex-direction:column;align-items:center;gap:5px;margin:0;padding:2px 0;border:0;border-radius:4px;background:transparent;cursor:pointer;font:11.5px/1.25 Consolas,monospace;color:var(--zbf-muted)}
.zbf-a1-de-track{display:flex;align-items:flex-end;justify-content:center;flex:1;min-height:40px;width:100%;border-bottom:1px solid var(--zbf-line-strong)}
.zbf-a1-de-bar{width:68%;max-width:22px;min-height:2px;border-radius:3px 3px 0 0;box-shadow:inset 0 0 0 1px #0001}
.zbf-a1-de-grid:not(:has(.zbf-a1-de-pill:hover,.zbf-a1-de-pill:focus-visible)) .zbf-a1-de-pill[data-nearest=true]{font-weight:700;color:var(--zbf-accent);background:var(--zbf-accent-soft)}
.zbf-a1-de-pill[data-warn=true]{color:var(--zbf-warn)}
.zbf-a1-de-pill:is(:hover,:focus-visible){outline:1px solid var(--zbf-accent);background:var(--zbf-accent-soft);color:var(--zbf-accent)}
@container values (max-width:300px){
 .zbf-a1-values-body,.zbf-a1-swatch-values .zbf-a1-sec-head{--distance-gap:10px;--distance-width:calc(100% - 186px)}
}
@container values (max-width:268px){
 .zbf-a1-values-body{grid-template-columns:1fr}
 .zbf-a1-swatch-values .zbf-a1-sec-head{display:flex;flex-wrap:wrap;gap:6px}
 .zbf-a1-de-grid{height:64px}
}
.zbf-a1-rec-grid{display:grid;grid-template-columns:1fr;gap:2px}
.zbf-a1-rec-card{appearance:none;margin:0;color:inherit;background:var(--zbf-card-bg);min-width:0;border-radius:5px;border:1px solid transparent;padding:3px 2px;display:grid;grid-template-columns:minmax(0,1.35fr) 1fr;align-items:center;gap:10px;cursor:pointer;transition:border-color 0.12s,background 0.12s}
.zbf-a1-rec-card:hover{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-rec-top{display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:600;font-size:12px}
.zbf-a1-rec-tag{color:var(--zbf-good);font-size:11px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.zbf-a1-rec-bar{display:flex;height:12px;min-height:12px;border-radius:3px;overflow:hidden;width:100%}
.zbf-a1-rec-seg{display:block;flex:1 1 0;height:100%}
.zbf-a1-empty{margin:auto;max-width:100%;padding:48px 20px;text-align:center;color:var(--zbf-muted);display:flex;flex-direction:column;align-items:center;gap:8px}
.zbf-a1-empty-title{font-size:14.5px;font-weight:700;color:var(--zbf-ink)}
.zbf-a1-proof>.zbf-a1-panel-head{padding:6px 18px;gap:8px;min-height:42px;border-block-start:1px solid var(--zbf-line)}
.zbf-a1-proof-caption{display:flex;align-items:baseline;gap:8px;white-space:nowrap}
.zbf-a1-proof-caption strong{font-size:13px;font-weight:600}
.zbf-a1-sample-note{font-size:11.5px;color:var(--zbf-muted)}
.zbf-a1-proof .zbf-a1-keys{gap:2px}
.zbf-a1-proof .zbf-a1-key{padding:4px 5px}
@container proof (max-width:680px){
 .zbf-a1-proof>.zbf-a1-panel-head{padding-inline:12px}
 .zbf-a1-proof .zbf-a1-key{padding-inline:3px;gap:3px}
 .zbf-a1-proof .zbf-a1-keys{gap:1px}
 .zbf-a1-proof>.zbf-a1-lab-body{padding-inline:8px}
 .zbf-a1-charts{gap:6px}
 .zbf-a1-chart-cap{font-size:13px;flex-wrap:wrap}
}
@container proof (max-width:580px){
 .zbf-a1-proof-caption{flex-direction:column;gap:0}
 .zbf-a1-proof .zbf-a1-key{padding-inline:2px;gap:2px}
 .zbf-a1-proof .zbf-a1-top-controls{gap:4px}
 .zbf-a1-proof .zbf-a1-btn{padding-inline:5px}
}
@container proof (max-width:480px){
 .zbf-a1-charts{grid-template-columns:minmax(0,1fr)}
 .zbf-a1-proof .zbf-a1-legend{order:1;width:100%}
}
@media (max-height:800px){
 .zbf-a1-proof>.zbf-a1-lab-body{padding-block:4px}
 .zbf-a1-chart-slot{padding-block:4px;gap:5px}
 .zbf-a1-proof>.zbf-a1-panel-head{padding-block:4px;min-height:38px}
}
`;
