export const COLOR_PALETTE_CSS = `
#sidebarContent:has(> #zbf-color-palette-panel){display:flex;overflow:hidden}
#sidebarContent:has(> #zbf-color-palette-panel) > .viewWrapper{display:none}
#sidebarContainer:has(#zbf-color-palette-panel) .sidebar-toolbar .end{display:none}
#sidebarContainer:has(#zbf-color-palette-panel) .sidebar-toolbar .start .active:not(.zbf-color-palette-btn){background:transparent}
#zbf-color-palette-panel{display:flex;flex-direction:column;gap:0;min-width:0;width:100%;flex:1;padding:0;box-sizing:border-box;color:var(--fill-primary,light-dark(#20242a,#ededf0));font:12.5px system-ui,"Microsoft YaHei UI",sans-serif}
#zbf-color-palette-panel :focus-visible{outline:2px solid var(--accent-blue,#2563eb);outline-offset:-2px}
.zbf-cp-header{display:flex;flex-direction:column;gap:7px;padding:8px 9px;border-block-end:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));background:var(--material-sidepane,transparent);flex-shrink:0}
.zbf-cp-controls{display:flex;align-items:center;gap:4px;min-width:0}
.zbf-cp-search{flex:1 1 auto;min-width:0;height:26px;padding:2px 8px;border-radius:5px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-background,rgba(255,255,255,0.7));color:inherit;font-size:12px;box-sizing:border-box}
.zbf-cp-back,.zbf-cp-lib-btn{appearance:none;margin:0;height:26px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-background,rgba(255,255,255,0.8));color:inherit;border-radius:5px;padding:0 7px;font-size:11px;white-space:nowrap;flex-shrink:0;cursor:pointer;display:inline-flex;align-items:center;gap:3px}
.zbf-cp-lib-btn{color:#635bd9;border-color:rgba(99,91,217,0.28);background:rgba(99,91,217,0.06);font-weight:600}
.zbf-cp-refresh,.zbf-cp-close{appearance:none;margin:0;width:24px;height:24px;border:1px solid transparent;background:transparent;color:var(--fill-secondary,#526073);border-radius:5px;padding:0;font-size:12px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;cursor:pointer}
.zbf-cp-back:hover,.zbf-cp-lib-btn:hover,.zbf-cp-refresh:hover,.zbf-cp-close:hover,.zbf-cp-copy-all:hover,.zbf-cp-toggle:hover,.zbf-cp-fav-btn:hover{background:color-mix(in srgb,var(--accent-blue,#2563eb) 10%,transparent);color:var(--fill-primary,light-dark(#20242a,#ededf0))}
.zbf-cp-bar-row{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;min-width:0}
.zbf-cp-seg{display:inline-flex;gap:2px;background:var(--fill-quinary,rgba(15,23,42,0.06));padding:2px;border-radius:6px}
.zbf-cp-seg-btn{appearance:none;margin:0;border:none;background:transparent;color:var(--fill-secondary,#526073);border-radius:4px;padding:2px 5.5px;font-size:11.5px;line-height:1.3;cursor:pointer;transition:background-color 0.12s ease,color 0.12s ease}
.zbf-cp-seg-btn[aria-pressed="true"]{background:var(--material-background,light-dark(#fff,#28292c));color:var(--fill-primary,light-dark(#20242a,#ededf0));font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,0.08)}
.zbf-cp-toggles{display:inline-flex;align-items:center;gap:4px}
.zbf-cp-toggle{appearance:none;margin:0;border:1px solid var(--fill-quinary,rgba(15,23,42,0.14));background:transparent;color:var(--fill-secondary,#526073);border-radius:5px;padding:2px 6px;font-size:11.5px;line-height:1.3;cursor:pointer;white-space:nowrap}
.zbf-cp-toggle[aria-pressed="true"]{border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 36%,transparent);background:color-mix(in srgb,var(--accent-blue,#2563eb) 10%,transparent);color:var(--accent-blue,#2563eb);font-weight:600}
.zbf-cp-count{font-size:11px;color:var(--fill-secondary,#526073);font-variant-numeric:tabular-nums;white-space:nowrap}
.zbf-cp-list{flex:1;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;display:flex;flex-direction:column;gap:8px;padding:7px 8px 12px;min-height:0}
.zbf-cp-card{display:flex;flex-direction:column;gap:6px;padding:7px;border-radius:7px;border:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));background:color-mix(in srgb,var(--material-background,light-dark(#fff,#28292c)) 82%,transparent);box-sizing:border-box;flex-shrink:0}
.zbf-cp-card-summary{border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 28%,transparent);background:color-mix(in srgb,var(--accent-blue,#2563eb) 4%,var(--material-background,light-dark(#fff,#28292c)))}
.zbf-cp-card-head{display:flex;align-items:center;justify-content:space-between;gap:5px;min-width:0}
.zbf-cp-card-left{display:inline-flex;align-items:center;gap:5px;min-width:0;flex:1 1 auto}
.zbf-cp-thumb-btn{appearance:none;margin:0;padding:0;border:1px solid rgba(15,23,42,0.1);border-radius:4px;background:#fff;cursor:pointer;overflow:hidden;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center}
.zbf-cp-thumb-btn:hover{border-color:var(--accent-blue,#2563eb)}
.zbf-cp-thumb-mini{width:34px;height:24px;object-fit:contain;display:block}
.zbf-cp-preview-box{display:flex;flex-direction:column;gap:4px}
.zbf-cp-thumb-preview{width:100%;max-height:164px;object-fit:contain;background:#fff;border-radius:5px;border:1px solid rgba(15,23,42,0.1);padding:3px;box-sizing:border-box;display:block;cursor:crosshair}
.zbf-cp-eyedrop-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:3px 6px;border-radius:5px;background:var(--fill-quinary,rgba(15,23,42,0.05));font-size:11px;color:var(--fill-secondary,#526073)}
.zbf-cp-eyedrop-val{display:inline-flex;align-items:center;gap:5px;min-width:0;color:var(--fill-primary,light-dark(#20242a,#ededf0));font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.zbf-cp-card-title-btn{appearance:none;margin:0;padding:0;border:none;background:transparent;color:inherit;display:inline-flex;align-items:center;gap:5px;min-width:0;cursor:pointer;text-align:start;font:inherit}
.zbf-cp-card-title-btn:hover .zbf-cp-label{color:var(--accent-blue,#2563eb)}
.zbf-cp-label{font-weight:600;font-size:12px;line-height:1.25;color:var(--fill-primary,light-dark(#20242a,#ededf0));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-cp-page{font-size:11.5px;color:var(--fill-secondary,#526073);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0}
.zbf-cp-a11y-badge{font-size:10px;line-height:1.2;padding:1px 5px;border-radius:99px;white-space:nowrap;flex-shrink:0}
.zbf-cp-a11y-good{background:rgba(22,163,74,0.1);color:#15803d}
.zbf-cp-a11y-caution{background:rgba(217,119,6,0.12);color:#b45309}
.zbf-cp-fav-btn{appearance:none;margin:0;width:22px;height:22px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.14));background:var(--material-background,rgba(255,255,255,0.8));color:var(--fill-secondary,#526073);border-radius:5px;padding:0;font-size:12px;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}
.zbf-cp-fav-btn[aria-pressed="true"]{color:#d97706;border-color:rgba(217,119,6,0.36);background:rgba(245,158,11,0.12)}
.zbf-cp-card-actions{display:flex;align-items:center;gap:3px;flex-wrap:wrap}
.zbf-cp-copy-all{appearance:none;margin:0;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-background,rgba(255,255,255,0.8));color:var(--fill-secondary,#526073);border-radius:5px;padding:2px 6px;font-size:11.5px;line-height:1.3;cursor:pointer;white-space:nowrap;flex-shrink:0}
.zbf-cp-copy-all[data-copied="true"]{border-color:#16a34a;color:#15803d;background:rgba(22,163,74,0.1)}
.zbf-cp-strip{display:flex;flex-direction:row;align-items:stretch;width:100%;height:16px;min-height:16px;border-radius:5px;overflow:hidden;border:1px solid rgba(15,23,42,0.12);background:var(--fill-quinary,rgba(15,23,42,0.05));flex-shrink:0}
.zbf-cp-strip-seg{appearance:none;margin:0;padding:0;border:none;flex:1 1 0;height:16px;min-height:16px;cursor:pointer;min-width:4px;transition:filter 0.1s ease;display:block}
.zbf-cp-strip-seg:hover{filter:brightness(1.08)}
.zbf-cp-swatches{display:flex;flex-direction:column;gap:3px}
.zbf-cp-swatch-row{appearance:none;margin:0;width:100%;box-sizing:border-box;display:flex;align-items:center;gap:7px;padding:3px 5px;border-radius:5px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer;text-align:start;transition:background-color 0.1s ease,border-color 0.1s ease}
.zbf-cp-swatch-row:hover{background:var(--fill-quinary,rgba(15,23,42,0.06));border-color:var(--material-border,light-dark(#0000001c,#ffffff24))}
.zbf-cp-swatch-row[data-copied="true"]{background:rgba(22,163,74,0.1);border-color:rgba(22,163,74,0.35)}
.zbf-cp-chip{width:18px;height:18px;border-radius:4px;border:1px solid rgba(15,23,42,0.2);flex-shrink:0;box-sizing:border-box}
.zbf-cp-swatch-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.zbf-cp-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.2;color:var(--fill-primary,light-dark(#20242a,#ededf0));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zbf-cp-ratio-track{width:100%;height:3px;border-radius:99px;background:var(--fill-quinary,rgba(15,23,42,0.08));overflow:hidden}
.zbf-cp-ratio-fill{height:100%;border-radius:99px;min-width:2px}
.zbf-cp-pct{font-size:11px;font-variant-numeric:tabular-nums;color:var(--fill-secondary,#526073);flex-shrink:0;min-width:38px;text-align:end}
.zbf-cp-copied-tag{font-size:11.5px;font-weight:600;color:#15803d;flex-shrink:0}
.zbf-cp-status-note{font-size:11px;color:var(--fill-secondary,#526073);padding:4px 2px}
.zbf-cp-empty{padding:20px 10px;text-align:center;color:var(--fill-secondary,#526073);font-size:12px}
`;

export const COLOR_PALETTE_STYLE_ID = 'zbf-color-palette-style';
export function ensureColorPaletteStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(COLOR_PALETTE_STYLE_ID)) return;
	const style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
	style.id = COLOR_PALETTE_STYLE_ID;
	style.textContent = COLOR_PALETTE_CSS;
	head.appendChild(style);
}
