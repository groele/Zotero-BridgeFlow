import { tLocale } from '../../../kernel/locale.ts';
import {
	createFigureBatchBar,
	type FigureBatchAlbumState,
	type FigureBatchBarController,
	type FigureBatchBarOptions,
} from './figure-gallery-batch-bar.ts';
import { createGalleryIcon, type GalleryIconName } from './figure-gallery-icons.ts';
import type { VisualFigureItem, VisualFigureKindFilter, VisualFigureSortMode } from './figure-gallery-model.ts';
import { createGalleryViewControls, type FigureCardSize } from './figure-gallery-view-state.ts';
import { UNCATEGORIZED_FILTER } from './figure-library.ts';
import { createFigureLibraryIcon } from './figure-library-icon.ts';

export { createFigureBatchBar };
export type { FigureBatchAlbumState, FigureBatchBarController, FigureBatchBarOptions };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export type FigureGalleryLayoutMode = 'masonry' | 'uniform' | 'grouped';

export interface FigureGalleryTopbarOptions {
	readonly doc: Document;
	readonly initialKind: VisualFigureKindFilter;
	readonly initialSort: VisualFigureSortMode;
	readonly initialLayout: FigureGalleryLayoutMode;
	readonly initialCardSize?: FigureCardSize;
	readonly initialImageOnly?: boolean;
	readonly showViewControls?: boolean;
	readonly onQueryChange: (q: string) => void;
	readonly onKindChange: (kind: VisualFigureKindFilter) => void;
	readonly onCategoryChange: (cat: string) => void;
	readonly onSortChange: (sort: VisualFigureSortMode) => void;
	readonly onLayoutChange: (layout: FigureGalleryLayoutMode) => void;
	readonly onCardSizeChange?: (size: FigureCardSize) => void;
	readonly onImageOnlyChange?: (imageOnly: boolean) => void;
	readonly onBatchModeToggle: (active: boolean) => void;
	readonly showAssetBackup?: boolean;
	readonly onOpenAssetBackup?: () => void;
}

export interface FigureGalleryTopbarController {
	readonly topbar: HTMLElement;
	readonly catStrip: HTMLElement;
	readonly setTotal: (filtered: number, total: number) => void;
	readonly syncCategories: (allItems: readonly VisualFigureItem[], currentCat: string) => { categories: string[]; nextCategory: string };
	readonly setFilters: (state: { query: string; kind: VisualFigureKindFilter; category: string }) => void;
	readonly resetFilters: () => void;
	readonly syncViewControls: (state: { visible: boolean; cardSize: FigureCardSize; imageOnly: boolean }) => void;
	readonly setBatchActive: (active: boolean) => void;
	readonly setAssetBackupVisible: (visible: boolean) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string, attrs?: Record<string, string>): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
	return node;
}

function btnEl(doc: Document, className: string, action?: string, text?: string, icon?: GalleryIconName, iconSize = 13): HTMLButtonElement {
	const btn = el(doc, 'button', className, icon ? undefined : text, action ? { 'data-action': action } : undefined);
	btn.type = 'button';
	if (icon) {
		btn.append(createGalleryIcon(doc, icon, iconSize) as unknown as Node);
		if (text !== undefined) btn.append(el(doc, 'span', '', text));
	}
	return btn;
}

