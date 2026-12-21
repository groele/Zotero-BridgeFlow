const STYLE_ID = 'zbf-pdf-preview-styles';

export const PREVIEW_CSS = `
.ztf-pdf-root {
	display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px;
	min-inline-size: 0; inline-size: 100%; contain: inline-size;
	font: 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
	padding: 2px 0 4px 0; color: var(--fill-primary, currentColor);
}
.ztf-pdf-toolbar {
	display: flex; align-items: center; justify-content: space-between;
	gap: 4px; flex-wrap: wrap; min-block-size: 24px; padding: 0 1px 4px;
	min-inline-size: 0; max-inline-size: 100%; overflow: hidden;
	background: transparent;
	border-bottom: 1px solid var(--fill-quinary, color-mix(in srgb, currentColor 7%, transparent));
}
.ztf-pdf-att-select {
	flex: 1 1 100%; min-inline-size: 0; inline-size: 100%; block-size: 25px;
	padding: 0 6px; margin-top: 2px; border-radius: 4px;
	border: 1px solid var(--material-border,light-dark(#0000001c,#ffffff24));
	background: var(--material-background, transparent);
	color: var(--fill-primary, inherit); font: 500 12px/1.3 system-ui, sans-serif; cursor: pointer;
}
.ztf-pdf-btn-group { display: flex; align-items: center; gap: 2px; }
.ztf-pdf-btn {
	appearance: none !important; -moz-appearance: none !important; box-sizing: border-box;
	display: inline-flex; align-items: center; justify-content: center; gap: 4px;
	min-inline-size: 20px !important; min-block-size: 20px !important; block-size: 20px !important;
	margin: 0 !important; padding: 0 5px !important;
	border: 1px solid transparent !important; border-radius: 4px !important;
	background: transparent !important; box-shadow: none !important;
	color: var(--fill-secondary, inherit); font: 500 11.5px/1 system-ui, sans-serif;
	cursor: pointer; user-select: none;
	transition: background-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}
.ztf-pdf-btn-svg { inline-size: 12px; block-size: 12px; flex-shrink: 0; pointer-events: none; }
.ztf-pdf-btn:hover:not(:disabled) {
	background: var(--fill-quinary, color-mix(in srgb, currentColor 8%, transparent)) !important;
	color: var(--fill-primary, inherit);
}
.ztf-pdf-btn:active:not(:disabled) {
	background: var(--fill-quarternary, color-mix(in srgb, currentColor 14%, transparent)) !important;
}
.ztf-pdf-btn:disabled { opacity: 0.32; cursor: default; }
.ztf-pdf-mode-btn[data-active="true"] {
	color: var(--accent-blue, #4072e5) !important;
	background: var(--accent-blue10, rgba(64, 114, 229, 0.14)) !important;
	border-color: var(--accent-blue30, rgba(64, 114, 229, 0.35)) !important;
}
.ztf-pdf-compare-bar {
	display: flex; align-items: center; flex-wrap: wrap; gap: 3px; flex: 1 1 100%; min-inline-size: 0;
	padding-top: 3px; margin-top: 2px;
	border-top: 1px dashed var(--fill-quinary, color-mix(in srgb, currentColor 8%, transparent));
}
.ztf-pdf-att-row {
	display: flex; align-items: center; flex-wrap: nowrap; gap: 3px;
	flex: 1 0 100%; inline-size: 100%; min-inline-size: 0;
}
.ztf-pdf-compare-count {
	flex-shrink: 0; padding: 1px 5px; border-radius: 999px;
	background: var(--accent-blue10, rgba(64, 114, 229, 0.12));
	color: var(--accent-blue, #4072e5); font: 600 10.5px/1.3 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
}
.ztf-pdf-compare-nav { flex-shrink: 0; padding: 0 3px !important; }
.ztf-pdf-compare-btn { font-size: 11px !important; padding: 0 6px !important; flex-shrink: 0; max-inline-size: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ztf-pdf-compare-btn[data-active="true"] {
	color: var(--accent-blue, #4072e5) !important;
	background: var(--accent-blue10, rgba(64, 114, 229, 0.14)) !important;
	border-color: var(--accent-blue30, rgba(64, 114, 229, 0.35)) !important;
}
.zbf-preview-attachments:popover-open {
	position: fixed; inset: auto; margin: 0; padding: 4px; box-sizing: border-box;
	overflow: auto; background: Canvas; color: CanvasText; border: 1px solid GrayText;
	border-radius: 8px; box-shadow: 0 4px 16px #0002;
}
.zbf-preview-attachments > button {
	appearance: none; display: block; box-sizing: border-box; width: 100%; height: 30px;
	margin: 0; padding: 0 8px; border: none; border-radius: 4px; text-align: start;
	font: 13px system-ui; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
	color: inherit; background: transparent; cursor: pointer; transition: none;
}
.zbf-preview-attachments > button::before { content: ''; display: inline-block; width: 20px; }
.zbf-preview-attachments > button[aria-checked=true]::before { content: '✓'; }
.zbf-preview-attachments > button[aria-checked=true] { background: color-mix(in srgb, Highlight 16%, Canvas); }
.zbf-preview-attachments > button:hover { background: Highlight; color: HighlightText; }
.ztf-pdf-compare-select, .ztf-pdf-att-select, .ztf-pdf-folder-select {
	appearance: none !important; -moz-appearance: none !important;
	flex: 1 1 auto; min-inline-size: 0; max-inline-size: 100%;
	block-size: 25px; padding: 0 20px 0 7px; border-radius: 5px;
	border: 1px solid var(--material-border,light-dark(#0000001c,#ffffff24));
	background-color: var(--fill-senary, rgba(127, 127, 127, 0.06));
	background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 16 16' fill='none' stroke='%2364748b' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 6l4 4 4-4'/%3E%3C/svg%3E");
	background-repeat: no-repeat; background-position: right 6px center;
	color: var(--fill-primary, inherit);
	font: 500 11.5px/20px system-ui, -apple-system, "Segoe UI", "Microsoft YaHei UI", sans-serif;
	overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer;
	transition: border-color 0.14s ease, background-color 0.14s ease;
}
.ztf-pdf-compare-select { flex: 1 1 0; inline-size: 0; min-inline-size: 0; }
.ztf-pdf-compare-select:hover, .ztf-pdf-att-select:hover, .ztf-pdf-folder-select:hover {
	border-color: var(--accent-blue50, rgba(64, 114, 229, 0.45));
	background-color: var(--fill-quinary, rgba(127, 127, 127, 0.11));
}
.ztf-pdf-compare-select:focus-visible, .ztf-pdf-att-select:focus-visible, .ztf-pdf-folder-select:focus-visible {
	outline: none; border-color: var(--accent-blue, #4072e5);
}
.ztf-pdf-open-btn {
	padding: 0 7px !important; color: var(--accent-blue, #4072e5) !important;
	background: var(--accent-blue10, rgba(64, 114, 229, 0.1)) !important;
	font-weight: 500; font-size: 11px;
}
.ztf-pdf-open-btn:hover:not(:disabled) {
	background: var(--accent-blue30, rgba(64, 114, 229, 0.2)) !important;
	color: var(--accent-blue, #4072e5) !important;
}
.ztf-pdf-page-label {
	min-inline-size: 38px; padding: 2px 4px; border-radius: 4px;
	text-align: center; font-variant-numeric: tabular-nums;
	color: var(--fill-secondary, inherit); font-size: 11px; cursor: pointer; user-select: none;
}
.ztf-pdf-page-label:hover {
	background: var(--fill-quinary, color-mix(in srgb, currentColor 8%, transparent));
	color: var(--fill-primary, inherit);
}
.ztf-pdf-page-input {
	inline-size: 38px; block-size: 19px; padding: 0 3px; border-radius: 4px;
	border: 1px solid var(--accent-blue, #4072e5);
	background: var(--material-background, #fff); color: var(--fill-primary, inherit);
	font: 500 11px/1 system-ui, sans-serif; text-align: center; outline: none;
}
.ztf-pdf-status {
	padding: 12px 8px; color: var(--fill-secondary, inherit);
	font-size: 12px; text-align: center; display: none; overflow-wrap: anywhere;
}
.ztf-pdf-viewport {
	position: relative; display: flex; flex-direction: column; align-items: stretch;
	gap: 8px; max-block-size: clamp(240px, 38vh, 420px);
	min-inline-size: 0; max-inline-size: 100%; box-sizing: border-box;
	overflow-y: auto; overflow-x: auto; padding: 2px 0 4px; background: transparent;
	scrollbar-width: thin; outline: none;
	scrollbar-color: var(--color-scrollbar, rgba(127, 127, 127, 0.38)) transparent;
}
.ztf-pdf-page-card {
	position: relative; flex: 0 0 auto; flex-shrink: 0; display: block;
	min-inline-size: 0; max-inline-size: 100%;
	inline-size: 100%; box-sizing: border-box; background: #fff;
	border-radius: 5px; border: 1px solid light-dark(rgba(15, 23, 42, 0.16), rgba(255, 255, 255, 0.18));
	box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); overflow: hidden; cursor: pointer;
	transition: border-color 0.14s ease, box-shadow 0.14s ease;
}
.ztf-pdf-page-card:hover {
	border-color: var(--accent-blue50, rgba(64, 114, 229, 0.45));
	box-shadow: 0 3px 10px rgba(0, 0, 0, 0.12);
}
.ztf-pdf-page-card:has(.ztf-pdf-canvas[style*="px"]) {
	inline-size: max-content; max-inline-size: none;
}
.ztf-pdf-page-card[data-unrendered="true"] {
	aspect-ratio: 1 / 1.4142; min-block-size: 220px;
	background: var(--fill-senary, rgba(0, 0, 0, 0.02));
}
.ztf-pdf-canvas { display: block; inline-size: 100%; block-size: auto; background: #fff; }
.ztf-pdf-page-badge {
	position: absolute; inset-inline-end: 6px; inset-block-end: 6px;
	padding: 1px 6px; border-radius: 999px; font: 500 10px/1.35 system-ui, sans-serif;
	font-variant-numeric: tabular-nums; background: rgba(15, 23, 42, 0.58);
	backdrop-filter: blur(4px); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
	color: #fff; pointer-events: none; opacity: 0.76; transition: opacity 0.14s ease;
}
.ztf-pdf-page-card:hover .ztf-pdf-page-badge { opacity: 0.95; }
.ztf-pdf-root[data-show-badge="false"] .ztf-pdf-page-badge { display: none; }
[data-ztf-pdf-full-stack="true"] > :not([data-ztf-pdf-full-section="true"]) { display: none !important; }
[data-ztf-pdf-full-stack="true"]::before { display: none !important; }
[data-ztf-pdf-full-stack="true"] {
	display: flex !important; flex-direction: column !important;
	block-size: 100% !important; max-block-size: 100% !important; overflow: hidden !important;
}
[data-ztf-pdf-full-section="true"],
[data-ztf-pdf-full-section="true"] > collapsible-section,
[data-ztf-pdf-full-section="true"] > collapsible-section > [data-type="body"] {
	display: flex !important; flex-direction: column !important;
	flex: 1 1 auto !important; block-size: 100% !important; min-block-size: 0 !important;
}
[data-ztf-pdf-full-section="true"] > collapsible-section > .head { display: none !important; }
.ztf-pdf-root[data-layout-mode="full"] {
	display: flex; flex-direction: column; flex: 1 1 auto; block-size: 100%; min-block-size: 0;
}
.ztf-pdf-root[data-layout-mode="full"] .ztf-pdf-viewport {
	flex: 1 1 auto; max-block-size: calc(100vh - 96px); block-size: 100%;
}
.ztf-pdf-tab-select {
	max-inline-size: 132px; padding-inline: 5px; text-overflow: ellipsis;
}
.ztf-pdf-lock-btn[data-active="true"] {
	border-color: var(--accent-blue50, #2563eb);
	background: light-dark(rgba(37, 99, 235, 0.14), rgba(96, 165, 250, 0.24));
	color: light-dark(#1d4ed8, #93c5fd); font-weight: 600;
}
:is(.ztf-pdf-root) :is(button,input,select,textarea,[tabindex]):focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) {
  :is(.ztf-pdf-root), :is(.ztf-pdf-root) * { transition-duration: 0s; animation-duration: 0s; }
}
`;

export function ensurePdfPreviewStyles(doc: Document): void {
	if (!doc?.getElementById) return;
	let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
	if (!style) {
		style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style') as HTMLStyleElement;
		style.id = STYLE_ID;
		(doc.head || doc.documentElement)?.append(style);
	}
	if (style.textContent !== PREVIEW_CSS) style.textContent = PREVIEW_CSS;
}

export function removePdfPreviewStyles(doc?: Document | null): void {
	doc?.getElementById?.(STYLE_ID)?.remove?.();
}
