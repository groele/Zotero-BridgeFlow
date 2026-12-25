import { createTocEnhancer } from './gallery-toc.ts';
import type { GalleryCardModel } from './gallery-board-helpers.ts';
import type { TocOptions } from '../../../services/toc-service.ts';
import { galleryCover, watchCovers, type CoverPreview } from '../../../services/gallery-figure-covers.ts';
import { createCoverPicker } from './gallery-cover-picker.ts';
import {
	rejectGalleryPdfCover,
	makeAbortController,
	notifyGalleryCoverScroll,
} from '../../../services/pdf-cover-service.ts';
import { insertInMainToolbarSlot } from '../../../services/main-toolbar-slot.ts';
import { createToolbarArt } from './gallery-icons.ts';
import { galEl } from './gallery-styles.ts';

const MAX_BLOB_COVER_URLS = 320;
const coverBlobPools = new WeakMap<Window, Map<string, { sourceUrl: string; blobUrl: string }>>();

function resolveCoverRenderSrc(doc: Document, key: string, dataUrl: string): string {
	const win = doc.defaultView as (Window & { URL?: typeof URL; Blob?: typeof Blob; atob?: (s: string) => string }) | null;
	if (!win?.URL?.createObjectURL || typeof win.Blob !== 'function' || typeof win.atob !== 'function' || !dataUrl.startsWith('data:image/jpeg;base64,')) {
		return dataUrl;
	}
	let pool = coverBlobPools.get(win);
	if (!pool) {
		pool = new Map();
		coverBlobPools.set(win, pool);
		win.addEventListener?.('unload', () => {
			for (const entry of pool!.values()) { try { win.URL!.revokeObjectURL(entry.blobUrl); } catch { /* ignore */ } }
			pool!.clear();
		}, { once: true });
	}
	const hit = pool.get(key);
	if (hit && hit.sourceUrl === dataUrl) {
		pool.delete(key);
		pool.set(key, hit);
		return hit.blobUrl;
	}
	if (hit) { try { win.URL.revokeObjectURL(hit.blobUrl); } catch { /* ignore */ } pool.delete(key); }
	try {
		const bin = win.atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		const blobUrl = win.URL.createObjectURL(new win.Blob([bytes], { type: 'image/jpeg' }));
		while (pool.size >= MAX_BLOB_COVER_URLS) {
			const oldestKey = pool.keys().next().value;
			if (!oldestKey) break;
			const old = pool.get(oldestKey);
			if (old) { try { win.URL.revokeObjectURL(old.blobUrl); } catch { /* ignore */ } }
			pool.delete(oldestKey);
		}
		pool.set(key, { sourceUrl: dataUrl, blobUrl });
		return blobUrl;
	} catch {
		return dataUrl;
	}
}

