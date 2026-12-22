import { resolveActivePaneLibraryID } from '../../../services/host/host-queries.ts';
import { projectBar } from './figure-project.ts';
import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { createFigureAlbumBar } from './figure-gallery-albums.ts';
import { openFigureDetailModal, type FigureDetailHandle, type FigureDetailPatch } from './figure-gallery-detail.ts';
import { batchMutateFiguresAlbum, copyVisualFigureImage, createAlbumAndAssignFigure, createVisualSubfigure, downloadVisualFigureImage, findFigureCardById, findSeedFigureMatch, focusElementWithoutScroll, loadHighResFigureImage, preloadAdjacentFigureImages, removeVisualFigureItem, saveVisualFigureEdit, setVisualFigureAlbums } from './figure-gallery-detail-loader.ts';
import { buildFiguresMarkdownDigest, downloadTextFile, runSequentialDownloads, sanitizeAlbumFilename } from './figure-gallery-export.ts';
import { renderFigureMasonryGrid } from './figure-gallery-grid.ts';
import { createGalleryHandoutRunner, type GalleryHandoutRunner } from './figure-gallery-handout-runner.ts';
import { buildVisualFigureItems, filterVisualFigures, jumpToVisualFigure, loadVisualFigureImage, sortVisualFigures, type VisualFigureItem, type VisualFigureKindFilter, type VisualFigureSortMode } from './figure-gallery-model.ts';
import { closeAllFigureLibraryPages, closeFigureLibraryPage, createPaperScopeController, mountFigureLibraryHost, tryFocusExistingGallery, type FigureTabHost } from './figure-gallery-scope.ts';
import { ensureFigureGalleryStyles } from './figure-gallery-styles.ts';
import { createFigureBatchBar, createFigureGalleryTopbar, type FigureGalleryLayoutMode } from './figure-gallery-topbar.ts';
import { isAlbumsEnabled, isAssetBackupEnabled, isCropSubfigureEnabled, isHandoutEnabled, isPaletteLinkEnabled, isSamePaperFilterEnabled, isViewControlsEnabled, observeGalleryPrefChanges, readGalleryCardSize, readGalleryImageOnly, readGalleryPref, writeGalleryCardSize, writeGalleryImageOnly, writeGalleryPref, type FigureCardSize } from './figure-gallery-view-state.ts';
import { ensureFigureLibraryTabIconStyle } from './figure-library-icon.ts';
import { sources } from './sources.ts';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIGURE_LIBRARY_PAGE_ID = 'zbf-figure-library-page';
export { closeAllFigureLibraryPages, closeFigureLibraryPage };
export interface OpenFigureLibraryPageOptions {
	readonly win: Window;
	readonly kernel: PluginKernel;
	readonly store: WorkspaceStateStore;
	readonly seed?: FigureLibrarySeed;
	readonly onOpenResearchDesk?: (seed?: FigureLibrarySeed) => void;
}
function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}
export function openFigureLibraryPage(opts: OpenFigureLibraryPageOptions): boolean {
	const { win, kernel, store } = opts;
	const doc = win?.document;
	if (!doc) return false;
	const tabs = (win as Window & { Zotero_Tabs?: FigureTabHost }).Zotero_Tabs;
	ensureFigureLibraryTabIconStyle(doc);
	if (tryFocusExistingGallery(win, doc, FIGURE_LIBRARY_PAGE_ID, tabs, opts.seed)) return true;
	closeFigureLibraryPage(win);
	ensureFigureGalleryStyles(doc);
	const api = sources(win);
	const AbortCtor = (win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
	let kindFilter: VisualFigureKindFilter = 'all';
	let categoryFilter = '';
	let albumFilter = '';
	const lib=resolveActivePaneLibraryID((win as Window & {ZoteroPane?:object}).ZoteroPane);
	const projectKey=lib ? 'zbf:project:'+lib : '';
	let firstRender=true;
	let sortMode: VisualFigureSortMode = readGalleryPref(win, 'zbf:fl:sort', ['paper', 'recent', 'category'], 'paper');
	let layoutMode: FigureGalleryLayoutMode = readGalleryPref(win, 'zbf:fl:layout', ['masonry', 'uniform', 'grouped'], 'masonry');
	let samePaperEnabled = isSamePaperFilterEnabled(kernel);
	let viewControlsEnabled = isViewControlsEnabled(kernel);
	let cropSubfigureEnabled = isCropSubfigureEnabled(kernel);
	let albumsEnabled = isAlbumsEnabled(kernel);
	let paletteLinkEnabled = isPaletteLinkEnabled(kernel);
	let assetBackupEnabled = isAssetBackupEnabled(kernel);
	let cardSize: FigureCardSize = readGalleryCardSize(win, kernel);
	let imageOnly = readGalleryImageOnly(win, kernel);
	let batchMode = false;
	const selectedIds = new Set<string>();
	let queryText = '';
	let renderAbort = new AbortCtor();
	let observer: IntersectionObserver | null = null;
	let activeDetail: FigureDetailHandle | null = null;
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
		const effectiveCardSize = (): FigureCardSize => (viewControlsEnabled ? cardSize : 'medium');
		const effectiveImageOnly = (): boolean => (viewControlsEnabled ? imageOnly : false);
		let scopeCtrl: ReturnType<typeof createPaperScopeController> | null = null;
		const syncPageViewAttrs = () => {
			page.setAttribute('data-card-size', effectiveCardSize());
			page.setAttribute('data-image-only', String(effectiveImageOnly()));
			page.setAttribute('data-paper-scoped', String(Boolean(scopeCtrl?.getScope())));
		};
		const hasAssetBackupEntry = (): boolean => Boolean(assetBackupEnabled && kernel?.ports?.get?.('images')?.openAssetBackup);
		let handoutRunner: GalleryHandoutRunner | null = null;
		const topbarCtrl = createFigureGalleryTopbar({
			doc, initialKind: kindFilter, initialSort: sortMode, initialLayout: layoutMode,
			initialCardSize: cardSize, initialImageOnly: imageOnly,
			showViewControls: viewControlsEnabled, showAssetBackup: hasAssetBackupEntry(),
			onQueryChange: (q) => { queryText = q; renderGrid(); },
			onKindChange: (k) => { kindFilter = k; renderGrid(); },
			onCategoryChange: (c) => { categoryFilter = c; renderGrid(); },
			onSortChange: (s) => { sortMode = s; writeGalleryPref(win, 'zbf:fl:sort', s); renderGrid(); },
			onLayoutChange: (l) => { layoutMode = l; writeGalleryPref(win, 'zbf:fl:layout', l); renderGrid(); },
			onCardSizeChange: (size) => { cardSize = size; writeGalleryCardSize(win, kernel, size); syncPageViewAttrs(); renderGrid(); },
			onImageOnlyChange: (next) => { imageOnly = next; writeGalleryImageOnly(win, kernel, next); syncPageViewAttrs(); },
			onBatchModeToggle: (active) => { batchMode = active; if (!active) { handoutRunner?.cancel(true); selectedIds.clear(); } renderGrid(); },
			onOpenAssetBackup: () => { kernel?.ports?.get?.('images')?.openAssetBackup?.(win); },
		});
		const scroll = el(doc, 'main', 'zbf-fl-scroll');
		scopeCtrl = createPaperScopeController({
			doc,
			api,
			scroll,
			isEnabled: () => samePaperEnabled,
			getFilters: () => ({ query: queryText, kind: kindFilter, category: categoryFilter, albumId: albumFilter }),
			applyFilters: (next) => {
				queryText = next.query;
				kindFilter = next.kind;
				categoryFilter = next.category;
				albumFilter = albumsEnabled ? (next.albumId ?? '') : '';
				topbarCtrl.setFilters(next);
			},
			onScopeChange: (overrideScrollTop) => { syncPageViewAttrs(); renderGrid(overrideScrollTop); },
		});
		syncPageViewAttrs();
		const saveEdit = (item: VisualFigureItem, patch: FigureDetailPatch) => saveVisualFigureEdit(item, patch, store, () => renderGrid());
		const removeItem = (item: VisualFigureItem) => removeVisualFigureItem(item, store, () => renderGrid());
		let currentItems: VisualFigureItem[] = [];
		let currentFiltered: VisualFigureItem[] = [];
		let currentCats: string[] = [];
		let currentAlbums: readonly FigureAlbumRecord[] = [];
		let currentAlbumMap = new Map<string, FigureAlbumRecord>();
		let currentAlbumNames = new Map<string, string>();
		const selectedItems = (): VisualFigureItem[] => currentFiltered.filter((it) => selectedIds.has(it.id));
		const downloadFigures = (list: readonly VisualFigureItem[]) => runSequentialDownloads(list.length, (i) => {
			const it = list[i];
			return downloadVisualFigureImage(it, store, win, doc, kernel, api, cardImageUrls.get(it.id));
		});
		const albumBar = createFigureAlbumBar({
			doc,
			visible: albumsEnabled,
			onSelectAlbum: (id) => { albumFilter = id; renderGrid(0); },
			onCreateAlbum: async (name) => store.figureBookmarks.createAlbum({ name }),
			onRenameAlbum: async (id, name) => store.figureBookmarks.renameAlbum(id, { name }),
			onDeleteAlbum: async (id) => {
				const ok = await store.figureBookmarks.deleteAlbum(id);
				if (ok && albumFilter === id) albumFilter = '';
				return ok;
			},
			onExportAlbumMarkdown: (album) => {
				if (!currentFiltered.length) return;
				const md = buildFiguresMarkdownDigest(currentFiltered, { album, albumNames: currentAlbumNames });
				downloadTextFile(win, doc, md, sanitizeAlbumFilename(album.name, 'md'));
			},
			onExportAlbumPng: async () => { if (currentFiltered.length) await downloadFigures(currentFiltered); },
		});
		const batchBar = createFigureBatchBar({
			doc,
			onApplyCategory: async (cat) => { for (const item of selectedItems()) await saveEdit(item, { figure: item.figure, category: cat, note: item.note }); renderGrid(); },
			onBatchAddToAlbum: async (albumId) => { await batchMutateFiguresAlbum(selectedItems(), albumId, 'add', store); },
			onBatchRemoveFromAlbum: async (albumId) => { await batchMutateFiguresAlbum(selectedItems(), albumId, 'remove', store); },
			onBatchDownloadPng: async () => { const picked = selectedItems(); if (picked.length) await downloadFigures(picked); },
			onExportMarkdown: () => {
				const picked = selectedItems();
				if (!picked.length) return;
				const activeAlbum = albumsEnabled && albumFilter ? currentAlbumMap.get(albumFilter) ?? null : null;
				const md = buildFiguresMarkdownDigest(picked, { album: activeAlbum, albumNames: currentAlbumNames });
				downloadTextFile(win, doc, md, activeAlbum ? sanitizeAlbumFilename(activeAlbum.name, 'md') : 'zotero-figures-digest.md');
			},
			onExportHandout: async ({ includePersonalNotes }) => { await handoutRunner?.start(includePersonalNotes); },
			onCancelHandout: () => { handoutRunner?.cancel(false); },
			onBatchRemove: async () => {
				const picked = selectedItems();
				if (!picked.length) return;
				for (const item of picked) if (await removeItem(item)) selectedIds.delete(item.id);
				renderGrid();
			},
			onSelectAll: () => { for (const it of currentFiltered) selectedIds.add(it.id); renderGrid(); },
			onClear: () => { handoutRunner?.cancel(true); selectedIds.clear(); batchMode = false; topbarCtrl.setBatchActive(false); renderGrid(); },
		});
		const project = projectBar(doc);
		project.progress.addEventListener('click',()=>{ if(handoutRunner?.getState().running) handoutRunner.cancel(false); else project.progress.hidden=true; });
		let projectExport: VisualFigureItem[] | null=null;
		handoutRunner = createGalleryHandoutRunner({
			win, doc, kernel, store, api,
			getSelectedItems: ()=>projectExport ?? selectedItems(),
			getActiveAlbum: () => (albumsEnabled && albumFilter ? currentAlbumMap.get(albumFilter) ?? null : null),
			onStateChange: (state) => { batchBar.setHandoutState(state);
				project.progress.hidden = !state.running && !state.statusText;
				project.progress.textContent = state.statusText + (state.running ? ' ×' : '');
				project.progress.setAttribute('aria-live','polite'); },
		});
		
		page.append(topbarCtrl.topbar, scopeCtrl.banner, albumBar.bar, topbarCtrl.catStrip, project.root, project.progress, scroll, batchBar.bar);
		hostEl.replaceChildren(page);
		const copyFigureItem = (target: VisualFigureItem, preferredUrl?: string | null, imgEl?: HTMLImageElement | null): Promise<boolean> =>
			copyVisualFigureImage(target, store, win, doc, kernel, api, cardImageUrls.get(target.id), preferredUrl, imgEl);
		const openDetail = (item: VisualFigureItem) => {
			const savedScrollTop = Number(scroll.scrollTop || 0);
			const savedFocusEl = (doc.activeElement as HTMLElement | null) ?? null;
			const openedId = item.id;
			activeDetail?.close();
			activeDetail = openFigureDetailModal({
				host: page, doc, item,
				items: currentFiltered.length ? currentFiltered : [item],
				categories: currentCats,
				initialImageUrl: cardImageUrls.get(item.id),
				cropEnabled: cropSubfigureEnabled,
				albumsEnabled, paletteLinkEnabled, kernel,
				getAlbums: () => currentAlbums,
				onSetItemAlbums: (target, ids) => setVisualFigureAlbums(target, ids, store),
				onCreateAlbumAndAssign: (target, name) => createAlbumAndAssignFigure(target, name, store),
				getPreviewUrl: (target) => cardImageUrls.get(target.id),
				getAllItems: () => currentItems,
				findParentItem: (target) => (target.parentBookmarkId ? currentItems.find((it) => it.id === target.parentBookmarkId) ?? null : null),
				loadImage: (target, signal) => loadHighResFigureImage(target, store, win, kernel, api, signal),
				onPreloadNeighbors: (list, idx) => preloadAdjacentFigureImages(list, idx, store, win, kernel, api),
				onCopyImage: (target, url, imgEl) => copyFigureItem(target, url, imgEl),
				onDownloadImage: (target, url, imgEl) => downloadVisualFigureImage(target, store, win, doc, kernel, api, cardImageUrls.get(target.id), url, imgEl),
				onCreateSubfigure: (payload) => createVisualSubfigure(payload, store, api),
				onJump: (target) => jumpToVisualFigure(target, win, kernel, api),
				onSaveEdit: saveEdit, onRemove: removeItem,
				onClose: (lastViewed) => {
					activeDetail = null;
					flushRevokers(deferredRevokers);
					scroll.scrollTop = savedScrollTop;
					const canReuseFocus = Boolean(savedFocusEl && savedFocusEl.isConnected && page.contains?.(savedFocusEl));
					const restoreTarget = canReuseFocus ? savedFocusEl : (findFigureCardById(scroll, openedId) || findFigureCardById(scroll, lastViewed.id));
					focusElementWithoutScroll(restoreTarget);
					scroll.scrollTop = savedScrollTop;
				},
			});
		};
		const renderGrid = (overrideScrollTop?: number,paging=false) => {
			const preservedScrollTop = overrideScrollTop ?? Number(scroll.scrollTop || 0);
			clearMediaResources(Boolean(activeDetail));
			currentItems = buildVisualFigureItems(store, api);
			currentAlbums = store.figureBookmarks.listAlbums?.() ?? [];
			currentAlbumMap = new Map(currentAlbums.map((alb) => [alb.id, alb]));
			currentAlbumNames = new Map(currentAlbums.map((alb) => [alb.id, alb.name]));
			if (!albumsEnabled || (albumFilter && !currentAlbumMap.has(albumFilter))) albumFilter = '';
			if (projectKey && albumsEnabled && kernel.prefs?.get?.('images.gallery.projectView') !== false) {
				if (firstRender && !opts.seed) albumFilter = readGalleryPref(win,projectKey,[...currentAlbumMap.keys()],'');
				if (!scopeCtrl?.getScope()) writeGalleryPref(win,projectKey,albumFilter);
			}
			firstRender=false;
			const activeScope = scopeCtrl?.getScope() ?? null;
			const paperItems = activeScope
				? filterVisualFigures(currentItems, { kind: 'all', category: '', query: '', paperKey: activeScope.key }, api)
				: currentItems;
			const albumScopedItems = albumFilter
				? filterVisualFigures(paperItems, { kind: 'all', category: '', query: '', albumId: albumFilter }, api)
				: paperItems;
			const catSync = topbarCtrl.syncCategories(albumScopedItems, categoryFilter);
			currentCats = catSync.categories;
			categoryFilter = catSync.nextCategory;
			const filtered = filterVisualFigures(currentItems, {
				kind: kindFilter, category: categoryFilter, query: queryText,
				paperKey: activeScope?.key, albumId: albumsEnabled ? albumFilter : '',
				albumNames: albumsEnabled ? currentAlbumNames : undefined,
			}, api);
			currentFiltered = sortVisualFigures(filtered, sortMode);
			albumFilter = albumBar.sync({
				visible: albumsEnabled, albums: currentAlbums, scopeItems: paperItems,
				shownCount: currentFiltered.length, activeAlbumId: albumFilter,
			});
			const part=project.update(currentItems,currentFiltered, kernel.prefs?.get?.('images.gallery.projectView') === false ? '' : albumFilter,api,
				kernel.prefs?.get?.('images.gallery.largeLibrary') !== false,()=>renderGrid(0,true),isHandoutEnabled(kernel)?(rows)=>{projectExport=sortVisualFigures(rows,sortMode); void handoutRunner?.start(false);projectExport=null;}:null,overrideScrollTop===0&&!paging);
			currentFiltered=part.visible;
			activeDetail?.syncItems(currentFiltered);
			activeDetail?.syncAlbums(currentAlbums, albumsEnabled);
			const validIds = new Set(currentFiltered.map((it) => it.id));
			for (const id of [...selectedIds]) if (!validIds.has(id)) selectedIds.delete(id);
			topbarCtrl.setTotal(currentFiltered.length, currentItems.length);
			scopeCtrl?.syncBanner(currentFiltered.length, paperItems.length);
			batchBar.sync(selectedIds.size, currentFiltered.length, batchMode, {
				enabled: albumsEnabled, albums: currentAlbums, activeAlbumId: albumFilter,
			}, handoutRunner?.getState());
			observer = renderFigureMasonryGrid({
				doc, win, scroll, items: part.rows, totalCount: currentItems.length,
				signal: renderAbort.signal, cardImageUrls, revokers,
				layout: layoutMode, cardSize: effectiveCardSize(), batchMode, selectedIds,
				samePaperEnabled, activePaperKey: activeScope?.key,
				albumsEnabled, albumMap: currentAlbumMap,
				onFilterAlbum: (id) => { if (albumsEnabled) { albumFilter = id; renderGrid(0); } },
				loadImage: (target, signal) => loadVisualFigureImage(target, store, win, kernel, api, signal),
				onOpenDetail: openDetail,
				onFilterPaper: (target) => { scopeCtrl?.enter(target); },
				onToggleSelect: (target) => {
					if (selectedIds.has(target.id)) selectedIds.delete(target.id);
					else selectedIds.add(target.id);
					renderGrid();
				},
				onResetFilters: () => {
					if (activeScope && paperItems.length === 0) { scopeCtrl?.exit(false); return; }
					queryText = ''; kindFilter = 'all'; categoryFilter = ''; albumFilter = '';
					topbarCtrl.resetFilters();
					renderGrid();
				},
				onQuickCopy: (target) => copyFigureItem(target),
				onQuickJump: (target) => { void jumpToVisualFigure(target, win, kernel, api); },
				onQuickRemove: async (target) => { if (await removeItem(target)) { selectedIds.delete(target.id); renderGrid(); return true; } return false; },
			});
			scroll.scrollTop = preservedScrollTop;
		};
		const onPageKeyDown = (ev: Event) => {
			if (!page.isConnected) return;
			scopeCtrl?.handlePageKeyDown(ev, Boolean(activeDetail));
		};
		doc.addEventListener?.('keydown', onPageKeyDown);
		const unsubPrefs = observeGalleryPrefChanges(kernel, () => {
			if (!page.isConnected) return;
			samePaperEnabled = isSamePaperFilterEnabled(kernel);
			viewControlsEnabled = isViewControlsEnabled(kernel);
			cropSubfigureEnabled = isCropSubfigureEnabled(kernel);
			albumsEnabled = isAlbumsEnabled(kernel);
			paletteLinkEnabled = isPaletteLinkEnabled(kernel);
			assetBackupEnabled = isAssetBackupEnabled(kernel);
			handoutRunner?.setEnabled(isHandoutEnabled(kernel));
			if (!albumsEnabled) albumFilter = '';
			cardSize = readGalleryCardSize(win, kernel);
			imageOnly = readGalleryImageOnly(win, kernel);
			activeDetail?.setCropEnabled(cropSubfigureEnabled);
			activeDetail?.setPaletteLinkEnabled(paletteLinkEnabled);
			activeDetail?.syncAlbums(currentAlbums, albumsEnabled);
			topbarCtrl.syncViewControls({ visible: viewControlsEnabled, cardSize, imageOnly });
			topbarCtrl.setAssetBackupVisible(hasAssetBackupEntry());
			if (!samePaperEnabled && scopeCtrl?.getScope()) { scopeCtrl.exit(true); return; }
			syncPageViewAttrs();
			renderGrid();
		});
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
			dispose: () => { handoutRunner?.dispose(); activeDetail?.close(); activeDetail = null; clearMediaResources(false); unsub(); unsubPrefs(); doc.removeEventListener?.('keydown', onPageKeyDown); page.remove(); },
		};
	};
	return mountFigureLibraryHost({ win, doc, tabs, renderInto });
}
