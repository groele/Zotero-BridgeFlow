import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import {
	getReaderDocument,
	isReaderClosedOrUninitialized,
	resolveReaderOwnerWindow,
	scanPendingReaders,
} from '../../../services/host/host-queries.ts';
import { getReaderPdfSurface } from '../../../services/host/reader-margin-adapter.ts';
import { extractPdfFiguresIndex, type PdfFigureEntry, type PdfIndexDocLike } from './figure-index-extract.ts';
import {
	FIG_INSPECTOR_BTN_CLASS,
	FigureInspectorPanel,
	findReaderSidebarTablist,
	mountFigureInspectorButton,
} from './figure-inspector-panel.ts';

export { FIG_INSPECTOR_BTN_CLASS };

interface PdfViewerAppWindow extends Window {
	PDFViewerApplication?: {
		page?: number;
		pdfDocument?: PdfIndexDocLike;
		pdfViewer?: {
			scrollPageIntoView?(params: { pageNumber: number; destArray?: unknown[] }): void;
		};
	};
}

interface ReaderLike {
	type?: string;
}

export class ReaderFigureInspectorController {
	private readonly kernel: PluginKernel;
	private readonly attached = new Map<object, { btn: HTMLButtonElement | null; dispose: () => void }>();
	private readonly pendingReaders = new Set<object>();
	private notifierSub: Disposable | null = null;
	private unregisterToolbar: Disposable | null = null;
	private active = false;

