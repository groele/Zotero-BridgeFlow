const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const PIN_STYLE_ID = 'zbf-figure-pin-style';

const FIGURE_PIN_CSS = [
	'.zbf-fig-pin{position:fixed;z-index:2147483638;width:340px;min-width:220px;min-height:110px;max-width:82vw;max-height:82vh;resize:both;overflow:hidden;display:flex;flex-direction:column;border-radius:10px;border:1px solid light-dark(rgba(15,23,42,0.16),rgba(148,163,184,0.28));background:light-dark(rgba(255,255,255,0.98),rgba(22,29,42,0.98));color:light-dark(#18202c,#e5ecf6);box-shadow:0 14px 36px light-dark(rgba(15,23,42,0.18),rgba(0,0,0,0.5));font-family:system-ui,-apple-system,"Microsoft YaHei UI",sans-serif;font-size:12.5px;line-height:1.48;box-sizing:border-box;}',
	'.zbf-fig-pin[data-collapsed="true"]{height:auto!important;min-height:0!important;resize:none;}',
	'.zbf-fig-pin[data-collapsed="true"] .zbf-fig-pin-body{display:none;}',
	'.zbf-fig-pin-head{display:flex;align-items:center;gap:6px;padding:6px 8px 6px 10px;cursor:move;user-select:none;background:light-dark(rgba(15,23,42,0.045),rgba(255,255,255,0.06));border-bottom:1px solid light-dark(rgba(15,23,42,0.08),rgba(148,163,184,0.16));flex:none;}',
	'.zbf-fig-pin-dot{width:8px;height:8px;border-radius:50%;flex:none;}',
	'.zbf-fig-pin-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
	'.zbf-fig-pin-actions{display:inline-flex;align-items:center;gap:2px;flex:none;}',
	'.zbf-fig-pin-btn{border:0;border-radius:5px;padding:2px 5px;min-width:22px;height:22px;background:transparent;color:light-dark(#475569,#cbd5e1);font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}',
	'.zbf-fig-pin-btn:hover{background:light-dark(rgba(59,99,246,0.12),rgba(108,142,255,0.22));color:light-dark(#2563eb,#93c5fd);}',
	'.zbf-fig-pin-btn[data-active="true"]{background:light-dark(rgba(37,99,235,0.16),rgba(96,165,250,0.28));color:light-dark(#1d4ed8,#93c5fd);}',
	'.zbf-fig-pin[data-cross-tab="true"]{border-color:light-dark(rgba(37,99,235,0.5),rgba(96,165,250,0.62));box-shadow:0 18px 42px light-dark(rgba(37,99,235,0.22),rgba(0,0,0,0.6));}',
	'.zbf-fig-pin-body{flex:1 1 auto;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px;}',
	'.zbf-fig-pin-img{display:block;width:100%;height:auto;border-radius:6px;border:1px solid light-dark(rgba(15,23,42,0.08),rgba(148,163,184,0.16));background:#ffffff;}',
	'.zbf-fig-pin-quote{margin:0;padding:6px 9px;border-inline-start:3px solid var(--zbf-pin-color,#3b63f6);background:light-dark(rgba(15,23,42,0.035),rgba(255,255,255,0.05));border-radius:4px;white-space:pre-wrap;word-break:break-word;}',
	'.zbf-fig-pin-comment{white-space:pre-wrap;word-break:break-word;color:light-dark(#334155,#cbd5e1);}',
].join('\n');

export interface FigurePinOptions {
	readonly id?: string;
	readonly title: string;
	readonly color?: string;
	readonly imageUrl?: string;
	readonly quoteText?: string;
	readonly commentText?: string;
	readonly onNavigate?: () => void;
}

export interface PinnedCardState {
	readonly id: string;
	readonly title: string;
	opacity: number;
	zoom: number;
	crossTab: boolean;
	collapsed: boolean;
	left: number;
	top: number;
}

export function localPathToFileUrl(rawPath: string): string {
	const trimmed = String(rawPath || '').trim();
	if (!trimmed) return '';
	if (/^file:\/\//i.test(trimmed)) return trimmed;
	try {
		const pathUtils = (globalThis as { PathUtils?: { toFileURI?: (p: string) => string } }).PathUtils;
		if (typeof pathUtils?.toFileURI === 'function') return String(pathUtils.toFileURI(trimmed));
	} catch { /* fallback below */ }
	const encoded = trimmed
		.replace(/\\/g, '/')
		.split('/')
		.map((seg, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
		.join('/');
	return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

export function ensurePinStyles(doc: Document): void {
	if (doc.getElementById(PIN_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = PIN_STYLE_ID;
	style.textContent = FIGURE_PIN_CSS;
	(doc.head || doc.documentElement)?.appendChild(style);
}

export function appendChildren(parent: HTMLElement, nodes: readonly Node[]): void {
	for (const node of nodes) parent.appendChild(node);
}

export function parseAnnotationPageIndex(ann: any): number {
	try {
		const raw = ann?.annotationPosition;
		const pos = typeof raw === 'string' ? JSON.parse(raw) : raw;
		const idx = Number(pos?.pageIndex);
		if (Number.isFinite(idx) && idx >= 0) return Math.floor(idx);
	} catch { /* ignore */ }
	const labelNum = Number(ann?.annotationPageLabel);
	return Number.isFinite(labelNum) && labelNum > 0 ? Math.floor(labelNum) - 1 : 0;
}
