import type { FigureLibrarySeed } from '../../../kernel/domain-ports.ts';
import { tLocale } from '../../../kernel/locale.ts';
import { findFigureCardById, focusElementWithoutScroll } from './figure-gallery-detail-loader.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import type { VisualFigureItem, VisualFigureKindFilter } from './figure-gallery-model.ts';
import { resolvePaperGroupKey } from './figure-gallery-order.ts';
import { renderSafeInlineTitle, toPlainTitleText } from './figure-gallery-title.ts';
import { FIGURE_LIBRARY_TAB_TYPE, ensureFigureLibraryTabIconStyle } from './figure-library-icon.ts';
import type { Sources } from './sources.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface FigureTabHost {
	add?(opts: { type: string; title: string; data?: Record<string, unknown>; select?: boolean; onClose?: () => void }): { id: string; container?: HTMLElement } | undefined;
	select?(id: string): void;
	close?(id: string): void;
}

export interface MountedGalleryView {
	readonly page: HTMLElement;
	readonly dispose: () => void;
	readonly focusSeed: (seed?: FigureLibrarySeed) => void;
}

export interface ActiveGalleryHandle {
	readonly tabId: string;
	readonly isAlive: () => boolean;
	readonly close: () => void;
	readonly focusSeed: (seed?: FigureLibrarySeed) => void;
}

const activeGalleries = new Map<Window, ActiveGalleryHandle>();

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

export function tryFocusExistingGallery(
	win: Window,
	doc: Document,
	pageId: string,
	tabs?: FigureTabHost,
	seed?: FigureLibrarySeed,
): boolean {
	const existing = activeGalleries.get(win);
	if (!existing || !existing.isAlive()) return false;
	if (existing.tabId && tabs?.select) {
		try {
			tabs.select(existing.tabId);
			if (seed) existing.focusSeed(seed);
			return true;
		} catch { return false; }
	}
	if (doc.getElementById?.(pageId)) {
		if (seed) existing.focusSeed(seed);
		return true;
	}
	return false;
}

export function mountFigureLibraryHost(opts: {
	readonly win: Window;
	readonly doc: Document;
	readonly tabs?: FigureTabHost;
	readonly renderInto: (hostEl: HTMLElement) => MountedGalleryView;
}): boolean {
	const { win, doc, tabs, renderInto } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	if (tabs?.add && tabs?.close) {
		ensureFigureLibraryTabIconStyle(doc);
		let done = false;
		let tabId = '';
		let mounted: MountedGalleryView | null = null;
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

export interface PaperScopeState {
	readonly key: string;
	readonly title: string;
}

export interface PaperScopeSnapshot {
	readonly query: string;
	readonly kind: VisualFigureKindFilter;
	readonly category: string;
	readonly albumId: string;
	readonly scrollTop: number;
	readonly triggerFigureId: string;
}

export interface PaperFilterState {
	readonly query: string;
	readonly kind: VisualFigureKindFilter;
	readonly category: string;
	readonly albumId?: string;
}

export interface PaperScopeController {
	readonly banner: HTMLElement;
	readonly getScope: () => PaperScopeState | null;
	readonly enter: (item: VisualFigureItem) => void;
	readonly exit: (restore?: boolean) => void;
	readonly syncBanner: (shownCount: number, paperTotal: number) => void;
	readonly handlePageKeyDown: (ev: Event, isDetailOpen: boolean) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
	attrs?: Record<string, string>,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
	return node;
}

export function createPaperScopeController(opts: {
	readonly doc: Document;
	readonly api: Sources;
	readonly scroll: HTMLElement;
	readonly isEnabled: () => boolean;
	readonly getFilters: () => PaperFilterState;
	readonly applyFilters: (next: PaperFilterState) => void;
	readonly onScopeChange: (overrideScrollTop?: number) => void;
}): PaperScopeController {
	const { doc, api, scroll } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	let scope: PaperScopeState | null = null;
	let snapshot: PaperScopeSnapshot | null = null;

	const banner = el(doc, 'div', 'zbf-fl-paper-banner', undefined, {
		role: 'region',
		'aria-label': t('同篇文献限定栏', 'Same-paper filter bar'),
	});
	banner.hidden = true;

	const backBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-paper-back', undefined, {
		'data-action': 'exit-paper-scope',
	});
	backBtn.type = 'button';
	backBtn.title = t('返回全部并恢复原筛选与滚动位置 (Esc)', 'Back to all & restore previous filters and scroll (Esc)');
	backBtn.append(
		createGalleryIcon(doc, 'back', 14) as unknown as Node,
		el(doc, 'span', '', t('返回全部', 'Back')),
	);

	const badgeEl = el(doc, 'span', 'zbf-fl-paper-badge', t('同篇限定（含 SI）', 'Same paper (incl. SI)'));
	const titleEl = el(doc, 'span', 'zbf-fl-paper-title');
	const countEl = el(doc, 'span', 'zbf-fl-paper-count', '');
	banner.append(backBtn, badgeEl, titleEl, countEl);

	const enter = (item: VisualFigureItem) => {
		if (!opts.isEnabled()) return;
		const key = item.paperKey || resolvePaperGroupKey(item, api);
		if (!scope) {
			const cur = opts.getFilters();
			snapshot = {
				query: cur.query,
				kind: cur.kind,
				category: cur.category,
				albumId: cur.albumId ?? '',
				scrollTop: Number(scroll.scrollTop || 0),
				triggerFigureId: item.id,
			};
		}
		scope = { key, title: item.title || t('未命名文献', 'Untitled paper') };
		opts.applyFilters({ query: '', kind: 'all', category: '', albumId: '' });
		opts.onScopeChange(0);
	};

	const exit = (restore = true) => {
		if (!scope) return;
		const snap = snapshot;
		scope = null;
		snapshot = null;
		if (restore && snap) {
			opts.applyFilters({ query: snap.query, kind: snap.kind, category: snap.category, albumId: snap.albumId });
			opts.onScopeChange(snap.scrollTop);
			focusElementWithoutScroll(findFigureCardById(scroll, snap.triggerFigureId));
			scroll.scrollTop = snap.scrollTop;
		} else {
			opts.onScopeChange();
		}
	};

	backBtn.addEventListener('click', () => { exit(true); });

	const syncBanner = (shownCount: number, paperTotal: number) => {
		if (!scope) {
			banner.hidden = true;
			banner.removeAttribute('data-paper-key');
			titleEl.textContent = '';
			countEl.textContent = '';
			return;
		}
		banner.hidden = false;
		banner.setAttribute('data-paper-key', scope.key);
		renderSafeInlineTitle(doc, titleEl, scope.title);
		titleEl.title = toPlainTitleText(scope.title);
		countEl.textContent = shownCount === paperTotal
			? t(`共 ${paperTotal} 张`, `${paperTotal} figures`)
			: t(`${shownCount} / ${paperTotal} 张`, `${shownCount} / ${paperTotal}`);
	};

	const handlePageKeyDown = (ev: Event, isDetailOpen: boolean) => {
		const ke = ev as KeyboardEvent & { stopped?: boolean };
		if (ke.defaultPrevented || ke.stopped || ke.key !== 'Escape' || isDetailOpen || !scope || ke.isComposing) return;
		const tag = String((ev.target as HTMLElement | null)?.tagName || '').toUpperCase();
		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
		ev.preventDefault?.();
		exit(true);
	};

	return {
		banner,
		getScope: () => scope,
		enter,
		exit,
		syncBanner,
		handlePageKeyDown,
	};
}