export function createViewportCoverHydrator(viewport: HTMLElement, doc: Document, mode = 'page', manual = false, zh = false,
	toc?: TocOptions, models: readonly GalleryCardModel[] = []) {
	const extra = toc && createTocEnhancer(viewport, doc, toc, zh, manual, models);
	const picker = createCoverPicker(doc, zh, mode);
	const tasks = new Map<HTMLElement, AbortController>();
	const tracked = new Set<HTMLElement>();
	const priorities = new WeakMap<HTMLElement, number>();
	let disposed = false;
	let observer: IntersectionObserver | null = null;

	const cancelCard = (card: HTMLElement) => {
		const ctrl = tasks.get(card);
		if (ctrl) {
			tasks.delete(card);
			ctrl.abort();
		}
	};

	const retried = new WeakSet<HTMLElement>();
	const startCard = (card: HTMLElement, preview?: CoverPreview) => {
		if (disposed || !tracked.has(card) || tasks.has(card) || !card.isConnected) return;
		const cover = card.querySelector<HTMLElement>('.zbf-gal-cover[data-pdf-att-id]');
		const attID = Number(cover?.dataset.pdfAttId);
		if (!cover || !attID || cover.querySelector('.zbf-gal-cover-img')) return;

		const ctrl = makeAbortController(doc.defaultView);
		tasks.set(card, ctrl);
		void galleryCover({
			attID, doc, signal: ctrl.signal,
			priority: () => priorities.get(card) ?? 1,
		}, mode, manual, preview, mode === 'toc' && extra?.separate(card)).then(({ url, variant }) => {
			if (tasks.get(card) === ctrl) tasks.delete(card);
			if (disposed || ctrl.signal.aborted || !cover.isConnected) return;
			extra?.ready(card, variant);
			if (!url) return;
			const img = galEl(doc, 'img');
			img.className = 'zbf-gal-cover-img';
			if (variant) { img.style.objectFit = 'contain'; img.style.objectPosition = 'center'; }
			img.decoding = 'async';
			img.hidden = true;
			const isCurrent = () => !disposed && tracked.has(card) && cover.isConnected
				&& cover.querySelector('.zbf-gal-cover-img') === img;
			img.addEventListener('load', () => {
				if (!isCurrent()) return;
				const placeholder = cover.querySelector<HTMLElement>('.zbf-gal-cover-abstract, .zbf-gal-cover-fallback');
				if (placeholder) placeholder.hidden = true;
				img.hidden = false;
				img.setAttribute('data-loaded', 'true');
			}, { once: true });
			img.addEventListener('error', () => {
				if (!isCurrent()) return;
				img.remove();
				if (disposed || !tracked.has(card)) return;
				rejectGalleryPdfCover(attID, url, variant);
				if (disposed || !tracked.has(card) || retried.has(card)) return;
				retried.add(card);
				startCard(card);
			}, { once: true });
			cover.prepend(img);
			img.src = resolveCoverRenderSrc(doc, String(attID), url);
		}).catch(() => {
			if (!ctrl.signal.aborted) extra?.ready(card, '');
			if (tasks.get(card) === ctrl) tasks.delete(card);
		});
	};

	const ensureObserver = (): IntersectionObserver | null => {
		if (observer || !viewport.isConnected) return observer;
		const IO = (doc.defaultView as any)?.IntersectionObserver || (globalThis as any).IntersectionObserver;
		if (!IO) return null;
		const obs = new IO((entries: IntersectionObserverEntry[]) => {
			if (disposed) return;
			for (const entry of entries) {
				const card = entry.target as HTMLElement;
				if (entry.isIntersecting) {
					const rect = entry.boundingClientRect;
					const root = entry.rootBounds;
					priorities.set(card, root
						? Math.max(1, Math.round(2000 - Math.abs((rect.top + rect.bottom - root.top - root.bottom) / 2)))
						: 1);
					startCard(card);
				}
				else if (!card.contains(doc.activeElement)) cancelCard(card);
			}
		}, { root: viewport, rootMargin: '260px 120px', threshold: [0, 0.5, 1] }) as IntersectionObserver;
		observer = obs;
		for (const c of tracked) {
			if (c.isConnected) obs.observe(c);
		}
		return obs;
	};

	const unsubscribe = watchCovers((id, preview) => {
		if (!manual) return;
		for (const card of tracked) {
			const cover = card.querySelector<HTMLElement>('.zbf-gal-cover[data-pdf-att-id]');
			if (!cover || Number(cover.dataset.pdfAttId) !== id) continue;
			cancelCard(card);
			extra?.reset(card);
			cover.querySelector('.zbf-gal-cover-img')?.remove();
			const placeholder = cover.querySelector<HTMLElement>('.zbf-gal-cover-abstract, .zbf-gal-cover-fallback');
			if (placeholder) placeholder.hidden = false;
			retried.delete(card);
			picker.attach(cover, id);
			startCard(card, preview);
		}
	});
	const onScroll = () => notifyGalleryCoverScroll();
	viewport.addEventListener('scroll', onScroll, { passive: true });
	viewport.addEventListener('wheel', onScroll, { passive: true });

	return {
		observeCard(card: HTMLElement) {
			if (disposed) return;
			extra?.observe(card);
			if (!card.querySelector('.zbf-gal-cover[data-pdf-att-id]')) return;
			tracked.add(card);
			const cover = card.querySelector<HTMLElement>('.zbf-gal-cover[data-pdf-att-id]');
			if (manual && cover) picker.attach(cover, Number(cover.dataset.pdfAttId));
			const obs = ensureObserver();
			if (obs && card.isConnected) obs.observe(card);
			if (viewport.isConnected && card.isConnected && !obs) startCard(card);
		},
		activate() {
			if (disposed) return;
			extra?.activate();
			const obs = ensureObserver();
			for (const c of tracked) {
				if (!c.isConnected) continue;
				if (!obs) startCard(c);
			}
		},
		unobserveCard(card: HTMLElement) {
			extra?.unobserve(card);
			tracked.delete(card);
			observer?.unobserve(card);
			cancelCard(card);
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			unsubscribe();
			picker.dispose();
			extra?.dispose();
			tracked.clear();
			viewport.removeEventListener('scroll', onScroll);
			viewport.removeEventListener('wheel', onScroll);
			observer?.disconnect();
			for (const ctrl of tasks.values()) ctrl.abort();
			tasks.clear();
		},
	};
}

