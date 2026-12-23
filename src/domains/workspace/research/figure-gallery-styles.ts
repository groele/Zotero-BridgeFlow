const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIGURE_GALLERY_STYLE_ID = 'zbf-figure-gallery-style';

export const FIGURE_GALLERY_CSS = `
.zbf-fl-fallback-host{position:fixed;inset:0;z-index:2147483000;display:flex;background:var(--material-background,light-dark(#f6f7f9,#1c1d21))}
.zbf-fl-page{--zbf-fl-surface:var(--material-background,light-dark(#ffffff,#22252c));--zbf-fl-surface-alt:var(--material-sidepane,light-dark(#f4f6fa,#16181d));--zbf-fl-border:var(--material-border,light-dark(rgba(15,23,42,0.09),rgba(255,255,255,0.1)));--zbf-fl-accent:var(--accent-blue,#2563eb);--zbf-fl-success:light-dark(#16a34a,#4ade80);--zbf-fl-radius-sm:8px;--zbf-fl-radius-md:14px;--zbf-fl-radius-lg:16px;--zbf-fl-shadow-card:0 1px 2px rgba(15,23,42,0.04),0 4px 12px rgba(15,23,42,0.04);--zbf-fl-shadow-float:0 12px 32px rgba(15,23,42,0.18);position:relative;display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;background:var(--zbf-fl-surface-alt);color:var(--fill-primary,light-dark(#17202a,#eceff4));font:13.5px/1.45 system-ui,"Microsoft YaHei UI",sans-serif;box-sizing:border-box}
.zbf-fl-page *,.zbf-fl-page *::before,.zbf-fl-page *::after{box-sizing:border-box}
.zbf-fl-page sub,.zbf-fl-page sup{font-size:0.74em;line-height:0;position:relative;vertical-align:baseline}
.zbf-fl-page sub{bottom:-0.22em}
.zbf-fl-page sup{top:-0.42em}
.zbf-fl-page :focus-visible{outline:2px solid var(--zbf-fl-accent);outline-offset:1px}
.zbf-fl-topbar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 14px;padding:12px 24px;background:color-mix(in srgb,var(--zbf-fl-surface) 96%,transparent);backdrop-filter:blur(8px);border-block-end:1px solid var(--zbf-fl-border);flex-shrink:0}
.zbf-fl-paper-banner{display:flex;align-items:center;gap:10px;padding:8px 24px;background:color-mix(in srgb,var(--zbf-fl-accent) 9%,var(--zbf-fl-surface));border-block-end:1px solid color-mix(in srgb,var(--zbf-fl-accent) 24%,var(--zbf-fl-border));flex-shrink:0;min-width:0}
.zbf-fl-paper-banner[hidden]{display:none}
.zbf-fl-paper-back{height:27px;padding:0 10px;font-size:12px;font-weight:600;border-color:color-mix(in srgb,var(--zbf-fl-accent) 42%,transparent);color:var(--zbf-fl-accent);flex-shrink:0}
.zbf-fl-paper-badge{flex-shrink:0;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--zbf-fl-accent) 16%,transparent);color:var(--zbf-fl-accent);font-size:11px;font-weight:600}
.zbf-fl-paper-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;color:var(--fill-primary,light-dark(#17202a,#f1f3f7))}
.zbf-fl-paper-count{flex-shrink:0;padding:2px 8px;border-radius:999px;background:var(--zbf-fl-surface);border:1px solid var(--zbf-fl-border);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#b3bcc9))}
.zbf-fl-cat-strip{display:flex;align-items:center;gap:6px;padding:7px 24px;background:color-mix(in srgb,var(--zbf-fl-surface) 88%,var(--zbf-fl-surface-alt));border-block-end:1px solid var(--zbf-fl-border);overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;flex-shrink:0}
.zbf-fl-cat-strip[hidden]{display:none}
.zbf-fl-cat-chip,.zbf-fl-album-chip{appearance:none;margin:0;flex:0 0 auto;height:26px;padding:0 10px;border-radius:999px;border:1px solid var(--material-border,light-dark(#00000018,#ffffff20));background:var(--material-sidepane,light-dark(#f1f3f6,#1d1e22));color:var(--fill-secondary,light-dark(#475569,#a8b0bd));font-size:12px;font-weight:500;display:inline-flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap;transition:border-color 0.14s ease,background-color 0.14s ease,color 0.14s ease}
.zbf-fl-cat-chip:hover,.zbf-fl-album-chip:hover{border-color:color-mix(in srgb,var(--zbf-fl-accent) 45%,transparent);background:var(--zbf-fl-surface);color:var(--fill-primary,light-dark(#1e242b,#f3f5f8))}
.zbf-fl-cat-chip[aria-pressed="true"],.zbf-fl-album-chip[aria-pressed="true"]{border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 14%,var(--zbf-fl-surface));color:var(--zbf-fl-accent);font-weight:600}
.zbf-fl-cat-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:16px;padding:0 5px;border-radius:999px;background:light-dark(rgba(15,23,42,0.07),rgba(255,255,255,0.09));color:inherit;font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1}
.zbf-fl-cat-chip[aria-pressed="true"] .zbf-fl-cat-count,.zbf-fl-album-chip[aria-pressed="true"] .zbf-fl-cat-count{background:color-mix(in srgb,var(--zbf-fl-accent) 18%,transparent);color:var(--zbf-fl-accent)}
.zbf-fl-brand{display:inline-flex;align-items:center;gap:8px;min-width:0}
.zbf-fl-brand-icon{width:20px;height:20px;flex:0 0 20px;display:block}
.zbf-fl-title{margin:0;font-size:16px;font-weight:700;letter-spacing:-0.01em;white-space:nowrap}
.zbf-fl-total{padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--zbf-fl-accent) 12%,transparent);color:var(--zbf-fl-accent);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
.zbf-fl-filters{display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex:1 1 360px;min-width:0}
.zbf-fl-search-wrap{position:relative;display:inline-flex;align-items:center;flex:1 1 200px;min-width:150px;max-width:340px}
.zbf-fl-search-icon{position:absolute;inset-inline-start:10px;display:inline-flex;align-items:center;justify-content:center;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2));pointer-events:none}
.zbf-fl-search{flex:1 1 200px;min-width:140px;max-width:340px;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-sidepane,light-dark(#f3f4f6,#1d1e22));color:inherit;font-size:13px;transition:border-color 0.14s ease,background-color 0.14s ease}
.zbf-fl-search-wrap .zbf-fl-search{width:100%;max-width:none;padding-inline:30px 28px}
.zbf-fl-search:focus{border-color:var(--zbf-fl-accent);background:var(--zbf-fl-surface);outline:none}
.zbf-fl-search-clear{position:absolute;inset-inline-end:4px;appearance:none;margin:0;padding:0;width:24px;height:24px;border:none;border-radius:999px;background:transparent;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2));display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background-color 0.14s ease,color 0.14s ease}
.zbf-fl-search-clear:hover{background:light-dark(rgba(15,23,42,0.08),rgba(255,255,255,0.1));color:var(--fill-primary,light-dark(#1e242b,#f3f5f8))}
.zbf-fl-search-clear[hidden]{display:none}
.zbf-fl-pills,.zbf-fl-layout-group{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:999px;background:var(--material-sidepane,light-dark(#f1f3f6,#1d1e22));border:1px solid var(--material-border,light-dark(#00000012,#ffffff18))}
.zbf-fl-layout-group{border-radius:9px}
.zbf-fl-layout-group .zbf-fl-btn{height:26px;padding:0 8px;border:1px solid transparent;background:transparent;border-radius:7px;font-size:12px;color:var(--fill-secondary,light-dark(#526073,#a8b0bd))}
.zbf-fl-layout-group .zbf-fl-btn:hover:not(:disabled){background:var(--zbf-fl-surface);border-color:var(--zbf-fl-border);color:var(--fill-primary,light-dark(#1e242b,#f3f5f8))}
.zbf-fl-layout-group .zbf-fl-btn[aria-pressed="true"]{background:var(--zbf-fl-surface);border-color:color-mix(in srgb,var(--zbf-fl-accent) 40%,transparent);color:var(--zbf-fl-accent);box-shadow:0 1px 2px rgba(15,23,42,0.08)}
.zbf-fl-pill{appearance:none;margin:0;border:none;background:transparent;color:var(--fill-secondary,light-dark(#526073,#a8b0bd));padding:4px 11px;border-radius:999px;font-size:12.5px;font-weight:500;cursor:pointer;transition:background-color 0.14s ease,color 0.14s ease}
.zbf-fl-pill[aria-pressed="true"]{background:var(--material-background,light-dark(#ffffff,#2f3239));color:var(--fill-primary,light-dark(#1e242b,#f3f5f8));font-weight:600;box-shadow:0 1px 3px rgba(15,23,42,0.1)}
.zbf-fl-cat,.zbf-fl-sort{height:32px;max-width:170px;padding:0 10px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-background,light-dark(#ffffff,#282a30));color:inherit;font-size:12.5px;cursor:pointer}
.zbf-fl-top-actions{display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;flex-shrink:0}
.zbf-fl-view-controls{display:inline-flex;align-items:center;gap:6px}
.zbf-fl-view-controls[hidden]{display:none}
.zbf-fl-size-group{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:var(--material-sidepane,light-dark(#f1f3f6,#1d1e22));border:1px solid var(--material-border,light-dark(#00000012,#ffffff18))}
.zbf-fl-size-btn{appearance:none;margin:0;min-width:26px;height:26px;padding:0 7px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--fill-secondary,light-dark(#526073,#a8b0bd));font-size:12px;font-weight:600;cursor:pointer;transition:background-color 0.14s ease,border-color 0.14s ease,color 0.14s ease}
.zbf-fl-size-btn:hover{background:var(--zbf-fl-surface);border-color:var(--zbf-fl-border);color:var(--fill-primary,light-dark(#1e242b,#f3f5f8))}
.zbf-fl-size-btn[aria-pressed="true"]{background:var(--zbf-fl-surface);border-color:color-mix(in srgb,var(--zbf-fl-accent) 42%,transparent);color:var(--zbf-fl-accent);box-shadow:0 1px 2px rgba(15,23,42,0.08)}
.zbf-fl-image-only-btn{gap:5px}
.zbf-fl-image-only-btn[aria-pressed="true"]{border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 14%,var(--zbf-fl-surface));color:var(--zbf-fl-accent);font-weight:600}
.zbf-fl-batch-toggle{gap:5px}
.zbf-fl-batch-toggle[aria-pressed="true"]{border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 14%,var(--zbf-fl-surface));color:var(--zbf-fl-accent);font-weight:600}
.zbf-fl-btn{appearance:none;margin:0;height:30px;padding:0 11px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-background,light-dark(#ffffff,#2a2c32));color:inherit;font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;white-space:nowrap;transition:border-color 0.14s ease,background-color 0.14s ease,opacity 0.14s ease,color 0.14s ease}
.zbf-fl-btn[hidden],.zbf-fl-palette-bar[hidden]{display:none!important}
.zbf-fl-btn svg,.zbf-fl-mini-btn svg,.zbf-fl-card-action-btn svg{flex:0 0 auto;display:block}
.zbf-fl-btn:hover:not(:disabled){border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 8%,var(--material-background,light-dark(#ffffff,#2a2c32)))}
.zbf-fl-btn:disabled{opacity:0.4;cursor:default}
.zbf-fl-btn[aria-pressed="true"]:not(.zbf-fl-btn-primary){border-color:color-mix(in srgb,var(--zbf-fl-accent) 50%,transparent);background:color-mix(in srgb,var(--zbf-fl-accent) 10%,var(--material-background,light-dark(#ffffff,#2a2c32)));color:var(--zbf-fl-accent)}
.zbf-fl-btn[data-copied="true"]{border-color:var(--zbf-fl-success);background:color-mix(in srgb,var(--zbf-fl-success) 12%,var(--material-background,light-dark(#ffffff,#2a2c32)));color:light-dark(#15803d,#4ade80)}
.zbf-fl-icon-btn{width:30px;padding:0;font-size:15px;line-height:1}
.zbf-fl-btn-primary{position:relative;border-color:var(--zbf-fl-accent);background:var(--zbf-fl-accent);color:#fff}
.zbf-fl-btn-primary:hover:not(:disabled){background:color-mix(in srgb,var(--zbf-fl-accent) 88%,#000);border-color:color-mix(in srgb,var(--zbf-fl-accent) 88%,#000)}
.zbf-fl-btn-primary[data-dirty="true"]::after{content:"";position:absolute;top:-3px;inset-inline-end:-3px;width:8px;height:8px;border-radius:999px;background:light-dark(#f59e0b,#fbbf24);box-shadow:0 0 0 2px var(--zbf-fl-surface)}
.zbf-fl-btn-danger{color:light-dark(#dc2626,#f87171);border-color:color-mix(in srgb,light-dark(#dc2626,#f87171) 30%,transparent)}
.zbf-fl-btn-danger:hover:not(:disabled){background:color-mix(in srgb,light-dark(#dc2626,#f87171) 10%,transparent);border-color:light-dark(#dc2626,#f87171)}
.zbf-fl-scroll{flex:1 1 auto;overflow-y:auto;overscroll-behavior:contain;padding:18px 20px 76px;min-height:0}
.zbf-fl-masonry{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px;align-items:start;width:100%}
@media (max-width:1500px){.zbf-fl-masonry{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:1160px){.zbf-fl-masonry{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:820px){.zbf-fl-masonry{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:520px){.zbf-fl-masonry{grid-template-columns:minmax(0,1fr)}}
.zbf-fl-masonry[data-card-size="small"]{grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}
@media (max-width:1500px){.zbf-fl-masonry[data-card-size="small"]{grid-template-columns:repeat(5,minmax(0,1fr))}}
@media (max-width:1160px){.zbf-fl-masonry[data-card-size="small"]{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:820px){.zbf-fl-masonry[data-card-size="small"]{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:520px){.zbf-fl-masonry[data-card-size="small"]{grid-template-columns:repeat(2,minmax(0,1fr))}}
.zbf-fl-masonry[data-card-size="large"]{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
@media (max-width:1160px){.zbf-fl-masonry[data-card-size="large"]{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:680px){.zbf-fl-masonry[data-card-size="large"]{grid-template-columns:minmax(0,1fr)}}
.zbf-fl-groups{display:flex;flex-direction:column;gap:22px;width:100%}
.zbf-fl-group{display:block;width:100%;min-width:0}
.zbf-fl-group+.zbf-fl-group{margin-top:22px}
.zbf-fl-groups .zbf-fl-group+.zbf-fl-group{margin-top:0}
.zbf-fl-group-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 12px;border-radius:10px;border:1px solid var(--zbf-fl-border);border-inline-start:3px solid var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-surface) 88%,transparent);cursor:pointer;list-style:none;user-select:none;font-size:13.5px;font-weight:600;line-height:1.4;letter-spacing:-0.01em;color:var(--fill-primary,light-dark(#17202a,#f1f3f7));transition:background-color 0.14s ease,border-color 0.14s ease}
.zbf-fl-group-head:hover{background:var(--zbf-fl-surface);border-color:color-mix(in srgb,var(--zbf-fl-accent) 36%,var(--zbf-fl-border))}
.zbf-fl-group-head::-webkit-details-marker{display:none}
.zbf-fl-group-head::before{content:"";width:7px;height:7px;flex:0 0 7px;border-inline-end:2px solid var(--zbf-fl-accent);border-block-end:2px solid var(--zbf-fl-accent);transform:rotate(-45deg);opacity:0.85;transition:transform 0.15s ease}
.zbf-fl-group[open] .zbf-fl-group-head::before{transform:rotate(45deg)}
.zbf-fl-group-title{flex:1 1 auto;min-width:0;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.zbf-fl-group-count{flex:0 0 auto;padding:1px 8px;border-radius:999px;border:1px solid color-mix(in srgb,var(--zbf-fl-accent) 22%,transparent);background:color-mix(in srgb,var(--zbf-fl-accent) 10%,var(--zbf-fl-surface));color:var(--zbf-fl-accent);font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums}
.zbf-fl-group-body{padding:12px 0 0}
.zbf-fl-masonry[data-layout="grouped"]{align-items:start;width:100%}
@media (max-width:600px){.zbf-fl-group-head{padding:6px 10px;font-size:13px}.zbf-fl-group-body{padding:10px 0 0}}
.zbf-fl-card{position:relative;display:block;width:100%;min-width:0;margin:0;border-radius:var(--zbf-fl-radius-md);overflow:hidden;border:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface);box-shadow:var(--zbf-fl-shadow-card);cursor:pointer;transition:transform 0.18s cubic-bezier(0.2,0.8,0.2,1),box-shadow 0.18s ease,border-color 0.18s ease}
.zbf-fl-card:hover{transform:translateY(-3px);box-shadow:0 12px 28px rgba(15,23,42,0.11);border-color:color-mix(in srgb,var(--zbf-fl-accent) 44%,transparent)}
.zbf-fl-card[data-selected="true"]{border-color:var(--zbf-fl-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--zbf-fl-accent) 28%,transparent),0 6px 18px rgba(15,23,42,0.12)}
.zbf-fl-card-check{position:absolute;top:8px;inset-inline-start:8px;z-index:3;appearance:none;margin:0;padding:0;width:22px;height:22px;border-radius:6px;border:1.5px solid rgba(15,23,42,0.28);background:rgba(255,255,255,0.92);color:#ffffff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;box-shadow:0 2px 6px rgba(15,23,42,0.16);transition:opacity 0.14s ease,background-color 0.14s ease,border-color 0.14s ease,transform 0.14s ease}
.zbf-fl-card:hover .zbf-fl-card-check,.zbf-fl-card[data-selected="true"] .zbf-fl-card-check,.zbf-fl-page[data-batch-mode="true"] .zbf-fl-card-check,.zbf-fl-card-check:focus-visible{opacity:1}
.zbf-fl-card-check:hover{border-color:var(--zbf-fl-accent);transform:scale(1.05)}
.zbf-fl-card-check[aria-checked="true"],.zbf-fl-card[data-selected="true"] .zbf-fl-card-check{border-color:var(--zbf-fl-accent);background:var(--zbf-fl-accent);color:#ffffff}
.zbf-fl-media{position:relative;width:100%;background:light-dark(#f8fafc,#1e2026);display:flex;align-items:center;justify-content:center;min-height:92px;overflow:hidden;border-block-end:1px solid var(--zbf-fl-border);box-shadow:inset 0 0 0 1px light-dark(rgba(15,23,42,0.05),rgba(255,255,255,0.06))}
.zbf-fl-media[data-state="ready"]{min-height:0}
@keyframes zbf-fl-pulse{0%,100%{opacity:0.55}50%{opacity:1}}
.zbf-fl-media[data-state="loading"]{min-height:132px;background:var(--fill-quinary,light-dark(#eef1f5,#2c2f36));animation:zbf-fl-pulse 1.35s ease-in-out infinite}
.zbf-fl-media[data-state="fallback"]{min-height:120px;background:var(--material-sidepane,light-dark(#f3f5f8,#2a2d34));padding:16px 14px;flex-direction:column;gap:8px;color:var(--fill-secondary,light-dark(#64748b,#9ca3af));text-align:center}
.zbf-fl-media img{display:block;width:100%;height:auto;object-fit:contain;background:#ffffff;transition:transform 0.2s ease}
.zbf-fl-card:hover .zbf-fl-media img{transform:scale(1.015)}
.zbf-fl-masonry[data-layout="uniform"] .zbf-fl-media{aspect-ratio:4/3;padding:8px;background:light-dark(#f8fafc,#1e2026);border-block-end:1px solid var(--zbf-fl-border)}
.zbf-fl-masonry[data-layout="uniform"] .zbf-fl-media img{width:100%;height:100%;object-fit:contain;border-radius:4px}
.zbf-fl-fallback-label{font-size:12px;font-weight:600;color:var(--fill-primary,light-dark(#334155,#dce1ea))}
.zbf-fl-fallback-note{font-size:12px;color:var(--fill-secondary,light-dark(#64748b,#9ca3af))}
.zbf-fl-card-actions{position:absolute;top:8px;inset-inline-end:8px;z-index:3;display:inline-flex;align-items:center;gap:5px;opacity:0;transition:opacity 0.14s ease}
.zbf-fl-card:hover .zbf-fl-card-actions,.zbf-fl-card:focus .zbf-fl-card-actions,.zbf-fl-card:focus-visible .zbf-fl-card-actions,.zbf-fl-card-actions:focus-within,.zbf-fl-card:focus-within .zbf-fl-card-actions{opacity:1}
.zbf-fl-card-action-btn{appearance:none;margin:0;padding:4px 9px;border-radius:999px;border:1px solid rgba(15,23,42,0.16);background:rgba(255,255,255,0.92);color:#1e293b;font-size:11.5px;font-weight:600;display:inline-flex;align-items:center;gap:4px;box-shadow:0 2px 8px rgba(15,23,42,0.18);cursor:pointer;transition:background-color 0.14s ease,color 0.14s ease,transform 0.14s ease,border-color 0.14s ease}
.zbf-fl-card-action-btn:hover:not(:disabled){background:#ffffff;color:var(--zbf-fl-accent);transform:scale(1.03)}
.zbf-fl-card-action-btn[data-copied="true"]{border-color:#16a34a;background:#f0fdf4;color:#15803d}
.zbf-fl-card-action-danger{padding:4px 7px;color:#64748b}
.zbf-fl-card-action-danger:hover:not(:disabled){color:#dc2626;border-color:rgba(220,38,38,0.42);background:#fef2f2}
.zbf-fl-meta{padding:10px 12px 11px;display:flex;flex-direction:column;gap:4px}
.zbf-fl-card-title{font-size:13px;font-weight:600;line-height:1.35;letter-spacing:-0.005em;color:var(--fill-primary,light-dark(#17202a,#f1f3f7));display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.zbf-fl-card-sub{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2));min-width:0}
.zbf-fl-card-src{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 auto}
button.zbf-fl-card-src{appearance:none;margin:0;padding:0;border:none;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer;border-radius:4px;transition:color 0.14s ease}
button.zbf-fl-card-src:hover,button.zbf-fl-card-src:focus-visible{color:var(--zbf-fl-accent);text-decoration:underline;text-underline-offset:2px}
button.zbf-fl-card-src[aria-pressed="true"]{color:var(--zbf-fl-accent);font-weight:600}
.zbf-fl-card-page{flex-shrink:0;padding:1px 6px;border-radius:999px;background:light-dark(rgba(15,23,42,0.05),rgba(255,255,255,0.07));font-size:10.5px;font-variant-numeric:tabular-nums;font-weight:600}
.zbf-fl-chip-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:1px}
.zbf-fl-chip{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;background:color-mix(in srgb,var(--zbf-fl-accent) 10%,transparent);color:var(--zbf-fl-accent);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-chip-sub{background:color-mix(in srgb,light-dark(#7c3aed,#a78bfa) 14%,transparent);color:light-dark(#6d28d9,#c4b5fd);font-weight:600}
.zbf-fl-page[data-image-only="true"] .zbf-fl-media{border-block-end:none}
.zbf-fl-page[data-image-only="true"] .zbf-fl-meta{position:absolute;inset-inline:0;bottom:0;z-index:2;padding:24px 10px 9px;background:linear-gradient(to top,rgba(15,23,42,0.9) 0%,rgba(15,23,42,0.72) 64%,transparent 100%);color:#f8fafc;opacity:0;pointer-events:none;transform:translateY(4px);transition:opacity 0.16s ease,transform 0.16s ease}
.zbf-fl-page[data-image-only="true"] .zbf-fl-card:hover .zbf-fl-meta,.zbf-fl-page[data-image-only="true"] .zbf-fl-card:focus .zbf-fl-meta,.zbf-fl-page[data-image-only="true"] .zbf-fl-card:focus-visible .zbf-fl-meta,.zbf-fl-page[data-image-only="true"] .zbf-fl-card:focus-within .zbf-fl-meta{opacity:1;pointer-events:auto;transform:translateY(0)}
.zbf-fl-page[data-image-only="true"] .zbf-fl-card-title{color:#ffffff;-webkit-line-clamp:1}
.zbf-fl-page[data-image-only="true"] .zbf-fl-card-sub{color:rgba(241,245,249,0.92)}
.zbf-fl-page[data-image-only="true"] button.zbf-fl-card-src:hover,.zbf-fl-page[data-image-only="true"] button.zbf-fl-card-src:focus-visible{color:#93c5fd}
.zbf-fl-page[data-image-only="true"] .zbf-fl-card-page{background:rgba(255,255,255,0.2);color:#ffffff}
.zbf-fl-page[data-image-only="true"] .zbf-fl-chip{background:rgba(59,130,246,0.34);color:#eff6ff}
.zbf-fl-batch-bar{position:sticky;bottom:14px;z-index:12;margin:0 auto;max-width:min(920px,calc(100% - 32px));padding:9px 14px;border-radius:var(--zbf-fl-radius-lg);border:1px solid color-mix(in srgb,var(--zbf-fl-accent) 30%,var(--zbf-fl-border));background:color-mix(in srgb,var(--zbf-fl-surface) 95%,transparent);backdrop-filter:blur(10px);box-shadow:var(--zbf-fl-shadow-float);display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px}
.zbf-fl-batch-bar[hidden]{display:none}
.zbf-fl-batch-count{font-size:12.5px;font-weight:700;color:var(--zbf-fl-accent);font-variant-numeric:tabular-nums;white-space:nowrap;padding-inline-end:4px}
.zbf-fl-batch-input{height:30px;min-width:130px;max-width:190px;padding:0 10px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--zbf-fl-surface-alt);color:inherit;font-size:12.5px}
.zbf-fl-batch-spacer{flex:1 1 auto;min-width:4px}
.zbf-fl-empty{max-width:440px;margin:72px auto;padding:28px 24px;text-align:center;border-radius:var(--zbf-fl-radius-lg);border:1px dashed var(--material-border,light-dark(#00000020,#ffffff24));background:var(--zbf-fl-surface)}
.zbf-fl-empty h3{margin:0 0 8px;font-size:15px}
.zbf-fl-empty p{margin:0 0 14px;font-size:13px;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2))}
.zbf-fl-detail-backdrop{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,0.72);backdrop-filter:blur(8px)}
.zbf-fl-detail{width:min(1360px,97%);height:min(910px,95%);display:grid;grid-template-columns:minmax(0,1fr) 280px;border-radius:var(--zbf-fl-radius-lg);overflow:hidden;border:1px solid var(--material-border,light-dark(rgba(255,255,255,0.28),rgba(255,255,255,0.14)));background:var(--zbf-fl-surface);box-shadow:0 28px 72px rgba(0,0,0,0.42)}
.zbf-fl-detail[data-side-open="false"]{grid-template-columns:minmax(0,1fr) 0}
.zbf-fl-detail[data-side-open="false"] .zbf-fl-side{display:none}
@media (max-width:860px){.zbf-fl-detail{grid-template-columns:1fr;grid-template-rows:minmax(260px,62%) minmax(0,38%)}.zbf-fl-detail[data-side-open="false"]{grid-template-rows:1fr 0}}
.zbf-fl-stage{display:flex;flex-direction:column;min-width:0;min-height:0;outline:none;background:light-dark(#eef1f5,#15161a);transition:background-color 0.18s ease}
.zbf-fl-stage[data-backdrop="neutral"]{background:light-dark(#eef1f5,#15161a)}
.zbf-fl-stage[data-backdrop="white"]{background:#ffffff}
.zbf-fl-stage[data-backdrop="dark"]{background:#111318}
.zbf-fl-stage-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:8px 12px;border-block-end:1px solid var(--material-border,light-dark(#00000014,#ffffff18));background:var(--material-background,light-dark(#ffffff,#222429))}
.zbf-fl-stage-actions{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.zbf-fl-nav-group,.zbf-fl-zoom-group,.zbf-fl-bg-swatches{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:9px;background:var(--material-sidepane,light-dark(#f1f3f6,#1b1d22));border:1px solid var(--material-border,light-dark(#00000012,#ffffff18))}
.zbf-fl-bg-swatches{gap:5px;padding:4px 7px;height:30px}
.zbf-fl-bg-dot{appearance:none;margin:0;padding:0;width:16px;height:16px;border-radius:999px;border:1.5px solid light-dark(rgba(15,23,42,0.22),rgba(255,255,255,0.28));cursor:pointer;transition:transform 0.14s ease,box-shadow 0.14s ease,border-color 0.14s ease}
.zbf-fl-bg-dot[data-tone="neutral"]{background:light-dark(#e2e8f0,#2a2d36)}
.zbf-fl-bg-dot[data-tone="white"]{background:#ffffff}
.zbf-fl-bg-dot[data-tone="dark"]{background:#14171f}
.zbf-fl-bg-dot:hover{transform:scale(1.12)}
.zbf-fl-bg-dot[aria-pressed="true"]{border-color:var(--zbf-fl-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--zbf-fl-accent) 32%,transparent)}
.zbf-fl-nav-group .zbf-fl-icon-btn{width:28px;height:26px;border-color:transparent;background:transparent;border-radius:7px;font-size:17px}
.zbf-fl-zoom-group .zbf-fl-icon-btn{width:26px;height:26px;border-color:transparent;background:transparent;border-radius:7px;font-size:15px;font-weight:600}
.zbf-fl-zoom-group .zbf-fl-btn:not(.zbf-fl-icon-btn){height:26px;padding:0 8px;border-color:transparent;background:transparent;border-radius:7px;font-size:12px}
.zbf-fl-nav-group .zbf-fl-icon-btn:hover:not(:disabled),.zbf-fl-zoom-group .zbf-fl-btn:hover:not(:disabled){background:var(--material-background,light-dark(#ffffff,#2a2c32));border-color:var(--material-border,light-dark(#00000014,#ffffff1e))}
.zbf-fl-zoom-group .zbf-fl-btn[aria-pressed="true"]{background:var(--material-background,light-dark(#ffffff,#2a2c32));border-color:color-mix(in srgb,var(--zbf-fl-accent) 45%,transparent);color:var(--zbf-fl-accent)}
.zbf-fl-zoom-pct{min-width:42px;padding:0 5px;text-align:center;font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#9aa3b2));user-select:none}
.zbf-fl-counter{min-width:46px;padding:0 4px;text-align:center;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#9aa3b2))}
.zbf-fl-stage-body{position:relative;flex:1 1 auto;display:flex;min-height:0;overflow:hidden}
@keyframes zbf-fl-progress{0%{transform:translateX(-100%)}100%{transform:translateX(350%)}}
.zbf-fl-stage-progress{position:absolute;top:0;inset-inline:0;height:2px;z-index:5;overflow:hidden;background:color-mix(in srgb,var(--zbf-fl-accent) 14%,transparent);pointer-events:none}
.zbf-fl-stage-progress[hidden]{display:none}
.zbf-fl-stage-progress::after{content:"";display:block;width:30%;height:100%;border-radius:999px;background:var(--zbf-fl-accent);animation:zbf-fl-progress 1.15s cubic-bezier(0.4,0,0.2,1) infinite}
.zbf-fl-stage-view{position:relative;flex:1 1 auto;overflow:hidden;display:flex;align-items:center;justify-content:center;padding:14px 64px;min-height:0;user-select:none;touch-action:none}
.zbf-fl-edge-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:4;width:44px;height:68px;padding:0;margin:0;border-radius:var(--zbf-fl-radius-lg);border:1px solid var(--material-border,light-dark(rgba(15,23,42,0.14),rgba(255,255,255,0.16)));background:light-dark(rgba(255,255,255,0.88),rgba(34,36,41,0.84));color:var(--fill-primary,light-dark(#1e293b,#f1f5f9));display:inline-flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 16px rgba(15,23,42,0.16);backdrop-filter:blur(6px);transition:opacity 0.16s ease,transform 0.16s ease,background-color 0.16s ease,border-color 0.16s ease,color 0.16s ease}
.zbf-fl-edge-nav[hidden]{display:none}
.zbf-fl-edge-nav-prev{inset-inline-start:12px}
.zbf-fl-edge-nav-next{inset-inline-end:12px}
.zbf-fl-edge-nav:hover:not(:disabled){background:var(--material-background,light-dark(#ffffff,#2f3239));border-color:var(--zbf-fl-accent);color:var(--zbf-fl-accent);transform:translateY(-50%) scale(1.05)}
.zbf-fl-edge-nav:active:not(:disabled){transform:translateY(-50%) scale(0.98)}
.zbf-fl-edge-nav:disabled{opacity:0.22;cursor:default;box-shadow:none}
.zbf-fl-shortcut-hint{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px 14px;padding:5px 14px;border-block-start:1px solid var(--material-border,light-dark(#00000010,#ffffff14));background:color-mix(in srgb,var(--zbf-fl-surface) 88%,transparent);font-size:11px;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2));flex-shrink:0}
.zbf-fl-shortcut-hint[hidden]{display:none}
.zbf-fl-shortcut-hint kbd{display:inline-block;padding:1px 5px;margin-inline-end:3px;border-radius:4px;border:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface-alt);font-family:ui-monospace,Consolas,monospace;font-size:10.5px;line-height:1.3;color:var(--fill-primary,light-dark(#334155,#dce1ea))}
.zbf-fl-filmstrip{display:flex;align-items:center;gap:8px;padding:8px 14px;overflow-x:auto;overscroll-behavior-x:contain;border-block-start:1px solid var(--material-border,light-dark(#00000014,#ffffff18));background:var(--material-background,light-dark(#ffffff,#222429));flex-shrink:0}
.zbf-fl-thumb{appearance:none;flex:0 0 auto;margin:0;padding:2px;height:46px;min-width:56px;max-width:96px;border-radius:7px;border:2px solid transparent;background:var(--material-sidepane,light-dark(#f1f3f6,#1b1d22));color:var(--fill-secondary,light-dark(#475569,#9aa3b2));display:inline-flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;opacity:0.74;transition:opacity 0.14s ease,border-color 0.14s ease,transform 0.14s ease}
.zbf-fl-thumb:hover{opacity:1;border-color:color-mix(in srgb,var(--zbf-fl-accent) 45%,transparent)}
.zbf-fl-thumb[data-active="true"]{opacity:1;border-color:var(--zbf-fl-accent);box-shadow:0 0 0 1px color-mix(in srgb,var(--zbf-fl-accent) 28%,transparent)}
.zbf-fl-thumb-img{display:block;height:100%;width:auto;max-width:88px;object-fit:contain;border-radius:4px;background:#ffffff;pointer-events:none}
.zbf-fl-thumb-text{padding:0 6px;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:88px}
@keyframes zbf-fl-fade{from{opacity:0;transform:scale(0.985)}to{opacity:1;transform:scale(1)}}
.zbf-fl-stage-view img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;background:#ffffff;border-radius:6px;box-shadow:0 6px 22px rgba(15,23,42,0.16);cursor:zoom-in;user-select:none;-webkit-user-drag:none;animation:zbf-fl-fade 0.18s ease-out}
.zbf-fl-stage-view[data-zoom="actual"]{cursor:grab}
.zbf-fl-stage-view[data-zoom="actual"] img{max-width:none;max-height:none;width:auto;height:auto;object-fit:none;cursor:grab;transform-origin:center center;will-change:transform;animation:none}
.zbf-fl-stage-view[data-panning="true"],.zbf-fl-stage-view[data-panning="true"] img{cursor:grabbing}
.zbf-fl-side{display:flex;flex-direction:column;gap:10px;padding:14px;overflow-y:auto;border-inline-start:1px solid var(--material-border,light-dark(#00000014,#ffffff18));min-height:0}
.zbf-fl-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.zbf-fl-side-title{margin:0;font-size:14.5px;font-weight:700;overflow-wrap:anywhere}
.zbf-fl-meta-card{display:flex;flex-direction:column;gap:6px;padding:9px 10px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface-alt)}
.zbf-fl-meta-badges{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.zbf-fl-meta-badge{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;border:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#b3bcc9))}
.zbf-fl-hd-badge{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;border:1px solid color-mix(in srgb,var(--zbf-fl-success) 38%,transparent);background:color-mix(in srgb,var(--zbf-fl-success) 12%,var(--zbf-fl-surface));color:light-dark(#15803d,#4ade80);font-size:11px;font-weight:600;letter-spacing:0.02em}
.zbf-fl-side-meta{font-size:11.5px;color:var(--fill-secondary,light-dark(#526073,#a2aab8));min-width:0}
.zbf-fl-side-meta-line{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:600;color:var(--fill-secondary,light-dark(#475569,#b3bcc9))}
.zbf-fl-side-note-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:22px}
.zbf-fl-mini-btn{appearance:none;margin:0;height:22px;padding:0 8px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-background,light-dark(#ffffff,#2a2c32));color:var(--fill-secondary,light-dark(#475569,#b3bcc9));font-size:11px;font-weight:600;line-height:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;white-space:nowrap;transition:border-color 0.14s ease,background-color 0.14s ease,color 0.14s ease,opacity 0.14s ease}
.zbf-fl-mini-btn:hover:not(:disabled){border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 8%,var(--material-background,light-dark(#ffffff,#2a2c32)));color:var(--zbf-fl-accent)}
.zbf-fl-mini-btn:disabled{opacity:0.4;cursor:default}
.zbf-fl-mini-btn[data-copied="true"]{border-color:var(--zbf-fl-success);background:color-mix(in srgb,var(--zbf-fl-success) 12%,var(--material-background,light-dark(#ffffff,#2a2c32)));color:light-dark(#15803d,#4ade80)}
.zbf-fl-field input,.zbf-fl-field textarea{width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--material-sidepane,light-dark(#f8f9fb,#1b1d22));color:var(--fill-primary,light-dark(#1e242b,#f1f3f7));font:12.5px/1.45 system-ui,"Microsoft YaHei UI",sans-serif;font-weight:400;transition:border-color 0.14s ease,box-shadow 0.14s ease,background-color 0.14s ease}
.zbf-fl-field input:focus,.zbf-fl-field textarea:focus{outline:none;border-color:var(--zbf-fl-accent);background:var(--zbf-fl-surface);box-shadow:0 0 0 3px color-mix(in srgb,var(--zbf-fl-accent) 18%,transparent)}
.zbf-fl-field textarea{min-height:76px;resize:vertical}
.zbf-fl-side-status{font-size:12px;min-height:16px;color:var(--zbf-fl-accent)}
.zbf-fl-side-foot{margin-top:auto;padding-top:10px;border-block-start:1px solid var(--material-border,light-dark(#00000012,#ffffff16));display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center}
.zbf-fl-side-remove-slot{display:inline-flex;align-items:center}
.zbf-fl-parent-source{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding-top:4px;border-block-start:1px dashed var(--zbf-fl-border);font-size:11.5px;color:var(--fill-secondary,light-dark(#526073,#a2aab8))}
.zbf-fl-parent-source[hidden]{display:none}
.zbf-fl-parent-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-status-row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:18px}
.zbf-fl-stage:has(.zbf-fl-crop-overlay){container-type:inline-size}
@container (max-width:910px){.zbf-fl-crop-hint{display:none}}
.zbf-fl-detail[data-cropping="true"] :is([data-browse-only],.zbf-fl-filmstrip,.zbf-fl-nav-group){display:none}
@media(max-width:860px){
.zbf-fl-detail[data-cropping="true"]{grid-template-columns:minmax(0,1fr);grid-template-rows:1fr 0}
.zbf-fl-detail[data-cropping="true"] .zbf-fl-side,.zbf-fl-detail[data-cropping="true"] [data-action="toggle-info"]{display:none}
}
.zbf-fl-stage-body:has(>.zbf-fl-crop-overlay){display:grid;grid-template: minmax(0,1fr) auto / minmax(0,1fr)}
.zbf-fl-stage-view[data-cropping="true"]{grid-area:1/1;padding:20px;container-type:size;min-width:0}
.zbf-fl-stage-view[data-cropping="true"] img{border-radius:0;animation:none}
.zbf-fl-stage-view[data-cropping="true"][data-zoom="fit"]:is([data-rotation="90"],[data-rotation="270"]) img{max-width:100cqh;max-height:100cqw;flex-shrink:0}
.zbf-fl-stage-body:has(>.zbf-fl-crop-overlay) .zbf-fl-edge-nav,.zbf-fl-stage:has(.zbf-fl-crop-overlay) .zbf-fl-shortcut-hint{display:none}
.zbf-fl-btn[data-action="crop-subfigure"][aria-pressed="true"]{color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 12%,var(--zbf-fl-surface))}
.zbf-fl-crop-overlay{position:absolute;grid-area:1/1/2/2;inset:0;overflow:hidden;z-index:6;user-select:none;touch-action:none;cursor:default}
.zbf-fl-crop-box{position:absolute;box-shadow:0 0 0 1px #fff,0 0 0 2px #18284199,0 0 0 9999px rgba(12,20,34,.53);cursor:move;container-type:size}
.zbf-fl-crop-box[hidden]{display:none}
.zbf-fl-crop-overlay[data-dragging] .zbf-fl-crop-box::before{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(to right,#fff9 1px,transparent 1px),linear-gradient(to bottom,#fff9 1px,transparent 1px);background-size:calc(100% / 3) calc(100% / 3);filter:drop-shadow(0 1px 1px #0f172a99)}
.zbf-fl-crop-handle{position:absolute;display:grid;place-items:center;--grip:#fff;--size:clamp(10px,25cqmin,24px)}
.zbf-fl-crop-handle::after{content:"";pointer-events:none;filter:drop-shadow(0 0 1px #08182f) drop-shadow(0 1px 2px #08182f77)}
.zbf-fl-crop-handle:is(:hover,:active){--grip:#75dfff}
.zbf-fl-crop-handle-n,.zbf-fl-crop-handle-s{height:20px;left:calc(var(--size) - 5px);right:calc(var(--size) - 5px);cursor:ns-resize}
.zbf-fl-crop-handle-w,.zbf-fl-crop-handle-e{width:20px;top:calc(var(--size) - 5px);bottom:calc(var(--size) - 5px);cursor:ew-resize}
.zbf-fl-crop-handle-n{top:-10px}
.zbf-fl-crop-handle-s{bottom:-10px}
.zbf-fl-crop-handle-w{left:-10px}
.zbf-fl-crop-handle-e{right:-10px}
.zbf-fl-crop-handle-n::after,.zbf-fl-crop-handle-s::after{width:min(38px,32cqw);height:5px;background:var(--grip);border-radius:2px}
.zbf-fl-crop-handle-e::after,.zbf-fl-crop-handle-w::after{height:min(38px,32cqh);width:5px;background:var(--grip);border-radius:2px}
.zbf-fl-crop-handle:is(.zbf-fl-crop-handle-nw,.zbf-fl-crop-handle-ne,.zbf-fl-crop-handle-sw,.zbf-fl-crop-handle-se){width:calc(var(--size) + 10px);height:calc(var(--size) + 10px);z-index:1}
.zbf-fl-crop-handle:is(.zbf-fl-crop-handle-nw,.zbf-fl-crop-handle-ne,.zbf-fl-crop-handle-sw,.zbf-fl-crop-handle-se)::after{width:var(--size);height:var(--size);border:solid var(--grip);border-width:5px 0 0 5px;border-top-left-radius:3px;transform:rotate(var(--angle))}
.zbf-fl-crop-handle-nw{top:-8px;left:-8px;cursor:nwse-resize;--angle:0deg}
.zbf-fl-crop-handle-ne{top:-8px;right:-8px;cursor:nesw-resize;--angle:90deg}
.zbf-fl-crop-handle-se{bottom:-8px;right:-8px;cursor:nwse-resize;--angle:180deg}
.zbf-fl-crop-handle-sw{bottom:-8px;left:-8px;cursor:nesw-resize;--angle:270deg}
.zbf-fl-crop-bar{grid-area:2/1;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px 14px;padding:10px 14px;border-top:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface);z-index:8;min-width:0}
.zbf-fl-crop-hint{font-size:12px;color:var(--fill-secondary,light-dark(#526073,#bec8d6))}
.zbf-fl-crop-actions{display:flex;gap:6px}
.zbf-fl-crop-feedback:not(:empty){color:var(--fill-primary,light-dark(#243242,#eee));font-size:12px;flex-basis:100%;text-align:center}
.zbf-fl-crop-feedback:empty{display:none}
.zbf-fl-crop-dims{min-width:106px;text-align:center}
.zbf-fl-crop-label{height:28px;width:136px;padding:0 8px;border-radius:7px;border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--zbf-fl-surface-alt);color:inherit;font-size:12.5px}
.zbf-fl-crop-ratios{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:var(--material-sidepane,light-dark(#f1f3f6,#1b1d22));border:1px solid var(--material-border,light-dark(#00000012,#ffffff18))}
.zbf-fl-crop-ratio-btn{appearance:none;margin:0;height:24px;padding:0 7px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--fill-secondary,light-dark(#526073,#a8b0bd));font-size:11.5px;font-weight:600;cursor:pointer}
.zbf-fl-crop-ratio-btn[aria-pressed="true"]{background:var(--zbf-fl-surface);border-color:color-mix(in srgb,var(--zbf-fl-accent) 44%,transparent);color:var(--zbf-fl-accent)}
.zbf-fl-crop-dims{font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#9aa3b2));white-space:nowrap}
.zbf-fl-album-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;padding:7px 24px;background:color-mix(in srgb,var(--zbf-fl-surface) 92%,var(--zbf-fl-surface-alt));border-block-end:1px solid var(--zbf-fl-border);flex-shrink:0}
.zbf-fl-album-strip[hidden]{display:none}
.zbf-fl-album-chips{display:flex;align-items:center;gap:6px;flex:1 1 260px;min-width:0;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none}
.zbf-fl-album-actions{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;flex-shrink:0}
.zbf-fl-album-active-actions{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px}
.zbf-fl-album-active-actions[hidden]{display:none}
.zbf-fl-album-form{display:inline-flex;align-items:center;gap:5px}
.zbf-fl-album-form[hidden]{display:none}
.zbf-fl-album-input{height:24px;width:150px;padding:0 8px;border-radius:999px;border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--zbf-fl-surface);color:inherit;font-size:12px}
.zbf-fl-album-input:focus{outline:none;border-color:var(--zbf-fl-accent)}
.zbf-fl-album-dot{width:7px;height:7px;border-radius:999px;flex:0 0 7px;background:var(--zbf-fl-accent)}
.zbf-fl-album-status{font-size:11.5px;color:var(--zbf-fl-accent);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-chip-album{appearance:none;margin:0;border:1px solid color-mix(in srgb,var(--zbf-fl-accent) 20%,var(--zbf-fl-border));background:color-mix(in srgb,var(--zbf-fl-surface-alt) 85%,transparent);color:var(--fill-secondary,light-dark(#334155,#cbd5e1));gap:4px;cursor:pointer;font-weight:500}
.zbf-fl-chip-album:hover{border-color:var(--zbf-fl-accent);color:var(--zbf-fl-accent)}
.zbf-fl-chip-album-more{background:light-dark(rgba(15,23,42,0.06),rgba(255,255,255,0.08));color:var(--fill-secondary,light-dark(#475569,#9aa3b2));font-weight:600}
.zbf-fl-page[data-image-only="true"] .zbf-fl-chip-album{background:rgba(15,23,42,0.55);border-color:rgba(255,255,255,0.28);color:#f8fafc}
.zbf-fl-album-picker{gap:6px}
.zbf-fl-album-picker[hidden]{display:none}
.zbf-fl-album-toggle-list{display:flex;flex-wrap:wrap;gap:5px}
.zbf-fl-album-toggle{appearance:none;margin:0;height:24px;padding:0 8px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-sidepane,light-dark(#f4f6fa,#1b1d22));color:var(--fill-secondary,light-dark(#475569,#b3bcc9));font-size:11.5px;font-weight:500;display:inline-flex;align-items:center;gap:5px;cursor:pointer;transition:border-color 0.14s ease,background-color 0.14s ease,color 0.14s ease}
.zbf-fl-album-toggle:hover:not(:disabled){border-color:var(--zbf-fl-accent);color:var(--fill-primary,light-dark(#17202a,#f1f3f7))}
.zbf-fl-album-toggle[aria-pressed="true"]{border-color:var(--zbf-fl-accent);background:color-mix(in srgb,var(--zbf-fl-accent) 14%,var(--zbf-fl-surface));color:var(--zbf-fl-accent);font-weight:600}
.zbf-fl-album-empty-hint{font-size:11.5px;font-weight:400;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2))}
.zbf-fl-album-quick-row{display:flex;align-items:center;gap:5px}
.zbf-fl-album-quick-row[hidden]{display:none}
.zbf-fl-album-quick-input{flex:1 1 auto;min-width:0;height:26px;padding:0 8px}
.zbf-fl-batch-group{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px}
.zbf-fl-batch-cat{height:30px;width:136px;padding:0 9px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--zbf-fl-surface-alt);color:inherit;font-size:12.5px}
.zbf-fl-batch-album-group{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px}
.zbf-fl-batch-album-group[hidden]{display:none}
.zbf-fl-batch-album-select{height:30px;max-width:160px;padding:0 8px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--zbf-fl-surface);color:inherit;font-size:12.5px}
.zbf-fl-batch-handout-group{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px}
.zbf-fl-batch-handout-group[hidden]{display:none}
.zbf-fl-batch-handout-check{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--fill-secondary,light-dark(#475569,#b3bcc9));cursor:pointer;user-select:none;white-space:nowrap}
.zbf-fl-batch-handout-check input{margin:0;accent-color:var(--zbf-fl-accent)}
.zbf-fl-batch-handout-status{font-size:12px;color:var(--zbf-fl-accent);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-batch-handout-status[hidden]{display:none}
.zbf-fl-side-palette{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:var(--zbf-fl-radius-sm);border:1px solid var(--zbf-fl-border);background:var(--zbf-fl-surface-alt)}
.zbf-fl-side-palette[hidden],.zbf-fl-side-palette:has([data-action="extract-palette"][hidden]){display:none}
.zbf-fl-side-palette-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.zbf-fl-side-palette-title{font-size:11.5px;font-weight:600;color:var(--fill-secondary,light-dark(#475569,#b3bcc9))}
.zbf-fl-side-palette-head .zbf-fl-btn{height:26px;padding:0 9px;font-size:12px}
.zbf-fl-palette-bar{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-block-start:1px solid var(--zbf-fl-border);font-size:12px}
.zbf-fl-palette-swatches{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;width:100%}
.zbf-fl-palette-swatch{appearance:none;margin:0;height:24px;padding:0 4px;border-radius:5px;border:1px solid rgba(15,23,42,0.18);font:600 10.5px/1 ui-monospace,Consolas,monospace;cursor:pointer;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:transform 0.12s ease}
.zbf-fl-palette-swatch:hover{transform:translateY(-1px)}
.zbf-fl-palette-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.zbf-fl-palette-actions .zbf-fl-btn{height:26px;padding:0 8px;font-size:11.5px;flex:1 1 auto}
.zbf-fl-palette-actions .zbf-fl-btn-primary{flex:1 1 100%;height:28px;font-size:12px}
.zbf-fl-palette-actions .zbf-fl-icon-btn{flex:0 0 26px;width:26px;padding:0;font-size:13px}
`;

export function ensureFigureGalleryStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const existing = doc.getElementById?.(FIGURE_GALLERY_STYLE_ID);
	if (existing) {
		if (existing.textContent !== FIGURE_GALLERY_CSS) existing.textContent = FIGURE_GALLERY_CSS;
		return;
	}
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = FIGURE_GALLERY_STYLE_ID;
	style.textContent = FIGURE_GALLERY_CSS;
	head.appendChild(style);
}
