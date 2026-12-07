import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import {
	ensureXrayDocument,
	getReaderDocument,
	isReaderClosedOrUninitialized,
	resolveReaderOwnerWindow,
	scanPendingReaders,
	unwrapXray,
} from '../../../services/host/host-queries.ts';
import { getReaderPdfSurface, type ReaderPdfSurface } from '../../../services/host/reader-margin-adapter.ts';
import { openLibraryItem } from '../../../services/open-library-item.ts';
import { makeAbortController } from '../../../services/pdf-cover-queue.ts';
import { CitationPreviewCard } from './citation-preview-card.ts';
import {
	extractReferenceEntryAtDestination,
	extractReferenceQueryFromLink,
	isLikelyCitationLink,
	type PdfDocLike,
} from './citation-preview-extract.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const POPUP_PREVIEW_BTN_CLASS = 'zbf-popup-cite-preview-btn';
const LINK_SELECTOR = 'section.linkAnnotation a, a.internalLink, a[href*="doi.org"], a[href*="arxiv.org"]';

interface PdfViewerWindow extends Window {
	PDFViewerApplication?: {
		pdfDocument?: PdfDocLike;
	};
}

export class ReaderCitationPreviewController {
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly attached = new Map<object, () => void>();
	private readonly pendingReaders = new Set<object>();
	private readonly retryTimers = new Map<object, ReturnType<typeof setTimeout>>();
	private notifierSub: Disposable | null = null;
	private unregisterToolbar: Disposable | null = null;
	private active = false;

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService) {
		this.kernel = kernel;
		this.clipboard = clipboard;
	}

	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.citationPreview.enable'));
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
		for (const timer of this.retryTimers.values()) clearTimeout(timer);
		this.retryTimers.clear();
		for (const dispose of [...this.attached.values()]) dispose();
		this.attached.clear();
	}

	sync(): void {
		if (!this.active) return;
		if (!this.isEnabled()) {
			this.pendingReaders.clear();
			for (const timer of this.retryTimers.values()) clearTimeout(timer);
			this.retryTimers.clear();
			for (const dispose of [...this.attached.values()]) dispose();
			this.attached.clear();
			return;
		}
		this.pruneClosed();
		this.scanOpenReaders();
	}

	attachReader(reader: object, attempt = 0): void {
		if (!this.active || !this.isEnabled() || this.attached.has(reader) || isReaderClosedOrUninitialized(reader)) return;
		const surface = getReaderPdfSurface(reader);
		if (!surface) {
			if (attempt < 10 && !this.retryTimers.has(reader)) {
				const timer = setTimeout(() => {
					this.retryTimers.delete(reader);
					this.attachReader(reader, attempt + 1);
				}, 180);
				this.retryTimers.set(reader, timer);
			}
			return;
		}
		const pendingTimer = this.retryTimers.get(reader);
		if (pendingTimer !== undefined) {
			clearTimeout(pendingTimer);
			this.retryTimers.delete(reader);
		}
		const chromeDoc = ensureXrayDocument(getReaderDocument(reader));
		const dispose = this.bindSurface(surface, chromeDoc);
		this.attached.set(reader, dispose);
	}

	private bindSurface(surface: ReaderPdfSurface, chromeDoc: Document | null): () => void {
		const doc = surface.primaryDoc;
		const card = new CitationPreviewCard(doc, {
			onOpenPdf: (itemID) => {
				const wsPort = this.kernel.ports.get('workspace');
				if (wsPort) {
					void wsPort.focusOrOpenItem({ itemID });
				} else {
					const mainWin = (globalThis as { Zotero?: { getMainWindow?: () => Window } }).Zotero?.getMainWindow?.();
					if (mainWin) void openLibraryItem(itemID, mainWin);
				}
			},
			onLocateLibrary: (itemID) => {
				const mainWin = (globalThis as { Zotero?: { getMainWindow?: () => Window } }).Zotero?.getMainWindow?.();
				if (mainWin) void openLibraryItem(itemID, mainWin, this.kernel.ports.get('workspace'));
			},
			onCopyCitation: (item) => {
				if (this.clipboard) void this.clipboard.copyItems([item], { source: 'tab-menu' });
			},
			onCopyText: (text) => {
				this.clipboard?.writePayload('', text, true);
			},
		});

		let hoverTimer: ReturnType<typeof setTimeout> | null = null;
		let hideTimer: ReturnType<typeof setTimeout> | null = null;
		let lookupAbort: AbortController | null = null;
		let activeLink: Element | null = null;

		const clearTimers = () => {
			if (hoverTimer !== null) { clearTimeout(hoverTimer); hoverTimer = null; }
			if (hideTimer !== null) { clearTimeout(hideTimer); hideTimer = null; }
		};

		const runPreview = async (
			anchorRect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>,
			rawQuery: string,
			destName?: string,
		) => {
			lookupAbort?.abort();
			const controller = makeAbortController(doc.defaultView);
			lookupAbort = controller;

			let query = rawQuery;
			if (!query && destName) {
				card.showLoading(anchorRect, '');
				const viewWin = unwrapXray(surface.primaryWin as PdfViewerWindow);
				const app = unwrapXray(viewWin?.PDFViewerApplication);
				const pdfDoc = unwrapXray(app?.pdfDocument);
				query = await extractReferenceEntryAtDestination(pdfDoc, destName);
				if (controller.signal.aborted) return;
			}
			if (!query) {
				card.hide();
				return;
			}

			card.showLoading(anchorRect, query);
			const inspector = this.kernel.ports.get('inspector');
			if (!inspector?.lookupCitation) {
				card.showResult(anchorRect, query, []);
				return;
			}
			try {
				const res = await inspector.lookupCitation(query, {
					libraryID: surface.libraryID,
					signal: controller.signal,
				});
				if (controller.signal.aborted) return;
				card.showResult(anchorRect, query, res.candidates);
			} catch {
				if (!controller.signal.aborted) card.showResult(anchorRect, query, []);
			}
		};

		const onMouseOver = (ev: Event) => {
			const target = ev.target as Element | null;
			const link = target?.closest?.(LINK_SELECTOR) ?? null;
			if (!link || link === activeLink) return;
			const href = link.getAttribute('href') || '';
			const linkText = link.textContent || '';
			if (!isLikelyCitationLink(href, linkText)) return;
			clearTimers();
			activeLink = link;
			hoverTimer = setTimeout(() => {
				hoverTimer = null;
				const parsed = extractReferenceQueryFromLink(href, linkText);
				const query = parsed.kind === 'internal' ? '' : parsed.query;
				const rect = link.getBoundingClientRect();
				void runPreview(rect, query, parsed.destName);
			}, 240);
		};

		const onMouseOut = (ev: Event) => {
			const me = ev as MouseEvent;
			const target = me.target as Element | null;
			const link = target?.closest?.(LINK_SELECTOR) ?? null;
			if (!link || link !== activeLink) return;
			const rel = me.relatedTarget as Node | null;
			if (rel && link.contains(rel)) return;
			activeLink = null;
			if (hoverTimer !== null) { clearTimeout(hoverTimer); hoverTimer = null; }
			hideTimer = setTimeout(() => {
				hideTimer = null;
				if (!card.isPointerInside()) card.hide();
			}, 260);
		};

		const onKeyDown = (ev: Event) => {
			if ((ev as KeyboardEvent).key === 'Escape' && card.isOpen()) {
				ev.stopPropagation();
				lookupAbort?.abort();
				card.hide();
			}
		};

		const onPointerDown = (ev: Event) => {
			if (!card.isOpen()) return;
			const target = ev.target as Node | null;
			const cardEl = doc.getElementById('zbf-cite-preview-card');
			if (cardEl && target && cardEl.contains(target)) return;
			card.hide();
		};

		doc.addEventListener('mouseover', onMouseOver, true);
		doc.addEventListener('mouseout', onMouseOut, true);
		doc.addEventListener('keydown', onKeyDown, true);
		doc.addEventListener('pointerdown', onPointerDown, true);

		const disposePopupBtn = this.bindSelectionPopupButton(surface.reader, chromeDoc, surface, (rect, text) => {
			void runPreview(rect, text);
		});

		return () => {
			clearTimers();
			lookupAbort?.abort();
			doc.removeEventListener('mouseover', onMouseOver, true);
			doc.removeEventListener('mouseout', onMouseOut, true);
			doc.removeEventListener('keydown', onKeyDown, true);
			doc.removeEventListener('pointerdown', onPointerDown, true);
			disposePopupBtn();
			card.hide();
		};
	}

	private bindSelectionPopupButton(
		reader: object,
		chromeDoc: Document | null,
		surface: ReaderPdfSurface,
		onTrigger: (rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>, selectedText: string) => void,
	): () => void {
		if (!chromeDoc) return () => {};
		const ownerWin = resolveReaderOwnerWindow(reader) as (Window & { MutationObserver?: typeof MutationObserver }) | null;
		const Obs = ownerWin?.MutationObserver
			|| (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
		const root = chromeDoc.body || chromeDoc.documentElement;
		if (!Obs || !root) return () => {};

		const decorate = () => {
			const popup = chromeDoc.querySelector?.('.selection-popup');
			if (!popup || popup.querySelector?.(`.${POPUP_PREVIEW_BTN_CLASS}`)) return;
			const row = popup.querySelector?.('.buttons') || popup;
			const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			btn.type = 'button';
			btn.className = `button ${POPUP_PREVIEW_BTN_CLASS}`;
			btn.title = tLocale('预览引文并匹配本地文献库', 'Preview citation & match local library', chromeDoc);
			btn.textContent = tLocale('引文', 'Cite', chromeDoc);
			btn.style.cssText = 'font-size:11.5px;font-weight:600;padding:2px 7px;border-radius:5px;margin-inline-start:2px;cursor:pointer;';
			btn.addEventListener('click', (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				const sel = surface.primaryWin.getSelection?.()?.toString().replace(/\s+/g, ' ').trim() || '';
				if (!sel) return;
				const range = surface.primaryWin.getSelection?.()?.rangeCount
					? surface.primaryWin.getSelection()?.getRangeAt(0)
					: null;
				const rect = range?.getBoundingClientRect?.() || btn.getBoundingClientRect();
				onTrigger(rect, sel);
			});
			row.appendChild(btn);
		};

		decorate();
		let obs: MutationObserver | null = null;
		try {
			obs = new Obs(() => { decorate(); });
			obs.observe(root, { childList: true, subtree: true });
		} catch {
			obs = null;
		}
		return () => {
			obs?.disconnect();
			chromeDoc.querySelectorAll?.(`.${POPUP_PREVIEW_BTN_CLASS}`).forEach((el) => el.remove());
		};
	}

	private registerToolbarHook(): void {
		if (this.unregisterToolbar || !this.kernel.notifier) return;
		const readerApi = (globalThis as {
			Zotero?: {
				Reader?: {
					registerEventListener?: (ev: string, fn: (e: { reader?: object }) => void, id: string) => void;
					unregisterEventListener?: (ev: string, fn: (e: { reader?: object }) => void) => void;
				};
			};
		}).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;
		const handler = (event: { reader?: object }) => {
			if (!this.active || !this.isEnabled() || !event?.reader) return;
			this.attachReader(event.reader);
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
			(doc) => Boolean(doc.querySelector?.('.toolbar')),
			(reader) => {
				this.attachReader(reader);
			},
		);
	}

	private pruneClosed(): void {
		for (const [reader, dispose] of [...this.attached.entries()]) {
			if (isReaderClosedOrUninitialized(reader)) {
				dispose();
				this.attached.delete(reader);
			}
		}
	}
}
