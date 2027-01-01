import {
	applyStatusMessage, type CompareBarUI, type CompareState, createXhtmlEl as el,
} from './pdf-preview-ui.ts';
import { renderPageToCanvas, type PdfAttachmentEntry, type PdfDocumentProxy } from './pdf-renderer.ts';

export interface PageSlot {
	pageNumber: number;
	card: HTMLDivElement;
	canvas: HTMLCanvasElement;
	renderedZoom: number | null;
	rendering: boolean;
	renderToken: number;
	lastHeight: number;
	cancelTask?: () => void;
}

export interface PreviewState {
	doc: Document;
	win: Window;
	body: HTMLElement;
	root: HTMLDivElement;
	owner?: Element | null;
	customSection: Element | null;
	collapsible: Element | null;
	setSectionSummary?: (summary: string) => void;
	item: any | null;
	ownerID: number;
	attIdsKey: string;
	attachment: any | null;
	attachments: PdfAttachmentEntry[];
	pageByAttachment: Map<number, number>;
	pdfDoc: PdfDocumentProxy | null;
	loading: boolean;
	generation: number;
	fullActive: boolean;
	zoom: number;
	currentPage: number;
	numPages: number;
	lastWidth: number;
	resizeTimer: number | null;
	loadTimer?: ReturnType<typeof setTimeout> | null;
	lastSwitchAt?: number;
	resizeObserver: ResizeObserver | null;
	slots: PageSlot[];
	observer: IntersectionObserver | null;
	statusEl: HTMLDivElement;
	pageLabel: HTMLSpanElement;
	zoomLabel: HTMLButtonElement;
	prevBtn: HTMLButtonElement;
	nextBtn: HTMLButtonElement;
	openBtn: HTMLButtonElement;
	attSelect: HTMLSelectElement;
	viewportEl: HTMLDivElement;
	compare: CompareState;
	compareUI: CompareBarUI;
}

export function syncPreviewControls(state: PreviewState): void {
	const hasDoc = state.numPages > 0;
	const pageText = hasDoc ? `${state.currentPage} / ${state.numPages}` : '0 / 0';
	state.pageLabel.textContent = pageText;
	state.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
	const attID = Number(state.attachment?.id) || 0;
	const attIdx = attID > 0 ? state.attachments.findIndex((e) => e.id === attID) : -1;
	const summaryText = hasDoc
		? (state.attachments.length > 1 && attIdx >= 0 ? `PDF ${attIdx + 1}/${state.attachments.length} · ${pageText}` : pageText)
		: '';
	state.setSectionSummary?.(summaryText);
	state.prevBtn.disabled = !hasDoc || state.currentPage <= 1;
	state.nextBtn.disabled = !hasDoc || state.currentPage >= state.numPages;
	state.openBtn.disabled = !state.attachment;
}

const activeSlotRenders = new WeakMap<PageSlot, Promise<void>>();

// Only visited pages can own a raster or render task. Each document gets a
// distinct slots array, so late cleanup cannot touch a replacement document.
const activePages = new WeakMap<PageSlot[], Set<PageSlot>>();

// Untouched cards start with zero-sized canvases. Detaching the viewport
// removes their DOM without resetting thousands of empty canvas contexts.
export function releasePreviewPages(slots: PageSlot[]): void {
	const pages = activePages.get(slots);
	if (!pages) return;
	activePages.delete(slots);
	for (const slot of pages) releasePage(slot);
}

function releasePage(slot: PageSlot): void {
	slot.renderToken++;
	const cancel = slot.cancelTask;
	slot.cancelTask = undefined;
	slot.rendering = false;
	slot.renderedZoom = null;
	cancel?.();
	if (slot.canvas.width) slot.canvas.width = 0;
	if (slot.canvas.height) slot.canvas.height = 0;
	slot.card.setAttribute('data-unrendered', 'true');
	if (slot.lastHeight > 0) {
		// A known page must not grow back to the generic paper aspect ratio.
		// Preserve its rendered extent (including the card's two 1px borders).
		slot.card.style.aspectRatio = 'auto';
		slot.card.style.minBlockSize = (slot.lastHeight + 2) + 'px';
	}
}

export function evictDistantPageCanvases(slots: PageSlot[], page: number, radius = 8): void {
	if (slots.length <= 14) return;
	const pages = activePages.get(slots);
	if (!pages) return;
	for (const slot of pages) {
		if (Math.abs(slot.pageNumber - page) <= radius) continue;
		pages.delete(slot);
		releasePage(slot);
	}
}

