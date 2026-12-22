import type { FigurePaletteLinkPort } from '../../../kernel/domain-ports.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import type { AlbumMutationResult, FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { createFigureCropOverlay, type CreateSubfigurePayload } from './figure-gallery-crop-overlay.ts';
import { createBackdropToneControls, createFigureDetailActions, createFigureZoomControls } from './figure-gallery-detail-actions.ts';
import { createFigureDetailSidebar, type FigureDetailPatch } from './figure-gallery-detail-side.ts';
import { buildFallbackImageIcon, createFigureDetailStage } from './figure-gallery-detail-stage.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { createFigureDetailKeyHandler, createFigureDetailNavControls, createShortcutHintBar, trapModalFocus } from './figure-gallery-nav.ts';

export { buildFallbackImageIcon };
export type { FigureDetailPatch };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface FigureDetailHandle {
	readonly close: () => void;
	readonly setCropEnabled: (enabled: boolean) => void;
	readonly setPaletteLinkEnabled: (enabled: boolean) => void;
	readonly syncAlbums: (albums: readonly FigureAlbumRecord[], enabled: boolean) => void;
	readonly syncItems: (items: readonly VisualFigureItem[]) => void;
}

export interface FigureDetailOptions {
	readonly host: HTMLElement;
	readonly doc: Document;
	readonly item: VisualFigureItem;
	readonly items?: readonly VisualFigureItem[];
	readonly categories: readonly string[];
	readonly initialImageUrl?: string;
	readonly cropEnabled?: boolean;
	readonly albumsEnabled?: boolean;
	readonly paletteLinkEnabled?: boolean;
	readonly palettePort?: FigurePaletteLinkPort | null;
	readonly kernel?: PluginKernel;
	readonly getAlbums?: () => readonly FigureAlbumRecord[];
	readonly onSetItemAlbums?: (item: VisualFigureItem, albumIds: readonly string[]) => Promise<boolean>;
	readonly onCreateAlbumAndAssign?: (item: VisualFigureItem, name: string) => Promise<AlbumMutationResult>;
	readonly getPreviewUrl?: (item: VisualFigureItem) => string | undefined;
	readonly getAllItems?: () => readonly VisualFigureItem[];
	readonly findParentItem?: (item: VisualFigureItem) => VisualFigureItem | null;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onPreloadNeighbors?: (items: readonly VisualFigureItem[], currentIndex: number) => () => void;
	readonly onJump: (item: VisualFigureItem) => Promise<boolean>;
	readonly onCopyImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly onDownloadImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly onCreateSubfigure?: (payload: CreateSubfigurePayload) => Promise<VisualFigureItem | null>;
	readonly onOpenResearchDesk?: (item: VisualFigureItem) => void;
	readonly onSaveEdit: (item: VisualFigureItem, patch: FigureDetailPatch) => Promise<boolean>;
	readonly onRemove: (item: VisualFigureItem) => Promise<boolean>;
	readonly onClose?: (lastViewed: VisualFigureItem) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function openFigureDetailModal(opts: FigureDetailOptions): FigureDetailHandle {
	const { host, doc, categories } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const win = doc.defaultView as (Window & typeof globalThis) | null;
	const rawList = opts.items?.length ? [...opts.items] : [opts.item];
	const initialIdx = rawList.findIndex((it) => it.id === opts.item.id);
	const navItems: VisualFigureItem[] = initialIdx >= 0 ? rawList : [opts.item];
	let currentIndex = initialIdx >= 0 ? initialIdx : 0;
	let closed = false;
	let sideOpen = true;
	let cropEnabled = opts.cropEnabled !== false && typeof opts.onCreateSubfigure === 'function';

	const currentItem = (): VisualFigureItem => navItems[currentIndex] ?? opts.item;

	const backdrop = el(doc, 'div', 'zbf-fl-detail-backdrop');
	backdrop.setAttribute('role', 'dialog');
	backdrop.setAttribute('aria-modal', 'true');

	const modal = el(doc, 'div', 'zbf-fl-detail');
	modal.setAttribute('data-side-open', 'true');

	const stage = el(doc, 'div', 'zbf-fl-stage');
	stage.tabIndex = -1;
	const stageBar = el(doc, 'div', 'zbf-fl-stage-bar');
	const stageNav = el(doc, 'div', 'zbf-fl-stage-actions');
	const navGroup = el(doc, 'div', 'zbf-fl-nav-group');
	const stageRight = el(doc, 'div', 'zbf-fl-stage-actions');
	const stageBody = el(doc, 'div', 'zbf-fl-stage-body');
	const stageView = el(doc, 'div', 'zbf-fl-stage-view');

	const prevBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '‹');
	prevBtn.type = 'button'; prevBtn.setAttribute('data-nav', 'prev');
	prevBtn.title = t('上一张 (←)', 'Previous (←)'); prevBtn.setAttribute('aria-label', prevBtn.title);

