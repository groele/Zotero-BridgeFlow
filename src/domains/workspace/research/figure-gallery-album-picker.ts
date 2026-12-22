import { tLocale } from '../../../kernel/locale.ts';
import type { AlbumMutationResult, FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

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

export interface DetailAlbumPickerOptions {
	readonly doc: Document;
	readonly statusEl: HTMLElement;
	readonly onSetItemAlbums: (item: VisualFigureItem, albumIds: readonly string[]) => Promise<boolean>;
	readonly onCreateAlbumAndAssign?: (item: VisualFigureItem, name: string) => Promise<AlbumMutationResult>;
}

export interface DetailAlbumPickerController {
	readonly root: HTMLElement;
	readonly render: (item: VisualFigureItem, albums: readonly FigureAlbumRecord[], enabled: boolean) => void;
}

export function createDetailAlbumPicker(opts: DetailAlbumPickerOptions): DetailAlbumPickerController {
	const { doc, statusEl } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const root = el(doc, 'div', 'zbf-fl-field zbf-fl-album-picker', undefined, {
		'data-role': 'detail-albums',
	});
	root.hidden = true;

	const header = el(doc, 'div', 'zbf-fl-side-note-head');
	header.appendChild(el(doc, 'span', '', t('专题专辑', 'Albums')));
	const listWrap = el(doc, 'div', 'zbf-fl-album-toggle-list');

	const quickRow = el(doc, 'div', 'zbf-fl-album-quick-row');
	const quickInput = el(doc, 'input', 'zbf-fl-album-quick-input', undefined, {
		'data-role': 'detail-new-album-input',
		'aria-label': t('新建并加入专辑', 'Create and assign album'),
	});
	quickInput.type = 'text';
	quickInput.placeholder = t('新建专辑并加入…', 'New album…');
	const quickAddBtn = el(doc, 'button', 'zbf-fl-mini-btn', undefined, {
		'data-action': 'detail-create-album',
		'aria-label': t('新建并加入专辑', 'Create & add'),
	});
	quickAddBtn.type = 'button';
	quickAddBtn.append(createGalleryIcon(doc, 'plus', 12) as unknown as Node, el(doc, 'span', '', t('新建', 'Add')));
	quickRow.append(quickInput, quickAddBtn);

	root.append(header, listWrap, quickRow);

	let activeItem: VisualFigureItem | null = null;
	let currentAlbums: readonly FigureAlbumRecord[] = [];
	let currentEnabled = false;
	let busy = false;

	const renderList = () => {
		listWrap.replaceChildren();
		const item = activeItem;
		if (!item || !currentEnabled || item.origin !== 'bookmark') {
			root.hidden = true;
			return;
		}
		root.hidden = false;
		const memberSet = new Set(item.albumIds);
		if (!currentAlbums.length) {
			listWrap.appendChild(el(doc, 'span', 'zbf-fl-album-empty-hint', t('暂无专辑，可在下方快速新建', 'No albums yet — create one below')));
		} else {
			for (const alb of currentAlbums) {
				const selected = memberSet.has(alb.id);
				const chip = el(doc, 'button', 'zbf-fl-album-toggle', undefined, {
					'data-action': 'toggle-item-album',
					'data-album-id': alb.id,
					'aria-pressed': String(selected),
				});
				chip.type = 'button';
				const dot = el(doc, 'span', 'zbf-fl-album-dot');
				dot.style.backgroundColor = alb.color || '#2563eb';
				chip.append(dot, el(doc, 'span', '', alb.name));
				if (selected) chip.appendChild(createGalleryIcon(doc, 'check', 11) as unknown as Node);
				chip.addEventListener('click', async () => {
					if (busy || !activeItem) return;
					const cur = activeItem;
					const next = cur.albumIds.includes(alb.id)
						? cur.albumIds.filter((id) => id !== alb.id)
						: [...cur.albumIds, alb.id];
					busy = true;
					chip.disabled = true;
					try {
						const ok = await opts.onSetItemAlbums(cur, next);
						if (ok) {
							activeItem = { ...cur, albumIds: next };
							renderList();
							statusEl.textContent = next.includes(alb.id)
								? t(`已加入「${alb.name}」`, `Added to "${alb.name}"`)
								: t(`已移出「${alb.name}」`, `Removed from "${alb.name}"`);
						} else {
							statusEl.textContent = t('更新专辑失败，已回滚', 'Failed to update album');
						}
					} finally {
						busy = false;
						chip.disabled = false;
					}
				});
				listWrap.appendChild(chip);
			}
		}
		quickRow.hidden = typeof opts.onCreateAlbumAndAssign !== 'function';
	};

	const submitQuickCreate = async () => {
		if (busy || !activeItem || !opts.onCreateAlbumAndAssign) return;
		const name = quickInput.value.trim();
		if (!name) { statusEl.textContent = t('请输入专辑名称', 'Enter an album name'); return; }
		busy = true;
		quickAddBtn.disabled = true;
		try {
			const res = await opts.onCreateAlbumAndAssign(activeItem, name);
			if (!res.ok || !res.album) {
				statusEl.textContent = res.error?.includes('exists')
					? t('已存在同名专辑', 'Album name already exists')
					: t('创建专辑失败', 'Failed to create album');
				return;
			}
			quickInput.value = '';
			if (!currentAlbums.some((a) => a.id === res.album!.id)) {
				currentAlbums = [...currentAlbums, res.album];
			}
			if (!activeItem.albumIds.includes(res.album.id)) {
				activeItem = { ...activeItem, albumIds: [...activeItem.albumIds, res.album.id] };
			}
			renderList();
			statusEl.textContent = t(`已创建并加入「${res.album.name}」`, `Created & added to "${res.album.name}"`);
		} finally {
			busy = false;
			quickAddBtn.disabled = false;
		}
	};

	quickAddBtn.addEventListener('click', () => { void submitQuickCreate(); });
	quickInput.addEventListener('keydown', (ev) => {
		const ke = ev as KeyboardEvent;
		if (ke.key === 'Enter') {
			ev.preventDefault();
			ev.stopPropagation();
			void submitQuickCreate();
		}
	});

	return {
		root,
		render: (item, albums, enabled) => {
			activeItem = item;
			currentAlbums = albums;
			currentEnabled = enabled;
			renderList();
		},
	};
}
