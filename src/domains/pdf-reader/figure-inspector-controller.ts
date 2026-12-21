import { createFigureNavigation } from '../../services/host/reader-figure-navigation.ts';
import type { ImagesPort } from '../../kernel/domain-ports.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../kernel/types.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';
import {
	ensureXrayDocument,
	getReaderDocument,
	isReaderClosedOrUninitialized,
	resolveReaderOwnerWindow,
	scanPendingReaders,
	waitForReaderPageLabels,
} from '../../services/host/host-queries.ts';
import { applyReaderLabels, type PdfIndexDocLike } from '../../services/pdf-figures/figure-index-extract.ts';
import {
	canUseFigureLibrary,
	createInspectorPreviewRenderer,
	extractInspectorFigures,
	toggleInspectorFigureBookmark,
	waitForReaderPdfContext,
	type PdfViewerAppWindow,
} from './figure-inspector-bookmarks.ts';
import {
	FIG_INSPECTOR_BTN_CLASS,
	FigureInspectorPanel,
	findReaderSidebarTablist,
	mountFigureInspectorButton,
} from './figure-inspector-panel.ts';

export { FIG_INSPECTOR_BTN_CLASS };

interface ReaderLike {
	type?: string;
}

interface AttachedInspectorEntry {
	btn: HTMLButtonElement | null;
	refreshLibrary: () => void;
	reloadExtract: () => void;
	dispose: () => void;
}

export class ReaderFigureInspectorController {
	private readonly kernel: PluginKernel;
	private readonly attached = new Map<object, AttachedInspectorEntry>();
	private readonly pendingReaders = new Set<object>();
	private notifierSub: Disposable | null = null;
	private unregisterToolbar: Disposable | null = null;
	private bookmarkSub: Disposable | null = null;
	private subscribedPort: ImagesPort | null = null;
	private active = false;

