export const FIGURE_INSPECTOR_CSS = `
#sidebarContent:has(> #zbf-fig-inspector-panel){display:flex;overflow:hidden}
#sidebarContent:has(> #zbf-fig-inspector-panel) > .viewWrapper{display:none}
#sidebarContainer:has(#zbf-fig-inspector-panel) .sidebar-toolbar .end{display:none}
#sidebarContainer:has(#zbf-fig-inspector-panel) .sidebar-toolbar .start .active:not(.zbf-fig-inspector-btn){background:transparent}
#zbf-fig-inspector-panel{display:flex;flex-direction:column;gap:0;min-width:0;width:100%;flex:1;padding:0;box-sizing:border-box;color:var(--fill-primary,light-dark(#20242a,#ededf0));font:12.5px system-ui,"Microsoft YaHei UI",sans-serif}
#zbf-fig-inspector-panel :focus-visible{outline:2px solid var(--accent-blue,#2563eb);outline-offset:-2px}
.zbf-fi-header{display:flex;flex-direction:column;gap:7px;padding:8px 9px 6px;border-block-end:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));background:var(--material-sidepane,transparent);flex-shrink:0}
.zbf-fi-lib-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.zbf-fi-lib-bar[hidden]{display:none}
.zbf-fi-lib-btn{appearance:none;margin:0;flex:1 1 auto;min-width:0;height:28px;padding:0 10px;border-radius:7px;border:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));background:color-mix(in srgb,var(--accent-blue,#2563eb) 9%,var(--material-background,light-dark(#fff,#28292c)));color:var(--fill-primary,light-dark(#20242a,#ededf0));font-size:12px;font-weight:600;display:inline-flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;transition:background-color 0.12s ease,border-color 0.12s ease}
.zbf-fi-lib-btn:hover{border-color:var(--accent-blue,#2563eb);background:color-mix(in srgb,var(--accent-blue,#2563eb) 15%,var(--material-background,light-dark(#fff,#28292c)))}
.zbf-fi-lib-lead{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zbf-fi-lib-badge{padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--accent-blue,#2563eb) 16%,transparent);color:var(--accent-blue,#2563eb);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;flex-shrink:0}
.zbf-fi-lib-badge:empty{display:none}
.zbf-fi-controls{display:flex;align-items:center;gap:4px;min-width:0}
.zbf-fi-search{flex:1 1 auto;min-width:0;height:26px;padding:2px 8px;border-radius:5px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-background,rgba(255,255,255,0.7));color:inherit;font-size:12px;box-sizing:border-box}
.zbf-fi-back{appearance:none;margin:0;height:26px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-background,rgba(255,255,255,0.8));color:inherit;border-radius:5px;padding:0 7px;font-size:11.5px;white-space:nowrap;flex-shrink:0;cursor:pointer}
.zbf-fi-close{appearance:none;margin:0;width:24px;height:24px;border:1px solid transparent;background:transparent;color:var(--fill-secondary,#526073);border-radius:5px;padding:0;font-size:12px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;cursor:pointer}
.zbf-fi-back:hover,.zbf-fi-close:hover{background:color-mix(in srgb,var(--accent-blue,#2563eb) 10%,transparent);color:var(--fill-primary,light-dark(#20242a,#ededf0))}
.zbf-fi-filter{display:flex;align-items:center;justify-content:space-between;gap:4px;min-width:0}
.zbf-fi-tabs{display:inline-flex;gap:2px;background:var(--fill-quinary,rgba(15,23,42,0.06));padding:2px;border-radius:6px}
.zbf-fi-tab{appearance:none;margin:0;border:none;background:transparent;color:var(--fill-secondary,#526073);border-radius:4px;padding:2px 8px;font-size:11.5px;line-height:1.3;cursor:pointer;transition:background-color 0.12s ease,color 0.12s ease}
.zbf-fi-tab[aria-pressed="true"]{background:var(--material-background,light-dark(#fff,#28292c));color:var(--fill-primary,light-dark(#20242a,#ededf0));font-weight:600;box-shadow:0 1px 2px rgba(15,23,42,0.08)}
.zbf-fi-count{font-size:11px;color:var(--fill-secondary,#526073);font-variant-numeric:tabular-nums;white-space:nowrap}
.zbf-fi-list{flex:1;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;display:flex;flex-direction:column;gap:7px;padding:7px 8px 12px;min-height:0}
.zbf-fi-card{position:relative;display:block;flex-shrink:0}
.zbf-fi-item{appearance:none;margin:0;width:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:stretch;text-align:start;gap:4px;padding:5px;border-radius:7px;border:1px solid var(--material-border,light-dark(#0000001c,#ffffff24));background:color-mix(in srgb,var(--material-background,light-dark(#fff,#28292c)) 78%,transparent);color:inherit;font:inherit;cursor:pointer;flex-shrink:0;transition:border-color 0.12s ease,background-color 0.12s ease}
.zbf-fi-item:hover{border-color:var(--fill-quaternary,rgba(15,23,42,0.24));background:var(--material-background,light-dark(#fff,#28292c))}
.zbf-fi-item[aria-current="true"]{border-color:var(--accent-blue,#2563eb);background:color-mix(in srgb,var(--accent-blue,#2563eb) 7%,var(--material-background,light-dark(#fff,#28292c)));box-shadow:0 0 0 1px color-mix(in srgb,var(--accent-blue,#2563eb) 28%,transparent)}
.zbf-fi-thumb{display:flex;align-items:center;justify-content:center;width:100%;height:auto;box-sizing:border-box;padding:3px;background:#fff;border-radius:5px;border:1px solid rgba(15,23,42,0.06);overflow:hidden}
.zbf-fi-thumb[aria-busy="true"]{height:72px;background:var(--fill-quinary,rgba(15,23,42,0.06));border-color:transparent}
.zbf-fi-thumb[hidden]{display:none}
.zbf-fi-thumb img{display:block;width:100%;height:auto;max-height:196px;object-fit:contain;border-radius:3px}
.zbf-fi-thumb[data-crop="page"] img{max-height:108px;object-fit:cover;object-position:top center}
.zbf-fi-bm{position:absolute;top:9px;inset-inline-end:9px;z-index:2;appearance:none;margin:0;padding:0;width:28px;height:28px;border-radius:8px;border:1px solid light-dark(rgba(15,23,42,0.13),rgba(255,255,255,0.2));background:light-dark(rgba(255,255,255,0.92),rgba(30,34,42,0.88));backdrop-filter:blur(6px);color:light-dark(#334155,#cbd5e1);box-shadow:0 2px 8px rgba(15,23,42,0.12);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform 0.14s ease,color 0.14s ease,border-color 0.14s ease,background 0.14s ease,box-shadow 0.14s ease,opacity 0.14s ease}
.zbf-fi-bm:hover{transform:translateY(-1px) scale(1.05);border-color:color-mix(in srgb,var(--accent-blue,#2563eb) 48%,transparent);color:var(--accent-blue,#2563eb);background:light-dark(#ffffff,#262b35);box-shadow:0 4px 12px rgba(37,99,235,0.18)}
.zbf-fi-bm[aria-pressed="true"]{color:#ffffff;border-color:rgba(67,56,202,0.42);background:linear-gradient(135deg,#3b82f6,#4338ca);box-shadow:0 3px 10px rgba(37,99,235,0.34)}
.zbf-fi-bm[aria-pressed="true"]:hover{transform:translateY(-1px) scale(1.06);color:#ffffff;border-color:rgba(67,56,202,0.62);background:linear-gradient(135deg,#2563eb,#3730a3);box-shadow:0 5px 14px rgba(37,99,235,0.42)}
.zbf-fi-bm[data-busy="true"]{opacity:0.65;pointer-events:none}
.zbf-fi-bm[data-error="true"]{border-color:#dc2626;box-shadow:0 0 0 2px rgba(220,38,38,0.28)}
.zbf-fi-card:has(.zbf-fi-bm):not(:has(.zbf-fi-thumb:not([hidden]))) .zbf-fi-item-top{padding-inline-end:34px}
.zbf-fi-item-top{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:6px;width:100%;padding:1px 2px 0;box-sizing:border-box;min-width:0}
.zbf-fi-label-wrap{display:inline-flex;align-items:center;gap:5px;min-width:0}
.zbf-fi-label{font-weight:600;font-size:12px;line-height:1.25;color:var(--fill-primary,light-dark(#20242a,#ededf0));white-space:nowrap}
.zbf-fi-item[aria-current="true"] .zbf-fi-label{color:var(--accent-blue,#2563eb)}
.zbf-fi-preview-note{font-size:11.5px;color:var(--fill-secondary,#526073);font-weight:400;white-space:nowrap}
.zbf-fi-preview-note:empty{display:none}
.zbf-fi-page{font-size:11px;font-weight:500;line-height:1.25;color:var(--fill-secondary,#526073);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0}
.zbf-fi-cap{font-size:11px;line-height:1.32;color:var(--fill-secondary,#526073);padding:0 2px 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;box-sizing:border-box;text-align:start}
.zbf-fi-empty{padding:20px 10px;text-align:center;color:var(--fill-secondary,#526073);font-size:12px}
`;
