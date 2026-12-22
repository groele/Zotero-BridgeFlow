import { tLocale } from '../../../kernel/locale.ts';
import type { FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { createGalleryIcon, type GalleryIconName } from './figure-gallery-icons.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface FigureBatchAlbumState {
	readonly enabled: boolean;
	readonly albums: readonly FigureAlbumRecord[];
	readonly activeAlbumId: string;
}

export interface FigureBatchHandoutState {
	readonly enabled: boolean;
	readonly running?: boolean;
	readonly statusText?: string;
}

export interface FigureBatchBarOptions {
	readonly doc: Document;
	readonly onApplyCategory: (cat: string) => Promise<void>;
	readonly onBatchAddToAlbum?: (albumId: string) => Promise<void>;
	readonly onBatchRemoveFromAlbum?: (albumId: string) => Promise<void>;
	readonly onBatchDownloadPng?: () => Promise<void>;
	readonly onExportMarkdown: () => void;
	readonly onExportHandout?: (opts: { readonly includePersonalNotes: boolean }) => Promise<void>;
	readonly onCancelHandout?: () => void;
	readonly onBatchRemove: () => Promise<void>;
	readonly onSelectAll: () => void;
	readonly onClear: () => void;
}

export interface FigureBatchBarController {
	readonly bar: HTMLElement;
	readonly sync: (
		selectedCount: number,
		totalCount: number,
		active: boolean,
		albumState?: FigureBatchAlbumState,
		handoutState?: FigureBatchHandoutState,
	) => void;
	readonly setHandoutState: (state: FigureBatchHandoutState) => void;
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

function btnEl(
	doc: Document,
	className: string,
	action?: string,
	text?: string,
	icon?: GalleryIconName,
	iconSize = 13,
): HTMLButtonElement {
	const btn = el(doc, 'button', className, icon ? undefined : text, action ? { 'data-action': action } : undefined);
	btn.type = 'button';
	if (icon) {
		btn.append(createGalleryIcon(doc, icon, iconSize) as unknown as Node);
		if (text !== undefined) btn.append(el(doc, 'span', '', text));
	}
	return btn;
}

export function createFigureBatchBar(opts: FigureBatchBarOptions): FigureBatchBarController {
	const { doc } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const bar = el(doc, 'div', 'zbf-fl-batch-bar', undefined, {
		role: 'region',
		'aria-label': t('批量操作栏', 'Batch actions'),
	});
	bar.hidden = true;

	const infoGroup = el(doc, 'div', 'zbf-fl-batch-group');
	const countEl = el(doc, 'span', 'zbf-fl-batch-count', '');
	const selectAllBtn = btnEl(doc, 'zbf-fl-btn', 'select-all', t('全选', 'Select all'));
	selectAllBtn.addEventListener('click', () => { opts.onSelectAll(); });
	const clearBtn = btnEl(doc, 'zbf-fl-btn', 'clear-selection', t('取消选择', 'Clear'));
	clearBtn.addEventListener('click', () => { opts.onClear(); });
	infoGroup.append(countEl, selectAllBtn, clearBtn);

	const actionGroup = el(doc, 'div', 'zbf-fl-batch-group');
	const catInput = el(doc, 'input', 'zbf-fl-batch-cat', undefined, {
		'aria-label': t('批量设置分类', 'Set category for selected'),
	});
	catInput.type = 'text';
	catInput.placeholder = t('批量设置分类…', 'Set category…');

	let albumGroup: HTMLElement | null = null;
	let albumSelect: HTMLSelectElement | null = null;
	let addAlbumBtn: HTMLButtonElement | null = null;
	let removeAlbumBtn: HTMLButtonElement | null = null;
	let hasAlbums = false;

	if (opts.onBatchAddToAlbum || opts.onBatchRemoveFromAlbum) {
		albumGroup = el(doc, 'div', 'zbf-fl-batch-album-group');
		albumGroup.hidden = true;
		albumSelect = el(doc, 'select', 'zbf-fl-batch-album-select', undefined, {
			'data-role': 'batch-album-select',
			'aria-label': t('选择目标专辑', 'Target album'),
		});
		addAlbumBtn = btnEl(doc, 'zbf-fl-btn', 'batch-add-album', t('加入专辑', 'Add to album'), 'album');
		removeAlbumBtn = btnEl(doc, 'zbf-fl-btn', 'batch-remove-album', t('移出专辑', 'Remove from album'));
		albumGroup.append(albumSelect, addAlbumBtn, removeAlbumBtn);
	}

	let lastSelected = 0;
	let lastTotal = 0;
	let busy = false;
	let handoutEnabled = false;
	let handoutRunning = false;
	let handoutStatus = '';

	let handoutGroup: HTMLElement | null = null;
	let handoutBtn: HTMLButtonElement | null = null;
	let handoutNotesCheck: HTMLInputElement | null = null;
	let handoutCancelBtn: HTMLButtonElement | null = null;
	let handoutStatusEl: HTMLElement | null = null;

	const updateDisabled = () => {
		const locked = busy || handoutRunning;
		const none = lastSelected <= 0 || locked;
		selectAllBtn.disabled = lastTotal <= 0 || lastSelected >= lastTotal || locked;
		for (const ctrl of [clearBtn, catInput, applyCatBtn, downloadPngBtn, exportBtn, handoutBtn, handoutNotesCheck, removeBtn]) {
			if (ctrl) ctrl.disabled = none;
		}
		const albumDisabled = none || !hasAlbums || !albumSelect?.value;
		if (albumSelect) albumSelect.disabled = none || !hasAlbums;
		if (addAlbumBtn) addAlbumBtn.disabled = albumDisabled || !opts.onBatchAddToAlbum;
		if (removeAlbumBtn) removeAlbumBtn.disabled = albumDisabled || !opts.onBatchRemoveFromAlbum;
		if (handoutGroup) handoutGroup.hidden = !handoutEnabled;
		if (handoutCancelBtn) {
			handoutCancelBtn.hidden = !handoutEnabled || !handoutRunning;
			handoutCancelBtn.disabled = !handoutRunning;
		}
		if (handoutStatusEl) {
			const msg = handoutEnabled ? handoutStatus : '';
			handoutStatusEl.textContent = msg;
			handoutStatusEl.hidden = !msg;
		}
	};
	const runGuarded = (btn: HTMLButtonElement, fn: () => Promise<void>, after?: () => void) => {
		if (btn.disabled || busy || handoutRunning) return;
		busy = true;
		updateDisabled();
		void fn().finally(() => {
			busy = false;
			after?.();
			updateDisabled();
		});
	};

	const applyCatBtn = btnEl(doc, 'zbf-fl-btn', 'apply-category', t('应用分类', 'Apply'));
	const runApplyCategory = () => runGuarded(applyCatBtn, () => opts.onApplyCategory(catInput.value.trim()), () => {
		if (catInput.isConnected) catInput.value = '';
	});
	applyCatBtn.addEventListener('click', runApplyCategory);
	catInput.addEventListener('keydown', (ev) => {
		if ((ev as KeyboardEvent).key === 'Enter') { ev.preventDefault(); runApplyCategory(); }
	});

	if (addAlbumBtn && albumSelect && opts.onBatchAddToAlbum) {
		const onAdd = opts.onBatchAddToAlbum;
		addAlbumBtn.addEventListener('click', () => {
			const id = albumSelect?.value || '';
			if (id && addAlbumBtn) runGuarded(addAlbumBtn, () => onAdd(id));
		});
	}
	if (removeAlbumBtn && albumSelect && opts.onBatchRemoveFromAlbum) {
		const onRemove = opts.onBatchRemoveFromAlbum;
		removeAlbumBtn.addEventListener('click', () => {
			const id = albumSelect?.value || '';
			if (id && removeAlbumBtn) runGuarded(removeAlbumBtn, () => onRemove(id));
		});
	}
	albumSelect?.addEventListener('change', updateDisabled);

	let downloadPngBtn: HTMLButtonElement | null = null;
	if (opts.onBatchDownloadPng) {
		const onDownloadPng = opts.onBatchDownloadPng;
		downloadPngBtn = btnEl(doc, 'zbf-fl-btn', 'batch-download-png', t('下载 PNG', 'Download PNG'), 'download');
		downloadPngBtn.addEventListener('click', () => { if (downloadPngBtn) runGuarded(downloadPngBtn, onDownloadPng); });
	}
	const exportBtn = btnEl(doc, 'zbf-fl-btn', 'export-markdown', t('导出 Markdown', 'Export Markdown'), 'copy');
	exportBtn.addEventListener('click', () => { if (!exportBtn.disabled) opts.onExportMarkdown(); });

	if (opts.onExportHandout) {
		const onExportHandout = opts.onExportHandout;
		handoutGroup = el(doc, 'div', 'zbf-fl-batch-handout-group');
		handoutGroup.hidden = true;
		handoutBtn = btnEl(doc, 'zbf-fl-btn', 'export-handout', t('导出图册', 'Export Handout'), 'handout');
		handoutBtn.title = t('导出离线 HTML 组会图册（默认不含个人备注）', 'Export offline HTML handout (excludes personal notes by default)');
		handoutBtn.addEventListener('click', () => {
			if (!handoutBtn || handoutBtn.disabled || busy || handoutRunning) return;
			void onExportHandout({ includePersonalNotes: Boolean(handoutNotesCheck?.checked) });
		});
		const notesLabel = el(doc, 'label', 'zbf-fl-batch-handout-check');
		notesLabel.title = t('勾选后在图册中包含个人备注', 'Include personal notes in exported handout');
		handoutNotesCheck = el(doc, 'input', '', undefined, {
			'data-role': 'handout-include-notes',
			'aria-label': t('图册包含个人备注', 'Include personal notes in handout'),
		});
		handoutNotesCheck.type = 'checkbox';
		handoutNotesCheck.checked = false;
		notesLabel.append(handoutNotesCheck, el(doc, 'span', '', t('含备注', 'Notes')));
		handoutCancelBtn = btnEl(doc, 'zbf-fl-btn zbf-fl-btn-danger', 'cancel-handout', t('取消导出', 'Cancel'));
		handoutCancelBtn.hidden = true;
		handoutCancelBtn.addEventListener('click', () => { opts.onCancelHandout?.(); });
		handoutStatusEl = el(doc, 'span', 'zbf-fl-batch-handout-status', '', {
			'data-role': 'handout-status',
			role: 'status',
		});
		handoutStatusEl.hidden = true;
		handoutGroup.append(handoutBtn, notesLabel, handoutCancelBtn, handoutStatusEl);
	}

	const removeBtn = btnEl(doc, 'zbf-fl-btn zbf-fl-btn-danger', 'batch-remove', t('批量移除', 'Remove'));
	removeBtn.addEventListener('click', () => { runGuarded(removeBtn, opts.onBatchRemove); });

	actionGroup.append(catInput, applyCatBtn);
	if (albumGroup) actionGroup.appendChild(albumGroup);
	if (downloadPngBtn) actionGroup.appendChild(downloadPngBtn);
	actionGroup.appendChild(exportBtn);
	if (handoutGroup) actionGroup.appendChild(handoutGroup);
	actionGroup.appendChild(removeBtn);
	bar.append(infoGroup, actionGroup);

	const applyHandoutState = (state?: FigureBatchHandoutState) => {
		if (!state) return;
		handoutEnabled = Boolean(state.enabled);
		handoutRunning = handoutEnabled && Boolean(state.running);
		handoutStatus = handoutEnabled ? String(state.statusText || '') : '';
	};

	return {
		bar,
		setHandoutState: (state) => {
			applyHandoutState(state);
			updateDisabled();
		},
		sync: (selectedCount, totalCount, active, albumState, handoutState) => {
			lastSelected = selectedCount;
			lastTotal = totalCount;
			bar.hidden = !active;
			countEl.textContent = t(`已选 ${selectedCount} / ${totalCount} 项`, `${selectedCount} / ${totalCount} selected`);
			if (albumGroup && albumSelect) {
				const enabled = Boolean(albumState?.enabled);
				albumGroup.hidden = !enabled;
				const albums = albumState?.albums ?? [];
				hasAlbums = albums.length > 0;
				const prevValue = albumSelect.value;
				albumSelect.replaceChildren();
				if (!albums.length) {
					const opt = el(doc, 'option', '', t('暂无专辑', 'No albums'));
					opt.value = '';
					albumSelect.appendChild(opt);
					albumSelect.value = '';
				} else {
					for (const alb of albums) {
						const opt = el(doc, 'option', '', alb.name);
						opt.value = alb.id;
						albumSelect.appendChild(opt);
					}
					const preferred = albumState?.activeAlbumId && albums.some((a) => a.id === albumState.activeAlbumId)
						? albumState.activeAlbumId
						: (albums.some((a) => a.id === prevValue) ? prevValue : albums[0].id);
					albumSelect.value = preferred;
				}
			}
			applyHandoutState(handoutState);
			updateDisabled();
		},
	};
}
