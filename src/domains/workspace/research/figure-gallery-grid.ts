import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { buildFallbackImageIcon } from './figure-gallery-detail.ts';
import { formatPageBadge, shortCardTitleMarkup, type VisualFigureItem } from './figure-gallery-model.ts';
import { renderSafeInlineTitle, toPlainTitleText } from './figure-gallery-title.ts';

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
		scroll.appendChild(empty);
		return null;
	}

	const applyFallbackMedia = (media: HTMLElement, item: VisualFigureItem) => {
		media.setAttribute('data-state', 'fallback');
		media.replaceChildren(
			buildFallbackImageIcon(doc, 26) as unknown as Node,
			el(doc, 'div', 'zbf-fl-fallback-label', item.figure || t('图表', 'Figure')),
			el(doc, 'div', 'zbf-fl-fallback-note', t('预览暂不可用', 'Preview unavailable')),
		);
	};

	const grid = el(doc, 'div', 'zbf-fl-masonry');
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

	for (const item of items) {
		const card = el(doc, 'article', 'zbf-fl-card');
		card.setAttribute('data-figure-id', item.id);
		card.tabIndex = 0;
		const media = el(doc, 'div', 'zbf-fl-media');
		media.setAttribute('data-state', 'loading');
		if (item.width > 0 && item.height > 0) media.style.aspectRatio = `${item.width} / ${item.height}`;
		const quickJump = el(doc, 'button', 'zbf-fl-jump-quick', t('定位 PDF', 'PDF'));
		quickJump.type = 'button';
		quickJump.title = t('返回 PDF 准确位置', 'Jump to exact PDF location');
		quickJump.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			opts.onQuickJump(item);
		});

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

		card.append(media, quickJump, meta);
		card.addEventListener('click', () => { opts.onOpenDetail(item); });
		card.addEventListener('keydown', (ev) => {
			if ((ev as KeyboardEvent).key === 'Enter' || (ev as KeyboardEvent).key === ' ') {
				ev.preventDefault();
				opts.onOpenDetail(item);
			}
		});
		grid.appendChild(card);
		if (observer) {
			pendingByMedia.set(media, { media, item });
			observer.observe(media);
		} else {
			loadMedia(media, item);
		}
	}
	scroll.appendChild(grid);
	return observer;
}