	const counterEl = el(doc, 'span', 'zbf-fl-counter', '1 / 1');

	const nextBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '›');
	nextBtn.type = 'button'; nextBtn.setAttribute('data-nav', 'next');
	nextBtn.title = t('下一张 (→)', 'Next (→)'); nextBtn.setAttribute('aria-label', nextBtn.title);

	const syncNavState = () => {
		counterEl.textContent = `${currentIndex + 1} / ${navItems.length}`;
		prevBtn.disabled = currentIndex <= 0;
		nextBtn.disabled = currentIndex >= navItems.length - 1;
	};

	let cancelPreload: (() => void) | null = null;
	const progressBar = el(doc, 'div', 'zbf-fl-stage-progress');
	progressBar.hidden = true;

	let cropCtrl: ReturnType<typeof createFigureCropOverlay> | null = null;
	let sidebarCtrl: ReturnType<typeof createFigureDetailSidebar> | null = null;

	const zoomControls = createFigureZoomControls(doc, () => stageCtrl);
	const stageCtrl = createFigureDetailStage({
		doc,
		stageView,
		loadImage: opts.loadImage,
		onZoomChange: zoomControls.syncZoom,
		onScaleChange: zoomControls.syncScale,
		onTransformChange: () => { cropCtrl?.syncLayout(); },
		onLoadStateChange: (state) => {
			progressBar.hidden = state === 'hd' || state === 'fallback';
			sidebarCtrl?.setHdVisible(state === 'hd');
		},
		onImageDimensions: (w, h) => {
			sidebarCtrl?.setDimensions(w, h);
			cropCtrl?.syncLayout();
		},
	});
	const bgSwatches = createBackdropToneControls(doc, stage);

	const cropBtn = el(doc, 'button', 'zbf-fl-btn');
	cropBtn.type = 'button';
	cropBtn.setAttribute('data-action', 'crop-subfigure');
	cropBtn.setAttribute('aria-pressed', 'false');
	cropBtn.title = t('框选裁剪子图 (X)', 'Crop subfigure (X)');
	cropBtn.append(
		createGalleryIcon(doc, 'crop', 14) as unknown as Node,
		el(doc, 'span', '', t('裁剪子图', 'Crop')),
	);
	cropBtn.hidden = !cropEnabled;
	cropBtn.addEventListener('click', () => { if (cropEnabled) cropCtrl?.toggle(); });

	const status = el(doc, 'div', 'zbf-fl-side-status', '');
	status.setAttribute('role', 'status');
	const noteInput = el(doc, 'textarea');

	const jumpBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary', t('返回 PDF 位置', 'Go to PDF'));
	jumpBtn.type = 'button';
	jumpBtn.addEventListener('click', async () => {
		jumpBtn.disabled = true;
		try {
			const ok = await opts.onJump(currentItem());
			if (!ok) status.textContent = t('原 PDF 或条目不可用', 'Source PDF or item unavailable');
		} finally { jumpBtn.disabled = false; }
	});

	const toggleSide = () => {
		sideOpen = !sideOpen;
		modal.setAttribute('data-side-open', String(sideOpen));
		infoBtn.setAttribute('aria-pressed', String(sideOpen));
	};

	const infoBtn = el(doc, 'button', 'zbf-fl-btn', t('信息', 'Info'));
	infoBtn.type = 'button';
	infoBtn.setAttribute('aria-pressed', 'true');
	infoBtn.title = t('展开/收起信息栏 (I)', 'Toggle info drawer (I)');
	infoBtn.addEventListener('click', toggleSide);

	const closeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '✕');
	closeBtn.type = 'button';
	closeBtn.title = t('关闭 (Esc)', 'Close (Esc)');
	closeBtn.setAttribute('aria-label', closeBtn.title);

	const actions = createFigureDetailActions({
		doc, win, statusEl: status, isClosed: () => closed, getCurrentItem: currentItem,
		getNoteText: () => noteInput.value, getStage: () => stageCtrl, getPreviewUrl: opts.getPreviewUrl,
		loadImage: opts.loadImage, onCopyImage: opts.onCopyImage, onDownloadImage: opts.onDownloadImage,
		paletteLinkEnabled: opts.paletteLinkEnabled, palettePort: opts.palettePort, kernel: opts.kernel,
	});

	const close = () => {
		if (closed) return;
		closed = true;
		cancelPreload?.();
		cancelPreload = null;
		cropCtrl?.dispose();
		actions.dispose();
		const viewed = currentItem();
		stageCtrl.dispose();
		doc.removeEventListener?.('keydown', onKeyDown, true);
		backdrop.remove();
		opts.onClose?.(viewed);
	};

	const openTargetItem = (target: VisualFigureItem) => {
		cropCtrl?.cancel();
		const idx = navItems.findIndex((it) => it.id === target.id);
		if (idx >= 0) {
			currentIndex = idx;
		} else {
			navItems.splice(currentIndex + 1, 0, target);
			currentIndex += 1;
		}
		renderCurrent();
	};

	sidebarCtrl = createFigureDetailSidebar({
		doc, win, backdrop, categories, status, noteInput, captionCopyBtn: actions.captionCopyBtn,
		paletteBtn: actions.paletteBtn, paletteBar: actions.paletteBar,
		albumsEnabled: opts.albumsEnabled, getAlbums: opts.getAlbums,
		onSetItemAlbums: opts.onSetItemAlbums, onCreateAlbumAndAssign: opts.onCreateAlbumAndAssign,
		getCurrentItem: currentItem, onSaveEdit: opts.onSaveEdit,
		onItemPatched: (patch) => { navItems[currentIndex] = { ...currentItem(), ...patch }; },
		onRemove: opts.onRemove, onRemoved: close, onOpenParent: openTargetItem,
	});

	if (opts.onCreateSubfigure) {
		cropCtrl = createFigureCropOverlay({
			doc,
			win,
			stageBody,
			stageView,
			statusEl: status,
			getStage: () => stageCtrl,
			getCurrentItem: currentItem,
			getExistingLabels: (item) => {
				const pool = opts.getAllItems?.() ?? navItems;
				return pool
					.filter((it) => !item.paperKey || !it.paperKey || it.paperKey === item.paperKey)
					.map((it) => it.figure);
			},
			resolveHighRes: opts.loadImage,
			onCreateSubfigure: opts.onCreateSubfigure,
			onStateChange: (active) => {
				cropBtn.setAttribute('aria-pressed', String(active));
				modal.setAttribute('data-cropping', String(active));
			},
			onCreated: (created) => {
				if (!navItems.some((it) => it.id === created.id)) navItems.splice(currentIndex + 1, 0, created);
				syncNavState();
				sidebarCtrl?.showCreatedSubfigure(created, openTargetItem);
			},
		});
	}

	navGroup.append(prevBtn, counterEl, nextBtn);
	stageNav.append(navGroup, zoomControls.zoomGroup, bgSwatches);
	stageRight.append(cropBtn, actions.copyBtn, actions.downloadBtn, jumpBtn, infoBtn, closeBtn);
	stageBar.append(stageNav, stageRight);
	stageBody.append(progressBar, stageView);
	stage.append(stageBar, stageBody);
	modal.append(stage, sidebarCtrl.side);
	backdrop.appendChild(modal);

	const goToIndex = (next: number) => {
		if (next < 0 || next >= navItems.length || next === currentIndex) return;
		cropCtrl?.cancel();
		currentIndex = next;
		renderCurrent();
	};
	const navigate = (delta: -1 | 1) => { goToIndex(currentIndex + delta); };
	const navControls = createFigureDetailNavControls({ doc, items: navItems, getPreviewUrl: opts.getPreviewUrl, onNavigate: navigate, onSelectIndex: goToIndex });
	stageBody.append(navControls.edgePrevBtn, navControls.edgeNextBtn);
	if (navControls.filmstrip) stage.appendChild(navControls.filmstrip);
	let shortcutHint = createShortcutHintBar(doc, cropEnabled);
	stage.appendChild(shortcutHint);

	const resolveParent = (item: VisualFigureItem): VisualFigureItem | null => {
		if (!item.isSubfigure || !item.parentBookmarkId) return null;
		if (opts.findParentItem) return opts.findParentItem(item);
		return (opts.getAllItems?.() ?? navItems).find((it) => it.id === item.parentBookmarkId) ?? null;
	};

	const renderCurrent = () => {
		const item = currentItem();
		const label = item.figure || t('未命名图表', 'Untitled figure');
		backdrop.setAttribute('aria-label', label);
		backdrop.setAttribute('data-figure-id', item.id);
		backdrop.setAttribute('data-subfigure', String(item.isSubfigure));
		syncNavState();
		navControls.sync(currentIndex);
		actions.reset();
		sidebarCtrl?.renderItem(item, resolveParent(item));

		const previewUrl = opts.getPreviewUrl?.(item)
			?? (item.id === opts.item.id ? opts.initialImageUrl : undefined);
		stageCtrl.showItem(item, previewUrl, false);
		cancelPreload?.();
		cancelPreload = opts.onPreloadNeighbors ? opts.onPreloadNeighbors(navItems, currentIndex) : null;
	};

	prevBtn.addEventListener('click', () => { navigate(-1); });
	nextBtn.addEventListener('click', () => { navigate(1); });
	closeBtn.addEventListener('click', close);
	backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });

	const baseKeyDown = createFigureDetailKeyHandler({
		doc,
		win,
		itemCount: navItems.length,
		onClose: close,
		onCopy: () => { void actions.triggerCopy(); },
		onNavigate: navigate,
		onSelectIndex: goToIndex,
		onZoomIn: () => { stageCtrl.zoomBy(0.25); },
		onZoomOut: () => { stageCtrl.zoomBy(-0.25); },
		onZoomReset: () => { stageCtrl.setZoom('fit'); },
		onRotate: () => { stageCtrl.rotateCW(); },
		onToggleInfo: toggleSide,
		onToggleCrop: () => { if (cropEnabled) cropCtrl?.toggle(); },
	});
	const onKeyDown = (ev: Event) => {
		const ke = ev as KeyboardEvent;
		if (ke.key === 'Tab') { trapModalFocus(modal, ke); return; }
		if (cropCtrl?.isActive() && cropCtrl.handleKeyDown(ke)) return;
		baseKeyDown(ev);
	};

	doc.addEventListener?.('keydown', onKeyDown, true);
	host.appendChild(backdrop);
	renderCurrent();
	try { stage.focus?.({ preventScroll: true }); } catch {
		try { stage.focus?.(); } catch { /* ignore */ }
	}

	return {
		close,
		setCropEnabled: (enabled: boolean) => {
			cropEnabled = Boolean(enabled && opts.onCreateSubfigure);
			cropBtn.hidden = !cropEnabled;
			if (!cropEnabled) cropCtrl?.cancel();
			const nextHint = createShortcutHintBar(doc, cropEnabled);
			if (shortcutHint.parentElement === stage) shortcutHint.textContent = nextHint.textContent;
		},
		setPaletteLinkEnabled: (enabled: boolean) => {
			if (!closed) { actions.setPaletteLinkEnabled(enabled); sidebarCtrl?.syncPaletteVisibility(); }
		},
		syncAlbums: (albums: readonly FigureAlbumRecord[], enabled: boolean) => {
			if (!closed) sidebarCtrl?.syncAlbums(albums, enabled);
		},
		syncItems: (nextItems: readonly VisualFigureItem[]) => {
			if (closed) return;
			const cur = currentItem();
			const refreshed = nextItems.length ? [...nextItems] : [cur];
			const idx = refreshed.findIndex((it) => it.id === cur.id);
			if (idx >= 0) {
				navItems.splice(0, navItems.length, ...refreshed);
				currentIndex = idx;
				syncNavState();
				navControls.sync(currentIndex);
			}
		},
	};
}
