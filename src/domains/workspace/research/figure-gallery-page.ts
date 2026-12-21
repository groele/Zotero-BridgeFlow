import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { openFigureDetailModal, type FigureDetailPatch } from './figure-gallery-detail.ts';
import { buildFigureDeskSeed, findFigureCardById, findSeedFigureMatch, focusElementWithoutScroll, loadHighResFigureImage } from './figure-gallery-detail-loader.ts';
import { renderFigureMasonryGrid } from './figure-gallery-grid.ts';
import { buildVisualFigureItems, filterVisualFigures, jumpToVisualFigure, loadVisualFigureImage, type VisualFigureItem, type VisualFigureKindFilter } from './figure-gallery-model.ts';
import { ensureFigureGalleryStyles } from './figure-gallery-styles.ts';
import { UNCATEGORIZED_FILTER } from './figure-library.ts';
import { FIGURE_LIBRARY_TAB_TYPE, createFigureLibraryIcon, ensureFigureLibraryTabIconStyle } from './figure-library-icon.ts';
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
	readonly onOpenResearchDesk: (seed?: FigureLibrarySeed) => void;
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
	const { win, kernel, store, onOpenResearchDesk } = opts;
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
		const topbar = el(doc, 'header', 'zbf-fl-topbar');
		const brand = el(doc, 'div', 'zbf-fl-brand');
		const brandIcon = createFigureLibraryIcon(doc, 20);
		brandIcon.setAttribute('class', 'zbf-fl-brand-icon');
		const titleEl = el(doc, 'h1', 'zbf-fl-title', t('图表素材库', 'Figure Library'));
		const totalEl = el(doc, 'span', 'zbf-fl-total', '0');
		brand.append(brandIcon as unknown as Node, titleEl, totalEl);

		const filters = el(doc, 'div', 'zbf-fl-filters');
		const search = el(doc, 'input', 'zbf-fl-search');
		search.type = 'search';
		search.placeholder = t('搜索图号、文献、分类或备注…', 'Search figures, papers, tags…');
		search.setAttribute('aria-label', search.placeholder);
		search.addEventListener('input', () => { queryText = search.value; renderGrid(); });

		const pills = el(doc, 'div', 'zbf-fl-pills');
		for (const spec of [
			{ value: 'all' as const, label: t('全部', 'All') },
			{ value: 'figure' as const, label: t('插图', 'Figures') },
			{ value: 'table' as const, label: t('表格', 'Tables') },
		]) {
			const btn = el(doc, 'button', 'zbf-fl-pill', spec.label);
			btn.type = 'button';
			btn.setAttribute('data-kind', spec.value);
			btn.setAttribute('aria-pressed', String(kindFilter === spec.value));
			btn.addEventListener('click', () => {
				kindFilter = spec.value;
				pills.querySelectorAll('.zbf-fl-pill').forEach((n) => n.setAttribute('aria-pressed', String(n === btn)));
				renderGrid();
			});
			pills.appendChild(btn);
		}

		const catSelect = el(doc, 'select', 'zbf-fl-cat');
		catSelect.setAttribute('aria-label', t('按分类筛选', 'Filter by category'));
		catSelect.addEventListener('change', () => { categoryFilter = catSelect.value; renderGrid(); });
		filters.append(search, pills, catSelect);

		const topActions = el(doc, 'div', 'zbf-fl-top-actions');
		const deskBtn = el(doc, 'button', 'zbf-fl-btn', t('高级科研工作区', 'Research Desk'));
		deskBtn.type = 'button';
		deskBtn.title = t('打开完整科研工作区（证据矩阵、跨图对照、审稿与导出）', 'Open full Research Desk (evidence matrix, comparison, export)');
		deskBtn.addEventListener('click', () => { onOpenResearchDesk(); });
		topActions.appendChild(deskBtn);
		topbar.append(brand, filters, topActions);

		const scroll = el(doc, 'main', 'zbf-fl-scroll');
		page.append(topbar, scroll);
		hostEl.replaceChildren(page);

		const syncCategoryOptions = (allItems: readonly VisualFigureItem[]): string[] => {
			const cats = [...new Set(allItems.map((it) => it.category.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
			const hasUncat = allItems.some((it) => !it.category.trim());
			const prev = categoryFilter;
			catSelect.replaceChildren();
			const addOpt = (value: string, label: string) => {
				const opt = el(doc, 'option', '', label);
				opt.value = value;
				catSelect.appendChild(opt);
			};
			addOpt('', t('全部分类', 'All categories'));
			if (hasUncat) addOpt(UNCATEGORIZED_FILTER, t('未分类', 'Uncategorized'));
			for (const c of cats) addOpt(c, c);
			if ([...catSelect.options].some((o) => o.value === prev)) catSelect.value = prev;
			else { categoryFilter = ''; catSelect.value = ''; }
			return cats;
		};

		const saveEdit = async (item: VisualFigureItem, patch: FigureDetailPatch): Promise<boolean> => {
			if (item.origin === 'bookmark' && item.bookmark) {
				return store.figureBookmarks.update(item.bookmark.id, {
					figure: patch.figure,
					category: patch.category,
					note: patch.note,
				});
			}
			if (item.evidence) {
				const snap = { ...item.evidence };
				item.evidence.figure = patch.figure;
				item.evidence.field = patch.category;
				item.evidence.excerpt = patch.note;
				if (await store.research.save()) { renderGrid(); return true; }
				Object.assign(item.evidence, snap);
				return false;
			}
			return false;
		};

		const removeItem = async (item: VisualFigureItem): Promise<boolean> => {
			if (item.origin === 'bookmark' && item.bookmark) return store.figureBookmarks.remove(item.bookmark.id);
			if (item.evidence && !item.hasEvidenceFields) {
				const idx = store.research.value.rows.indexOf(item.evidence);
				if (idx < 0) return false;
				store.research.value.rows.splice(idx, 1);
				if (await store.research.save()) { renderGrid(); return true; }
				store.research.value.rows.splice(idx, 0, item.evidence);
				return false;
			}
			return false;
		};

		let currentItems: VisualFigureItem[] = [];
		let currentFiltered: VisualFigureItem[] = [];
		let currentCats: string[] = [];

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
				onJump: (target) => jumpToVisualFigure(target, win, kernel, api),
				onOpenResearchDesk: (target) => { onOpenResearchDesk(buildFigureDeskSeed(target, api)); },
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
			currentCats = syncCategoryOptions(currentItems);
			currentFiltered = filterVisualFigures(currentItems, {
				kind: kindFilter,
				category: categoryFilter,
				query: queryText,
			});
			totalEl.textContent = currentFiltered.length === currentItems.length
				? String(currentItems.length)
				: `${currentFiltered.length}/${currentItems.length}`;
			observer = renderFigureMasonryGrid({
				doc,
				win,
				scroll,
				items: currentFiltered,
				totalCount: currentItems.length,
				signal: renderAbort.signal,
				cardImageUrls,
				revokers,
				loadImage: (target, signal) => loadVisualFigureImage(target, store, win, kernel, api, signal),
				onOpenDetail: openDetail,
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
