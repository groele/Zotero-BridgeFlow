const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const TOAST_ID = 'zbf-daily-folder-toast';

let calGradSeq = 0;

export function createCalendarSvg(doc: Document): Element {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	const uid = `zbf-cal-${++calGradSeq}`;
	const defs = doc.createElementNS(SVG_NS, 'defs');
	svg.appendChild(defs);
	const grad = (name: string, c1: string, c2: string): string => {
		const id = `${uid}-${name}`;
		const lg = doc.createElementNS(SVG_NS, 'linearGradient');
		lg.setAttribute('id', id); lg.setAttribute('x1', '0%'); lg.setAttribute('y1', '0%');
		lg.setAttribute('x2', '100%'); lg.setAttribute('y2', '100%');
		for (const [offset, color] of [['0%', c1], ['100%', c2]] as const) {
			const st = doc.createElementNS(SVG_NS, 'stop');
			st.setAttribute('offset', offset); st.setAttribute('stop-color', color);
			lg.appendChild(st);
		}
		defs.appendChild(lg);
		return `url(#${id})`;
	};
	const el = (tag: string, attrs: Record<string, string>) => {
		const n = doc.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
		svg.appendChild(n);
	};
	const gTop = grad('top', '#60A5FA', '#4F46E5');
	const gBody = grad('body', '#F8FAFC', '#E0F2FE');
	const gToday = grad('day', '#FB923C', '#F43F5E');
	el('rect', { x: '3', y: '4', width: '18', height: '17', rx: '3.2', fill: gBody, stroke: '#93C5FD', 'stroke-width': '1.1' });
	el('path', { d: 'M3 7.2A3.2 3.2 0 0 1 6.2 4h11.6A3.2 3.2 0 0 1 21 7.2v2.4H3V7.2z', fill: gTop });
	el('rect', { x: '7.2', y: '1.8', width: '2.1', height: '4', rx: '1.05', fill: '#4F46E5' });
	el('rect', { x: '14.7', y: '1.8', width: '2.1', height: '4', rx: '1.05', fill: '#4F46E5' });
	el('rect', { x: '6', y: '12', width: '3.6', height: '3.6', rx: '1.1', fill: gToday });
	el('circle', { cx: '12.6', cy: '13.8', r: '1.35', fill: '#64748B', opacity: '0.65' });
	el('circle', { cx: '16.8', cy: '13.8', r: '1.35', fill: '#64748B', opacity: '0.65' });
	el('circle', { cx: '7.8', cy: '17.8', r: '1.35', fill: '#64748B', opacity: '0.5' });
	el('circle', { cx: '12.6', cy: '17.8', r: '1.35', fill: '#64748B', opacity: '0.5' });
	el('circle', { cx: '16.8', cy: '17.8', r: '1.35', fill: '#38BDF8' });
	return svg;
}

export function findDailyToolbar(doc: Document): Element | null {
	const selectors = [
		'#zotero-items-toolbar',
		'toolbar#zotero-items-toolbar',
		'#zotero-toolbar',
		'toolbar#zotero-toolbar',
		'#main-toolbar',
		'.zotero-items-toolbar',
	];
	for (const sel of selectors) {
		const el = doc.querySelector(sel);
		if (el) return el;
	}
	return null;
}

export function positionDailyPopup(win: Window, popup: HTMLElement, anchor: Element | null): void {
	const vw = win.innerWidth || 1200;
	const vh = win.innerHeight || 800;
	const pw = 318;
	const ph = 396;
	let left = vw - pw - 16;
	let top = 56;
	if (anchor && typeof anchor.getBoundingClientRect === 'function') {
		const rect = anchor.getBoundingClientRect();
		if (rect.width > 0 || rect.height > 0) {
			left = rect.left;
			top = rect.bottom + 6;
			if (left + pw > vw - 8) left = vw - pw - 8;
			if (top + ph > vh - 8) top = Math.max(8, rect.top - ph - 6);
		}
	}
	popup.style.left = `${Math.max(8, Math.round(left))}px`;
	popup.style.top = `${Math.max(8, Math.round(top))}px`;
}

