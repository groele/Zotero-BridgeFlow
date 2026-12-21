import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { buildFallbackImageIcon } from './figure-gallery-detail.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import { formatPageBadge, shortCardTitleMarkup, type VisualFigureItem } from './figure-gallery-model.ts';
import { renderSafeInlineTitle, toPlainTitleText } from './figure-gallery-title.ts';
import type { FigureGalleryLayoutMode } from './figure-gallery-topbar.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export interface RenderFigureGridOptions {
	readonly doc: Document;
	readonly win: Window;
	readonly scroll: HTMLElement;
	readonly items: readonly VisualFigureItem[];
	readonly totalCount: number;
	readonly signal: AbortSignal;
	readonly cardImageUrls: Map<string, string>;
	readonly revokers: Array<() => void>;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onOpenDetail: (item: VisualFigureItem) => void;
	readonly onQuickJump: (item: VisualFigureItem) => void;
	readonly onQuickCopy?: (item: VisualFigureItem) => Promise<boolean>;
	readonly layout?: FigureGalleryLayoutMode;
	readonly batchMode?: boolean;
	readonly selectedIds?: ReadonlySet<string>;
	readonly onToggleSelect?: (item: VisualFigureItem) => void;
	readonly onResetFilters?: () => void;
}

export function renderFigureMasonryGrid(opts: RenderFigureGridOptions): IntersectionObserver | null {
	const { doc, win, scroll, items, totalCount, signal, cardImageUrls, revokers } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	scroll.replaceChildren();
	if (!items.length) {
		const empty = el(doc, 'div', 'zbf-fl-empty');
		empty.append(
			el(doc, 'h3', '', totalCount ? t('没有匹配的收藏图表', 'No matching figures') : t('还没有收藏图表', 'No bookmarked figures yet')),
			el(doc, 'p', '', totalCount
				? t('尝试清空搜索关键词或切换筛选分类。', 'Try clearing the search query or switching category filters.')
				: t('在 PDF 阅读器左侧「图表目录」中点击缩略图右上角的书签图标，即可一键收藏到这里。', 'Click the bookmark icon on any thumbnail in the PDF reader Figures sidebar to save it here.')),
		);
		if (totalCount > 0 && opts.onResetFilters) {
			const resetBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary zbf-fl-empty-reset', t('重置筛选', 'Reset filters'));
			resetBtn.type = 'button';
			resetBtn.setAttribute('data-action', 'reset-filters');
			resetBtn.addEventListener('click', () => { opts.onResetFilters?.(); });
			empty.appendChild(resetBtn);
		}
		scroll.appendChild(empty);
		return null;
	}

	const layout: FigureGalleryLayoutMode = opts.layout ?? 'masonry';
	const batchMode = Boolean(opts.batchMode);

	const applyFallbackMedia = (media: HTMLElement, item: VisualFigureItem) => {
		media.setAttribute('data-state', 'fallback');
		media.replaceChildren(
			buildFallbackImageIcon(doc, 26) as unknown as Node,
			el(doc, 'div', 'zbf-fl-fallback-label', item.figure || t('图表', 'Figure')),
			el(doc, 'div', 'zbf-fl-fallback-note', t('预览暂不可用', 'Preview unavailable')),
		);
	};

	const pendingByMedia = new Map<Element, { media: HTMLElement; item: VisualFigureItem }>();
	const loadMedia = (media: HTMLElement, item: VisualFigureItem) => {
		if (signal.aborted || media.getAttribute('data-loaded') === '1') return;
		media.setAttribute('data-loaded', '1');
		void opts.loadImage(item, signal).then((loaded) => {
			if (signal.aborted || !media.isConnected) { loaded?.revoke?.(); return; }
			if (!loaded?.url) { applyFallbackMedia(media, item); return; }
			if (loaded.revoke) revokers.push(loaded.revoke);
			cardImageUrls.set(item.id, loaded.url);
			const img = el(doc, 'img');
			img.alt = toPlainTitleText(item.figure || item.title);
			img.setAttribute('loading', 'lazy');
			img.addEventListener('error', () => { if (!signal.aborted && media.isConnected) applyFallbackMedia(media, item); });
			img.src = loaded.url;
			media.setAttribute('data-state', 'ready');
			media.replaceChildren(img);
		}).catch(() => { if (!signal.aborted && media.isConnected) applyFallbackMedia(media, item); });
	};

	let observer: IntersectionObserver | null = null;
	const IO = (win as unknown as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
		?? (globalThis as unknown as { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
	if (typeof IO === 'function') {
		try {
			observer = new IO((entries) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					const hit = pendingByMedia.get(entry.target);
					if (!hit) continue;
					pendingByMedia.delete(entry.target);
					observer?.unobserve(entry.target);
					loadMedia(hit.media, hit.item);
				}
			}, { root: scroll, rootMargin: '220px 0px' });
		} catch { observer = null; }
	}

	const createCard = (item: VisualFigureItem): HTMLElement => {
		const card = el(doc, 'article', 'zbf-fl-card');
		card.setAttribute('data-figure-id', item.id);
		card.tabIndex = 0;
		const selected = Boolean(batchMode && opts.selectedIds?.has(item.id));
		if (batchMode) card.setAttribute('data-selected', String(selected));
		const media = el(doc, 'div', 'zbf-fl-media');
		media.setAttribute('data-state', 'loading');
		if (item.width > 0 && item.height > 0) media.style.aspectRatio = `${item.width} / ${item.height}`;
		const quickActions = el(doc, 'div', 'zbf-fl-card-actions');
		if (opts.onQuickCopy) {
			const copyLabel = t('复制', 'Copy');
			const quickCopy = el(doc, 'button', 'zbf-fl-card-action-btn', copyLabel);
			quickCopy.type = 'button';
			quickCopy.setAttribute('data-action', 'quick-copy');
			quickCopy.title = t('复制图片到剪贴板', 'Copy image to clipboard');
			quickCopy.addEventListener('click', (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				if (quickCopy.disabled) return;
				quickCopy.disabled = true;
				quickCopy.removeAttribute('data-copied');
				void opts.onQuickCopy!(item).then((ok) => {
					if (!quickCopy.isConnected) return;
					quickCopy.textContent = ok ? t('已复制', 'Copied') : t('失败', 'Failed');
					if (ok) quickCopy.setAttribute('data-copied', 'true');
					setTimeout(() => {
						if (!quickCopy.isConnected) return;
						quickCopy.textContent = copyLabel;
						quickCopy.removeAttribute('data-copied');
					}, 1400);
				}).finally(() => {
					if (quickCopy.isConnected) quickCopy.disabled = false;
				});
			});
			quickActions.appendChild(quickCopy);
		}
		const quickJump = el(doc, 'button', 'zbf-fl-card-action-btn zbf-fl-jump-quick', t('定位 PDF', 'PDF'));
		quickJump.type = 'button';
		quickJump.title = t('返回 PDF 准确位置', 'Jump to exact PDF location');
		quickJump.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			opts.onQuickJump(item);
		});
		quickActions.appendChild(quickJump);

		const meta = el(doc, 'div', 'zbf-fl-meta');
		const cardTitle = el(doc, 'div', 'zbf-fl-card-title');
		renderSafeInlineTitle(doc, cardTitle, shortCardTitleMarkup(item));
		meta.appendChild(cardTitle);
		const sub = el(doc, 'div', 'zbf-fl-card-sub');
		const src = el(doc, 'span', 'zbf-fl-card-src');
		const rawSourceTitle = item.title || t('未命名文献', 'Untitled paper');
		renderSafeInlineTitle(doc, src, rawSourceTitle);
		const plainSourceTitle = toPlainTitleText(rawSourceTitle);
		if (plainSourceTitle) src.title = plainSourceTitle;
		sub.append(
			src,
			el(doc, 'span', 'zbf-fl-card-page', formatPageBadge(item)),
		);
		meta.appendChild(sub);
		if (item.category) {
			const chips = el(doc, 'div', 'zbf-fl-chip-row');
			chips.appendChild(el(doc, 'span', 'zbf-fl-chip', item.category));
			meta.appendChild(chips);
		}

		card.appendChild(media);
		if (batchMode) {
			const checkBtn = el(doc, 'button', 'zbf-fl-card-check');
			checkBtn.type = 'button';
			checkBtn.setAttribute('aria-pressed', String(selected));
			checkBtn.setAttribute('aria-label', selected ? t('取消选择', 'Deselect') : t('选择此图', 'Select figure'));
			checkBtn.appendChild(createGalleryIcon(doc, 'check', 12) as unknown as Node);
			checkBtn.addEventListener('click', (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				opts.onToggleSelect?.(item);
			});
			card.appendChild(checkBtn);
		}
		card.append(quickActions, meta);

		const activateCard = () => {
			if (batchMode) opts.onToggleSelect?.(item);
			else opts.onOpenDetail(item);
		};
		card.addEventListener('click', activateCard);
		card.addEventListener('keydown', (ev) => {
			const key = (ev as KeyboardEvent).key;
			if (key === 'Enter' || key === ' ') {
				ev.preventDefault();
				activateCard();
				return;
			}
			if (key === 'ArrowRight' || key === 'ArrowLeft') {
				const siblings = [...(card.parentElement?.querySelectorAll<HTMLElement>('.zbf-fl-card') ?? [])];
				const idx = siblings.indexOf(card);
				if (idx < 0) return;
				const next = siblings[idx + (key === 'ArrowRight' ? 1 : -1)];
				if (next) {
					ev.preventDefault();
					next.focus();
				}
			}
		});
		if (observer) {
			pendingByMedia.set(media, { media, item });
			observer.observe(media);
		} else {
			loadMedia(media, item);
		}
		return card;
	};

	if (layout === 'grouped') {
		const groups = new Map<string, { title: string; items: VisualFigureItem[] }>();
		for (const item of items) {
			const key = item.item || item.attachment || item.title || 'ungrouped';
			let bucket = groups.get(key);
			if (!bucket) {
				bucket = { title: item.title || t('未命名文献', 'Untitled paper'), items: [] };
				groups.set(key, bucket);
			}
			bucket.items.push(item);
		}
		for (const group of groups.values()) {
			const details = el(doc, 'details', 'zbf-fl-group');
			details.open = true;
			details.setAttribute('open', '');
			const summary = el(doc, 'summary', 'zbf-fl-group-head');
			const groupTitle = el(doc, 'span', 'zbf-fl-group-title');
			renderSafeInlineTitle(doc, groupTitle, group.title);
			const plainTitle = toPlainTitleText(group.title);
			if (plainTitle) groupTitle.title = plainTitle;
			summary.append(groupTitle, el(doc, 'span', 'zbf-fl-group-count', String(group.items.length)));
			const body = el(doc, 'div', 'zbf-fl-group-body');
			const grid = el(doc, 'div', 'zbf-fl-masonry');
			grid.setAttribute('data-layout', 'grouped');
			for (const item of group.items) grid.appendChild(createCard(item));
			body.appendChild(grid);
			details.append(summary, body);
			scroll.appendChild(details);
		}
		return observer;
	}

	const grid = el(doc, 'div', 'zbf-fl-masonry');
	grid.setAttribute('data-layout', layout);
	for (const item of items) grid.appendChild(createCard(item));
	scroll.appendChild(grid);
	return observer;
}
