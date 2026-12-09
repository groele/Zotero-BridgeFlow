const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const TOAST_ID = 'zbf-daily-folder-toast';

export function createCalendarSvg(doc: Document): Element {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	const shape = (fill: string, d: string) => {
		const path = doc.createElementNS(SVG_NS, 'path');
		path.setAttribute('fill', fill);
		path.setAttribute('d', d);
		svg.appendChild(path);
	};
	shape('#635BD9', 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4H4V5z');
	shape('#818CF8', 'M7 1.5h2v3H7z M15 1.5h2v3h-2z');
	shape('#169A99', 'M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9z');
	shape('#FABB56', 'M7 12h4.2v4.2H7z');
	shape('#fff', 'M13.5 12h3.5v1.6h-3.5z M13.5 15.2h3.5v1.6h-3.5z M7 17.6h10v1.3H7z');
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
