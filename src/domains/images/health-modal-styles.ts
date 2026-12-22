const HTML_NS = 'http://www.w3.org/1999/xhtml';
const STYLE_ID = 'zbf-img-health-style';

const HEALTH_MODAL_CSS = `
.zbf-img-hc-backdrop {
	position: fixed;
	inset: 0;
	z-index: 99982;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(15, 23, 42, 0.48);
	padding: 20px;
	box-sizing: border-box;
	font-family: system-ui, "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
	font-size: 13px;
	color: var(--fill-primary-text, #0f172a);
}
.zbf-img-hc-dialog {
	width: min(760px, 100%);
	max-height: calc(100vh - 40px);
	overflow: hidden;
	background: var(--material-background, #ffffff);
	color: inherit;
	border: 1px solid rgba(100, 116, 139, 0.28);
	border-radius: 12px;
	box-shadow: 0 20px 54px rgba(15, 23, 42, 0.28);
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 18px 20px;
	box-sizing: border-box;
}
.zbf-img-hc-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	border-bottom: 1px solid rgba(100, 116, 139, 0.2);
	padding-bottom: 10px;
}
.zbf-img-hc-title {
	margin: 0;
	font-size: 16px;
	font-weight: 600;
	line-height: 1.4;
}
.zbf-img-hc-note {
	margin: 0;
	font-size: 12.5px;
	line-height: 1.5;
	opacity: 0.78;
}
.zbf-img-hc-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-wrap: wrap;
}
.zbf-img-hc-progress {
	font-size: 12.5px;
	font-weight: 500;
}
.zbf-img-hc-actions {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.zbf-img-hc-btn {
	padding: 5px 11px;
	border-radius: 7px;
	border: 1px solid rgba(100, 116, 139, 0.34);
	background: rgba(148, 163, 184, 0.14);
	color: inherit;
	cursor: pointer;
	font-size: 12.5px;
	font-weight: 500;
}
.zbf-img-hc-btn:disabled {
	opacity: 0.45;
	cursor: not-allowed;
}
.zbf-img-hc-btn-primary {
	background: #2563eb;
	border-color: #2563eb;
	color: #ffffff;
}
.zbf-img-hc-btn-danger {
	border-color: rgba(239, 68, 68, 0.45);
	background: rgba(239, 68, 68, 0.12);
	color: #b91c1c;
}
.zbf-img-hc-summary {
	display: flex;
	flex-wrap: wrap;
	gap: 7px;
	padding: 9px 11px;
	border-radius: 8px;
	background: rgba(148, 163, 184, 0.11);
	font-size: 12px;
}
.zbf-img-hc-pill {
	padding: 2px 8px;
	border-radius: 999px;
	background: rgba(37, 99, 235, 0.12);
	font-weight: 500;
}
.zbf-img-hc-pill[data-tone="ok"] {
	background: rgba(16, 185, 129, 0.16);
	color: #047857;
}
.zbf-img-hc-pill[data-tone="missing"] {
	background: rgba(239, 68, 68, 0.15);
	color: #b91c1c;
}
.zbf-img-hc-pill[data-tone="unverifiable"] {
	background: rgba(245, 158, 11, 0.18);
	color: #b45309;
}
.zbf-img-hc-pill[data-tone="info"] {
	background: rgba(100, 116, 139, 0.16);
}
.zbf-img-hc-filters {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
}
.zbf-img-hc-filter {
	padding: 4px 10px;
	border-radius: 999px;
	border: 1px solid rgba(100, 116, 139, 0.28);
	background: transparent;
	color: inherit;
	cursor: pointer;
	font-size: 12px;
}
.zbf-img-hc-filter[aria-pressed="true"] {
	background: #2563eb;
	border-color: #2563eb;
	color: #ffffff;
}
.zbf-img-hc-status {
	font-size: 12.5px;
	line-height: 1.45;
	padding: 7px 10px;
	border-radius: 7px;
	background: rgba(148, 163, 184, 0.12);
}
.zbf-img-hc-status[data-tone="ok"] {
	background: rgba(16, 185, 129, 0.14);
	border: 1px solid rgba(16, 185, 129, 0.35);
}
.zbf-img-hc-status[data-tone="err"] {
	background: rgba(239, 68, 68, 0.12);
	border: 1px solid rgba(239, 68, 68, 0.35);
}
.zbf-img-hc-list {
	overflow-y: auto;
	flex: 1 1 auto;
	min-height: 120px;
	max-height: 46vh;
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-inline-end: 2px;
}
.zbf-img-hc-row {
	border: 1px solid rgba(100, 116, 139, 0.24);
	border-radius: 8px;
	padding: 10px 12px;
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.zbf-img-hc-row-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	flex-wrap: wrap;
}
.zbf-img-hc-row-meta {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
	font-weight: 600;
	font-size: 13px;
}
.zbf-img-hc-badge {
	display: inline-block;
	padding: 1px 7px;
	border-radius: 999px;
	font-size: 11.5px;
	font-weight: 600;
}
.zbf-img-hc-badge[data-status="ok"] {
	background: rgba(16, 185, 129, 0.16);
	color: #047857;
}
.zbf-img-hc-badge[data-status="missing"] {
	background: rgba(239, 68, 68, 0.16);
	color: #b91c1c;
}
.zbf-img-hc-badge[data-status="unverifiable"] {
	background: rgba(245, 158, 11, 0.18);
	color: #b45309;
}
.zbf-img-hc-kind {
	padding: 1px 6px;
	border-radius: 4px;
	font-size: 11px;
	background: rgba(148, 163, 184, 0.2);
}
.zbf-img-hc-issues {
	margin: 0;
	padding-inline-start: 18px;
	display: flex;
	flex-direction: column;
	gap: 3px;
	font-size: 12.5px;
	line-height: 1.45;
}
.zbf-img-hc-empty {
	padding: 20px 12px;
	text-align: center;
	opacity: 0.72;
	font-size: 13px;
}
`;

export function ensureHealthModalStyles(doc: Document): void {
	if (doc.getElementById(STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style') as HTMLStyleElement;
	style.id = STYLE_ID;
	style.textContent = HEALTH_MODAL_CSS;
	(doc.head ?? doc.documentElement)?.appendChild?.(style);
}
