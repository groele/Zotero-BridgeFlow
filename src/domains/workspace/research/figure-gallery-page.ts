import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { openFigureDetailModal, type FigureDetailPatch } from './figure-gallery-detail.ts';
import { copyVisualFigureImage, downloadVisualFigureImage, findFigureCardById, findSeedFigureMatch, focusElementWithoutScroll, loadHighResFigureImage, preloadAdjacentFigureImages, removeVisualFigureItem, saveVisualFigureEdit } from './figure-gallery-detail-loader.ts';
import { buildFiguresMarkdownDigest, downloadTextFile } from './figure-gallery-export.ts';
import { renderFigureMasonryGrid } from './figure-gallery-grid.ts';
import { buildVisualFigureItems, filterVisualFigures, jumpToVisualFigure, loadVisualFigureImage, sortVisualFigures, type VisualFigureItem, type VisualFigureKindFilter, type VisualFigureSortMode } from './figure-gallery-model.ts';
import { ensureFigureGalleryStyles } from './figure-gallery-styles.ts';
import { createFigureBatchBar, createFigureGalleryTopbar, type FigureGalleryLayoutMode } from './figure-gallery-topbar.ts';
import { FIGURE_LIBRARY_TAB_TYPE, ensureFigureLibraryTabIconStyle } from './figure-library-icon.ts';
import { sources } from './sources.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIGURE_LIBRARY_PAGE_ID = 'zbf-figure-library-page';

interface FigureTabHost {
	add?(opts: { type: string; title: string; data?: Record<string, unknown>; select?: boolean; onClose?: () => void }): { id: string; container?: HTMLElement } | undefined;
	select?(id: string): void;
	close?(id: string): void;
}

export interface OpenFigureLibraryPageOptions {
	readonly win: Window;
	readonly kernel: PluginKernel;
	readonly store: WorkspaceStateStore;
	readonly seed?: FigureLibrarySeed;
	readonly onOpenResearchDesk?: (seed?: FigureLibrarySeed) => void;
}

interface ActiveGalleryHandle {
	readonly tabId: string;
	readonly isAlive: () => boolean;
	readonly close: () => void;
	readonly focusSeed: (seed?: FigureLibrarySeed) => void;
}

const activeGalleries = new Map<Window, ActiveGalleryHandle>();

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function closeFigureLibraryPage(win: Window | null | undefined): void {
	if (!win) return;
	const handle = activeGalleries.get(win);
	if (!handle) return;
	activeGalleries.delete(win);
	try { handle.close(); } catch { /* ignore */ }
}

export function closeAllFigureLibraryPages(): void {
	for (const [win, handle] of [...activeGalleries.entries()]) {
		activeGalleries.delete(win);
		try { handle.close(); } catch { /* ignore */ }
	}
}