export async function renderPageSlot(
	state: PreviewState,
	slot: PageSlot,
	gen: number,
	onError: (err: unknown) => void,
): Promise<void> {
	if (!state.pdfDoc || state.generation !== gen || slot.rendering || slot.renderedZoom === state.zoom) return;
	let pages = activePages.get(state.slots);
	if (!pages) activePages.set(state.slots, pages = new Set());
	pages.add(slot);
	slot.rendering = true;
	const token = ++slot.renderToken;
	const prev = activeSlotRenders.get(slot);
	const task = (async () => {
		if (prev) await prev.catch(() => {});
		if (!state.pdfDoc || state.generation !== gen || slot.renderToken !== token) return;
		try {
			const w = Math.max(180, (state.viewportEl.clientWidth || state.body.clientWidth || 260) - 2);
			state.lastWidth = state.viewportEl.clientWidth || state.body.clientWidth || state.lastWidth;
			const m = await renderPageToCanvas(
				state.pdfDoc,
				slot.pageNumber,
				slot.canvas,
				w,
				state.zoom,
				state.win.devicePixelRatio || 1,
				() => state.generation !== gen || slot.renderToken !== token,
				(c) => { slot.cancelTask = c; },
			);
			if (state.generation === gen && slot.renderToken === token && m.height > 0) {
				slot.lastHeight = m.height;
				slot.card.removeAttribute('data-unrendered');
				slot.card.style.minBlockSize = '0';
				slot.renderedZoom = state.zoom;
			}
		} catch (error) {
			if (state.generation === gen && slot.renderToken === token) onError(error);
		} finally {
			if (slot.renderToken === token) {
				slot.rendering = false;
				slot.cancelTask = undefined;
			}
		}
	})();
	activeSlotRenders.set(slot, task);
	await task;
}

export function invalidateVisibleSlots(state: PreviewState, onError: (err: unknown) => void): void {
	const startIdx = Math.max(0, state.currentPage - 2);
	const endIdx = Math.min(state.slots.length, Math.max(2, state.currentPage + 1));
	const pages = activePages.get(state.slots);
	if (pages) {
		for (const slot of pages) {
			if (slot.pageNumber <= startIdx || slot.pageNumber > endIdx) {
				pages.delete(slot);
				releasePage(slot);
				continue;
			}
			slot.renderToken++;
			slot.cancelTask?.();
			slot.cancelTask = undefined;
			slot.rendering = false;
			slot.renderedZoom = null;
		}
	}
	for (let i = startIdx; i < endIdx; i++) {
		void renderPageSlot(state, state.slots[i], state.generation, onError);
	}
}

export function jumpToPreviewPage(state: PreviewState, pageNumber: number, onError: (err: unknown) => void): void {
	if (!state.numPages) return;
	const target = Math.max(1, Math.min(state.numPages, pageNumber));
	state.currentPage = target;
	const attID = Number(state.attachment?.id) || 0;
	if (attID > 0) state.pageByAttachment.set(attID, target);
	syncPreviewControls(state);
	const slot = state.slots[target - 1];
	if (!slot) return;
	// Recycle before measuring: previous cards can change height during eviction.
	evictDistantPageCanvases(state.slots, target);
	state.viewportEl.scrollTop = Math.max(0, slot.card.offsetTop - (state.slots[0]?.card.offsetTop || 0));
	void renderPageSlot(state, slot, state.generation, onError);
}

export function buildPreviewSlots(
	state: PreviewState,
	gen: number,
	onError: (err: unknown) => void,
): void {
	state.viewportEl.textContent = '';
	state.slots = [];
	const frag = state.doc.createDocumentFragment();
	for (let p = 1; p <= state.numPages; p++) {
		const card = el(state.doc, 'div');
		card.className = 'ztf-pdf-page-card';
		card.setAttribute('data-unrendered', 'true');
		card.setAttribute('data-page-number', String(p));
		const canvas = el(state.doc, 'canvas');
		canvas.className = 'ztf-pdf-canvas';
		canvas.width = canvas.height = 0;
		const badge = el(state.doc, 'span');
		badge.className = 'ztf-pdf-page-badge';
		badge.textContent = String(p);
		card.append(canvas, badge);
		frag.append(card);
		state.slots.push({ pageNumber: p, card, canvas, renderedZoom: null, rendering: false, renderToken: 0, lastHeight: 0 });
	}
	state.viewportEl.append(frag);
	const Observer = (state.win as Window & typeof globalThis).IntersectionObserver;
	if (Observer) {
		const slotByCard = new Map<Element, PageSlot>(state.slots.map((s) => [s.card, s]));
		state.observer = new Observer((entries) => {
			if (state.generation !== gen) return;
			for (const entry of entries) {
				if (entry.isIntersecting) {
					const slot = slotByCard.get(entry.target);
					if (slot) {
						void renderPageSlot(state, slot, gen, onError);
						evictDistantPageCanvases(state.slots, slot.pageNumber, 6);
					}
				}
			}
		}, { root: state.viewportEl, rootMargin: '220px 0px', threshold: 0.01 });
		for (const slot of state.slots) state.observer.observe(slot.card);
	}
	// Warm the remembered page and its neighbour without rasterizing distant pages.
	const start = Math.max(0, state.currentPage - 1);
	for (let i = start; i < Math.min(start + 2, state.slots.length); i++) {
		void renderPageSlot(state, state.slots[i], gen, onError);
	}
}

/** Cards are laid out in page order. Prefer the earlier page at an exact midpoint. */
export function nearestPreviewPage(slots: readonly PageSlot[], top: number): number {
	let low = 0;
	let high = slots.length - 1;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		if (slots[mid].card.offsetTop < top) low = mid + 1;
		else high = mid;
	}
	if (low > 0 && top - slots[low - 1].card.offsetTop <= slots[low].card.offsetTop - top) low--;
	return slots[low].pageNumber;
}

export { applyStatusMessage };
