import { tLocale } from '../../../kernel/locale.ts';
import { createGalleryIcon, type GalleryIconName } from './figure-gallery-icons.ts';
import type { VisualFigureItem, VisualFigureKindFilter, VisualFigureSortMode } from './figure-gallery-model.ts';
import { UNCATEGORIZED_FILTER } from './figure-library.ts';
import { createFigureLibraryIcon } from './figure-library-icon.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export type FigureGalleryLayoutMode = 'masonry' | 'uniform' | 'grouped';

export interface FigureGalleryTopbarOptions {
	readonly doc: Document;
	readonly initialKind: VisualFigureKindFilter;
	readonly initialSort: VisualFigureSortMode;
	readonly initialLayout: FigureGalleryLayoutMode;
	readonly onQueryChange: (q: string) => void;
	readonly onKindChange: (kind: VisualFigureKindFilter) => void;
	readonly onCategoryChange: (cat: string) => void;
	readonly onSortChange: (sort: VisualFigureSortMode) => void;
	readonly onLayoutChange: (layout: FigureGalleryLayoutMode) => void;
	readonly onBatchModeToggle: (active: boolean) => void;
}

export interface FigureGalleryTopbarController {
	readonly topbar: HTMLElement;
	readonly setTotal: (filtered: number, total: number) => void;
	readonly syncCategories: (allItems: readonly VisualFigureItem[], currentCat: string) => {
		categories: string[];
		nextCategory: string;
	};
	readonly resetFilters: () => void;
	readonly setBatchActive: (active: boolean) => void;
}

export interface FigureBatchBarOptions {
	readonly doc: Document;
	readonly onApplyCategory: (cat: string) => Promise<void>;
	readonly onExportMarkdown: () => void;
	readonly onBatchRemove: () => Promise<void>;
	readonly onSelectAll: () => void;
	readonly onClear: () => void;
}

export interface FigureBatchBarController {
	readonly bar: HTMLElement;
	readonly sync: (selectedCount: number, totalCount: number, active: boolean) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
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
	const searchIcon = el(doc, 'span', 'zbf-fl-search-icon');
	searchIcon.setAttribute('aria-hidden', 'true');
	searchIcon.appendChild(createGalleryIcon(doc, 'search', 14) as unknown as Node);
	const search = el(doc, 'input', 'zbf-fl-search');
	search.type = 'search';
	search.placeholder = t('搜索图号、文献、分类或备注…', 'Search figures, papers, tags…');
	search.setAttribute('aria-label', search.placeholder);
	const searchClear = el(doc, 'button', 'zbf-fl-search-clear');
	searchClear.type = 'button';
	searchClear.hidden = true;
	const clearLabel = t('清空搜索', 'Clear search');
	searchClear.title = clearLabel;
	searchClear.setAttribute('aria-label', clearLabel);
	searchClear.appendChild(createGalleryIcon(doc, 'clear', 12) as unknown as Node);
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
		const btn = el(doc, 'button', 'zbf-fl-pill', spec.label);
		btn.type = 'button';
		btn.setAttribute('data-kind', spec.value);
		btn.setAttribute('aria-pressed', String(opts.initialKind === spec.value));
		btn.addEventListener('click', () => {
			for (const b of kindButtons) b.setAttribute('aria-pressed', String(b === btn));
			opts.onKindChange(spec.value);
		});
		kindButtons.push(btn);
		pills.appendChild(btn);
	}

	const catSelect = el(doc, 'select', 'zbf-fl-cat');
	catSelect.setAttribute('aria-label', t('按分类筛选', 'Filter by category'));
	catSelect.addEventListener('change', () => { opts.onCategoryChange(catSelect.value); });

	const sortSelect = el(doc, 'select', 'zbf-fl-sort');
	sortSelect.setAttribute('aria-label', t('排序方式', 'Sort figures'));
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
	sortSelect.addEventListener('change', () => {
		opts.onSortChange(sortSelect.value as VisualFigureSortMode);
	});

	filters.append(searchWrap, pills, catSelect, sortSelect);

	const topActions = el(doc, 'div', 'zbf-fl-top-actions');
	const layoutGroup = el(doc, 'div', 'zbf-fl-layout-group');
	layoutGroup.setAttribute('role', 'group');
	layoutGroup.setAttribute('aria-label', t('视图布局', 'Layout mode'));
	const layoutButtons: HTMLButtonElement[] = [];
	const layoutSpecs: ReadonlyArray<{ value: FigureGalleryLayoutMode; icon: GalleryIconName; label: string }> = [
		{ value: 'masonry', icon: 'gridMasonry', label: t('瀑布流', 'Masonry') },
		{ value: 'uniform', icon: 'gridUniform', label: t('统一画框', 'Uniform') },
		{ value: 'grouped', icon: 'groupPaper', label: t('按论文分组', 'By paper') },
	];
	for (const spec of layoutSpecs) {
		const btn = el(doc, 'button', 'zbf-fl-layout-btn');
		btn.type = 'button';
		btn.setAttribute('data-layout', spec.value);
		btn.setAttribute('aria-pressed', String(opts.initialLayout === spec.value));
		btn.title = spec.label;
		btn.setAttribute('aria-label', spec.label);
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

	let batchActive = false;
	const batchBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-batch-toggle');
	batchBtn.type = 'button';
	batchBtn.setAttribute('data-action', 'toggle-batch');
	batchBtn.setAttribute('aria-pressed', 'false');
	batchBtn.append(
		createGalleryIcon(doc, 'batch', 14) as unknown as Node,
		el(doc, 'span', '', t('批量选择', 'Select')),
	);
	batchBtn.addEventListener('click', () => {
		batchActive = !batchActive;
		batchBtn.setAttribute('aria-pressed', String(batchActive));
		opts.onBatchModeToggle(batchActive);
	});

	topActions.append(layoutGroup, batchBtn);
	topbar.append(brand, filters, topActions);

	return {
		topbar,
		setTotal: (filtered, total) => {
			totalEl.textContent = filtered === total ? String(total) : `${filtered}/${total}`;
		},
		syncCategories: (allItems, currentCat) => {
			const categories = [...new Set(allItems.map((it) => it.category.trim()).filter(Boolean))]
				.sort((a, b) => a.localeCompare(b));
			const hasUncat = allItems.some((it) => !it.category.trim());
			catSelect.replaceChildren();
			const addOpt = (value: string, label: string) => {
				const opt = el(doc, 'option', '', label);
				opt.value = value;
				catSelect.appendChild(opt);
			};
			addOpt('', t('全部分类', 'All categories'));
			if (hasUncat) addOpt(UNCATEGORIZED_FILTER, t('未分类', 'Uncategorized'));
			for (const c of categories) addOpt(c, c);
			const nextCategory = [...catSelect.options].some((o) => o.value === currentCat) ? currentCat : '';
			catSelect.value = nextCategory;
			return { categories, nextCategory };
		},
		resetFilters: () => {
			search.value = '';
			searchClear.hidden = true;
			for (const b of kindButtons) {
				b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === 'all'));
			}
			catSelect.value = '';
		},
		setBatchActive: (active) => {
			batchActive = active;
			batchBtn.setAttribute('aria-pressed', String(active));
		},
	};
}