export function openFigureLibraryPage(opts: OpenFigureLibraryPageOptions): boolean {
	const { win, kernel, store } = opts;
	const doc = win?.document;
	if (!doc) return false;
	const tabs = (win as Window & { Zotero_Tabs?: FigureTabHost }).Zotero_Tabs;
	ensureFigureLibraryTabIconStyle(doc);
	const existing = activeGalleries.get(win);
	if (existing && existing.isAlive()) {
		if (existing.tabId && tabs?.select) {
			try {
				tabs.select(existing.tabId);
				if (opts.seed) existing.focusSeed(opts.seed);
				return true;
			} catch { /* Reopen below if host tab was closed externally. */ }
		} else if (doc.getElementById?.(FIGURE_LIBRARY_PAGE_ID)) {
			if (opts.seed) existing.focusSeed(opts.seed);
			return true;
		}
	}
	closeFigureLibraryPage(win);
	ensureFigureGalleryStyles(doc);

	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const api = sources(win);
	const AbortCtor = (win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
	let kindFilter: VisualFigureKindFilter = 'all';
	let categoryFilter = '';
	let sortMode: VisualFigureSortMode = 'paper';
	let layoutMode: FigureGalleryLayoutMode = 'masonry';
	let batchMode = false;
	const selectedIds = new Set<string>();
	let queryText = '';
	let renderAbort = new AbortCtor();
	let observer: IntersectionObserver | null = null;
	let closeDetail: (() => void) | null = null;
	const cardImageUrls = new Map<string, string>();
	const revokers: Array<() => void> = [];
	const deferredRevokers: Array<() => void> = [];

	const flushRevokers = (list: Array<() => void>) => {
		for (const fn of list) { try { fn(); } catch { /* ignore */ } }
		list.length = 0;
	};

	const clearMediaResources = (defer = false) => {
		renderAbort.abort();
		renderAbort = new AbortCtor();
		observer?.disconnect();
		observer = null;
		cardImageUrls.clear();
		if (defer) {
			deferredRevokers.push(...revokers);
			revokers.length = 0;
		} else {
			flushRevokers(revokers);
			flushRevokers(deferredRevokers);
		}
	};

	const renderInto = (hostEl: HTMLElement): { page: HTMLElement; dispose: () => void; focusSeed: (seed?: FigureLibrarySeed) => void } => {
		const page = el(doc, 'div', 'zbf-fl-page');
		page.id = FIGURE_LIBRARY_PAGE_ID;

		const topbarCtrl = createFigureGalleryTopbar({
			doc,
			initialKind: kindFilter,
			initialSort: sortMode,
			initialLayout: layoutMode,
			onQueryChange: (q) => { queryText = q; renderGrid(); },
			onKindChange: (k) => { kindFilter = k; renderGrid(); },
			onCategoryChange: (c) => { categoryFilter = c; renderGrid(); },
			onSortChange: (s) => { sortMode = s; renderGrid(); },
			onLayoutChange: (l) => { layoutMode = l; renderGrid(); },
			onBatchModeToggle: (active) => {
				batchMode = active;
				if (!active) selectedIds.clear();
				renderGrid();
			},
		});

		const scroll = el(doc, 'main', 'zbf-fl-scroll');

		const saveEdit = (item: VisualFigureItem, patch: FigureDetailPatch) => saveVisualFigureEdit(item, patch, store, () => renderGrid());
		const removeItem = (item: VisualFigureItem) => removeVisualFigureItem(item, store, () => renderGrid());

		let currentItems: VisualFigureItem[] = [];
		let currentFiltered: VisualFigureItem[] = [];
		let currentCats: string[] = [];

		const selectedItems = (): VisualFigureItem[] => currentFiltered.filter((it) => selectedIds.has(it.id));

		const batchBar = createFigureBatchBar({
			doc,
			onApplyCategory: async (cat) => {
				for (const item of selectedItems()) {
					await saveEdit(item, { figure: item.figure, category: cat, note: item.note });
				}
				renderGrid();
			},
			onExportMarkdown: () => {
				const picked = selectedItems();
				if (!picked.length) return;
				const md = buildFiguresMarkdownDigest(picked);
				downloadTextFile(win, doc, md, 'zotero-figures-digest.md');
			},
			onBatchRemove: async () => {
				const picked = selectedItems();
				if (!picked.length) return;
				for (const item of picked) {
					if (await removeItem(item)) selectedIds.delete(item.id);
				}
				renderGrid();
			},
			onSelectAll: () => {
				for (const it of currentFiltered) selectedIds.add(it.id);
				renderGrid();
			},
			onClear: () => {
				selectedIds.clear();
				batchMode = false;
				topbarCtrl.setBatchActive(false);
				renderGrid();
			},
		});

		page.append(topbarCtrl.topbar, scroll, batchBar.bar);
		hostEl.replaceChildren(page);

		const copyFigureItem = (
			target: VisualFigureItem,
			preferredUrl?: string | null,
			imgEl?: HTMLImageElement | null,
		): Promise<boolean> => copyVisualFigureImage(
			target, store, win, doc, kernel, api, cardImageUrls.get(target.id), preferredUrl, imgEl,
		);

		const openDetail = (item: VisualFigureItem) => {
			const savedScrollTop = Number(scroll.scrollTop || 0);
			const savedFocusEl = (doc.activeElement as HTMLElement | null) ?? null;
			const openedId = item.id;
			closeDetail?.();
			closeDetail = openFigureDetailModal({
				host: page,
				doc,
				item,
				items: currentFiltered.length ? currentFiltered : [item],
				categories: currentCats,
				initialImageUrl: cardImageUrls.get(item.id),
				getPreviewUrl: (target) => cardImageUrls.get(target.id),
				loadImage: (target, signal) => loadHighResFigureImage(target, store, win, kernel, api, signal),
				onPreloadNeighbors: (list, idx) => preloadAdjacentFigureImages(list, idx, store, win, kernel, api),
				onCopyImage: (target, url, imgEl) => copyFigureItem(target, url, imgEl),
				onDownloadImage: (target, url, imgEl) => downloadVisualFigureImage(target, store, win, doc, kernel, api, cardImageUrls.get(target.id), url, imgEl),
				onJump: (target) => jumpToVisualFigure(target, win, kernel, api),
				onSaveEdit: saveEdit,
				onRemove: removeItem,
				onClose: (lastViewed) => {
					closeDetail = null;
					flushRevokers(deferredRevokers);
					scroll.scrollTop = savedScrollTop;
					const canReuseFocus = Boolean(savedFocusEl && savedFocusEl.isConnected && page.contains?.(savedFocusEl));
					const restoreTarget = canReuseFocus
						? savedFocusEl
						: (findFigureCardById(scroll, openedId) || findFigureCardById(scroll, lastViewed.id));
					focusElementWithoutScroll(restoreTarget);
					scroll.scrollTop = savedScrollTop;
				},
			});
		};

		const renderGrid = () => {
			const preservedScrollTop = Number(scroll.scrollTop || 0);
			clearMediaResources(Boolean(closeDetail));
			currentItems = buildVisualFigureItems(store, api);
			const catSync = topbarCtrl.syncCategories(currentItems, categoryFilter);
			currentCats = catSync.categories;
			categoryFilter = catSync.nextCategory;
			const filtered = filterVisualFigures(currentItems, { kind: kindFilter, category: categoryFilter, query: queryText });
			currentFiltered = sortVisualFigures(filtered, sortMode);
			const validIds = new Set(currentFiltered.map((it) => it.id));
			for (const id of [...selectedIds]) if (!validIds.has(id)) selectedIds.delete(id);
			topbarCtrl.setTotal(currentFiltered.length, currentItems.length);
			batchBar.sync(selectedIds.size, currentFiltered.length, batchMode);
			observer = renderFigureMasonryGrid({
				doc,
				win,
				scroll,
				items: currentFiltered,
				totalCount: currentItems.length,
				signal: renderAbort.signal,
				cardImageUrls,
				revokers,
				layout: layoutMode,
				batchMode,
				selectedIds,
				loadImage: (target, signal) => loadVisualFigureImage(target, store, win, kernel, api, signal),
				onOpenDetail: openDetail,
				onToggleSelect: (target) => {
					if (selectedIds.has(target.id)) selectedIds.delete(target.id);
					else selectedIds.add(target.id);
					renderGrid();
				},
				onResetFilters: () => {
					queryText = '';
					kindFilter = 'all';
					categoryFilter = '';
					topbarCtrl.resetFilters();
					renderGrid();
				},
				onQuickCopy: (target) => copyFigureItem(target),
				onQuickJump: (target) => { void jumpToVisualFigure(target, win, kernel, api); },
			});
			scroll.scrollTop = preservedScrollTop;
		};

		const focusSeed = (seed?: FigureLibrarySeed) => {
			const match = findSeedFigureMatch(currentItems, seed, api);
			if (match) openDetail(match);
		};

		const unsub = store.figureBookmarks.onChange(() => { if (page.isConnected) renderGrid(); });
		renderGrid();
		if (opts.seed) focusSeed(opts.seed);
		return {
			page,
			focusSeed,
			dispose: () => { closeDetail?.(); closeDetail = null; clearMediaResources(false); unsub(); page.remove(); },
		};
	};

	if (tabs?.add && tabs?.close) {
		ensureFigureLibraryTabIconStyle(doc);
		let done = false;
		let tabId = '';
		let mounted: { page: HTMLElement; dispose: () => void; focusSeed: (seed?: FigureLibrarySeed) => void } | null = null;
		const close = () => {
			if (done) return;
			done = true;
			mounted?.dispose(); mounted = null;
			if (activeGalleries.get(win)?.tabId === tabId) activeGalleries.delete(win);
			if (tabId) { try { tabs.close?.(tabId); } catch { /* ignore */ } }
		};
		const tab = tabs.add({
			type: FIGURE_LIBRARY_TAB_TYPE,
			title: t('图表素材库', 'Figure Library'),
			data: { icon: FIGURE_LIBRARY_TAB_TYPE },
			select: true,
			onClose: () => {
				done = true;
				mounted?.dispose(); mounted = null;
				if (activeGalleries.get(win)?.tabId === tabId) activeGalleries.delete(win);
			},
		});
		if (tab?.container) {
			if (tab.container.style) {
				tab.container.style.minWidth = '0';
				tab.container.style.overflow = 'hidden';
				tab.container.style.display = 'flex';
			}
			tabId = tab.id;
			mounted = renderInto(tab.container);
			activeGalleries.set(win, { tabId, isAlive: () => !done && Boolean(mounted?.page?.isConnected), close, focusSeed: (s) => mounted?.focusSeed(s) });
			return true;
		}
	}

	const fallbackHost = el(doc, 'div', 'zbf-fl-fallback-host');
	(doc.body || doc.documentElement).appendChild(fallbackHost);
	const mounted = renderInto(fallbackHost);
	activeGalleries.set(win, { tabId: '', isAlive: () => Boolean(mounted.page.isConnected), close: () => { mounted.dispose(); fallbackHost.remove(); }, focusSeed: (s) => mounted.focusSeed(s) });
	return true;
}