export function createFigureGalleryTopbar(opts: FigureGalleryTopbarOptions): FigureGalleryTopbarController {
	const { doc } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const topbar = el(doc, 'header', 'zbf-fl-topbar');

	const brand = el(doc, 'div', 'zbf-fl-brand');
	const brandIcon = createFigureLibraryIcon(doc, 20);
	brandIcon.setAttribute('class', 'zbf-fl-brand-icon');
	const titleEl = el(doc, 'h1', 'zbf-fl-title', t('图表素材库', 'Figure Library'));
	const totalEl = el(doc, 'span', 'zbf-fl-total', '0');
	brand.append(brandIcon as unknown as Node, titleEl, totalEl);

	const filters = el(doc, 'div', 'zbf-fl-filters');

	const searchWrap = el(doc, 'div', 'zbf-fl-search-wrap');
	const searchIcon = el(doc, 'span', 'zbf-fl-search-icon', undefined, { 'aria-hidden': 'true' });
	searchIcon.appendChild(createGalleryIcon(doc, 'search', 14) as unknown as Node);
	const searchPlaceholder = t('搜索图号、文献、分类或备注…', 'Search figures, papers, tags…');
	const search = el(doc, 'input', 'zbf-fl-search', undefined, { 'aria-label': searchPlaceholder });
	search.type = 'search';
	search.placeholder = searchPlaceholder;
	const clearLabel = t('清空搜索', 'Clear search');
	const searchClear = btnEl(doc, 'zbf-fl-search-clear', undefined, undefined, 'clear', 12);
	searchClear.hidden = true;
	searchClear.title = clearLabel;
	searchClear.setAttribute('aria-label', clearLabel);
	search.addEventListener('input', () => {
		searchClear.hidden = !search.value;
		opts.onQueryChange(search.value);
	});
	searchClear.addEventListener('click', () => {
		search.value = '';
		searchClear.hidden = true;
		opts.onQueryChange('');
		search.focus?.();
	});
	searchWrap.append(searchIcon, search, searchClear);

	const pills = el(doc, 'div', 'zbf-fl-pills');
	const kindButtons: HTMLButtonElement[] = [];
	for (const spec of [
		{ value: 'all' as const, label: t('全部', 'All') },
		{ value: 'figure' as const, label: t('插图', 'Figures') },
		{ value: 'table' as const, label: t('表格', 'Tables') },
	]) {
		const btn = el(doc, 'button', 'zbf-fl-pill', spec.label, {
			'data-kind': spec.value,
			'aria-pressed': String(opts.initialKind === spec.value),
		});
		btn.type = 'button';
		btn.addEventListener('click', () => {
			for (const b of kindButtons) b.setAttribute('aria-pressed', String(b === btn));
			opts.onKindChange(spec.value);
		});
		kindButtons.push(btn);
		pills.appendChild(btn);
	}

	const catLabel = t('按分类筛选', 'Filter by category');
	const catSelect = el(doc, 'select', 'zbf-fl-cat', undefined, { 'aria-label': catLabel });
	const catStrip = el(doc, 'div', 'zbf-fl-cat-strip', undefined, { role: 'group', 'aria-label': catLabel });
	catStrip.hidden = true;
	let catChips: HTMLButtonElement[] = [];
	const syncChipPressed = (value: string) => {
		for (const chip of catChips) chip.setAttribute('aria-pressed', String(chip.getAttribute('data-category') === value));
	};
	catSelect.addEventListener('change', () => {
		syncChipPressed(catSelect.value);
		opts.onCategoryChange(catSelect.value);
	});

	const sortSelect = el(doc, 'select', 'zbf-fl-sort', undefined, { 'aria-label': t('排序方式', 'Sort figures') });
	for (const optSpec of [
		{ value: 'paper' as const, label: t('按论文与图序', 'By paper & figure') },
		{ value: 'recent' as const, label: t('最近收藏', 'Recently added') },
		{ value: 'category' as const, label: t('按分类', 'By category') },
	]) {
		const opt = el(doc, 'option', '', optSpec.label);
		opt.value = optSpec.value;
		sortSelect.appendChild(opt);
	}
	sortSelect.value = opts.initialSort;
	sortSelect.addEventListener('change', () => { opts.onSortChange(sortSelect.value as VisualFigureSortMode); });

	filters.append(searchWrap, pills, catSelect, sortSelect);

	const topActions = el(doc, 'div', 'zbf-fl-top-actions');
	const layoutGroup = el(doc, 'div', 'zbf-fl-layout-group', undefined, {
		role: 'group',
		'aria-label': t('视图布局', 'Layout mode'),
	});
	const layoutButtons: HTMLButtonElement[] = [];
	const layoutSpecs: ReadonlyArray<{ value: FigureGalleryLayoutMode; icon: GalleryIconName; label: string }> = [
		{ value: 'masonry', icon: 'gridMasonry', label: t('瀑布流', 'Masonry') },
		{ value: 'uniform', icon: 'gridUniform', label: t('统一画框', 'Uniform') },
		{ value: 'grouped', icon: 'groupPaper', label: t('按论文分组', 'By paper') },
	];
	for (const spec of layoutSpecs) {
		const btn = el(doc, 'button', 'zbf-fl-layout-btn', undefined, {
			'data-layout': spec.value,
			'aria-pressed': String(opts.initialLayout === spec.value),
			'aria-label': spec.label,
		});
		btn.type = 'button';
		btn.title = spec.label;
		btn.append(
			createGalleryIcon(doc, spec.icon, 14) as unknown as Node,
			el(doc, 'span', 'zbf-fl-layout-label', spec.label),
		);
		btn.addEventListener('click', () => {
			for (const b of layoutButtons) b.setAttribute('aria-pressed', String(b === btn));
			opts.onLayoutChange(spec.value);
		});
		layoutButtons.push(btn);
		layoutGroup.appendChild(btn);
	}

	const viewControls = createGalleryViewControls({
		doc,
		initialCardSize: opts.initialCardSize ?? 'medium',
		initialImageOnly: Boolean(opts.initialImageOnly),
		visible: opts.showViewControls !== false,
		onCardSizeChange: (size) => { opts.onCardSizeChange?.(size); },
		onImageOnlyChange: (imageOnly) => { opts.onImageOnlyChange?.(imageOnly); },
	});

	let batchActive = false;
	const batchBtn = btnEl(doc, 'zbf-fl-btn zbf-fl-batch-toggle', 'toggle-batch', t('批量选择', 'Select'), 'batch', 14);
	batchBtn.setAttribute('aria-pressed', 'false');
	batchBtn.addEventListener('click', () => {
		batchActive = !batchActive;
		batchBtn.setAttribute('aria-pressed', String(batchActive));
		opts.onBatchModeToggle(batchActive);
	});

	const backupTip = t('科研图像独立备份与恢复', 'Figure assets backup & restore');
	const backupBtn = btnEl(doc, 'zbf-fl-btn zbf-fl-backup-btn', 'open-asset-backup', t('备份', 'Backup'), 'backup', 14);
	backupBtn.title = backupTip;
	backupBtn.setAttribute('aria-label', backupTip);
	backupBtn.hidden = !(opts.showAssetBackup && opts.onOpenAssetBackup);
	backupBtn.addEventListener('click', () => { opts.onOpenAssetBackup?.(); });

	topActions.append(layoutGroup, viewControls.root, batchBtn, backupBtn);
	topbar.append(brand, filters, topActions);

	const setFilters = (state: { query: string; kind: VisualFigureKindFilter; category: string }) => {
		search.value = state.query;
		searchClear.hidden = !state.query;
		for (const b of kindButtons) b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === state.kind));
		catSelect.value = state.category;
		syncChipPressed(state.category);
	};

	return {
		topbar,
		catStrip,
		setTotal: (filtered, total) => {
			totalEl.textContent = filtered === total ? String(total) : `${filtered}/${total}`;
		},
		syncCategories: (allItems, currentCat) => {
			const counts = new Map<string, number>();
			let uncatCount = 0;
			for (const it of allItems) {
				const c = it.category.trim();
				if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
				else uncatCount += 1;
			}
			const categories = [...counts.keys()].sort((a, b) => a.localeCompare(b));
			catSelect.replaceChildren();
			const addOpt = (value: string, label: string) => {
				const opt = el(doc, 'option', '', label);
				opt.value = value;
				catSelect.appendChild(opt);
			};
			addOpt('', t('全部分类', 'All categories'));
			if (uncatCount > 0) addOpt(UNCATEGORIZED_FILTER, t('未分类', 'Uncategorized'));
			for (const c of categories) addOpt(c, c);
			const nextCategory = [...catSelect.options].some((o) => o.value === currentCat) ? currentCat : '';
			catSelect.value = nextCategory;

			catStrip.replaceChildren();
			catChips = [];
			catStrip.hidden = categories.length === 0;
			if (categories.length > 0) {
				const addChip = (value: string, label: string, count: number) => {
					const chip = el(doc, 'button', 'zbf-fl-cat-chip', undefined, {
						'data-category': value,
						'aria-pressed': String(value === nextCategory),
					});
					chip.type = 'button';
					chip.append(el(doc, 'span', '', label), el(doc, 'span', 'zbf-fl-cat-count', String(count)));
					chip.addEventListener('click', () => {
						catSelect.value = value;
						syncChipPressed(value);
						opts.onCategoryChange(value);
					});
					catChips.push(chip);
					catStrip.appendChild(chip);
				};
				addChip('', t('全部', 'All'), allItems.length);
				if (uncatCount > 0) addChip(UNCATEGORIZED_FILTER, t('未分类', 'Uncategorized'), uncatCount);
				for (const c of categories) addChip(c, c, counts.get(c) ?? 0);
			}
			return { categories, nextCategory };
		},
		setFilters,
		resetFilters: () => { setFilters({ query: '', kind: 'all', category: '' }); },
		syncViewControls: (state) => { viewControls.sync(state); },
		setBatchActive: (active) => {
			batchActive = active;
			batchBtn.setAttribute('aria-pressed', String(active));
		},
		setAssetBackupVisible: (visible) => {
			backupBtn.hidden = !(visible && opts.onOpenAssetBackup);
		},
	};
}
