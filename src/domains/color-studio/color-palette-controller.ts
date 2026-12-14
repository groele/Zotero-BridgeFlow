import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../kernel/types.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { getSharedColorPaletteStore, type ColorPaletteStore } from '../../services/color-palette-store.ts';
import {
	cloneIntoWindow,
	ensureXrayDocument,
	getReaderDocument,
	isReaderClosedOrUninitialized,
	resolveReaderOwnerWindow,
	scanPendingReaders,
	unwrapXray,
	waitForReaderPageLabels,
} from '../../services/host/host-queries.ts';
import { createReaderFigureThumbnailRenderer } from '../../services/host/reader-figure-thumbnail.ts';
import { getReaderPdfSurface } from '../../services/host/reader-margin-adapter.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';
import {
	COLOR_PALETTE_BTN_CLASS,
	ColorPalettePanel,
	mountColorPaletteButton,
} from './color-palette-panel.ts';
import { extractPdfFiguresIndex, type PdfFigureEntry, type PdfIndexDocLike } from '../../services/pdf-figures/figure-index-extract.ts';
import { findReaderSidebarTablist } from '../../services/pdf-figures/sidebar-helpers.ts';

export { COLOR_PALETTE_BTN_CLASS };

interface PdfViewerAppWindow extends Window {
	PDFViewerApplication?: {
		page?: number;
		pdfDocument?: PdfIndexDocLike;
		pdfViewer?: { scrollPageIntoView?(params: { pageNumber: number; destArray?: unknown[] }): void };
	};
}
interface ReaderLike { type?: string; navigate?(loc: { pageIndex: number }): void; }
interface PdfCtx { attachmentID: number; viewWin: PdfViewerAppWindow | null; pdfDoc: PdfIndexDocLike | null; }