	constructor(kernel: PluginKernel) { this.kernel = kernel; }
	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('modules.images.enable') && this.kernel.prefs.get('visualNotes.figureInspector.enable'));
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.registerToolbarHook();
		this.ensureBookmarkSubscription();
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
		this.bookmarkSub?.(); this.bookmarkSub = null;
		this.subscribedPort = null;
		this.pendingReaders.clear();
		for (const entry of [...this.attached.values()]) entry.dispose();
		this.attached.clear();
	}

	syncFigureLibraryState(): void {
		this.ensureBookmarkSubscription();
		for (const entry of this.attached.values()) entry.refreshLibrary();
	}

	syncExtractConfig(): void {
		if (!this.active || !this.isEnabled()) return;
		for (const entry of this.attached.values()) entry.reloadExtract();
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
		try { this.attachToDocument(reader, toolbarAppend, eventDoc); }
		catch (err) { this.kernel.logger.error('figure-inspector:attach', err); }
	}

	private ensureBookmarkSubscription(): void {
		const port = this.kernel.ports?.get?.('images') ?? null;
		if (port === this.subscribedPort) return;
		this.bookmarkSub?.();
		this.bookmarkSub = null;
		this.subscribedPort = null;
		if (!port || typeof port.subscribeFigureBookmarks !== 'function') return;
		this.subscribedPort = port;
		this.bookmarkSub = port.subscribeFigureBookmarks(() => {
			for (const entry of this.attached.values()) entry.refreshLibrary();
		});
	}

	private attachToDocument(reader: object, toolbarAppend?: (...els: Element[]) => void, eventDoc?: Document): void {
		if (!this.active || !this.isEnabled() || isReaderClosedOrUninitialized(reader)) return;
		const typed = reader as ReaderLike;
		if (typed.type && typed.type !== 'pdf') return;
		const chromeDoc = ensureXrayDocument(eventDoc ?? getReaderDocument(reader));
		const prev = this.attached.get(reader);
		if (prev) {
			if (prev.btn?.isConnected && (!chromeDoc || prev.btn.ownerDocument === chromeDoc)) {
				if (chromeDoc) this.ensureInSidebarTablist(chromeDoc, prev.btn);
				return;
			}
			prev.dispose();
			this.attached.delete(reader);
		}
		if (!chromeDoc) return;
		this.ensureBookmarkSubscription();
		this.attached.set(reader, this.bindReaderChrome(reader, chromeDoc, toolbarAppend));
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
	): AttachedInspectorEntry {
		const navigation = createFigureNavigation(reader);
		let scanAbort: AbortController | null = null;
		let btn: HTMLButtonElement | null = null;
		let currentAttachmentID = 0;
		let currentViewWin: PdfViewerAppWindow | null = null;
		let currentPdfDoc: PdfIndexDocLike | null = null;
		const syncButton = (open: boolean) => {
			btn?.classList.toggle('active', open);
			btn?.setAttribute('aria-expanded', String(open));
			if (btn?.getAttribute('role') === 'tab') btn.setAttribute('aria-selected', String(open));
		};

		const panel = new FigureInspectorPanel(chromeDoc, {
			onJump: (entry) => { panel.setCanReturn(navigation.jump(entry)); },
			onBack: () => { navigation.back(); panel.setCanReturn(false); },
			onClose: () => { navigation.cancel(); scanAbort?.abort(); syncButton(false); },
			canOpenLibrary: () => canUseFigureLibrary(this.kernel),
			onOpenLibrary: () => {
				const openFig = this.kernel.ports?.get?.('images')?.openFigureLibrary;
				if (!openFig || !canUseFigureLibrary(this.kernel)) return;
				const mainWin = (globalThis as { Zotero?: { getMainWindow?: () => Window | null } }).Zotero?.getMainWindow?.() ?? undefined;
				openFig(mainWin);
			},
			getLibraryCount: () => this.kernel.ports?.get?.('images')?.getFigureBookmarkCount?.() ?? 0,
			canBookmark: () => canUseFigureLibrary(this.kernel) && Boolean(this.kernel.ports?.get?.('images')?.toggleFigureBookmark),
			isBookmarked: (entry) => Boolean(
				currentAttachmentID
				&& this.kernel.ports?.get?.('images')?.isFigureBookmarked?.({
					attachmentID: currentAttachmentID,
					page: entry.pageNumber,
					figure: entry.label,
				}),
			),
			onToggleBookmark: (entry, cachedThumb) => toggleInspectorFigureBookmark(this.kernel, entry, {
				attachmentID: currentAttachmentID,
				viewWin: currentViewWin,
				pdfDoc: currentPdfDoc,
				cachedThumb,
				chromeDoc,
			}),
		});

		const onKeyDown = (ev: Event) => {
			if ((ev as KeyboardEvent).key === 'Escape' && panel.isOpen()) {
				ev.preventDefault(); ev.stopPropagation();
				panel.hide(); btn?.focus?.();
			}
		};
		const onClick = (ev: Event) => {
			if (!panel.isOpen()) return;
			const hit = (ev.target as Element | null)?.closest?.('button');
			if (hit?.id === 'sidebarToggle' || (hit && hit !== btn && hit.parentElement === findReaderSidebarTablist(chromeDoc))) {
				panel.hide();
			}
		};
		chromeDoc.addEventListener?.('keydown', onKeyDown, true);
		chromeDoc.addEventListener?.('click', onClick, true);

		let openingSidebar = false;
		const loadEntries = async (showLoadingState: boolean) => {
			scanAbort?.abort();
			const controller = makeAbortController(chromeDoc.defaultView);
			scanAbort = controller;
			if (showLoadingState) panel.showLoading();
			syncButton(true);
			try {
				const { attachmentID, pdfDoc, viewWin } = await waitForReaderPdfContext(reader, controller.signal);
				if (controller.signal.aborted) return;
				currentAttachmentID = attachmentID;
				currentViewWin = viewWin;
				currentPdfDoc = pdfDoc;
				if (!pdfDoc) {
					panel.showError(tLocale('PDF 文档仍在加载，请稍后再试', 'PDF document is still loading, please retry', chromeDoc));
					return;
				}
				const renderer = createInspectorPreviewRenderer(this.kernel, viewWin, pdfDoc);
				const labels = waitForReaderPageLabels(reader, controller.signal).catch(() => undefined);
				const entries = await extractInspectorFigures(this.kernel, attachmentID, pdfDoc, controller.signal, (partial) => {
					if (!controller.signal.aborted) panel.setEntries(partial, renderer, true);
				});
				if (controller.signal.aborted) return;
				panel.setEntries(entries, renderer);
				const labeled = applyReaderLabels(entries, await labels);
				if (labeled !== entries && !controller.signal.aborted) panel.setEntries(labeled, renderer);
			} catch {
				if (!controller.signal.aborted) {
					panel.showError(tLocale('无法读取当前 PDF 图表目录', 'Unable to extract figures from this PDF', chromeDoc));
				}
			}
		};
		const togglePanel = async () => {
			if (openingSidebar) return;
			if (panel.isOpen()) { panel.hide(); return; }
			const sidebarToggle = chromeDoc.getElementById?.('sidebarToggle');
			if (!chromeDoc.getElementById?.('sidebarContent') && sidebarToggle) {
				openingSidebar = true;
				try {
					sidebarToggle.click();
					for (let i = 0; i < 20 && !chromeDoc.getElementById('sidebarContent'); i++) {
						await new Promise<void>((resolve) => setTimeout(resolve, 20));
					}
				} finally { openingSidebar = false; }
			}
			if (!chromeDoc.getElementById?.('sidebarContent')) return;
			await loadEntries(true);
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
					panel.closeIfDetached();
					if (btn && btn.isConnected) this.ensureInSidebarTablist(chromeDoc, btn);
					else btn = mountFigureInspectorButton(chromeDoc, () => { void togglePanel(); });
					syncButton(panel.isOpen());
				});
				obs.observe(root, { childList: true, subtree: true });
			} catch { obs = null; }
		}
		return {
			get btn() { return btn; },
			refreshLibrary: () => { panel.refreshLibraryState(); },
			reloadExtract: () => { if (panel.isOpen()) void loadEntries(false); },
			dispose: () => {
				navigation.cancel(); obs?.disconnect(); scanAbort?.abort();
				chromeDoc.removeEventListener?.('keydown', onKeyDown, true);
				chromeDoc.removeEventListener?.('click', onClick, true);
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
			this.unregisterToolbar = () => {
				try { readerApi.unregisterEventListener?.('renderToolbar', handler); } catch { /* ignore */ }
			};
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
