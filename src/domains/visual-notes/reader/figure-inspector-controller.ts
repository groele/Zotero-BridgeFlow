import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import { getReaderDocument, scanPendingReaders } from '../../../services/host/host-queries.ts';
import { getReaderPdfSurface, type ReaderPdfSurface } from '../../../services/host/reader-margin-adapter.ts';
import { extractPdfFiguresIndex, type PdfFigureEntry, type PdfIndexDocLike } from './figure-index-extract.ts';
import { FigureInspectorPanel } from './figure-inspector-panel.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
export const FIG_INSPECTOR_BTN_CLASS = 'zbf-fig-inspector-btn';

interface PdfViewerAppWindow extends Window {
	PDFViewerApplication?: {
		page?: number;
		pdfDocument?: PdfIndexDocLike;
		pdfViewer?: {
			scrollPageIntoView?(params: { pageNumber: number; destArray?: unknown[] }): void;
		};
	};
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

	attachReader(reader: object, toolbarAppend?: (...els: Element[]) => void): void {
		if (!this.active || !this.isEnabled()) return;
		const prev = this.attached.get(reader);
		if (prev) {
			if (prev.btn?.isConnected) return;
			prev.dispose();
			this.attached.delete(reader);
		}
		const surface = getReaderPdfSurface(reader);
		if (!surface) return;
		const chromeDoc = getReaderDocument(reader);
		const entry = this.bindSurface(surface, chromeDoc, toolbarAppend);
		this.attached.set(reader, entry);
	}

	private bindSurface(
		surface: ReaderPdfSurface,
		chromeDoc: Document | null,
		toolbarAppend?: (...els: Element[]) => void,
	): { btn: HTMLButtonElement | null; dispose: () => void } {
		let savedReturnPage: number | null = null;
		let scanAbort: AbortController | null = null;

		const navigateTo = (pageNumber: number, y?: number) => {
			const app = (surface.primaryWin as PdfViewerAppWindow).PDFViewerApplication;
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

		let btn: HTMLButtonElement | null = null;
		const panel = new FigureInspectorPanel(surface.primaryDoc, {
			onJump: (entry: PdfFigureEntry) => {
				const app = (surface.primaryWin as PdfViewerAppWindow).PDFViewerApplication;
				if (savedReturnPage === null && typeof app?.page === 'number' && app.page > 0) {
					savedReturnPage = app.page;
				}
				navigateTo(entry.pageNumber, entry.y);
				panel.setCanReturn(savedReturnPage !== null);
			},
			onBack: () => {
				if (savedReturnPage !== null) {
					const target = savedReturnPage;
					savedReturnPage = null;
					panel.setCanReturn(false);
					navigateTo(target);
				}
			},
			onClose: () => {
				btn?.classList?.remove?.('active');
			},
		});

		const onKeyDown = (ev: Event) => {
			if ((ev as KeyboardEvent).key === 'Escape' && panel.isOpen()) {
				scanAbort?.abort();
				panel.hide();
			}
		};
		surface.primaryDoc.addEventListener('keydown', onKeyDown, true);

		const togglePanel = async () => {
			if (panel.isOpen()) {
				scanAbort?.abort();
				panel.hide();
				btn?.classList?.remove?.('active');
				return;
			}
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

		btn = this.mountToolbarButton(chromeDoc, () => { void togglePanel(); }, toolbarAppend);

		return {
			btn,
			dispose: () => {
				scanAbort?.abort();
				surface.primaryDoc.removeEventListener('keydown', onKeyDown, true);
				const sec = btn?.parentElement;
				btn?.remove();
				if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
				panel.hide();
			},
		};
	}

	private registerToolbarHook(): void {
		if (this.unregisterToolbar || !this.kernel.notifier) return;
		const readerApi = (globalThis as {
			Zotero?: {
				Reader?: {
					registerEventListener?: (ev: string, fn: (e: { reader?: object; append?: (...els: Element[]) => void }) => void, id: string) => void;
					unregisterEventListener?: (ev: string, fn: (e: { reader?: object }) => void) => void;
				};
			};
		}).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;
		const handler = (event: { reader?: object; append?: (...els: Element[]) => void }) => {
			if (!this.active || !this.isEnabled() || !event?.reader) return;
			this.attachReader(event.reader, event.append);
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

	private buildFigureIcon(doc: Document): SVGSVGElement {
		const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
		svg.setAttribute('width', '20');
		svg.setAttribute('height', '20');
		svg.setAttribute('viewBox', '0 0 20 20');
		svg.setAttribute('fill', 'none');
		svg.setAttribute('aria-hidden', 'true');
		const frame = doc.createElementNS(SVG_NS, 'rect');
		frame.setAttribute('x', '2.75');
		frame.setAttribute('y', '3.5');
		frame.setAttribute('width', '14.5');
		frame.setAttribute('height', '13');
		frame.setAttribute('rx', '1.75');
		frame.setAttribute('stroke', 'currentColor');
		frame.setAttribute('stroke-width', '1.35');
		const dot = doc.createElementNS(SVG_NS, 'circle');
		dot.setAttribute('cx', '7');
		dot.setAttribute('cy', '7.75');
		dot.setAttribute('r', '1.25');
		dot.setAttribute('fill', 'currentColor');
		const wave = doc.createElementNS(SVG_NS, 'path');
		wave.setAttribute('d', 'M3.5 14.25 L7.75 10.25 L10.75 13 L13.25 10.75 L16.5 14.25');
		wave.setAttribute('stroke', 'currentColor');
		wave.setAttribute('stroke-width', '1.35');
		wave.setAttribute('stroke-linecap', 'round');
		wave.setAttribute('stroke-linejoin', 'round');
		svg.append(frame, dot, wave);
		return svg;
	}

	private mountToolbarButton(
		chromeDoc: Document | null,
		onClick: () => void,
		toolbarAppend?: (...els: Element[]) => void,
	): HTMLButtonElement | null {
		if (!chromeDoc) return null;
		chromeDoc.querySelectorAll?.(`.${FIG_INSPECTOR_BTN_CLASS}`).forEach((el) => {
			const sec = el.parentElement;
			el.remove();
			if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
		});
		const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = `toolbar-button ${FIG_INSPECTOR_BTN_CLASS}`;
		btn.title = tLocale('图表目录（按需解析 PDF 图表）', 'Figures & Tables (Lazy PDF Inspector)', chromeDoc);
		btn.setAttribute('aria-label', btn.title);
		btn.appendChild(this.buildFigureIcon(chromeDoc) as unknown as Node);
		btn.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			onClick();
		});
		const sidebarTablist = chromeDoc.getElementById?.('viewOutline')?.parentElement
			|| chromeDoc.getElementById?.('viewThumbnail')?.parentElement
			|| chromeDoc.querySelector?.('.start[role="tablist"]');
		if (sidebarTablist) {
			sidebarTablist.appendChild(btn);
			return btn;
		}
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
			if (!getReaderPdfSurface(reader)) {
				entry.dispose();
				this.attached.delete(reader);
			}
		}
	}
}
