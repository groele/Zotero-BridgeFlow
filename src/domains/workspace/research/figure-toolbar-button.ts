import { tLocale } from '../../../kernel/locale.ts';
import { insertInMainToolbarSlot } from '../../../services/main-toolbar-slot.ts';
import { createFigureLibraryIcon } from './figure-library-icon.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export const FIGURE_LIBRARY_TOOLBAR_BTN_ID = 'zbf-tb-figure-library';
export const FIGURE_LIBRARY_TOOLBAR_STYLE_ID = 'zbf-fl-toolbar-style';

const TOOLBAR_BTN_CSS = `
.zbf-fl-tb-btn {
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
.zbf-fl-tb-btn:hover { background: color-mix(in srgb,var(--accent-blue,light-dark(#245eb7,#85baff)) 12%,transparent); }
.zbf-fl-tb-btn:active { transform: scale(0.93); }
.zbf-fl-tb-btn:focus-visible { outline: 2px solid var(--accent-blue,light-dark(#245eb7,#85baff)); outline-offset: -2px; }
`;

export function createFigureLibraryToolbarIcon(doc: Document): SVGSVGElement {
	return createFigureLibraryIcon(doc, 20);
}

function ensureToolbarStyle(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(FIGURE_LIBRARY_TOOLBAR_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = FIGURE_LIBRARY_TOOLBAR_STYLE_ID;
	style.textContent = TOOLBAR_BTN_CSS;
	head.appendChild(style);
}

function findItemsToolbar(doc: Document): Element | null {
	return doc.getElementById?.('zotero-items-toolbar')
		|| doc.querySelector?.('#zotero-items-toolbar, toolbar#zotero-items-toolbar, .zotero-items-toolbar')
		|| null;
}

interface WindowSlot {
	button: HTMLButtonElement | null;
	retryTimer: ReturnType<typeof setTimeout> | null;
}

export interface FigureLibraryToolbarOptions {
	readonly isVisible: () => boolean;
	readonly onOpen: (win: Window) => void;
}

export class FigureLibraryToolbarController {
	private readonly opts: FigureLibraryToolbarOptions;
	private readonly windows = new Map<Window, WindowSlot>();
	private disposed = false;

	constructor(opts: FigureLibraryToolbarOptions) {
		this.opts = opts;
	}

	attachWindow(win: Window): void {
		if (this.disposed || !win?.document || this.windows.has(win)) return;
		this.windows.set(win, { button: null, retryTimer: null });
		this.syncWindow(win);
	}

	detachWindow(win: Window): void {
		const slot = this.windows.get(win);
		if (!slot) return;
		this.clearRetry(win, slot);
		try { slot.button?.remove(); } catch { /* ignore */ }
		try { win.document?.getElementById?.(FIGURE_LIBRARY_TOOLBAR_BTN_ID)?.remove(); } catch { /* ignore */ }
		this.windows.delete(win);
	}

	syncAll(): void {
		if (this.disposed) return;
		for (const win of [...this.windows.keys()]) {
			if ((win as Window & { closed?: boolean }).closed) {
				this.detachWindow(win);
				continue;
			}
			this.syncWindow(win);
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		for (const win of [...this.windows.keys()]) this.detachWindow(win);
		this.windows.clear();
	}

	private clearRetry(win: Window, slot: WindowSlot): void {
		if (slot.retryTimer === null) return;
		const timer = slot.retryTimer;
		slot.retryTimer = null;
		try {
			if (typeof win.clearTimeout === 'function') win.clearTimeout(timer as unknown as number);
			else clearTimeout(timer);
		} catch { /* ignore */ }
	}

	private syncWindow(win: Window, attempt = 0): void {
		const slot = this.windows.get(win);
		const doc = win?.document;
		if (this.disposed || !slot || !doc) return;
		this.clearRetry(win, slot);

		if (!this.opts.isVisible()) {
			try { slot.button?.remove(); } catch { /* ignore */ }
			try { doc.getElementById?.(FIGURE_LIBRARY_TOOLBAR_BTN_ID)?.remove(); } catch { /* ignore */ }
			slot.button = null;
			return;
		}

		const tip = tLocale('打开图表素材库', 'Open Figure Library', doc);
		if (slot.button?.isConnected) {
			slot.button.title = tip;
			slot.button.setAttribute('aria-label', tip);
			return;
		}

		const toolbar = findItemsToolbar(doc);
		if (!toolbar) {
			if (attempt < 6 && typeof win.setTimeout === 'function') {
				slot.retryTimer = win.setTimeout(() => {
					slot.retryTimer = null;
					if (!this.disposed && this.windows.has(win)) this.syncWindow(win, attempt + 1);
				}, 250) as unknown as ReturnType<typeof setTimeout>;
			}
			return;
		}

		try { doc.getElementById?.(FIGURE_LIBRARY_TOOLBAR_BTN_ID)?.remove(); } catch { /* ignore */ }
		ensureToolbarStyle(doc);

		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.id = FIGURE_LIBRARY_TOOLBAR_BTN_ID;
		btn.type = 'button';
		btn.className = 'zbf-fl-tb-btn';
		btn.title = tip;
		btn.setAttribute('aria-label', tip);
		btn.appendChild(createFigureLibraryToolbarIcon(doc) as unknown as Node);
		btn.addEventListener('click', (ev) => {
			ev.preventDefault?.();
			this.opts.onOpen(win);
		});
		insertInMainToolbarSlot(doc, toolbar, btn, FIGURE_LIBRARY_TOOLBAR_BTN_ID);
		slot.button = btn;
	}
}
