import { PERCEPTION_CSS } from './color-palette-perception-styles.ts';

export const PALETTE_LIBRARY_STYLE_ID = 'zbf-palette-library-style';

export const PALETTE_LIBRARY_CSS = `
#zbf-palette-lib-page{
  --zbf-bg:light-dark(#f6f8fc,#0e131f);
  --zbf-rail-bg:light-dark(#ffffff,#151c2c);
  --zbf-card-bg:light-dark(#ffffff,#151c2c);
  --zbf-subtle-bg:light-dark(#f9fbff,#1b2438);
  --zbf-ink:light-dark(#111827,#f1f5f9);
  --zbf-muted:light-dark(#556275,#94a3b8);
  --zbf-line:light-dark(rgba(15,23,42,.075),rgba(241,245,249,.085));
  --zbf-canvas:transparent;
  --zbf-line-strong:light-dark(rgba(15,23,42,.13),rgba(241,245,249,.16));
  --zbf-track:light-dark(#edf2fa,#232f47);
  --zbf-hover:light-dark(rgba(47,111,237,.055),rgba(96,165,250,.10));
  --zbf-accent:var(--accent-blue,light-dark(#2f6fed,#60a5fa));
  --zbf-accent-soft:light-dark(rgba(47,111,237,.09),rgba(96,165,250,.15));
  --zbf-shadow-card:light-dark(0 1px 2px rgba(15,23,42,.035),0 1px 2px rgba(0,0,0,.32)),light-dark(0 6px 20px -6px rgba(30,64,175,.075),0 8px 22px -6px rgba(0,0,0,.38));
  --zbf-good:light-dark(#126349,#6ed6ab);
  --zbf-warn:light-dark(#964608,#fbc581);
  --zbf-bad:#c81e1e;
  display:flex;flex-direction:row;width:100%;height:100%;min-width:0;min-height:0;flex:1 1 auto;
  padding:20px max(32px,calc((100% - 1520px) / 2)) 24px;gap:20px;
  background:radial-gradient(1200px 420px at 50% -120px,rgba(56,189,248,.075),transparent 70%),var(--zbf-bg);
  color:var(--zbf-ink);
  font:12.5px/1.45 system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;
  box-sizing:border-box;overflow:hidden;user-select:none;
}
#zbf-palette-lib-page *{box-sizing:border-box}

/* 1. Left Library Rail (Floating Card Aligned with MetaFlow) */
.zbf-a1-rail{
  width:clamp(224px,17vw,264px);flex-shrink:0;height:100%;background:var(--zbf-rail-bg);
  border:1px solid var(--zbf-line);border-radius:14px;box-shadow:var(--zbf-shadow-card);
  display:flex;flex-direction:column;overflow:hidden;
}
.zbf-a1-rail-head{padding:16px 16px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}
.zbf-a1-rail-title-wrap{display:flex;align-items:center;gap:7px;min-width:0}
.zbf-a1-rail-title{font-size:13.5px;font-weight:700;letter-spacing:-0.01em;margin:0;white-space:nowrap}
.zbf-a1-rail-badge{font-size:11px;color:var(--zbf-muted);background:var(--zbf-track);padding:1px 7px;border-radius:99px;font-weight:600;font-variant-numeric:tabular-nums}
.zbf-a1-rail-top{padding:0 16px 12px;display:flex;flex-direction:column;gap:10px;border-block-end:1px solid var(--zbf-line);flex-shrink:0}
.zbf-a1-search{width:100%;height:32px;border-radius:6px;border:1px solid var(--zbf-line);background:var(--zbf-card-bg);padding:0 9px;font-size:12px;color:var(--zbf-ink);outline:none;transition:border-color 0.12s}
.zbf-a1-search:focus{border-color:var(--zbf-accent)}
.zbf-a1-seg{display:inline-flex;background:var(--zbf-track);padding:2px;border-radius:6px;gap:1px}
.zbf-a1-seg-full{display:flex;width:100%}
.zbf-a1-seg-btn{appearance:none;margin:0;flex:1;border:none;background:transparent;padding:3px 8px;border-radius:4.5px;font-size:12px;color:var(--zbf-muted);cursor:pointer;font-weight:500;white-space:nowrap;transition:background-color 0.12s,color 0.12s}
.zbf-a1-seg-btn:hover{color:var(--zbf-ink)}
.zbf-a1-seg-btn[aria-pressed="true"]{background:var(--zbf-card-bg);color:var(--zbf-ink);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,0.07)}
.zbf-a1-rail-scroll{flex:1;min-height:0;overflow-y:auto;padding:10px 12px 16px;display:flex;flex-direction:column;gap:5px}
.zbf-a1-pal-list{display:flex;flex-direction:column;gap:5px}
.zbf-a1-pal-item{padding:11px 12px;border-radius:9px;cursor:pointer;border:1px solid transparent;transition:background 0.12s,border-color 0.12s;display:flex;flex-direction:column;gap:6px}
.zbf-a1-pal-item:hover{background:var(--zbf-hover)}
.zbf-a1-pal-item[data-selected="true"]{background:var(--zbf-accent-soft);border-color:transparent;box-shadow:inset 3px 0 var(--zbf-accent)}
.zbf-a1-pal-top,.zbf-a1-pal-meta{display:flex;justify-content:space-between;align-items:center;gap:6px;min-width:0}
.zbf-a1-pal-name{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
.zbf-a1-pal-ops{display:flex;align-items:center;gap:2px;flex-shrink:0;opacity:0;transition:opacity 0.12s}
.zbf-a1-pal-item:hover .zbf-a1-pal-ops,.zbf-a1-pal-item[data-selected="true"] .zbf-a1-pal-ops{opacity:1}
.zbf-a1-icon-btn{appearance:none;margin:0;width:20px;height:20px;border:none;background:transparent;color:var(--zbf-muted);border-radius:4px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.zbf-a1-icon-btn:hover{background:var(--zbf-track);color:var(--zbf-ink)}
.zbf-a1-icon-del:hover{background:rgba(200,30,30,0.1);color:var(--zbf-bad)}
.zbf-a1-pal-sub{font-size:11.5px;color:var(--zbf-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-mini-bar{display:flex;height:10px;min-height:10px;border-radius:3px;overflow:hidden;width:100%}
.zbf-a1-mini-seg{display:block;height:100%;min-width:2px}
.zbf-a1-rail-foot{padding:10px 16px;border-block-start:1px solid var(--zbf-line);display:flex;align-items:center;justify-content:space-between;gap:6px;flex-shrink:0}

/* 2. Buttons & Popover Menu */
.zbf-a1-btn{appearance:none;margin:0;height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--zbf-line-strong);background:var(--zbf-card-bg);color:var(--zbf-ink);font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;transition:background-color 0.12s,color 0.12s}
.zbf-a1-btn:hover{border-color:var(--zbf-accent);color:var(--zbf-accent)}
.zbf-a1-btn-ghost{border-color:transparent;background:transparent;color:var(--zbf-muted);padding:0 8px}
.zbf-a1-btn-ghost:hover{background:var(--zbf-hover);color:var(--zbf-ink);border-color:transparent}
.zbf-a1-btn-primary{background:light-dark(var(--zbf-accent),#225eb4);color:#fff;border-color:transparent;font-weight:600}
.zbf-a1-btn-primary:hover{opacity:0.92;color:#fff;border-color:var(--zbf-accent)}
.zbf-a1-menu-wrap{position:relative;display:inline-flex}
.zbf-a1-menu{position:absolute;right:0;top:calc(100% + 5px);min-width:196px;background:var(--zbf-card-bg);border:1px solid var(--zbf-line-strong);border-radius:8px;box-shadow:0 10px 28px rgba(0,0,0,0.14);padding:4px;display:flex;flex-direction:column;gap:1px;z-index:50}
.zbf-a1-menu[hidden]{display:none}
.zbf-a1-menu-item{appearance:none;margin:0;border:none;background:transparent;color:var(--zbf-ink);font-size:12px;text-align:start;padding:6px 10px;border-radius:5px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;white-space:nowrap}
.zbf-a1-menu-item:hover{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-menu-sep{height:1px;background:var(--zbf-line);margin:3px 6px}

/* 3. Main Workspace & Top Command Bar */
.zbf-a1-main{position:relative;container:studio / inline-size;flex:1 1 auto;min-width:0;height:100%;display:flex;flex-direction:column;overflow:hidden;background:transparent}
.zbf-a1-topbar{min-height:46px;padding:2px 2px 14px;border-block-end:none;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:transparent;flex-shrink:0}
.zbf-a1-id-group{display:flex;flex:1 1 120px;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;overflow:hidden}
.zbf-a1-stage-h1{font-size:15px;font-weight:700;letter-spacing:-0.01em;margin:0;white-space:nowrap}
.zbf-a1-stage-paper{appearance:none;border:none;background:transparent;padding:0;font-size:12px;color:var(--zbf-muted);cursor:pointer;display:inline-flex;align-items:center;gap:4px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-stage-paper:hover{color:var(--zbf-accent);text-decoration:underline}
.zbf-a1-top-controls{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.zbf-a1-status{font-size:12px;color:var(--zbf-good);font-weight:600;white-space:nowrap}

/* 4. Scrollable Studio Canvas */
.zbf-a1-stage{background:transparent;flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 4px 12px;display:flex;flex-direction:column;gap:18px;scrollbar-width:thin}

/* 5. Unified Seamless Spectrum Card */
.zbf-a1-spectrum-card{border:0;border-radius:14px;box-shadow:0 0 0 1px var(--zbf-line),var(--zbf-shadow-card);overflow:hidden;background:var(--zbf-card-bg);flex-shrink:0}
.zbf-a1-pillars{display:flex;min-height:100px;width:100%;align-items:stretch;overflow-x:auto;scrollbar-width:thin}
.zbf-a1-pillar{position:relative;padding:8px 11px;display:flex;flex-direction:column;justify-content:space-between;container:swatch / inline-size;min-width:96px;cursor:pointer;border-inline-end:none;transition:flex 0.18s ease}
.zbf-a1-pillar[data-active="true"]::after{content:"";position:absolute;left:50%;transform:translateX(-50%);width:24px;bottom:4px;height:2px;border-radius:2px;background:currentColor;opacity:.72;pointer-events:none}
.zbf-a1-pillar-head{display:flex;align-items:center;justify-content:space-between;gap:4px}
.zbf-a1-pillar-idx{font-family:ui-monospace,Consolas,monospace;font-size:12px;font-weight:600;opacity:0.8;letter-spacing:0.02em}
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
.zbf-a1-copy-one-btn{opacity:0;background:transparent;width:20px;height:20px}
.zbf-a1-pillar:is(:hover,:focus-within,[data-active="true"]) .zbf-a1-copy-one-btn{opacity:1;background:rgba(0,0,0,0.16)}
.zbf-a1-pillar-sub{font-size:11px;opacity:0.82;display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
.zbf-a1-add-pillar{appearance:none;margin:0;width:36px;flex-shrink:0;border:none;border-inline-start:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-muted);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background-color 0.12s,color 0.12s}
.zbf-a1-add-pillar:hover{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-health{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:11px 18px;background:var(--zbf-card-bg);border:0}
.zbf-a1-metrics{display:flex;align-items:center;gap:24px;flex-wrap:wrap}
.zbf-a1-metric{display:inline-flex;align-items:center;gap:7px;font-size:12px}
.zbf-a1-dot{width:7px;height:7px;border-radius:99px;flex-shrink:0}
.zbf-a1-m-k{color:var(--zbf-muted)}
.zbf-a1-m-v{font-weight:700;font-variant-numeric:tabular-nums;color:var(--zbf-ink)}

/* 6. Two-Column Precision Workbench Grid (Viewport-Filling Harmony) */
.zbf-a1-workbench-grid{display:grid;grid-template-columns:clamp(322px,28%,344px) minmax(0,1fr);gap:18px;align-items:stretch;flex:1 0 auto;min-height:max-content}
@container studio (max-width:735px){.zbf-a1-workbench-grid{grid-template-columns:1fr}}
.zbf-a1-panel-card{border:0;border-radius:14px;box-shadow:0 0 0 1px var(--zbf-line),var(--zbf-shadow-card);background:var(--zbf-card-bg);display:flex;flex-direction:column;overflow:hidden;min-height:0}
.zbf-a1-panel-head{padding:11px 16px;border-block-end:1px solid var(--zbf-line);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-height:46px;flex-shrink:0}
.zbf-a1-panel-title{font-size:13px;font-weight:600}
.zbf-a1-panel-body{padding:15px 18px;display:flex;flex-direction:column;gap:13px;flex:1 0 auto}

/* 7. Left Studio Inspector & Custom Precision Sliders (No Native Blue Pentagons) */
.zbf-a1-insp>.zbf-a1-panel-head{display:grid;grid-template-columns:minmax(0,1fr) 58px;gap:12px;padding:9px 12px;border:0}
.zbf-a1-insp-modes{display:grid;grid-template-columns:1.1fr 1fr;gap:3px;padding:3px;border-radius:8px;background:var(--zbf-track)}
.zbf-a1-insp-modes button{
  appearance:none;display:flex;align-items:center;justify-content:center;gap:6px;height:28px;min-width:0;
  margin:0;padding:0 6px;border:0;border-radius:5px;background:transparent;color:var(--zbf-muted);
  font:inherit;font-size:12.5px;line-height:1.3;font-weight:500;cursor:pointer;white-space:nowrap;
}
.zbf-a1-insp-modes button:hover{color:var(--zbf-ink);background:var(--zbf-hover)}
.zbf-a1-insp-modes button[aria-pressed=true]{color:var(--zbf-ink);font-weight:600;background:var(--zbf-card-bg);box-shadow:0 1px 3px #121d301a,0 0 0 1px var(--zbf-line)}
.zbf-a1-mode-number{min-width:22px;padding:0 3px;border-radius:4px;font:600 11.5px/17px Consolas,monospace;color:var(--zbf-muted)}
[aria-pressed=true]>.zbf-a1-mode-number,.zbf-a1-insp .zbf-a1-icon-btn[aria-pressed=true]{color:var(--zbf-accent);background:var(--zbf-accent-soft)}
.zbf-a1-insp>.zbf-a1-panel-head button:focus-visible{outline:2px solid var(--zbf-accent);outline-offset:1px}
.zbf-a1-insp .zbf-a1-tuner-acts{justify-content:flex-end;gap:2px}
.zbf-a1-insp .zbf-a1-tuner-acts .zbf-a1-icon-btn{width:28px;height:28px;border-radius:6px}
.zbf-a1-insp .zbf-a1-tuner-acts .zbf-a1-link-act{min-height:28px;font-size:12px;padding:0 5px}
.zbf-a1-insp>.zbf-a1-panel-body{padding-block-start:5px}
.zbf-a1-insp-top{display:flex;align-items:center;gap:10px}
.zbf-a1-insp-swatch{width:44px;height:44px;border-radius:8px;flex-shrink:0;border:1px solid rgba(0,0,0,0.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,0.2)}
.zbf-a1-insp-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.zbf-a1-insp-hex-row{display:flex;align-items:center;gap:10px}
.zbf-a1-insp-hex{width:84px;height:28px;border-radius:5px;border:1px solid var(--zbf-line-strong);background:var(--zbf-subtle-bg);padding:0 8px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px;font-weight:700;color:var(--zbf-ink);outline:none}
.zbf-a1-insp-hex:focus{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-insp-meta{font-size:11px;color:var(--zbf-muted);font-family:ui-monospace,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-a1-insp-cr-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.zbf-a1-cr-badges{display:flex;gap:5px}
.zbf-a1-cr-pill{font-size:11px;font-weight:600;padding:2px 7px;border-radius:4px;background:var(--zbf-track);color:var(--zbf-ink);font-variant-numeric:tabular-nums}
.zbf-a1-cr-pill.is-good{background:rgba(13,122,82,0.12);color:var(--zbf-good)}
.zbf-a1-cr-pill.is-warn{background:rgba(180,83,9,0.12);color:var(--zbf-warn)}

.zbf-a1-sliders{display:flex;flex-direction:column;gap:8px}
.zbf-a1-grad-line{display:flex;flex-direction:column;gap:4px}
.zbf-a1-slider-top{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--zbf-muted)}
.zbf-a1-insp-val{font-size:11px;font-weight:700;color:var(--zbf-ink);font-family:ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
.zbf-a1-grad-track{position:relative;height:7px;border-radius:99px;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.14);display:flex;align-items:center}
.zbf-a1-grad-range{
  -moz-appearance:none;appearance:none;width:100%;height:16px;margin:0;padding:0;
  background:transparent;cursor:pointer;outline:none;
}
.zbf-a1-grad-range::-moz-range-track{background:transparent;border:none;height:10px}
.zbf-a1-grad-range::-moz-range-thumb{
  width:14px;height:14px;border-radius:99px;background:#ffffff;
  border:1px solid #666e7c;box-shadow:0 1px 3px #15233a30;cursor:grab;
}
.zbf-a1-neutral-track{background:linear-gradient(90deg,color-mix(in srgb,var(--fill-primary,light-dark(#20242a,#ededf0)) 10%,transparent),color-mix(in srgb,var(--fill-primary,light-dark(#20242a,#ededf0)) 24%,transparent))}

/* 5-Column Equal Horizon Variants */
.zbf-a1-sec-head{font-size:12.5px;font-weight:600;color:var(--zbf-ink);display:flex;justify-content:space-between;align-items:center}
.zbf-a1-var-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px}
.zbf-a1-var-btn{appearance:none;margin:0;height:auto;max-height:none;min-height:46px;border:1px solid transparent;background:transparent;color:var(--zbf-ink);border-radius:6px;padding:5px 4px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px;transition:border-color 0.12s,transform 0.12s}
.zbf-a1-var-btn:hover{border-color:var(--zbf-accent);transform:translateY(-1px);background:var(--zbf-card-bg)}
.zbf-a1-var-dot{width:100%;flex:none;height:18px;border-radius:4px;border:1px solid rgba(0,0,0,0.08)}
.zbf-a1-var-name{font-size:12px;font-weight:500;white-space:nowrap}
.zbf-a1-de-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px 8px}
.zbf-a1-de-pill{appearance:none;margin:0;border:1px solid transparent;background:transparent;color:var(--zbf-ink);border-radius:5px;padding:4px 2px;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;font-family:ui-monospace,Consolas,monospace;transition:border-color 0.12s}
.zbf-a1-de-pill:hover{border-color:var(--zbf-line);background:var(--zbf-hover)}
.zbf-a1-de-pill.is-warn{border-color:rgba(180,83,9,0.38);background:rgba(180,83,9,0.08);color:var(--zbf-warn)}
.zbf-a1-de-dot{width:10px;height:10px;border-radius:2.5px;border:1px solid rgba(0,0,0,0.12);flex-shrink:0}
.zbf-a1-de-idx{color:var(--zbf-muted)}
.zbf-a1-de-val{font-weight:600;font-variant-numeric:tabular-nums}
${PERCEPTION_CSS}
.zbf-a1-ramp-row{display:flex;gap:6px}
.zbf-a1-purge-btn{border-color:rgba(180,83,9,0.4);color:var(--zbf-warn);background:rgba(180,83,9,0.06)}

/* Algorithm Pills in Global Tab */
.zbf-a1-algo-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}
.zbf-a1-algo-pill{appearance:none;margin:0;border:1px solid var(--zbf-line);background:var(--zbf-subtle-bg);color:var(--zbf-ink);border-radius:6px;padding:6px 8px;font-size:12px;font-weight:500;text-align:start;cursor:pointer;transition:background-color 0.12s,color 0.12s}
.zbf-a1-algo-pill:hover{border-color:var(--zbf-accent)}
.zbf-a1-algo-pill[aria-pressed="true"]{background:var(--zbf-accent-soft);border-color:var(--zbf-accent);color:var(--zbf-accent);font-weight:600}
.zbf-a1-algo-desc{font-size:11px;color:var(--zbf-muted);line-height:1.4;min-height:16px}
.zbf-a1-link-act{appearance:none;border:none;background:transparent;padding:0;color:var(--zbf-accent);cursor:pointer;font-size:11px;font-weight:600;display:inline-flex;align-items:center;gap:3px}
.zbf-a1-link-act:hover{text-decoration:underline}
.zbf-a1-tuner-acts{display:flex;align-items:center;gap:8px}

/* 8. Right Publication Proofing Lab & Smart Transfers (Full-Bleed Charts) */
.zbf-a1-proof{container:proof / inline-size}
.zbf-a1-lab-body{padding:12px 16px 14px;gap:12px}
.zbf-a1-charts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;flex:1 0 auto}
@container proof (max-width:585px){.zbf-a1-charts{grid-template-columns:minmax(0,1fr)}}
.zbf-a1-chart-slot{border:0;border-radius:6px;padding:14px;background:#fff;color:#222935;display:flex;flex-direction:column;gap:12px;min-height:224px;min-width:0;transition:background 0.15s,color 0.15s}
.zbf-a1-chart-slot[data-dark-plot="true"]{--zbf-plot-paper:#111622;background:#111622;color:#e5e7eb}
.zbf-a1-chart-slot[data-dark-plot="true"] .zbf-a1-chart-cap{color:#f3f4f6}
.zbf-a1-chart-slot[data-dark-plot="true"] .zbf-a1-chart-meta{color:#9ca3af}
.zbf-a1-chart-cap{font-size:14px;font-weight:600;color:inherit;display:flex;justify-content:space-between;align-items:center;padding:0 2px;flex-shrink:0}
.zbf-a1-chart-meta{font-size:12px;font-weight:400;color:#626b79}
.zbf-a1-svg-box{position:relative;flex:1 1 0;min-height:178px;width:100%;overflow:hidden}
.zbf-a1-chart-svg{position:absolute;inset:0;width:100%;height:100%;display:block}
.zbf-a1-rec-sec{margin-top:auto;display:flex;flex-direction:column;gap:8px;padding-top:10px;border-block-start:1px solid var(--zbf-line);flex-shrink:0}
.zbf-a1-rec-grid{display:grid;grid-template-columns:1fr;gap:6px}

.zbf-a1-rec-card{appearance:none;margin:0;color:inherit;background:var(--zbf-card-bg);min-width:0;border-radius:5px;border:1px solid transparent;padding:4px;display:grid;grid-template-columns:minmax(0,1.35fr) 1fr;align-items:center;gap:10px;cursor:pointer;transition:border-color 0.12s,background 0.12s}
.zbf-a1-rec-card:hover{border-color:var(--zbf-accent);background:var(--zbf-card-bg)}
.zbf-a1-rec-top{display:flex;justify-content:space-between;align-items:center;gap:6px;font-weight:600;font-size:12px}
.zbf-a1-rec-tag{color:var(--zbf-good);font-size:11px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.zbf-a1-rec-bar{display:flex;height:12px;min-height:12px;border-radius:3px;overflow:hidden;width:100%}
.zbf-a1-rec-seg{display:block;flex:1 1 0;height:100%}
.zbf-a1-empty{margin:auto;max-width:100%;padding:48px 20px;text-align:center;color:var(--zbf-muted);display:flex;flex-direction:column;align-items:center;gap:8px}
.zbf-a1-empty-title{font-size:14.5px;font-weight:700;color:var(--zbf-ink)}
#zbf-palette-lib-page :is(button,input){font-family:inherit;min-inline-size:0}
#zbf-palette-lib-page :is(button,input):focus-visible{outline:2px solid var(--zbf-accent);outline-offset:-2px}
.zbf-a1-rail[data-closed="true"]{display:none}
.zbf-a1-stage-h1,.zbf-a1-stage-paper span,.zbf-a1-rec-top span:first-child{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-a1-rec-top{width:100%}
.zbf-a1-status:not(:empty){position:absolute;bottom:16px;inset-inline-end:22px;z-index:80;padding:7px 12px;max-width:90%;white-space:normal;overflow-wrap:anywhere;background:var(--zbf-ink);color:var(--zbf-bg);border-radius:6px;pointer-events:none}
.zbf-a1-icon-btn:disabled{opacity:.32;cursor:default}
.zbf-a1-icon-btn:disabled:hover{background:transparent}
.zbf-a1-pillar:focus-within :is(.zbf-a1-pillar-tools,.zbf-a1-pillar-right){opacity:1}
.zbf-a1-pillar-code{line-height:1.25;overflow-wrap:anywhere}
.zbf-a1-pillar-head{flex-wrap:wrap}
.zbf-a1-chip-btn{flex:none}
@container swatch (max-width:119px){
 .zbf-a1-pillar-tools{gap:2px}
 .zbf-a1-chip-btn{width:18px;height:19px}
 .zbf-a1-pillar-code{font-size:11.5px}
 .zbf-a1-pillar-head{align-items:start;gap:2px}
}
.zbf-a1-grad-range::-webkit-slider-thumb{appearance:none;width:14px;height:14px;border-radius:50%;background:white;border:1px solid #666e7c;box-shadow:0 1px 3px #15233a30}
.zbf-a1-panel-title small{margin-inline-start:9px;color:var(--zbf-muted);font-size:11px;font-weight:400}
.zbf-a1-plot-bg-btn::before{content:"";width:12px;height:12px;border-radius:50%;border:1px solid var(--zbf-line-strong);background:linear-gradient(90deg,#111622 50%,#fff 50%)}
.zbf-a1-compare[aria-pressed="true"],.zbf-a1-legend strong{background:var(--zbf-accent-soft);color:var(--zbf-accent)}
.zbf-a1-legend,.zbf-a1-keys{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.zbf-a1-legend{justify-content:space-between;gap:6px}
.zbf-a1-key,.zbf-a1-check{appearance:none;margin:0;border:0;background:transparent;display:inline-flex;align-items:center;gap:5px;cursor:pointer;padding:4px 6px;border-radius:5px;font-size:12px;font-variant-numeric:tabular-nums;color:var(--zbf-muted)}
.zbf-a1-key::before{content:"";width:13px;height:13px;border-radius:3px;background:var(--sample);box-shadow:inset 0 0 0 1px #0002}
.zbf-a1-key[aria-pressed="true"]{color:var(--zbf-ink);background:var(--zbf-track);box-shadow:inset 0 0 0 1px var(--zbf-line-strong);font-weight:600}
.zbf-a1-check[data-warn="true"]{color:var(--zbf-warn);background:color-mix(in srgb,var(--zbf-warn) 8%,transparent)}
.zbf-a1-legend button:enabled:hover{color:var(--zbf-accent);background:var(--zbf-accent-soft)}
.zbf-a1-legend button:disabled{cursor:default;opacity:1}
.zbf-a1-legend strong{padding:3px 7px;border-radius:4px}
@container studio (max-width:860px){
 .zbf-a1-topbar>.zbf-a1-top-controls{width:100%}
 .zbf-a1-health{gap:6px}
 .zbf-a1-stage{padding:8px}
}
@media (hover:none),(forced-colors:active){
 .zbf-a1-copy-one-btn{opacity:1}
}
@media(min-height:880px){
 .zbf-a1-insp>.zbf-a1-panel-body{padding-block-start:9px;gap:14px}
 .zbf-a1-sliders:has(.zbf-a1-grad-line){gap:14px}
 .zbf-a1-insp .zbf-a1-sliders:has(.zbf-a1-var-grid){border-top:1px solid var(--zbf-line);padding-top:12px}
 .zbf-a1-grad-line{gap:6px}
 .zbf-a1-rec-sec{padding-top:14px}
}
@media(max-height:800px){
 .zbf-a1-pillars{min-height:92px}
 .zbf-a1-stage{padding-block:8px;gap:8px}
 .zbf-a1-panel-head{min-height:40px;padding-block:5px}
 .zbf-a1-insp .zbf-a1-panel-body{gap:7px;padding-block:8px}
 .zbf-a1-sliders{gap:6px}
 .zbf-a1-health{padding-block:5px}
}

.zbf-a1-name-row,.zbf-a1-output,.zbf-a1-copy-group{display:flex;align-items:center;gap:7px;min-width:0;max-width:100%}
.zbf-a1-output{padding-inline-start:10px;border-inline-start:1px solid var(--zbf-line-strong);margin-inline-start:4px;flex-wrap:wrap}
.zbf-a1-copy-group{gap:0;border-radius:6px;border:1px solid var(--zbf-line-strong);background:var(--zbf-card-bg)}
.zbf-a1-copy-list{border:0;height:26px;border-start-end-radius:0;border-end-end-radius:0}
.zbf-a1-format{margin:0;padding:0 4px;height:21px;border:0;border-inline-start:1px solid var(--zbf-line-strong);background:var(--zbf-card-bg);color:var(--zbf-ink);font-size:12px;cursor:pointer}
.zbf-a1-draft{color:var(--zbf-accent);background:var(--zbf-accent-soft);font-size:11px;font-weight:600;padding:1px 7px;border-radius:4px;flex:none}
.zbf-a1-pal-item[data-draft="true"] .zbf-a1-pal-name::before{content:"";display:inline-block;border-radius:50%;height:7px;width:7px;margin-inline-end:6px;background:var(--zbf-accent)}
.zbf-a1-pal-item:focus-within .zbf-a1-pal-ops{opacity:1}
.zbf-a1-pal-item:focus-visible{outline:2px solid var(--zbf-accent);outline-offset:-2px}
.zbf-a1-output button:disabled{opacity:.45;cursor:default}
.zbf-a1-menu{max-height:calc(100vh - 170px);overflow-y:auto}
.zbf-a1-insp-val{display:flex;align-items:center;gap:3px;line-height:1}
#zbf-palette-lib-page .zbf-a1-value-field{appearance:textfield;padding:0 4px;width:51px;height:20px;text-align:right;font:600 12px/1.25 Consolas,monospace;margin:0;border-radius:4px;color:var(--zbf-ink);background:var(--zbf-subtle-bg);border:1px solid var(--zbf-line)}
.zbf-a1-value-field::-webkit-inner-spin-button,.zbf-a1-value-field::-webkit-outer-spin-button{appearance:none;margin:0}
.zbf-a1-value-field:hover{border-color:var(--zbf-accent)}
.zbf-a1-samples{display:inline-flex;overflow:hidden;border-radius:4px;width:30px;height:18px;box-shadow:0 0 0 1px var(--zbf-line);flex:none}
.zbf-a1-samples span{flex:1}

.zbf-a1-proof>.zbf-a1-panel-head{padding-block:10px;border-block-start:1px solid var(--zbf-line);background:var(--zbf-subtle-bg)}
.zbf-a1-legend{justify-content:center}
.zbf-a1-pillar:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
.zbf-a1-chart-slot[data-original="false"] [data-series]{cursor:pointer}
.zbf-a1-chart-svg [data-series]{transition:opacity .12s}
.zbf-a1-chart-slot[data-original="false"] svg:has([data-series]:hover) [data-series]:not(:hover){opacity:.25}
.zbf-a1-chart-slot[data-original="false"] [data-series]:hover{opacity:1}
.zbf-a1-value-field:focus-visible{background:var(--zbf-card-bg)}
.zbf-a1-rail[data-closed="true"]+.zbf-a1-main .zbf-a1-library-toggle{color:var(--zbf-accent);background:var(--zbf-accent-soft)}
.zbf-a1-rail-scroll,.zbf-a1-stage{scrollbar-width:thin}
.zbf-a1-insp-val span{width:10px;text-align:center}
.zbf-a1-pillar-code-row{align-items:end}
.zbf-a1-pillar-code{max-width:100%}
.zbf-a1-pillar-bottom{margin-top:5px}
.zbf-a1-menu-item:focus-visible{outline:2px solid var(--zbf-accent);outline-offset:-2px}
.zbf-a1-stage-paper:not([title]){cursor:default;text-decoration:none;color:var(--zbf-muted)}
.zbf-a1-rail-head{min-height:54px}
.zbf-a1-mini-bar{height:9px;min-height:9px}
#zbf-palette-lib-page :is(.zbf-a1-panel-card,.zbf-a1-spectrum-card){border:0;box-shadow:0 1px 3px rgba(24,36,56,.045)}
@media(forced-colors:active){#zbf-palette-lib-page :is(.zbf-a1-panel-card,.zbf-a1-spectrum-card){border:1px solid CanvasText}}
.zbf-a1-pillar-idx{font-size:12px}
.zbf-a1-pillar-code{font-weight:600;font-size:14px}
.zbf-a1-pillar-tools,.zbf-a1-pillar-right{transition:opacity .12s}
.zbf-a1-pillar[data-active="true"]:not(:hover):not(:focus-within) .zbf-a1-pillar-right{opacity:0}
.zbf-a1-pillar[data-active="true"] .zbf-a1-pillar-idx{border-radius:4px;background:color-mix(in srgb,currentColor 14%,transparent);padding:2px 5px}
@container swatch (max-width:125px){.zbf-a1-pillar-code{font-size:12px}}
@container proof (max-width:765px){.zbf-a1-legend{order:3;width:100%}}
@container studio (max-width:860px){.zbf-a1-output{margin-inline-start:auto;padding:0;border:0}}
@media(prefers-reduced-motion:reduce){#zbf-palette-lib-page *{transition:none}}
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