export function createChevronSvg(doc: Document, dir: 'left' | 'right'): Element {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '14');
	svg.setAttribute('height', '14');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', dir === 'left' ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5');
	path.setAttribute('stroke', 'currentColor');
	path.setAttribute('stroke-width', '1.7');
	path.setAttribute('stroke-linecap', 'round');
	path.setAttribute('stroke-linejoin', 'round');
	svg.appendChild(path);
	return svg;
}

export function createBridgeActionIcon(doc: Document, kind: 'workspace' | 'matrix'): Element {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '13');
	svg.setAttribute('height', '13');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const path = doc.createElementNS(SVG_NS, 'path');
	if (kind === 'workspace') {
		path.setAttribute('d', 'M2 3.5A1.5 1.5 0 0 1 3.5 2h4A1.5 1.5 0 0 1 9 3.5V5h3.5A1.5 1.5 0 0 1 14 6.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12.5v-9Zm1.5-.3a.3.3 0 0 0-.3.3V5h4.6V3.5a.3.3 0 0 0-.3-.3h-4Zm-.3 3v6.3c0 .17.13.3.3.3h9a.3.3 0 0 0 .3-.3v-6a.3.3 0 0 0-.3-.3H3.2Z');
	} else {
		path.setAttribute('d', 'M2.5 2A1.5 1.5 0 0 0 1 3.5v9A1.5 1.5 0 0 0 2.5 14h11a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 13.5 2h-11Zm0 1.2h4.9v4.2H2.2V3.5c0-.17.13-.3.3-.3Zm6.1 0h4.9c.17 0 .3.13.3.3v3.9H8.6V3.2Zm-6.4 5.4h5.2v4.2H2.5a.3.3 0 0 1-.3-.3V8.6Zm6.4 0h5.2v3.9a.3.3 0 0 1-.3.3H8.6V8.6Z');
	}
	path.setAttribute('fill', 'currentColor');
	svg.appendChild(path);
	return svg;
}

export function showDailyFeedbackToast(win: Window, doc: Document, message: string, tone: 'ok' | 'info' = 'ok'): void {
	if (!doc || !message) return;
	try {
		doc.getElementById(TOAST_ID)?.remove();
	} catch { /* ignore */ }
	const toast = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	toast.id = TOAST_ID;
	toast.className = 'zbf-df-toast';
	toast.setAttribute('data-tone', tone);
	toast.setAttribute('role', 'status');
	toast.textContent = message;
	(doc.documentElement || doc.body)?.appendChild(toast);
	win.setTimeout?.(() => {
		try {
			if (toast.isConnected) toast.remove();
		} catch { /* ignore */ }
	}, 2400);
}

/**
 * Resolves an item's dateAdded into a local Date, falling back to `fallbackDate`
 * when missing or unparseable. Handles Zotero's `'YYYY-MM-DD HH:MM:SS'` (UTC) and ISO strings.
 */
export function resolveItemAddedDate(item: { getField?: (f: string) => unknown; dateAdded?: unknown } | null | undefined, fallbackDate: Date = new Date()): Date {
	if (!item) return fallbackDate;
	let raw = '';
	try {
		if (typeof item.getField === 'function') {
			raw = String(item.getField('dateAdded') || '').trim();
		}
		if (!raw && item.dateAdded) {
			raw = String(item.dateAdded).trim();
		}
	} catch { /* ignore */ }
	if (!raw) return fallbackDate;
	const sqliteMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(raw);
	if (sqliteMatch) {
		const parsed = new Date(Date.UTC(
			Number(sqliteMatch[1]),
			Number(sqliteMatch[2]) - 1,
			Number(sqliteMatch[3]),
			Number(sqliteMatch[4]),
			Number(sqliteMatch[5]),
			Number(sqliteMatch[6]),
		));
		if (!Number.isNaN(parsed.getTime())) return parsed;
	}
	const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
	if (isoMatch) {
		return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
	}
	const direct = new Date(raw);
	return Number.isNaN(direct.getTime()) ? fallbackDate : direct;
}