export function syncVisualNotesToolbarGroup(opts: {
	doc: Document;
	zh: boolean;
	galEnabled: boolean;
	hubEnabled: boolean;
	paletteEnabled?: boolean;
	isOpen: boolean;
	existingGroup: HTMLElement | null;
	onToggleGallery: () => void;
	onOpenHub: () => void;
	onOpenPaletteLibrary?: () => void;
}): {
	tbGroup: HTMLElement | null;
	btnGallery: HTMLButtonElement | null;
	btnHub: HTMLButtonElement | null;
	btnPalette: HTMLButtonElement | null;
} {
	const { doc, zh, galEnabled, hubEnabled, paletteEnabled = false } = opts;
	const toolbar = doc.getElementById('zotero-items-toolbar');
	if (!toolbar || (!galEnabled && !hubEnabled && !paletteEnabled)) {
		opts.existingGroup?.remove();
		return { tbGroup: null, btnGallery: null, btnHub: null, btnPalette: null };
	}
	let tbGroup = opts.existingGroup;
	if (!tbGroup || !tbGroup.isConnected) {
		doc.getElementById('zbf-items-tb-group')?.remove();
		tbGroup = galEl(doc, 'div');
		tbGroup.id = 'zbf-items-tb-group';
		tbGroup.className = 'zbf-items-tb-group';
		insertInMainToolbarSlot(doc, toolbar, tbGroup, 'zbf-items-tb-group');
	}
	const focusedButton = tbGroup.contains(doc.activeElement) ? doc.activeElement?.id : null;
	tbGroup.textContent = '';
	let btnGallery: HTMLButtonElement | null = null;
	let btnHub: HTMLButtonElement | null = null;
	let btnPalette: HTMLButtonElement | null = null;
	if (galEnabled) {
		btnGallery = galEl(doc, 'button');
		btnGallery.id = 'zbf-tb-gallery-toggle';
		btnGallery.type = 'button';
		btnGallery.className = 'zbf-items-tb-icon';
		btnGallery.setAttribute('aria-pressed', String(opts.isOpen));
		btnGallery.title = zh ? '切换画廊与多维看板视图' : 'Toggle Gallery & Kanban View';
		btnGallery.appendChild(createToolbarArt(doc, 'gallery'));
		btnGallery.addEventListener('click', opts.onToggleGallery);
		tbGroup.appendChild(btnGallery);
	}
	if (hubEnabled) {
		btnHub = galEl(doc, 'button');
		btnHub.id = 'zbf-tb-collection-hub';
		btnHub.type = 'button';
		btnHub.className = 'zbf-items-tb-icon';
		btnHub.title = zh ? '打开当前分类集中笔记与标注中心' : 'Open Collection Notes & Annotations Hub';
		btnHub.appendChild(createToolbarArt(doc, 'notes'));
		btnHub.addEventListener('click', opts.onOpenHub);
		tbGroup.appendChild(btnHub);
	}
	if (paletteEnabled && opts.onOpenPaletteLibrary) {
		btnPalette = galEl(doc, 'button');
		btnPalette.id = 'zbf-tb-palette-library';
		btnPalette.type = 'button';
		btnPalette.className = 'zbf-items-tb-icon';
		btnPalette.title = zh ? '打开跨论文科研配色收藏库' : 'Open Research Color Palette Library';
		btnPalette.appendChild(createToolbarArt(doc, 'palette'));
		btnPalette.addEventListener('click', opts.onOpenPaletteLibrary);
		tbGroup.appendChild(btnPalette);
	}
	if (focusedButton) (doc.getElementById(focusedButton) || btnGallery || btnHub || btnPalette)?.focus();
	return { tbGroup, btnGallery, btnHub, btnPalette };
}
