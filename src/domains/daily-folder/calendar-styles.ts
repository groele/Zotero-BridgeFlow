export const DAILY_FOLDER_STYLE_ID = 'zbf-daily-folder-style';

export const DAILY_FOLDER_CSS = `
@keyframes zbfDfPopIn { from { opacity: 0; transform: translateY(-4px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
.zbf-df-tb-btn {
	appearance: none;
	-moz-appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	margin: 0 2px;
	padding: 0;
	border: 0;
	border-radius: 7px;
	background: transparent;
	cursor: pointer;
	flex: none;
	transition: background-color 0.16s cubic-bezier(0.22,1,0.36,1), transform 0.14s cubic-bezier(0.22,1,0.36,1);
}
.zbf-df-tb-btn:hover { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); }
.zbf-df-tb-btn:active { transform: scale(0.93); }
.zbf-df-tb-btn[aria-pressed="true"] {
	background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent);
	box-shadow: none;
	color: var(--accent-blue,light-dark(#245eb7,#85baff));
}
.zbf-df-popup {
	position: fixed;
	width: 318px;
	box-sizing: border-box;
	background: var(--material-background,light-dark(#fff,#28292c));
	color: var(--fill-primary,light-dark(#20242a,#ededf0));
	border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.24));
	border-radius: 9px;
	box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001;
	z-index: 999999;
	user-select: none;
	overflow: hidden;
	animation: zbfDfPopIn 0.16s cubic-bezier(0.22,1,0.36,1);
	font: 13px/1.4 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif;
}
.zbf-df-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 10px 12px;
	border-bottom: 1px solid light-dark(rgba(15,23,42,0.07), rgba(148,163,184,0.14));
	background: var(--material-sidepane,light-dark(#f5f6f8,#212225));
}
.zbf-df-nav-btn {
	appearance: none;
	-moz-appearance: none;
	width: 26px;
	height: 26px;
	padding: 0;
	border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.22));
	border-radius: 5px;
	background: var(--material-background,light-dark(#fff,#28292c));
	color: light-dark(#475569, #cbd5e1);
	font: 600 11px/1 system-ui, sans-serif;
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	justify-content: center;
}
.zbf-df-nav-btn:hover { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); border-color: var(--accent-blue,light-dark(#245eb7,#85baff)); }
.zbf-df-title-btn {
	appearance: none;
	-moz-appearance: none;
	padding: 4px 10px;
	border: 1px solid transparent;
	border-radius: 7px;
	background: transparent;
	color: inherit;
	font: 650 13.5px/1.3 system-ui, sans-serif;
	cursor: pointer;
}
.zbf-df-title-btn:hover { background: light-dark(rgba(15,23,42,0.06), rgba(255,255,255,0.08)); }
.zbf-df-grid {
	display: grid;
	grid-template-columns: repeat(7, 1fr);
	gap: 4px;
	padding: 9px 10px 10px;
}
.zbf-df-years {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 5px;
	padding: 10px;
}
.zbf-df-wk {
	text-align: center;
	font: 600 11px/1.4 system-ui, sans-serif;
	letter-spacing: 0.02em;
	color: light-dark(#475569, #cbd5e1);
	padding: 3px 0 6px;
	border-bottom: 1px solid light-dark(rgba(15,23,42,0.06), rgba(148,163,184,0.12));
	margin-bottom: 2px;
}
.zbf-df-wk[data-weekend="true"] {
	color: light-dark(#94a3b8, #64748b);
	font-weight: 500;
}
.zbf-df-cell {
	appearance: none;
	-moz-appearance: none;
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	height: 34px;
	padding: 0;
	border: 1px solid light-dark(rgba(15,23,42,0.07), rgba(148,163,184,0.14));
	border-radius: 5px;
	background: var(--material-background,light-dark(#fff,#28292c));
	color: light-dark(#334155, #cbd5e1);
	font: 500 12.5px/1 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
	cursor: pointer;
	transition: background-color 0.14s, border-color 0.14s, color 0.14s, transform 0.1s;
}
.zbf-df-cell:hover { background: light-dark(#f1f5f9, #24324c); border-color: light-dark(rgba(99,91,217,0.35), rgba(129,140,248,0.45)); }
.zbf-df-cell:active { transform: scale(0.94); }
.zbf-df-cell[data-exists="true"] {
	background: light-dark(#eef2ff, rgba(99,91,217,0.2));
	border-color: light-dark(#c7d2fe, rgba(129,140,248,0.4));
	color: light-dark(#4338ca, #c7d2fe);
	font-weight: 700;
}
.zbf-df-cell[data-empty="true"] {
	background: light-dark(#f8fafc, rgba(148,163,184,0.1));
	border-style: dashed;
	border-color: light-dark(#cbd5e1, rgba(148,163,184,0.35));
	color: light-dark(#475569, #94a3b8);
	font-weight: 600;
}
.zbf-df-cell[data-heat="1"] { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 10%,var(--material-background,light-dark(#fff,#28292c))); color: var(--fill-primary,light-dark(#20242a,#ededf0)); border-color: transparent; }
.zbf-df-cell[data-heat="2"] { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 21%,var(--material-background,light-dark(#fff,#28292c))); border-color: transparent; color: var(--fill-primary,light-dark(#20242a,#ededf0)); }
.zbf-df-cell[data-heat="3"] { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 36%,var(--material-background,light-dark(#fff,#28292c))); border-color: transparent; color: var(--fill-primary,light-dark(#20242a,#ededf0)); }
.zbf-df-cell[data-heat="4"] { background: light-dark(#2860ad,#175192); border-color: transparent; color: white; }
.zbf-df-ctx-menu {
	position: fixed;
	min-width: 178px;
	padding: 4px;
	border-radius: 9px;
	background: light-dark(#ffffff, #1e293b);
	border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.24));
	box-shadow: 0 10px 26px rgba(15,23,42,0.22);
	z-index: 1000000;
	display: flex;
	flex-direction: column;
	gap: 2px;
	font: 12px/1.35 system-ui, "Microsoft YaHei UI", sans-serif;
}
.zbf-df-ctx-item {
	appearance: none;
	-moz-appearance: none;
	text-align: left;
	padding: 6px 9px;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: light-dark(#1e293b, #e2e8f0);
	font: inherit;
	cursor: pointer;
}
.zbf-df-ctx-item:hover:not(:disabled) { background: light-dark(#eef2ff, rgba(99,102,241,0.22)); color: light-dark(#4338ca, #c7d2fe); }
.zbf-df-ctx-item:disabled { opacity: 0.45; cursor: not-allowed; }
.zbf-df-cell[data-today="true"] {
	border-color: var(--accent-blue,light-dark(#245eb7,#85baff));
	box-shadow: inset 0 0 0 1.5px var(--accent-blue,light-dark(#245eb7,#85baff)), 0 0 0 2px light-dark(rgba(99,91,217,0.14), rgba(129,140,248,0.22));
	font-weight: 750;
}
.zbf-df-badge {
	position: absolute;
	top: 2px;
	right: 2px;
	min-width: 12px;
	padding: 1px 3.5px;
	border-radius: 999px;
	background: light-dark(rgba(99,91,217,0.15), rgba(129,140,248,0.28));
	color: light-dark(#4338ca, #e0e7ff);
	font: 650 8.5px/1.1 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
	pointer-events: none;
}
.zbf-df-cell[data-heat="4"] .zbf-df-badge {
	background: rgba(255,255,255,0.22);
	color: #ffffff;
}
.zbf-df-footer {
	padding: 0 10px 10px;
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.zbf-df-actions {
	display: flex;
	gap: 6px;
}
.zbf-df-today-btn {
	appearance: none;
	-moz-appearance: none;
	flex: 1 1 auto;
	padding: 7px 10px;
	border: 0;
	border-radius: 8px;
	background: light-dark(var(--accent-blue,#245eb7),#215899);
	color: #ffffff;
	font: 600 12.2px/1.3 system-ui, sans-serif;
	cursor: pointer;
	box-shadow: none;
	transition: filter 0.14s, transform 0.12s;
}
.zbf-df-today-btn:hover { filter: brightness(1.06); }
.zbf-df-file-btn {
	appearance: none;
	-moz-appearance: none;
	flex: 0 1 auto;
	padding: 7px 10px;
	border: 1px solid light-dark(rgba(15,23,42,0.14), rgba(148,163,184,0.24));
	border-radius: 8px;
	background: light-dark(#f8fafc, #1e293b);
	color: light-dark(#334155, #e2e8f0);
	font: 550 12px/1.3 system-ui, sans-serif;
	cursor: pointer;
	white-space: nowrap;
}
.zbf-df-file-btn:hover:not(:disabled) { border-color: #4f46e5; color: light-dark(#4338ca, #a5b4fc); }
.zbf-df-file-btn:disabled { opacity: 0.48; cursor: not-allowed; }
.zbf-df-bridge-btn {
	flex: 1 1 0;
	min-width: 0;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	text-align: center;
	overflow: hidden;
	transition: background-color 0.14s, border-color 0.14s, color 0.14s, box-shadow 0.14s;
}
.zbf-df-bridge-btn > svg { flex: none; }
.zbf-df-bridge-btn > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zbf-df-bridge-btn[data-df-action="workspace"]:hover:not(:disabled) {
	background: light-dark(#eef2ff, rgba(99,102,241,0.18));
	border-color: var(--accent-blue,light-dark(#245eb7,#85baff));
	color: light-dark(#4338ca, #c7d2fe);
}
.zbf-df-bridge-btn[data-df-action="matrix"]:hover:not(:disabled) {
	background: light-dark(#f0fdfa, rgba(20,184,166,0.18));
	border-color: light-dark(#0d9488, #2dd4bf);
	color: light-dark(#0f766e, #99f6e4);
}
.zbf-df-toast {
	position: fixed;
	right: 18px;
	bottom: 22px;
	z-index: 1000001;
	padding: 8px 13px;
	border-radius: 9px;
	border: 1px solid light-dark(rgba(99,91,217,0.24), rgba(129,140,248,0.34));
	background: light-dark(rgba(255,255,255,0.96), rgba(20,29,47,0.96));
	color: light-dark(#1e293b, #f1f5f9);
	box-shadow: 0 10px 28px rgba(15,23,42,0.2);
	font: 550 12.5px/1.35 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif;
	animation: zbfDfPopIn 0.16s cubic-bezier(0.22,1,0.36,1);
	pointer-events: none;
}
.zbf-df-reset-btn {
	appearance: none;
	-moz-appearance: none;
	padding: 2px 7px;
	border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.22));
	border-radius: 6px;
	background: transparent;
	color: light-dark(#475569, #cbd5e1);
	font: 500 11px/1.2 system-ui, sans-serif;
	cursor: pointer;
}
.zbf-df-reset-btn:hover { background: light-dark(rgba(15,23,42,0.06), rgba(255,255,255,0.08)); }
.zbf-df-hint {
	text-align: center;
	font: 11px/1.3 system-ui, sans-serif;
	color: light-dark(#64748b, #94a3b8);
	min-height: 14px;
}
.zbf-df-stats {
	margin: 0 10px 6px;
	padding: 4px 8px;
	border-radius: 6px;
	background: light-dark(#f8fafc, rgba(255,255,255,0.04));
	border: 1px solid light-dark(rgba(15,23,42,0.06), rgba(148,163,184,0.12));
	display: flex;
	align-items: center;
	justify-content: space-between;
	font: 500 11px/1.3 system-ui, sans-serif;
	color: light-dark(#475569, #94a3b8);
}
:is(.zbf-df-popup) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(.zbf-df-popup), :is(.zbf-df-popup) * { transition-duration: 0s; animation-duration: 0s; }
}
`;

export function ensureDailyFolderStyles(doc: Document): void {
	if (!doc) return;
	const existing = doc.getElementById(DAILY_FOLDER_STYLE_ID);
	if (existing) {
		if (existing.textContent !== DAILY_FOLDER_CSS) existing.textContent = DAILY_FOLDER_CSS;
		return;
	}
	const style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
	style.id = DAILY_FOLDER_STYLE_ID;
	style.textContent = DAILY_FOLDER_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
}
