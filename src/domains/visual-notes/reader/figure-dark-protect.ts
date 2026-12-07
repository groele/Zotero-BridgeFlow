import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import {
	ensureXrayDocument,
	getReaderDocument,
	isReaderClosedOrUninitialized,
	resolveReaderOwnerWindow,
	scanPendingReaders,
} from '../../../services/host/host-queries.ts';
import { getReaderPdfSurface } from '../../../services/host/reader-margin-adapter.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIGURE_DARK_STYLE_ID = 'zbf-fig-dark-protect-style';
export const FIGURE_DARK_BTN_CLASS = 'zbf-fig-dark-btn';

const FIGURE_DARK_CSS = `
html[data-zbf-fig-protect="true"] .page canvas,
html[data-zbf-fig-protect="true"] .pdfViewer .page .canvasWrapper img,
html[data-zbf-fig-protect="true"] .pdfViewer .page svg.imageLayer {
  filter: none;
}
html[data-zbf-fig-protect="true"][data-zbf-dark-inverted="true"] .pdfViewer .page img,
html[data-zbf-fig-protect="true"][data-zbf-dark-inverted="true"] .pdfViewer .page svg.imageLayer,
html[data-zbf-fig-protect="true"][data-zbf-dark-inverted="true"] .zbf-fig-pin img,
html[data-zbf-fig-protect="true"][data-zbf-dark-inverted="true"] .annotationLayer .popupImage {
  filter: invert(1) hue-rotate(180deg) contrast(1.04) !important;
}
html[data-zbf-fig-protect="true"][data-zbf-dark-inverted="true"] .zbf-fig-pin {
  background: rgba(15, 23, 42, 0.96) !important;
  color: #e2e8f0 !important;
}
`;