	constructor(kernel: PluginKernel) {
		this.kernel = kernel;
	}

	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.figureInspector.enable'));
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
	}

	attachReader(reader: object, toolbarAppend?: (...els: Element[]) => void, eventDoc?: Document): void {
		if (!this.active || !this.isEnabled() || isReaderClosedOrUninitialized(reader)) return;
		const typed = reader as ReaderLike;
		if (typed.type && typed.type !== 'pdf') return;
		const chromeDoc = eventDoc || getReaderDocument(reader);
		const prev = this.attached.get(reader);
		if (prev) {
			if (prev.btn?.isConnected) {
				if (chromeDoc) this.ensureInSidebarTablist(chromeDoc, prev.btn);
				return;
			}
			prev.dispose();
			this.attached.delete(reader);
		}
		if (!chromeDoc) return;
		const entry = this.bindReaderChrome(reader, chromeDoc, toolbarAppend);
		this.attached.set(reader, entry);
	}

	private ensureInSidebarTablist(chromeDoc: Document, btn: HTMLButtonElement): void {
		const tablist = findReaderSidebarTablist(chromeDoc);
		if (!tablist || btn.parentElement === tablist) return;
		const oldSec = btn.parentElement;
		btn.setAttribute('role', 'tab');
		btn.tabIndex = -1;
		tablist.appendChild(btn);
		if (oldSec?.classList?.contains?.('section') && oldSec.childElementCount === 0) oldSec.remove();
	}

	private bindReaderChrome(
		reader: object,
		chromeDoc: Document,
		toolbarAppend?: (...els: Element[]) => void,
	): { btn: HTMLButtonElement | null; dispose: () => void } {
		let savedReturnPage: number | null = null;
		let scanAbort: AbortController | null = null;
		let activePanel: FigureInspectorPanel | null = null;
		let boundPrimaryDoc: Document | null = null;
		let btn: HTMLButtonElement | null = null;

		const navigateTo = (pageNumber: number, y?: number) => {
			const surface = getReaderPdfSurface(reader);
			const app = (surface?.primaryWin as PdfViewerAppWindow | undefined)?.PDFViewerApplication;
			if (!app) return;
			if (app.pdfViewer?.scrollPageIntoView) {
				app.pdfViewer.scrollPageIntoView({
					pageNumber,
					destArray: typeof y === 'number' ? [null, { name: 'XYZ' }, null, y + 36, null] : undefined,
				});
			} else {
				app.page = pageNumber;
			}
		};

		const onKeyDown = (ev: Event) => {
			if ((ev as KeyboardEvent).key === 'Escape' && activePanel?.isOpen()) {
				scanAbort?.abort();
				activePanel.hide();
			}
		};

		const ensurePanel = (): FigureInspectorPanel | null => {
			const surface = getReaderPdfSurface(reader);
			const targetDoc = surface?.primaryDoc ?? chromeDoc;
			if (activePanel && boundPrimaryDoc === targetDoc) return activePanel;
			activePanel?.hide();
			if (boundPrimaryDoc) boundPrimaryDoc.removeEventListener('keydown', onKeyDown, true);
			boundPrimaryDoc = targetDoc;
			boundPrimaryDoc.addEventListener('keydown', onKeyDown, true);
			activePanel = new FigureInspectorPanel(targetDoc, {
				onJump: (entry: PdfFigureEntry) => {
					const curSurface = getReaderPdfSurface(reader);
					const app = (curSurface?.primaryWin as PdfViewerAppWindow | undefined)?.PDFViewerApplication;
					if (savedReturnPage === null && typeof app?.page === 'number' && app.page > 0) {
						savedReturnPage = app.page;
					}
					navigateTo(entry.pageNumber, entry.y);
					activePanel?.setCanReturn(savedReturnPage !== null);
				},
				onBack: () => {
					if (savedReturnPage !== null) {
						const target = savedReturnPage;
						savedReturnPage = null;
						activePanel?.setCanReturn(false);
						navigateTo(target);
					}
				},
				onClose: () => {
					btn?.classList?.remove?.('active');
				},
			});
			return activePanel;
		};

		const togglePanel = async () => {
			const panel = ensurePanel();
			if (!panel) return;
			if (panel.isOpen()) {
				scanAbort?.abort();
				panel.hide();
				btn?.classList?.remove?.('active');
				return;
			}
			const surface = getReaderPdfSurface(reader);
			if (!surface) return;
			scanAbort?.abort();
			const controller = new AbortController();
			scanAbort = controller;
			btn?.classList?.add?.('active');
			panel.showLoading();
			const pdfDoc = (surface.primaryWin as PdfViewerAppWindow).PDFViewerApplication?.pdfDocument;
			const entries = await extractPdfFiguresIndex(surface.attachmentID, pdfDoc, controller.signal);
			if (controller.signal.aborted) return;
			panel.setEntries(entries);
		};

		btn = mountFigureInspectorButton(chromeDoc, () => { void togglePanel(); }, toolbarAppend);

		let obs: MutationObserver | null = null;
		const ownerWin = resolveReaderOwnerWindow(reader) as (Window & { MutationObserver?: typeof MutationObserver }) | null;
		const Obs = ownerWin?.MutationObserver || (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
		const root = chromeDoc.body || chromeDoc.documentElement;
		if (Obs && root) {
			try {
				obs = new Obs(() => {
					if (!this.active || !this.isEnabled()) return;
					if (btn && btn.isConnected) {
						this.ensureInSidebarTablist(chromeDoc, btn);
					} else {
						btn = mountFigureInspectorButton(chromeDoc, () => { void togglePanel(); }, toolbarAppend);
					}
				});
				obs.observe(root, { childList: true, subtree: true });
			} catch {
				obs = null;
			}
		}

		const sidebarToggle = chromeDoc.getElementById?.('sidebarToggle');
		let toggleTimer: ReturnType<typeof setTimeout> | null = null;
		const onSidebarToggle = () => {
			if (toggleTimer !== null) clearTimeout(toggleTimer);
			toggleTimer = setTimeout(() => {
				toggleTimer = null;
				if (this.active && this.isEnabled() && btn?.isConnected) {
					this.ensureInSidebarTablist(chromeDoc, btn);
				}
			}, 40);
		};
		sidebarToggle?.addEventListener?.('click', onSidebarToggle);

		return {
			btn,
			dispose: () => {
				if (toggleTimer !== null) clearTimeout(toggleTimer);
				sidebarToggle?.removeEventListener?.('click', onSidebarToggle);
				obs?.disconnect();
				scanAbort?.abort();
				boundPrimaryDoc?.removeEventListener('keydown', onKeyDown, true);
				const sec = btn?.parentElement;
				btn?.remove();
				if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
				activePanel?.hide();
			},
		};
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

	private scanOpenReaders(): void {
		scanPendingReaders(
			this.pendingReaders,
			() => this.active && this.isEnabled(),
			(doc) => Boolean(doc.querySelector?.('.toolbar') || findReaderSidebarTablist(doc)),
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