export class ReaderColorPaletteController {
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly store: ColorPaletteStore;
	private readonly onOpenLibrary?: (win: Window) => void;
	private readonly attached = new Map<object, { btn: HTMLButtonElement | null; dispose: () => void }>();
	private readonly pendingReaders = new Set<object>();
	private notifierSub: Disposable | null = null;
	private unregisterToolbar: Disposable | null = null;
	private active = false;

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService, onOpenLibrary?: (win: Window) => void, store?: ColorPaletteStore) {
		this.kernel = kernel;
		this.clipboard = clipboard;
		this.onOpenLibrary = onOpenLibrary;
		this.store = store ?? getSharedColorPaletteStore();
	}

	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.colorPalette.enable'));
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.registerToolbarHook();
		this.sync();
		this.notifierSub = this.kernel.notifier?.subscribe?.(['tab'], ({ event }) => {
			if (!this.active || !this.isEnabled()) return;
			if (event === 'add' || event === 'select' || event === 'open') this.scanOpenReaders();
			else if (event === 'close') this.pruneClosed();
		}) ?? null;
	}

	stop(): void {
		this.active = false;
		this.notifierSub?.(); this.notifierSub = null;
		this.unregisterToolbar?.(); this.unregisterToolbar = null;
		this.pendingReaders.clear();
		for (const entry of [...this.attached.values()]) entry.dispose();
		this.attached.clear();
	}

	toggleActiveReader(tabID: string): boolean {
		if (!this.active || !this.isEnabled() || !tabID) return false;
		const reader = (globalThis as { Zotero?: { Reader?: { getByTabID?: (id: string) => object | null } } }).Zotero?.Reader?.getByTabID?.(tabID);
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
		try { this.attachToDocument(reader, toolbarAppend, eventDoc); }
		catch (err) { this.kernel.logger.error('color-palette:attach', err); }
	}
	private attachToDocument(reader: object, toolbarAppend?: (...els: Element[]) => void, eventDoc?: Document): void {
		if (!this.active || !this.isEnabled() || isReaderClosedOrUninitialized(reader)) return;
		const typed = reader as ReaderLike;
		if (typed.type && typed.type !== 'pdf') return;
		const chromeDoc = ensureXrayDocument(eventDoc ?? getReaderDocument(reader));
		const prev = this.attached.get(reader);
		if (prev) {
			if (prev.btn?.isConnected && (!chromeDoc || prev.btn.ownerDocument === chromeDoc)) { if (chromeDoc) this.ensureInSidebarTablist(chromeDoc, prev.btn); return; }
			prev.dispose(); this.attached.delete(reader);
		}
		if (!chromeDoc) return;
		this.attached.set(reader, this.bindReaderChrome(reader, chromeDoc, toolbarAppend));
	}
	private ensureInSidebarTablist(chromeDoc: Document, btn: HTMLButtonElement): void {
		const tablist = findReaderSidebarTablist(chromeDoc);
		if (!tablist || btn.parentElement === tablist) return;
		const oldSec = btn.parentElement;
		btn.setAttribute('role', 'tab'); btn.tabIndex = -1; tablist.appendChild(btn);
		if (oldSec?.classList?.contains?.('section') && oldSec.childElementCount === 0) oldSec.remove();
	}
	private copyColorText(code: string, chromeDoc: Document): boolean {
		const clean = String(code || '').trim();
		if (!clean) return false;
		if (this.clipboard?.writePayload?.('', clean, true)) return true;
		const clipHelper = (globalThis as { Zotero?: { Utilities?: { Internal?: { copyTextToClipboard?: (t: string) => void } } } }).Zotero?.Utilities?.Internal?.copyTextToClipboard;
		if (typeof clipHelper === 'function') { try { clipHelper(clean); return true; } catch { /* fall through */ } }
		const navClip = chromeDoc.defaultView?.navigator?.clipboard;
		if (typeof navClip?.writeText === 'function') { void navClip.writeText(clean).catch(() => {}); return true; }
		return false;
	}
	private resolvePdfContext(reader: object): PdfCtx {
		const surface = getReaderPdfSurface(reader);
		if (!surface) return { attachmentID: 0, viewWin: null, pdfDoc: null };
		const viewWin = unwrapXray(surface.primaryWin as PdfViewerAppWindow);
		const rawApp = unwrapXray(viewWin?.PDFViewerApplication);
		const pdfDoc = unwrapXray(rawApp?.pdfDocument ?? null);
		return { attachmentID: surface.attachmentID, viewWin, pdfDoc };
	}
	private async waitForPdfContext(reader: object, signal: AbortSignal): Promise<PdfCtx> {
		for (let i = 0; i < 40; i++) {
			if (signal.aborted) return { attachmentID: 0, viewWin: null, pdfDoc: null };
			const ctx = this.resolvePdfContext(reader);
			if (ctx.pdfDoc) return ctx;
			await new Promise<void>((resolve) => setTimeout(resolve, 100));
		}
		return this.resolvePdfContext(reader);
	}
	private resolvePaperMeta(attachmentID: number): { attachmentID: number; itemID: number; paperTitle: string } {
		if (!(attachmentID > 0)) return { attachmentID: 0, itemID: 0, paperTitle: '' };
		try {
			const itemsApi = (globalThis as { Zotero?: { Items?: { get?: (id: number) => { parentItemID?: number; getField?: (f: string) => unknown } | null } } }).Zotero?.Items;
			const att = itemsApi?.get?.(attachmentID);
			const parentID = Number(att?.parentItemID || 0);
			const parent = parentID > 0 ? itemsApi?.get?.(parentID) : att;
			return { attachmentID, itemID: parentID || attachmentID, paperTitle: String(parent?.getField?.('title') || att?.getField?.('title') || '').trim() };
		} catch { return { attachmentID, itemID: attachmentID, paperTitle: '' }; }
	}
	private buildFallbackPageEntries(pdfDoc: PdfIndexDocLike, chromeDoc: Document): PdfFigureEntry[] {
		const total = Math.min(Math.max(0, Number(pdfDoc.numPages || 0)), 12);
		return Array.from({ length: total }, (_, i) => ({ id: `page:${i + 1}`, kind: 'figure' as const, label: tLocale(`第 ${i + 1} 页`, `Page ${i + 1}`, chromeDoc), caption: '', pageNumber: i + 1 }));
	}
	private bindReaderChrome(
		reader: object,
		chromeDoc: Document,
		toolbarAppend?: (...els: Element[]) => void,
	): { btn: HTMLButtonElement | null; dispose: () => void } {
		let returnToReading: (() => void) | null = null;
		let scanAbort: AbortController | null = null;
		let btn: HTMLButtonElement | null = null;
		const syncButton = (open: boolean) => {
			btn?.classList.toggle('active', open);
			btn?.setAttribute('aria-expanded', String(open));
			if (btn?.getAttribute('role') === 'tab') btn.setAttribute('aria-selected', String(open));
		};

		const navigateTo = (pageNumber: number, y?: number) => {
			const { viewWin } = this.resolvePdfContext(reader);
			const app = unwrapXray(viewWin?.PDFViewerApplication);
			if (app?.pdfViewer?.scrollPageIntoView) {
				try {
					const destArray = typeof y === 'number' ? [null, { name: 'XYZ' }, null, y + 36, null] : undefined;
					app.pdfViewer.scrollPageIntoView(cloneIntoWindow({ pageNumber, destArray }, viewWin));
					return;
				} catch { /* fall through */ }
			}
			try { (reader as ReaderLike).navigate?.({ pageIndex: Math.max(0, pageNumber - 1) }); }
			catch { if (app) app.page = pageNumber; }
		};

		let runScan = async (_forceRefresh = false) => {};
		const panel = new ColorPalettePanel(chromeDoc, {
			store: this.store,
			onJump: (entry) => {
				const { viewWin } = this.resolvePdfContext(reader);
				const app = unwrapXray(viewWin?.PDFViewerApplication);
				if (!returnToReading && typeof app?.page === 'number' && app.page > 0) {
					const page = app.page;
					const container = getReaderPdfSurface(reader)?.viewerContainer;
					const left = container?.scrollLeft ?? 0;
					const top = container?.scrollTop ?? 0;
					returnToReading = () => {
						if (container?.isConnected && getReaderPdfSurface(reader)?.viewerContainer === container) {
							container.scrollTo(left, top);
						} else navigateTo(page);
					};
				}
				navigateTo(entry.pageNumber, entry.y);
				panel.setCanReturn(Boolean(returnToReading));
			},
			onBack: () => { returnToReading?.(); returnToReading = null; panel.setCanReturn(false); },
			onRefresh: () => { void runScan(true); },
			onOpenLibrary: this.onOpenLibrary ? () => {
				const w = resolveReaderOwnerWindow(reader) || (globalThis as { Zotero?: { getMainWindow?: () => Window | null } }).Zotero?.getMainWindow?.();
				if (w) this.onOpenLibrary?.(w);
			} : undefined,
			onCopy: (code) => this.copyColorText(code, chromeDoc),
			onClose: () => { scanAbort?.abort(); syncButton(false); },
		});

		const onKeyDown = (ev: Event) => { if ((ev as KeyboardEvent).key === 'Escape' && panel.isOpen()) { ev.preventDefault(); ev.stopPropagation(); panel.hide(); btn?.focus?.(); } };
		const onClick = (ev: Event) => {
			if (!panel.isOpen()) return;
			const hit = (ev.target as Element | null)?.closest?.('button');
			if (hit?.id === 'sidebarToggle' || (hit && hit !== btn && hit.parentElement === findReaderSidebarTablist(chromeDoc))) panel.hide();
		};
		chromeDoc.addEventListener?.('keydown', onKeyDown, true);
		chromeDoc.addEventListener?.('click', onClick, true);

		let openingSidebar = false;
		runScan = async (forceRefresh = false) => {
			scanAbort?.abort();
			const controller = makeAbortController(chromeDoc.defaultView);
			scanAbort = controller;
			const sidebarToggle = chromeDoc.getElementById?.('sidebarToggle');
			if (!chromeDoc.getElementById?.('sidebarContent') && sidebarToggle) {
				openingSidebar = true;
				try {
					sidebarToggle.click();
					for (let i = 0; i < 20 && !controller.signal.aborted && !chromeDoc.getElementById('sidebarContent'); i++) {
						await new Promise<void>((resolve) => setTimeout(resolve, 20));
					}
				} finally { openingSidebar = false; }
			}
			if (controller.signal.aborted || !chromeDoc.getElementById?.('sidebarContent')) return;
			panel.setExtractConfig({
				algorithm: this.kernel.prefs.get('figureStudio.palette.algorithm') === 'chroma-weighted' ? 'chroma-weighted' : 'oklab',
				excludeEdgeMix: Boolean(this.kernel.prefs.get('figureStudio.palette.excludeEdgeMix')),
			});
			const quickCtx = this.resolvePdfContext(reader);
			if (!forceRefresh && quickCtx.attachmentID > 0 && panel.hasCachedResults(quickCtx.attachmentID)) {
				panel.reopenCached();
				syncButton(true);
				return;
			}
			panel.showLoading();
			syncButton(true);
			try {
				await Promise.all([this.store.ensureLoaded(), this.store.figures.ready()]);
				const { attachmentID, pdfDoc, viewWin } = await this.waitForPdfContext(reader, controller.signal);
				if (controller.signal.aborted) return;
				if (!pdfDoc) {
					panel.showError(tLocale('PDF 文档仍在加载，请稍后再试', 'PDF document is still loading, please retry', chromeDoc));
					return;
				}
				const labels = await waitForReaderPageLabels(reader, controller.signal);
				const allEntries = await extractPdfFiguresIndex(attachmentID, pdfDoc, controller.signal, labels);
				const figureEntries = allEntries.filter((e) => e.kind === 'figure');
				const targetEntries = figureEntries.length ? figureEntries : this.buildFallbackPageEntries(pdfDoc, chromeDoc);
				const renderer = viewWin && createReaderFigureThumbnailRenderer(viewWin, pdfDoc, { includePixels: true });
				if (!controller.signal.aborted) panel.setEntries(targetEntries, renderer || undefined, undefined, this.resolvePaperMeta(attachmentID), forceRefresh);
			} catch {
				if (!controller.signal.aborted) {
					panel.showError(tLocale('无法提取当前 PDF 插图配色', 'Unable to extract figure colors from this PDF', chromeDoc));
				}
			}
		};
		const togglePanel = async () => {
			if (openingSidebar) return;
			if (panel.isOpen()) { panel.hide(); return; }
			await runScan(false);
		};

		btn = mountColorPaletteButton(chromeDoc, () => { void togglePanel(); }, toolbarAppend);
		let obs: MutationObserver | null = null;
		const ownerWin = resolveReaderOwnerWindow(reader) as (Window & { MutationObserver?: typeof MutationObserver }) | null;
		const Obs = ownerWin?.MutationObserver || (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
		const root = chromeDoc.body || chromeDoc.documentElement;
		if (Obs && root) {
			try {
				obs = new Obs(() => {
					if (!this.active || !this.isEnabled()) return;
					panel.closeIfDetached();
					if (btn && btn.isConnected) this.ensureInSidebarTablist(chromeDoc, btn);
					else btn = mountColorPaletteButton(chromeDoc, () => { void togglePanel(); });
					syncButton(panel.isOpen());
				});
				obs.observe(root, { childList: true, subtree: true });
			} catch { obs = null; }
		}
		return {
			get btn() { return btn; },
			dispose: () => {
				obs?.disconnect(); scanAbort?.abort();
				chromeDoc.removeEventListener?.('keydown', onKeyDown, true);
				chromeDoc.removeEventListener?.('click', onClick, true);
				const sec = btn?.parentElement;
				btn?.remove();
				if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
				panel.dispose();
			},
		};
	}
	private registerToolbarHook(): void {
		if (this.unregisterToolbar || !this.kernel.notifier) return;
		const readerApi = (globalThis as {
			Zotero?: { Reader?: {
				registerEventListener?: (ev: string, fn: (e: { reader?: object; doc?: Document; append?: (...els: Element[]) => void }) => void, id: string) => void;
				unregisterEventListener?: (ev: string, fn: (e: { reader?: object }) => void) => void;
			} };
		}).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;
		const handler = (event: { reader?: object; doc?: Document; append?: (...els: Element[]) => void }) => {
			if (!this.active || !this.isEnabled() || !event?.reader) return;
			this.attachReader(event.reader, event.append, event.doc);
		};
		try {
			readerApi.registerEventListener('renderToolbar', handler, this.kernel.info.id);
			this.unregisterToolbar = () => { try { readerApi.unregisterEventListener?.('renderToolbar', handler); } catch { /* ignore */ } };
		} catch { this.unregisterToolbar = null; }
	}
	private scanOpenReaders(): void {
		scanPendingReaders(
			this.pendingReaders,
			() => this.active && this.isEnabled(),
			(doc) => Boolean(doc.querySelector?.('.toolbar') || findReaderSidebarTablist(doc)),
			(reader) => { this.attachReader(reader); },
		);
	}
	private pruneClosed(): void {
		for (const [reader, entry] of [...this.attached.entries()]) {
			if (isReaderClosedOrUninitialized(reader)) { entry.dispose(); this.attached.delete(reader); }
		}
	}
}