export function isReaderDarkModeActive(primaryDoc: Document | null, chromeDoc?: Document | null): boolean {
	for (const doc of [primaryDoc, chromeDoc]) {
		if (!doc) continue;
		const root = doc.documentElement;
		const body = doc.body;
		for (const el of [root, body, doc.getElementById?.('viewerContainer') ?? null]) {
			if (!el) continue;
			const theme = String(el.getAttribute?.('data-color-scheme') || el.getAttribute?.('data-theme') || '').toLowerCase();
			if (theme === 'dark') return true;
			if (el.classList?.contains?.('dark') || el.classList?.contains?.('dark-mode')) return true;
			const inlineStyle = String((el as HTMLElement).style?.filter || '');
			if (/invert\(/i.test(inlineStyle)) return true;
		}
		const view = doc.defaultView;
		if (view && typeof view.getComputedStyle === 'function') {
			try {
				const viewerEl = doc.getElementById?.('viewer') || doc.querySelector?.('.pdfViewer') || body;
				if (viewerEl) {
					const flt = String(view.getComputedStyle(viewerEl)?.filter || '');
					if (/invert\(/i.test(flt)) return true;
				}
			} catch { /* ignore */ }
		}
	}
	return false;
}

export class ReaderFigureDarkProtectController {
	private readonly kernel: PluginKernel;
	private readonly attached = new Map<object, { btn: HTMLButtonElement | null; sync: () => void; dispose: () => void }>();
	private readonly pendingReaders = new Set<object>();
	private readonly perReaderOverride = new WeakMap<object, boolean>();
	private notifierSub: Disposable | null = null;
	private unregisterToolbar: Disposable | null = null;
	private active = false;

	constructor(kernel: PluginKernel) {
		this.kernel = kernel;
	}

	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.readerFigureDarkProtect.enable'));
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.registerToolbarHook();
		this.sync();
		this.notifierSub = this.kernel.notifier?.subscribe?.(['tab'], ({ event }) => {
			if (!this.active || !this.isEnabled()) return;
			if (event === 'add' || event === 'select' || event === 'open') {
				this.scanOpenReaders();
			} else if (event === 'close') {
				this.pruneClosed();
			}
		}) ?? null;
	}

	stop(): void {
		this.active = false;
		this.notifierSub?.();
		this.notifierSub = null;
		this.unregisterToolbar?.();
		this.unregisterToolbar = null;
		this.pendingReaders.clear();
		for (const entry of [...this.attached.values()]) entry.dispose();
		this.attached.clear();
	}

	toggleActiveReader(tabID: string): boolean {
		if (!this.active || !this.isEnabled() || !tabID) return false;
		const readerApi = (globalThis as { Zotero?: { Reader?: { getByTabID?: (id: string) => object | null } } }).Zotero?.Reader;
		const reader = readerApi?.getByTabID?.(tabID);
		if (!reader) return false;
		if (!this.attached.has(reader)) this.attachReader(reader);
		const btn = this.attached.get(reader)?.btn;
		if (!btn) return false;
		btn.click();
		return true;
	}

	sync(): void {
		if (!this.active) return;
		if (!this.isEnabled()) {
			this.pendingReaders.clear();
			for (const entry of [...this.attached.values()]) entry.dispose();
			this.attached.clear();
			return;
		}
		this.pruneClosed();
		this.scanOpenReaders();
		for (const entry of this.attached.values()) entry.sync();
	}

	attachReader(reader: object, toolbarAppend?: (...els: Element[]) => void, eventDoc?: Document): void {
		if (!this.active || !this.isEnabled() || isReaderClosedOrUninitialized(reader)) return;
		const typed = reader as { type?: string };
		if (typed.type && typed.type !== 'pdf') return;
		const prev = this.attached.get(reader);
		if (prev) {
			if (prev.btn?.isConnected) { prev.sync(); return; }
			prev.dispose();
			this.attached.delete(reader);
		}
		const chromeDoc = ensureXrayDocument(getReaderDocument(reader) ?? eventDoc);
		if (!chromeDoc) return;

		let primaryObs: MutationObserver | null = null;
		let observedPrimaryDoc: Document | null = null;
		const ownerWin = resolveReaderOwnerWindow(reader) as (Window & { MutationObserver?: typeof MutationObserver }) | null;

		const applyState = () => {
			const primaryDoc = getReaderPdfSurface(reader)?.primaryDoc ?? null;
			if (primaryDoc && primaryDoc !== observedPrimaryDoc) {
				primaryObs?.disconnect();
				observedPrimaryDoc = primaryDoc;
				const Obs = ownerWin?.MutationObserver || (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
				if (Obs && primaryDoc.documentElement) {
					try {
						primaryObs = new Obs(() => { applyState(); });
						primaryObs.observe(primaryDoc.documentElement, {
							attributes: true,
							attributeFilter: ['data-color-scheme', 'data-theme', 'class', 'style'],
						});
					} catch {
						primaryObs = null;
					}
				}
			}
			const dark = isReaderDarkModeActive(primaryDoc, chromeDoc);
			const override = this.perReaderOverride.get(reader);
			const protectOn = override !== undefined ? override : dark;
			const root = primaryDoc?.documentElement;
			if (primaryDoc && root) {
				if (protectOn) {
					this.ensureStyle(primaryDoc);
					root.setAttribute?.('data-zbf-fig-protect', 'true');
					root.setAttribute?.('data-zbf-dark-inverted', dark ? 'true' : 'false');
				} else {
					root.removeAttribute?.('data-zbf-fig-protect');
					root.removeAttribute?.('data-zbf-dark-inverted');
				}
			}
			const btnEl = chromeDoc.querySelector?.(`.${FIGURE_DARK_BTN_CLASS}`) as HTMLButtonElement | null;
			if (btnEl) {
				btnEl.setAttribute('aria-pressed', protectOn ? 'true' : 'false');
				btnEl.style.opacity = protectOn ? '1' : '0.58';
			}
		};

		const btn = this.mountToolbarButton(chromeDoc, () => {
			const primaryDoc = getReaderPdfSurface(reader)?.primaryDoc ?? null;
			const cur = primaryDoc?.documentElement?.getAttribute?.('data-zbf-fig-protect') === 'true'
				|| this.perReaderOverride.get(reader) === true;
			this.perReaderOverride.set(reader, !cur);
			applyState();
		}, toolbarAppend);

		applyState();
		this.attached.set(reader, {
			btn,
			sync: applyState,
			dispose: () => {
				primaryObs?.disconnect();
				const sec = btn?.parentElement;
				btn?.remove();
				if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
				observedPrimaryDoc?.getElementById?.(FIGURE_DARK_STYLE_ID)?.remove?.();
				observedPrimaryDoc?.documentElement?.removeAttribute?.('data-zbf-fig-protect');
				observedPrimaryDoc?.documentElement?.removeAttribute?.('data-zbf-dark-inverted');
			},
		});
	}

	private registerToolbarHook(): void {
		if (this.unregisterToolbar || !this.kernel.notifier) return;
		const readerApi = (globalThis as {
			Zotero?: {
				Reader?: {
					registerEventListener?: (ev: string, fn: (e: { reader?: object; doc?: Document; append?: (...els: Element[]) => void }) => void, id: string) => void;
					unregisterEventListener?: (ev: string, fn: (e: { reader?: object }) => void) => void;
				};
			};
		}).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;
		const handler = (event: { reader?: object; doc?: Document; append?: (...els: Element[]) => void }) => {
			if (!this.active || !this.isEnabled() || !event?.reader) return;
			this.attachReader(event.reader, event.append, event.doc);
		};
		try {
			readerApi.registerEventListener('renderToolbar', handler, this.kernel.info.id);
			this.unregisterToolbar = () => {
				try { readerApi.unregisterEventListener?.('renderToolbar', handler); } catch { /* ignore */ }
			};
		} catch {
			this.unregisterToolbar = null;
		}
	}

	private ensureStyle(doc: Document): void {
		const head = doc.head || doc.documentElement;
		if (!head || doc.getElementById?.(FIGURE_DARK_STYLE_ID)) return;
		const style = doc.createElementNS(HTML_NS, 'style');
		style.id = FIGURE_DARK_STYLE_ID;
		style.textContent = FIGURE_DARK_CSS;
		head.appendChild(style);
	}

	private mountToolbarButton(
		chromeDoc: Document,
		onClick: () => void,
		toolbarAppend?: (...els: Element[]) => void,
	): HTMLButtonElement | null {
		chromeDoc.querySelectorAll?.(`.${FIGURE_DARK_BTN_CLASS}`).forEach((el) => {
			const sec = el.parentElement;
			el.remove();
			if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
		});
		const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = `toolbar-button ${FIGURE_DARK_BTN_CLASS}`;
		btn.textContent = '🌓';
		btn.title = tLocale('深色模式图表反色保护开关', 'Toggle Dark-Mode Figure Protection', chromeDoc);
		btn.style.cssText = 'min-width:24px;height:24px;padding:0 5px;border:0;border-radius:5px;background:transparent;cursor:pointer;font-size:13px;';
		btn.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			onClick();
		});
		if (typeof toolbarAppend === 'function') {
			toolbarAppend(btn);
			return btn;
		}
		const container = chromeDoc.querySelector?.('.toolbar .custom-sections') || chromeDoc.querySelector?.('.toolbar .end');
		if (!container) return null;
		if (container.classList?.contains?.('custom-sections')) {
			const sec = chromeDoc.createElementNS(HTML_NS, 'div') as HTMLDivElement;
			sec.className = 'section';
			sec.appendChild(btn);
			container.appendChild(sec);
		} else {
			container.appendChild(btn);
		}
		return btn;
	}

	private scanOpenReaders(): void {
		scanPendingReaders(
			this.pendingReaders,
			() => this.active && this.isEnabled(),
			(doc) => Boolean(doc.querySelector?.('.toolbar')),
			(reader) => {
				this.attachReader(reader);
			},
		);
	}

	private pruneClosed(): void {
		for (const [reader, entry] of [...this.attached.entries()]) {
			if (isReaderClosedOrUninitialized(reader)) {
				entry.dispose();
				this.attached.delete(reader);
			}
		}
	}
}
