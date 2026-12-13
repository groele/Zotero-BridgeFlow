export const PALETTE_LIBRARY_STYLE_ID = 'zbf-palette-library-style';

export const PALETTE_LIBRARY_CSS = `
#zbf-palette-lib-page{
  --zbf-bg:var(--material-background,#ffffff);
  --zbf-rail-bg:var(--material-sidepane,#f5f5f7);
  --zbf-card-bg:var(--material-background,#ffffff);
  --zbf-subtle-bg:color-mix(in srgb,var(--fill-primary,#1d1d1f) 2.6%,var(--material-background,#ffffff));
  --zbf-ink:var(--fill-primary,#1d1d1f);
  --zbf-muted:var(--fill-secondary,#636369);
  --zbf-line:var(--fill-quinary,rgba(0,0,0,0.09));
  --zbf-line-strong:color-mix(in srgb,var(--fill-primary,#1d1d1f) 15%,transparent);
  --zbf-track:color-mix(in srgb,var(--fill-primary,#1d1d1f) 5.5%,transparent);
  --zbf-hover:color-mix(in srgb,var(--fill-primary,#1d1d1f) 4.5%,transparent);
  --zbf-accent:var(--accent-blue,#0066cc);
  --zbf-accent-soft:color-mix(in srgb,var(--accent-blue,#0066cc) 11%,transparent);
  --zbf-good:#0d7a52;
  --zbf-warn:#b45309;
  --zbf-bad:#c81e1e;
  display:flex;flex-direction:row;width:100%;height:100%;min-width:0;min-height:0;flex:1 1 auto;
  background:var(--zbf-bg);color:var(--zbf-ink);
  font:12.5px/1.45 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;
  box-sizing:border-box;overflow:hidden;user-select:none;
}
#zbf-palette-lib-page *{box-sizing:border-box}

/* 1. Left Library Rail (Dedicated, Uncluttered Navigation) */
.zbf-a1-rail{
  width:264px;flex-shrink:0;height:100%;background:var(--zbf-rail-bg);
  border-inline-end:1px solid var(--zbf-line);display:flex;flex-direction:column;overflow:hidden;
}
.zbf-a1-rail-head{padding:14px 14px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}
.zbf-a1-rail-title-wrap{display:flex;align-items:center;gap:7px;min-width:0}
.zbf-a1-rail-title{font-size:13.5px;font-weight:700;letter-spacing:-0.01em;margin:0;white-space:nowrap}
.zbf-a1-rail-badge{font-size:10.5px;color:var(--zbf-muted);background:var(--zbf-track);padding:1px 7px;border-radius:99px;font-weight:600;font-variant-numeric:tabular-nums}
.zbf-a1-rail-top{padding:0 12px 10px;display:flex;flex-direction:column;gap:8px;border-block-end:1px solid var(--zbf-line);flex-shrink:0}
.zbf-a1-search{width:100%;height:29px;border-radius:6px;border:1px solid var(--zbf-line);background:var(--zbf-card-bg);padding:0 9px;font-size:12px;color:var(--zbf-ink);outline:none;transition:border-color 0.12s}
.zbf-a1-search:focus{border-color:var(--zbf-accent)}
.zbf-a1-seg{display:inline-flex;background:var(--zbf-track);padding:2px;border-radius:6px;gap:1px}
.zbf-a1-seg-full{display:flex;width:100%}
.zbf-a1-seg-btn{appearance:none;margin:0;flex:1;border:none;background:transparent;padding:3px 8px;border-radius:4.5px;font-size:11.5px;color:var(--zbf-muted);cursor:pointer;font-weight:500;white-space:nowrap;transition:all 0.12s}
.zbf-a1-seg-btn:hover{color:var(--zbf-ink)}
.zbf-a1-seg-btn[aria-pressed="true"]{background:var(--zbf-card-bg);color:var(--zbf-ink);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,0.07)}
.zbf-a1-rail-scroll{flex:1;min-height:0;overflow-y:auto;padding:8px 10px 14px;display:flex;flex-direction:column;gap:3px}
.zbf-a1-pal-list{display:flex;flex-direction:column;gap:3px}
.zbf-a1-pal-item{padding:8px 10px;border-radius:7px;cursor:pointer;border:1px solid transparent;transition:background 0.12s,border-color 0.12s;display:flex;flex-direction:column;gap:5px}
.zbf-a1-pal-item:hover{background:var(--zbf-hover)}
.zbf-a1-pal-item[data-selected="true"]{background:var(--zbf-card-bg);border-color:var(--zbf-line-strong);box-shadow:0 1px 3px rgba(0,0,0,0.04)}
.zbf-a1-pal-top{display:flex;justify-content:space-between;align-items:center;gap:6px;min-width:0}
.zbf-a1-pal-name{font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
.zbf-a1-pal-ops{display:flex;align-items:center;gap:2px;flex-shrink:0;opacity:0;transition:opacity 0.12s}
.zbf-a1-pal-item:hover .zbf-a1-pal-ops,.zbf-a1-pal-item[data-selected="true"] .zbf-a1-pal-ops{opacity:1}
.zbf-a1-icon-btn{appearance:none;margin:0;width:20px;height:20px;border:none;background:transparent;color:var(--zbf-muted);border-radius:4px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.zbf-a1-icon-btn:hover{background:var(--zbf-track);color:var(--zbf-ink)}
.zbf-a1-icon-del:hover{background:rgba(200,30,30,0.1);color:var(--zbf-bad)}
.zbf-a1-pal-sub{font-size:11px;color:var(--zbf-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-mini-bar{display:flex;height:7px;min-height:7px;border-radius:3.5px;overflow:hidden;width:100%}
.zbf-a1-mini-seg{display:block;height:100%;min-width:2px}
.zbf-a1-rail-foot{padding:8px 12px;border-block-start:1px solid var(--zbf-line);display:flex;align-items:center;justify-content:space-between;gap:6px;flex-shrink:0}

/* 2. Buttons & Popover Menu */
.zbf-a1-btn{appearance:none;margin:0;height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--zbf-line-strong);background:var(--zbf-card-bg);color:var(--zbf-ink);font-size:11.5px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;transition:all 0.12s}
.zbf-a1-btn:hover{border-color:var(--zbf-accent);color:var(--zbf-accent)}
.zbf-a1-btn-ghost{border-color:transparent;background:transparent;color:var(--zbf-muted);padding:0 8px}
.zbf-a1-btn-ghost:hover{background:var(--zbf-hover);color:var(--zbf-ink);border-color:transparent}
.zbf-a1-btn-primary{background:var(--zbf-accent);color:#fff;border-color:var(--zbf-accent);font-weight:600}
.zbf-a1-btn-primary:hover{opacity:0.92;color:#fff;border-color:var(--zbf-accent)}
.zbf-a1-menu-wrap{position:relative;display:inline-flex}
.zbf-a1-menu{position:absolute;right:0;top:calc(100% + 5px);min-width:196px;background:var(--zbf-card-bg);border:1px solid var(--zbf-line-strong);border-radius:8px;box-shadow:0 10px 28px rgba(0,0,0,0.14);padding:4px;display:flex;flex-direction:column;gap:1px;z-index:50}
.zbf-a1-menu[hidden]{display:none}
.zbf-a1-menu-item{appearance:none;margin:0;border:none;background:transparent;color:var(--zbf-ink);font-size:12px;text-align:start;padding:6px 10px;border-radius:5px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;white-space:nowrap}
.zbf-a1-menu-item:hover{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-menu-sep{height:1px;background:var(--zbf-line);margin:3px 6px}

/* 3. Main Workspace & Top Command Bar */
.zbf-a1-main{flex:1 1 auto;min-width:0;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--zbf-bg)}
.zbf-a1-topbar{min-height:48px;padding:8px 20px;border-block-end:1px solid var(--zbf-line);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:var(--zbf-subtle-bg);flex-shrink:0}
.zbf-a1-id-group{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
.zbf-a1-stage-h1{font-size:15px;font-weight:700;letter-spacing:-0.01em;margin:0;white-space:nowrap}
.zbf-a1-stage-paper{appearance:none;border:none;background:transparent;padding:0;font-size:12px;color:var(--zbf-muted);cursor:pointer;display:inline-flex;align-items:center;gap:4px;max-width:380px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-stage-paper:hover{color:var(--zbf-accent);text-decoration:underline}
.zbf-a1-top-controls{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.zbf-a1-status{font-size:11.5px;color:var(--zbf-good);font-weight:600;white-space:nowrap}

/* 4. Scrollable Studio Canvas */
.zbf-a1-stage{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 16px 16px;display:flex;flex-direction:column;gap:11px}

/* 5. Unified Seamless Spectrum Card */
.zbf-a1-spectrum-card{border:1px solid var(--zbf-line-strong);border-radius:10px;overflow:hidden;background:var(--zbf-card-bg);box-shadow:0 1px 4px rgba(0,0,0,0.03);flex-shrink:0}
.zbf-a1-pillars{display:flex;height:114px;width:100%;align-items:stretch}
.zbf-a1-pillar{position:relative;padding:8px 11px;display:flex;flex-direction:column;justify-content:space-between;min-width:72px;cursor:pointer;border-inline-end:1px solid rgba(0,0,0,0.08);transition:flex 0.18s ease}
.zbf-a1-pillar[data-dark="true"]{border-inline-end-color:rgba(255,255,255,0.14)}
.zbf-a1-pillar:last-child{border-inline-end:none}
.zbf-a1-pillar[data-active="true"]::after{content:"";position:absolute;left:0;right:0;bottom:0;height:3.5px;background:currentColor;opacity:0.9}
.zbf-a1-pillar-head{display:flex;align-items:center;justify-content:space-between;gap:4px}
.zbf-a1-pillar-idx{font-family:ui-monospace,Consolas,monospace;font-size:10px;font-weight:700;opacity:0.52;letter-spacing:0.02em}
.zbf-a1-pillar[data-active="true"] .zbf-a1-pillar-idx{opacity:0.95}
.zbf-a1-pillar-tools{display:flex;align-items:center;gap:3px;opacity:0;transition:opacity 0.14s}
.zbf-a1-pillar:hover .zbf-a1-pillar-tools,.zbf-a1-pillar[data-active="true"] .zbf-a1-pillar-tools,.zbf-a1-pillar[data-locked="true"] .zbf-a1-pillar-tools{opacity:1}
.zbf-a1-pillar-right{display:flex;gap:2px;opacity:0;transition:opacity 0.14s}
.zbf-a1-pillar:hover .zbf-a1-pillar-right,.zbf-a1-pillar[data-active="true"] .zbf-a1-pillar-right{opacity:1}
.zbf-a1-chip-btn{appearance:none;margin:0;border:none;background:rgba(0,0,0,0.09);color:inherit;border-radius:5px;width:21px;height:21px;padding:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background 0.12s}
.zbf-a1-chip-btn:hover{background:rgba(0,0,0,0.18)}
.zbf-a1-pillar[data-dark="true"] .zbf-a1-chip-btn{background:rgba(255,255,255,0.18)}
.zbf-a1-pillar[data-dark="true"] .zbf-a1-chip-btn:hover{background:rgba(255,255,255,0.32)}
.zbf-a1-color-input{position:absolute;opacity:0;width:0;height:0;pointer-events:none}
.zbf-a1-pillar-bottom{display:flex;flex-direction:column;gap:2px}
.zbf-a1-pillar-code-row{display:flex;align-items:center;justify-content:space-between;gap:4px}
.zbf-a1-pillar-code{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:12.5px;font-weight:700;letter-spacing:0.01em}
.zbf-a1-copy-one-btn{opacity:0.75;background:transparent;width:20px;height:20px}
.zbf-a1-pillar:hover .zbf-a1-copy-one-btn{opacity:1;background:rgba(0,0,0,0.16)}
.zbf-a1-pillar-sub{font-size:10.5px;opacity:0.82;display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
.zbf-a1-add-pillar{appearance:none;margin:0;width:36px;flex-shrink:0;border:none;border-inline-start:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.12s}
.zbf-a1-add-pillar:hover{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-health{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:8px 14px;background:var(--zbf-subtle-bg);border-block-start:1px solid var(--zbf-line)}
.zbf-a1-metrics{display:flex;align-items:center;gap:18px;flex-wrap:wrap}
.zbf-a1-metric{display:inline-flex;align-items:center;gap:7px;font-size:11.5px}
.zbf-a1-dot{width:7px;height:7px;border-radius:99px;flex-shrink:0}
.zbf-a1-m-k{color:var(--zbf-muted)}
.zbf-a1-m-v{font-weight:700;font-variant-numeric:tabular-nums;color:var(--zbf-ink)}

/* 6. Two-Column Precision Workbench Grid (Viewport-Filling Harmony) */
.zbf-a1-workbench-grid{display:grid;grid-template-columns:344px minmax(0,1fr);gap:11px;align-items:stretch;flex:1 1 auto;min-height:0}
@media (max-width:980px){.zbf-a1-workbench-grid{grid-template-columns:1fr}}
.zbf-a1-panel-card{border:1px solid var(--zbf-line-strong);border-radius:10px;background:var(--zbf-card-bg);display:flex;flex-direction:column;overflow:hidden;min-height:0}
.zbf-a1-panel-head{padding:7px 12px;border-block-end:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:36px;flex-shrink:0}
.zbf-a1-panel-title{font-size:12.5px;font-weight:700}
.zbf-a1-panel-body{padding:11px 12px;display:flex;flex-direction:column;gap:11px;flex:1 1 auto;min-height:0}

/* 7. Left Studio Inspector & Custom Precision Sliders (No Native Blue Pentagons) */
.zbf-a1-insp-top{display:flex;align-items:center;gap:10px}
.zbf-a1-insp-swatch{width:44px;height:44px;border-radius:8px;flex-shrink:0;border:1px solid rgba(0,0,0,0.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,0.2)}
.zbf-a1-insp-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.zbf-a1-insp-hex-row{display:flex;align-items:center;gap:6px}
.zbf-a1-insp-hex{width:104px;height:27px;border-radius:5px;border:1px solid var(--zbf-line-strong);background:var(--zbf-subtle-bg);padding:0 8px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px;font-weight:700;color:var(--zbf-ink);outline:none}
.zbf-a1-insp-hex:focus{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-insp-meta{font-size:11px;color:var(--zbf-muted);font-family:ui-monospace,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-insp-cr-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.zbf-a1-cr-badges{display:flex;gap:5px}
.zbf-a1-cr-pill{font-size:10.5px;font-weight:600;padding:2px 7px;border-radius:4px;background:var(--zbf-track);color:var(--zbf-ink);font-variant-numeric:tabular-nums}
.zbf-a1-cr-pill.is-good{background:rgba(13,122,82,0.12);color:var(--zbf-good)}
.zbf-a1-cr-pill.is-warn{background:rgba(180,83,9,0.12);color:var(--zbf-warn)}

.zbf-a1-sliders{display:flex;flex-direction:column;gap:10px}
.zbf-a1-grad-line{display:flex;flex-direction:column;gap:4px}
.zbf-a1-slider-top{display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--zbf-muted)}
.zbf-a1-insp-val{font-size:11px;font-weight:700;color:var(--zbf-ink);font-family:ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
.zbf-a1-grad-track{position:relative;height:10px;border-radius:99px;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.14);display:flex;align-items:center}
.zbf-a1-grad-range{
  -moz-appearance:none;appearance:none;width:100%;height:16px;margin:0;padding:0;
  background:transparent;cursor:pointer;outline:none;
}
.zbf-a1-grad-range::-moz-range-track{background:transparent;border:none;height:10px}
.zbf-a1-grad-range::-moz-range-thumb{
  width:14px;height:14px;border-radius:99px;background:#ffffff;
  border:2px solid #1d1d1f;box-shadow:0 1px 3px rgba(0,0,0,0.28);cursor:grab;
}
.zbf-a1-neutral-track{background:linear-gradient(90deg,color-mix(in srgb,var(--fill-primary,#1d1d1f) 10%,transparent),color-mix(in srgb,var(--fill-primary,#1d1d1f) 24%,transparent))}

/* 5-Column Equal Horizon Variants */
.zbf-a1-sec-head{font-size:11px;font-weight:600;color:var(--zbf-muted);display:flex;justify-content:space-between;align-items:center}
.zbf-a1-var-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.zbf-a1-var-btn{appearance:none;margin:0;border:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-ink);border-radius:6px;padding:5px 4px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;transition:border-color 0.12s,transform 0.12s}
.zbf-a1-var-btn:hover{border-color:var(--zbf-accent);transform:translateY(-1px);background:var(--zbf-card-bg)}
.zbf-a1-var-dot{width:100%;height:18px;border-radius:4px;border:1px solid rgba(0,0,0,0.08)}
.zbf-a1-var-name{font-size:10.5px;font-weight:600;white-space:nowrap}
.zbf-a1-de-grid{display:flex;flex-wrap:wrap;gap:5px}
.zbf-a1-de-pill{appearance:none;margin:0;border:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-ink);border-radius:5px;padding:3px 7px;font-size:10.5px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;font-family:ui-monospace,Consolas,monospace;transition:border-color 0.12s}
.zbf-a1-de-pill:hover{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-de-pill.is-warn{border-color:rgba(180,83,9,0.38);background:rgba(180,83,9,0.08);color:var(--zbf-warn)}
.zbf-a1-de-dot{width:9px;height:9px;border-radius:2.5px;border:1px solid rgba(0,0,0,0.12);flex-shrink:0}
.zbf-a1-de-idx{color:var(--zbf-muted)}
.zbf-a1-de-val{font-weight:700}

/* Algorithm Pills in Global Tab */
.zbf-a1-algo-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}
.zbf-a1-algo-pill{appearance:none;margin:0;border:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-ink);border-radius:6px;padding:6px 8px;font-size:11.5px;font-weight:500;text-align:start;cursor:pointer;transition:all 0.12s}
.zbf-a1-algo-pill:hover{border-color:var(--zbf-accent)}
.zbf-a1-algo-pill[aria-pressed="true"]{background:var(--zbf-accent-soft);border-color:var(--zbf-accent);color:var(--zbf-accent);font-weight:600}
.zbf-a1-algo-desc{font-size:11px;color:var(--zbf-muted);line-height:1.4;min-height:16px}
.zbf-a1-link-act{appearance:none;border:none;background:transparent;padding:0;color:var(--zbf-accent);cursor:pointer;font-size:11px;font-weight:600;display:inline-flex;align-items:center;gap:3px}
.zbf-a1-link-act:hover{text-decoration:underline}
.zbf-a1-tuner-acts{display:flex;align-items:center;gap:8px}

/* 8. Right Publication Proofing Lab & Smart Transfers (Full-Bleed Charts) */
.zbf-a1-lab-body{padding:9px 10px;gap:8px;justify-content:space-between}
.zbf-a1-charts{display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:1 1 auto;min-height:0}
.zbf-a1-charts-4{grid-template-rows:1fr 1fr}
@media (max-width:1160px){.zbf-a1-charts{grid-template-columns:1fr}.zbf-a1-charts-4{grid-template-rows:auto}}
.zbf-a1-chart-slot{border:1px solid var(--zbf-line);border-radius:7px;padding:6px 8px 5px;background:var(--zbf-card-bg);display:flex;flex-direction:column;gap:3px;min-height:0;min-width:0}
.zbf-a1-chart-cap{font-size:11px;font-weight:600;color:var(--zbf-ink);display:flex;justify-content:space-between;align-items:center;padding:0 2px;flex-shrink:0}
.zbf-a1-chart-meta{font-size:10px;font-weight:500;color:var(--zbf-muted);font-family:ui-monospace,Consolas,monospace}
.zbf-a1-svg-box{position:relative;flex:1 1 0;min-height:142px;width:100%;overflow:hidden}
.zbf-a1-chart-svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.zbf-a1-rec-sec{display:flex;flex-direction:column;gap:5px;padding-top:6px;border-block-start:1px solid var(--zbf-line);flex-shrink:0}
.zbf-a1-rec-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
@media (max-width:1160px){.zbf-a1-rec-grid{grid-template-columns:1fr}}
.zbf-a1-rec-card{background:var(--zbf-subtle-bg);border-radius:7px;border:1px solid var(--zbf-line);padding:7px 9px;display:flex;flex-direction:column;gap:5px;cursor:pointer;transition:border-color 0.12s,background 0.12s}
.zbf-a1-rec-card:hover{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-rec-top{display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:600;font-size:11.5px}
.zbf-a1-rec-tag{color:var(--zbf-good);font-size:10.5px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.zbf-a1-rec-bar{display:flex;height:11px;min-height:11px;border-radius:3.5px;overflow:hidden;width:100%}
.zbf-a1-rec-seg{display:block;flex:1 1 0;height:100%}
.zbf-a1-empty{margin:auto;max-width:380px;padding:48px 20px;text-align:center;color:var(--zbf-muted);display:flex;flex-direction:column;align-items:center;gap:8px}
.zbf-a1-empty-title{font-size:14.5px;font-weight:700;color:var(--zbf-ink)}
`;

export function ensurePaletteLibraryStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const existing = doc.getElementById?.(PALETTE_LIBRARY_STYLE_ID);
	if (existing) {
		if (existing.textContent !== PALETTE_LIBRARY_CSS) existing.textContent = PALETTE_LIBRARY_CSS;
		return;
	}
	const style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
	style.id = PALETTE_LIBRARY_STYLE_ID;
	style.textContent = PALETTE_LIBRARY_CSS;
	head.appendChild(style);
}
