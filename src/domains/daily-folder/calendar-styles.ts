export const DAILY_FOLDER_STYLE_ID = 'zbf-daily-folder-style';

export const DAILY_FOLDER_CSS = `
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
	color: light-dark(#4f46e5, #818cf8);
	cursor: pointer;
	flex: none;
	transition: background-color 0.16s, color 0.16s, transform 0.14s;
}
.zbf-df-tb-btn:hover { background: light-dark(rgba(79,70,229,0.09), rgba(129,140,248,0.16)); color: light-dark(#3730a3, #c7d2fe); }
.zbf-df-tb-btn:active { transform: scale(0.93); }
.zbf-df-tb-btn[aria-pressed="true"] {
	background: light-dark(rgba(79,70,229,0.14), rgba(129,140,248,0.22));
	box-shadow: inset 0 0 0 1px light-dark(rgba(79,70,229,0.25), rgba(129,140,248,0.35));
}
.zbf-df-popup {
	position: fixed;
	width: 304px;
	box-sizing: border-box;
	background: light-dark(#ffffff, #151f31);
	color: light-dark(#0f172a, #e2e8f0);
	border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.22));
	border-radius: 12px;
	box-shadow: 0 14px 34px rgba(15,23,42,0.2);
	z-index: 999999;
	user-select: none;
	overflow: hidden;
	font: 13px/1.4 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif;
}
.zbf-df-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 9px 11px;
	border-bottom: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.16));
	background: light-dark(#f8fafc, #111a2c);
}
.zbf-df-nav-btn {
	appearance: none;
	-moz-appearance: none;
	width: 26px;
	height: 26px;
	padding: 0;
	border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.22));
	border-radius: 7px;
	background: light-dark(#ffffff, #1e293b);
	color: inherit;
	font: 600 11px/1 system-ui, sans-serif;
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	justify-content: center;
}
.zbf-df-nav-btn:hover { background: light-dark(#eef2ff, rgba(99,102,241,0.2)); border-color: #4f46e5; }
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
	font: 600 11.5px/1.4 system-ui, sans-serif;
	color: light-dark(#64748b, #94a3b8);
	padding: 2px 0 4px;
}
.zbf-df-cell {
	appearance: none;
	-moz-appearance: none;
	display: flex;
	align-items: center;
	justify-content: center;
	height: 30px;
	padding: 0;
	border: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.16));
	border-radius: 7px;
	background: light-dark(#ffffff, #1a2438);
	color: light-dark(#334155, #cbd5e1);
	font: 500 12.5px/1 system-ui, sans-serif;
	cursor: pointer;
	transition: background-color 0.12s, border-color 0.12s, color 0.12s;
}
.zbf-df-cell:hover { background: light-dark(#f1f5f9, #24324c); border-color: light-dark(rgba(79,70,229,0.35), rgba(129,140,248,0.45)); }
.zbf-df-cell[data-exists="true"] {
	background: light-dark(#eef2ff, rgba(79,70,229,0.2));
	border-color: light-dark(#c7d2fe, rgba(129,140,248,0.4));
	color: light-dark(#4338ca, #c7d2fe);
	font-weight: 700;
}
.zbf-df-cell[data-heat="1"] { background: light-dark(#eef2ff, rgba(79,70,229,0.22)); }
.zbf-df-cell[data-heat="2"] { background: light-dark(#dbeafe, rgba(59,130,246,0.32)); border-color: light-dark(#93c5fd, rgba(96,165,250,0.5)); }
.zbf-df-cell[data-heat="3"] { background: light-dark(#c7d2fe, rgba(79,70,229,0.44)); border-color: light-dark(#818cf8, rgba(129,140,248,0.65)); }
.zbf-df-cell[data-heat="4"] { background: light-dark(#a5b4fc, rgba(67,56,202,0.58)); border-color: light-dark(#6366f1, rgba(165,180,252,0.8)); color: light-dark(#1e1b4b, #ffffff); }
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
	border-color: #2563eb;
	box-shadow: inset 0 0 0 1px #2563eb;
	color: light-dark(#1d4ed8, #93c5fd);
	font-weight: 700;
}
.zbf-df-cell {
	position: relative;
}
.zbf-df-dot {
	position: absolute;
	bottom: 2px;
	width: 4px;
	height: 4px;
	border-radius: 50%;
	background: light-dark(#4f46e5, #818cf8);
	pointer-events: none;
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
	background: linear-gradient(135deg, #4f46e5 0%, #2563eb 100%);
	color: #ffffff;
	font: 600 12.2px/1.3 system-ui, sans-serif;
	cursor: pointer;
	box-shadow: 0 2px 8px rgba(79,70,229,0.26);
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
