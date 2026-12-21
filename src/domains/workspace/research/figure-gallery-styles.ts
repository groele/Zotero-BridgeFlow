const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIGURE_GALLERY_STYLE_ID = 'zbf-figure-gallery-style';

export const FIGURE_GALLERY_CSS = `
.zbf-fl-fallback-host{position:fixed;inset:0;z-index:2147483000;display:flex;background:var(--material-background,light-dark(#f6f7f9,#1c1d21))}
.zbf-fl-page{position:relative;display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;background:var(--material-sidepane,light-dark(#f6f7f9,#1b1c20));color:var(--fill-primary,light-dark(#1e242b,#eceef2));font:13.5px/1.45 system-ui,"Microsoft YaHei UI",sans-serif;box-sizing:border-box}
.zbf-fl-page *,.zbf-fl-page *::before,.zbf-fl-page *::after{box-sizing:border-box}
.zbf-fl-page sub,.zbf-fl-page sup{font-size:0.74em;line-height:0;position:relative;vertical-align:baseline}
.zbf-fl-page sub{bottom:-0.22em}
.zbf-fl-page sup{top:-0.42em}
.zbf-fl-page :focus-visible{outline:2px solid var(--accent-blue,#2563eb);outline-offset:1px}
.zbf-fl-topbar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 14px;padding:12px 20px;background:var(--material-background,light-dark(#ffffff,#24262b));border-block-end:1px solid var(--material-border,light-dark(#00000014,#ffffff1a));flex-shrink:0}
.zbf-fl-brand{display:inline-flex;align-items:center;gap:8px;min-width:0}
.zbf-fl-brand-icon{width:20px;height:20px;flex:0 0 20px;display:block}
.zbf-fl-title{margin:0;font-size:16px;font-weight:700;letter-spacing:-0.01em;white-space:nowrap}
.zbf-fl-total{padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--accent-blue,#2563eb) 12%,transparent);color:var(--accent-blue,#2563eb);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
.zbf-fl-filters{display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex:1 1 360px;min-width:0}
.zbf-fl-search{flex:1 1 200px;min-width:140px;max-width:340px;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-sidepane,light-dark(#f3f4f6,#1d1e22));color:inherit;font-size:13px}
.zbf-fl-pills{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:999px;background:var(--material-sidepane,light-dark(#f1f3f6,#1d1e22));border:1px solid var(--material-border,light-dark(#00000012,#ffffff18))}
.zbf-fl-pill{appearance:none;margin:0;border:none;background:transparent;color:var(--fill-secondary,light-dark(#526073,#a8b0bd));padding:4px 11px;border-radius:999px;font-size:12.5px;font-weight:500;cursor:pointer;transition:background-color 0.14s ease,color 0.14s ease}
.zbf-fl-pill[aria-pressed="true"]{background:var(--material-background,light-dark(#ffffff,#2f3239));color:var(--fill-primary,light-dark(#1e242b,#f3f5f8));font-weight:600;box-shadow:0 1px 3px rgba(15,23,42,0.1)}
.zbf-fl-cat{height:32px;max-width:170px;padding:0 10px;border-radius:999px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-background,light-dark(#ffffff,#282a30));color:inherit;font-size:12.5px;cursor:pointer}
.zbf-fl-top-actions{display:inline-flex;align-items:center;gap:8px;flex-shrink:0}
.zbf-fl-btn{appearance:none;margin:0;height:30px;padding:0 11px;border-radius:8px;border:1px solid var(--material-border,light-dark(#0000001f,#ffffff24));background:var(--material-background,light-dark(#ffffff,#2a2c32));color:inherit;font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;white-space:nowrap;transition:border-color 0.14s ease,background-color 0.14s ease,opacity 0.14s ease}
.zbf-fl-btn:hover:not(:disabled){border-color:var(--accent-blue,#2563eb);background:color-mix(in srgb,var(--accent-blue,#2563eb) 8%,var(--material-background,light-dark(#ffffff,#2a2c32)))}
.zbf-fl-btn:disabled{opacity:0.4;cursor:default}
.zbf-fl-btn[aria-pressed="true"]:not(.zbf-fl-btn-primary){border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 50%,transparent);background:color-mix(in srgb,var(--accent-blue,#2563eb) 10%,var(--material-background,light-dark(#ffffff,#2a2c32)));color:var(--accent-blue,#2563eb)}
.zbf-fl-icon-btn{width:30px;padding:0;font-size:15px;line-height:1}
.zbf-fl-btn-primary{border-color:var(--accent-blue,#2563eb);background:var(--accent-blue,#2563eb);color:#fff}
.zbf-fl-btn-primary:hover:not(:disabled){background:color-mix(in srgb,var(--accent-blue,#2563eb) 88%,#000);border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 88%,#000)}
.zbf-fl-btn-danger{color:light-dark(#dc2626,#f87171);border-color:color-mix(in srgb,light-dark(#dc2626,#f87171) 30%,transparent)}
.zbf-fl-btn-danger:hover:not(:disabled){background:color-mix(in srgb,light-dark(#dc2626,#f87171) 10%,transparent);border-color:light-dark(#dc2626,#f87171)}
.zbf-fl-scroll{flex:1 1 auto;overflow-y:auto;overscroll-behavior:contain;padding:18px 20px 32px;min-height:0}
.zbf-fl-masonry{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px;align-items:start;width:100%}
@media (max-width:1500px){.zbf-fl-masonry{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media (max-width:1160px){.zbf-fl-masonry{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:820px){.zbf-fl-masonry{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:520px){.zbf-fl-masonry{grid-template-columns:minmax(0,1fr)}}
.zbf-fl-card{position:relative;display:block;width:100%;min-width:0;margin:0;border-radius:12px;overflow:hidden;border:1px solid var(--material-border,light-dark(#00000014,#ffffff18));background:var(--material-background,light-dark(#ffffff,#25272d));box-shadow:0 1px 3px rgba(15,23,42,0.06);cursor:pointer;transition:transform 0.16s ease,box-shadow 0.16s ease,border-color 0.16s ease}
.zbf-fl-card:hover{transform:translateY(-2px);box-shadow:0 8px 22px rgba(15,23,42,0.12);border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 42%,transparent)}
.zbf-fl-media{position:relative;width:100%;background:#ffffff;display:flex;align-items:center;justify-content:center;min-height:92px;overflow:hidden}
.zbf-fl-media[data-state="ready"]{min-height:0}
.zbf-fl-media[data-state="loading"]{min-height:132px;background:var(--fill-quinary,light-dark(#eef1f5,#2c2f36))}
.zbf-fl-media[data-state="fallback"]{min-height:120px;background:var(--material-sidepane,light-dark(#f3f5f8,#2a2d34));padding:16px 14px;flex-direction:column;gap:8px;color:var(--fill-secondary,light-dark(#64748b,#9ca3af));text-align:center}
.zbf-fl-media img{display:block;width:100%;height:auto;object-fit:contain;background:#ffffff}
.zbf-fl-fallback-label{font-size:12px;font-weight:600;color:var(--fill-primary,light-dark(#334155,#dce1ea))}
.zbf-fl-fallback-note{font-size:12px;color:var(--fill-secondary,light-dark(#64748b,#9ca3af))}
.zbf-fl-jump-quick{position:absolute;top:8px;inset-inline-end:8px;opacity:0;appearance:none;margin:0;padding:4px 9px;border-radius:999px;border:1px solid rgba(15,23,42,0.16);background:rgba(255,255,255,0.92);color:#1e293b;font-size:11.5px;font-weight:600;box-shadow:0 2px 8px rgba(15,23,42,0.18);cursor:pointer;transition:opacity 0.14s ease,transform 0.14s ease}
.zbf-fl-card:hover .zbf-fl-jump-quick,.zbf-fl-jump-quick:focus-visible{opacity:1}
.zbf-fl-jump-quick:hover{background:#ffffff;color:var(--accent-blue,#2563eb);transform:scale(1.03)}
.zbf-fl-meta{padding:8px 10px 9px;display:flex;flex-direction:column;gap:3px}
.zbf-fl-card-title{font-size:12.5px;font-weight:600;line-height:1.32;color:var(--fill-primary,light-dark(#1e242b,#f1f3f7));display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.zbf-fl-card-sub{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2));min-width:0}
.zbf-fl-card-src{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 auto}
.zbf-fl-card-page{flex-shrink:0;font-variant-numeric:tabular-nums;font-weight:500}
.zbf-fl-chip-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:1px}
.zbf-fl-chip{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;background:color-mix(in srgb,var(--accent-blue,#2563eb) 10%,transparent);color:var(--accent-blue,#2563eb);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-empty{max-width:440px;margin:72px auto;padding:28px 24px;text-align:center;border-radius:14px;border:1px dashed var(--material-border,light-dark(#00000020,#ffffff24));background:var(--material-background,light-dark(#ffffff,#24262b))}
.zbf-fl-empty h3{margin:0 0 8px;font-size:15px}
.zbf-fl-empty p{margin:0 0 14px;font-size:13px;color:var(--fill-secondary,light-dark(#64748b,#9aa3b2))}
.zbf-fl-detail-backdrop{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(15,23,42,0.66);backdrop-filter:blur(4px)}
.zbf-fl-detail{width:min(1340px,97%);height:min(900px,95%);display:grid;grid-template-columns:minmax(0,1fr) 264px;border-radius:14px;overflow:hidden;border:1px solid var(--material-border,light-dark(#00000024,#ffffff22));background:var(--material-background,light-dark(#ffffff,#222429));box-shadow:0 24px 68px rgba(0,0,0,0.38)}
.zbf-fl-detail[data-side-open="false"]{grid-template-columns:minmax(0,1fr) 0}
.zbf-fl-detail[data-side-open="false"] .zbf-fl-side{display:none}
@media (max-width:860px){.zbf-fl-detail{grid-template-columns:1fr;grid-template-rows:minmax(260px,62%) minmax(0,38%)}.zbf-fl-detail[data-side-open="false"]{grid-template-rows:1fr 0}}
.zbf-fl-stage{display:flex;flex-direction:column;min-width:0;min-height:0;outline:none;background:light-dark(#eef1f5,#15161a)}
.zbf-fl-stage-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:8px 12px;border-block-end:1px solid var(--material-border,light-dark(#00000014,#ffffff18));background:var(--material-background,light-dark(#ffffff,#222429))}
.zbf-fl-stage-actions{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}
.zbf-fl-counter{min-width:44px;text-align:center;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--fill-secondary,light-dark(#475569,#9aa3b2))}
.zbf-fl-stage-view{position:relative;flex:1 1 auto;overflow:hidden;display:flex;align-items:center;justify-content:center;padding:14px;min-height:0;user-select:none;touch-action:none}
.zbf-fl-stage-view img{display:block;max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;background:#ffffff;border-radius:6px;box-shadow:0 6px 22px rgba(15,23,42,0.16);cursor:zoom-in;user-select:none;-webkit-user-drag:none}
.zbf-fl-stage-view[data-zoom="actual"]{cursor:grab}
.zbf-fl-stage-view[data-zoom="actual"] img{max-width:none;max-height:none;width:auto;height:auto;object-fit:none;cursor:grab;transform-origin:center center;will-change:transform}
.zbf-fl-stage-view[data-panning="true"],.zbf-fl-stage-view[data-panning="true"] img{cursor:grabbing}
.zbf-fl-side{display:flex;flex-direction:column;gap:10px;padding:14px;overflow-y:auto;border-inline-start:1px solid var(--material-border,light-dark(#00000014,#ffffff18));min-height:0}
.zbf-fl-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.zbf-fl-side-title{margin:0;font-size:14.5px;font-weight:700;overflow-wrap:anywhere}
.zbf-fl-side-meta{font-size:11.5px;color:var(--fill-secondary,light-dark(#526073,#a2aab8));min-width:0}
.zbf-fl-side-meta-line{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fl-field{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:600;color:var(--fill-secondary,light-dark(#475569,#b3bcc9))}
.zbf-fl-field input,.zbf-fl-field textarea{width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--material-border,light-dark(#00000022,#ffffff24));background:var(--material-sidepane,light-dark(#f8f9fb,#1b1d22));color:var(--fill-primary,light-dark(#1e242b,#f1f3f7));font:12.5px/1.45 system-ui,"Microsoft YaHei UI",sans-serif;font-weight:400}
.zbf-fl-field textarea{min-height:76px;resize:vertical}
.zbf-fl-side-status{font-size:12px;min-height:16px;color:var(--accent-blue,#2563eb)}
.zbf-fl-side-foot{margin-top:auto;padding-top:10px;border-block-start:1px solid var(--material-border,light-dark(#00000012,#ffffff16));display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center}
.zbf-fl-side-remove-slot{display:inline-flex;align-items:center}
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