export function createFigureBatchBar(opts: FigureBatchBarOptions): FigureBatchBarController {
	const { doc } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const bar = el(doc, 'div', 'zbf-fl-batch-bar');
	bar.hidden = true;
	bar.setAttribute('role', 'region');
	bar.setAttribute('aria-label', t('批量操作栏', 'Batch actions'));

	const infoGroup = el(doc, 'div', 'zbf-fl-batch-group');
	const countEl = el(doc, 'span', 'zbf-fl-batch-count', '');
	const selectAllBtn = el(doc, 'button', 'zbf-fl-btn', t('全选', 'Select all'));
	selectAllBtn.type = 'button';
	selectAllBtn.setAttribute('data-action', 'select-all');
	selectAllBtn.addEventListener('click', () => { opts.onSelectAll(); });
	const clearBtn = el(doc, 'button', 'zbf-fl-btn', t('取消选择', 'Clear'));
	clearBtn.type = 'button';
	clearBtn.setAttribute('data-action', 'clear-selection');
	clearBtn.addEventListener('click', () => { opts.onClear(); });
	infoGroup.append(countEl, selectAllBtn, clearBtn);

	const actionGroup = el(doc, 'div', 'zbf-fl-batch-group');
	const catInput = el(doc, 'input', 'zbf-fl-batch-cat');
	catInput.type = 'text';
	catInput.placeholder = t('批量设置分类…', 'Set category…');
	catInput.setAttribute('aria-label', t('批量设置分类', 'Set category for selected'));

	let lastSelected = 0;
	let busy = false;
	const updateDisabled = () => {
		const none = lastSelected <= 0 || busy;
		clearBtn.disabled = none;
		catInput.disabled = none;
		applyCatBtn.disabled = none;
		exportBtn.disabled = none;
		removeBtn.disabled = none;
	};

	const applyCatBtn = el(doc, 'button', 'zbf-fl-btn', t('应用分类', 'Apply'));
	applyCatBtn.type = 'button';
	applyCatBtn.setAttribute('data-action', 'apply-category');
	const runApplyCategory = () => {
		if (applyCatBtn.disabled || busy) return;
		busy = true;
		updateDisabled();
		void opts.onApplyCategory(catInput.value.trim()).finally(() => {
			busy = false;
			if (catInput.isConnected) catInput.value = '';
			updateDisabled();
		});
	};
	applyCatBtn.addEventListener('click', runApplyCategory);
	catInput.addEventListener('keydown', (ev) => {
		if ((ev as KeyboardEvent).key === 'Enter') {
			ev.preventDefault();
			runApplyCategory();
		}
	});

	const exportBtn = el(doc, 'button', 'zbf-fl-btn');
	exportBtn.type = 'button';
	exportBtn.setAttribute('data-action', 'export-markdown');
	exportBtn.append(
		createGalleryIcon(doc, 'copy', 13) as unknown as Node,
		el(doc, 'span', '', t('导出 Markdown', 'Export Markdown')),
	);
	exportBtn.addEventListener('click', () => {
		if (!exportBtn.disabled) opts.onExportMarkdown();
	});

	const removeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-danger', t('批量移除', 'Remove'));
	removeBtn.type = 'button';
	removeBtn.setAttribute('data-action', 'batch-remove');
	removeBtn.addEventListener('click', () => {
		if (removeBtn.disabled || busy) return;
		busy = true;
		updateDisabled();
		void opts.onBatchRemove().finally(() => {
			busy = false;
			updateDisabled();
		});
	});

	actionGroup.append(catInput, applyCatBtn, exportBtn, removeBtn);
	bar.append(infoGroup, actionGroup);

	return {
		bar,
		sync: (selectedCount, totalCount, active) => {
			lastSelected = selectedCount;
			bar.hidden = !active;
			countEl.textContent = t(
				`已选 ${selectedCount} / ${totalCount} 项`,
				`${selectedCount} / ${totalCount} selected`,
			);
			selectAllBtn.disabled = totalCount <= 0 || selectedCount >= totalCount || busy;
			updateDisabled();
		},
	};
}
