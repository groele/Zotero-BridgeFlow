const HTML_NS = 'http://www.w3.org/1999/xhtml';
const STYLE_ID = 'zbf-img-backup-style';

const BACKUP_MODAL_CSS = `
.zbf-img-bk-backdrop {
	position: fixed;
	inset: 0;
	z-index: 99980;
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
.zbf-img-bk-dialog {
	width: min(680px, 100%);
	max-height: calc(100vh - 40px);
	overflow: auto;
	background: var(--material-background, #ffffff);
	color: inherit;
	border: 1px solid rgba(100, 116, 139, 0.28);
	border-radius: 12px;
	box-shadow: 0 20px 54px rgba(15, 23, 42, 0.28);
	display: flex;
	flex-direction: column;
	gap: 14px;
	padding: 18px 20px;
	box-sizing: border-box;
}
.zbf-img-bk-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	border-bottom: 1px solid rgba(100, 116, 139, 0.2);
	padding-bottom: 10px;
}
.zbf-img-bk-title {
	margin: 0;
	font-size: 16px;
	font-weight: 600;
	line-height: 1.4;
}
.zbf-img-bk-close {
	border: 1px solid rgba(100, 116, 139, 0.3);
	background: transparent;
	color: inherit;
	border-radius: 6px;
	padding: 4px 10px;
	cursor: pointer;
	font-size: 13px;
}
.zbf-img-bk-summary {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	padding: 10px 12px;
	border-radius: 8px;
	background: rgba(148, 163, 184, 0.12);
	font-size: 12px;
}
.zbf-img-bk-pill {
	padding: 2px 8px;
	border-radius: 999px;
	background: rgba(37, 99, 235, 0.12);
	color: inherit;
	font-weight: 500;
}
.zbf-img-bk-card {
	border: 1px solid rgba(100, 116, 139, 0.24);
	border-radius: 10px;
	padding: 14px 16px;
	display: flex;
	flex-direction: column;
	gap: 10px;
}
.zbf-img-bk-card-title {
	margin: 0;
	font-size: 14px;
	font-weight: 600;
}
.zbf-img-bk-desc {
	margin: 0;
	font-size: 12.5px;
	line-height: 1.55;
	opacity: 0.82;
}
.zbf-img-bk-row {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-wrap: wrap;
}
.zbf-img-bk-input {
	flex: 1 1 260px;
	min-width: 180px;
	padding: 6px 10px;
	border-radius: 7px;
	border: 1px solid rgba(100, 116, 139, 0.36);
	background: transparent;
	color: inherit;
	font-size: 13px;
}
.zbf-img-bk-btn {
	padding: 6px 12px;
	border-radius: 7px;
	border: 1px solid rgba(100, 116, 139, 0.34);
	background: rgba(148, 163, 184, 0.14);
	color: inherit;
	cursor: pointer;
	font-size: 13px;
	font-weight: 500;
}
.zbf-img-bk-btn:disabled {
	opacity: 0.45;
	cursor: not-allowed;
}
.zbf-img-bk-btn-primary {
	background: #2563eb;
	border-color: #2563eb;
	color: #ffffff;
}
.zbf-img-bk-status {
	font-size: 12.5px;
	line-height: 1.5;
	padding: 8px 10px;
	border-radius: 7px;
	background: rgba(148, 163, 184, 0.12);
	word-break: break-word;
}
.zbf-img-bk-status[data-tone="ok"] {
	background: rgba(16, 185, 129, 0.14);
	border: 1px solid rgba(16, 185, 129, 0.35);
}
.zbf-img-bk-status[data-tone="err"] {
	background: rgba(239, 68, 68, 0.12);
	border: 1px solid rgba(239, 68, 68, 0.36);
}
.zbf-img-bk-report {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 10px 12px;
	border-radius: 8px;
	border: 1px solid rgba(100, 116, 139, 0.25);
	background: rgba(148, 163, 184, 0.08);
}
.zbf-img-bk-badge {
	display: inline-block;
	padding: 2px 8px;
	border-radius: 999px;
	font-size: 12px;
	font-weight: 600;
	align-self: flex-start;
}
.zbf-img-bk-badge[data-state="pass"] {
	background: rgba(16, 185, 129, 0.18);
	color: #047857;
}
.zbf-img-bk-badge[data-state="fail"] {
	background: rgba(239, 68, 68, 0.16);
	color: #b91c1c;
}
.zbf-img-bk-list {
	margin: 0;
	padding-inline-start: 18px;
	display: flex;
	flex-direction: column;
	gap: 4px;
	font-size: 12.5px;
	line-height: 1.45;
}
`;

export function ensureBackupModalStyles(doc: Document): void {
	if (doc.getElementById(STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style') as HTMLStyleElement;
	style.id = STYLE_ID;
	style.textContent = BACKUP_MODAL_CSS;
	(doc.head ?? doc.documentElement)?.appendChild?.(style);
}
