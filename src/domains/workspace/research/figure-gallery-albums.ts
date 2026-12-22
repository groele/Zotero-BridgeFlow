import { tLocale } from '../../../kernel/locale.ts';
import type { AlbumMutationResult, FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { createGalleryIcon, type GalleryIconName } from './figure-gallery-icons.ts';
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

function btnEl(
	doc: Document,
	className: string,
	action: string,
	text: string,
	icon?: GalleryIconName,
): HTMLButtonElement {
	const btn = el(doc, 'button', className, icon ? undefined : text, { 'data-action': action });
	btn.type = 'button';
	if (icon) {
		btn.append(createGalleryIcon(doc, icon, 13) as unknown as Node, el(doc, 'span', '', text));
	}
	return btn;
}

export interface FigureAlbumBarOptions {
	readonly doc: Document;
	readonly visible: boolean;
	readonly onSelectAlbum: (albumId: string) => void;
	readonly onCreateAlbum: (name: string) => Promise<AlbumMutationResult>;
	readonly onRenameAlbum: (albumId: string, name: string) => Promise<AlbumMutationResult>;
	readonly onDeleteAlbum: (albumId: string) => Promise<boolean>;
	readonly onExportAlbumMarkdown: (album: FigureAlbumRecord) => void;
	readonly onExportAlbumPng: (album: FigureAlbumRecord) => Promise<void>;
}

export interface FigureAlbumBarController {
	readonly bar: HTMLElement;
	readonly sync: (state: {
		readonly visible: boolean;
		readonly albums: readonly FigureAlbumRecord[];
		readonly scopeItems: readonly VisualFigureItem[];
		readonly shownCount: number;
		readonly activeAlbumId: string;
	}) => string;
	readonly setStatus: (msg: string) => void;
}

export function createFigureAlbumBar(opts: FigureAlbumBarOptions): FigureAlbumBarController {
	const { doc } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const bar = el(doc, 'div', 'zbf-fl-album-strip', undefined, {
		role: 'region',
		'aria-label': t('科研图像专题专辑', 'Research figure albums'),
	});
	bar.hidden = !opts.visible;

	const chipsWrap = el(doc, 'div', 'zbf-fl-album-chips', undefined, {
		role: 'group',
		'aria-label': t('按专辑筛选', 'Filter by album'),
	});
	const actionsWrap = el(doc, 'div', 'zbf-fl-album-actions');

	const newBtn = btnEl(doc, 'zbf-fl-mini-btn zbf-fl-album-new-btn', 'new-album', t('新建专辑', 'New album'), 'plus');
	const formWrap = el(doc, 'div', 'zbf-fl-album-form');
	formWrap.hidden = true;
	const nameInput = el(doc, 'input', 'zbf-fl-album-input', undefined, {
		'data-role': 'album-name-input',
		'aria-label': t('专辑名称', 'Album name'),
	});
	nameInput.type = 'text';
	nameInput.placeholder = t('输入专辑名称…', 'Album name…');
	const confirmBtn = btnEl(doc, 'zbf-fl-mini-btn zbf-fl-album-confirm-btn', 'confirm-album-form', t('保存', 'Save'));
	const cancelBtn = btnEl(doc, 'zbf-fl-mini-btn', 'cancel-album-form', t('取消', 'Cancel'));
	formWrap.append(nameInput, confirmBtn, cancelBtn);

	const activeWrap = el(doc, 'div', 'zbf-fl-album-active-actions');
	activeWrap.hidden = true;
	const renameBtn = btnEl(doc, 'zbf-fl-mini-btn', 'rename-album', t('重命名', 'Rename'), 'edit');
	const deleteBtn = btnEl(doc, 'zbf-fl-mini-btn zbf-fl-btn-danger', 'delete-album', t('删除专辑', 'Delete'), 'trash');
	const exportMdBtn = btnEl(doc, 'zbf-fl-mini-btn', 'export-album-md', t('导出 Markdown', 'Export MD'), 'copy');
	const exportPngBtn = btnEl(doc, 'zbf-fl-mini-btn', 'export-album-png', t('下载 PNG', 'Download PNG'), 'download');
	activeWrap.append(renameBtn, deleteBtn, exportMdBtn, exportPngBtn);

	const statusEl = el(doc, 'span', 'zbf-fl-album-status', '', { role: 'status' });
	actionsWrap.append(newBtn, formWrap, activeWrap, statusEl);
	bar.append(chipsWrap, actionsWrap);

	let currentAlbums: readonly FigureAlbumRecord[] = [];
	let currentActiveId = '';
	let formMode: 'create' | 'rename' | null = null;
	let deleteArmedFor = '';
	let busy = false;

	const resetDeleteArm = () => {
		deleteArmedFor = '';
		deleteBtn.removeAttribute('data-confirm');
		const labelSpan = deleteBtn.querySelector('span');
		if (labelSpan) labelSpan.textContent = t('删除专辑', 'Delete');
		deleteBtn.title = t('删除当前专辑（保留所有原图与子图）', 'Delete album (keeps all figures & subfigures)');
	};

	const closeForm = () => {
		formMode = null;
		formWrap.hidden = true;
		newBtn.hidden = false;
		nameInput.value = '';
	};

	const openForm = (mode: 'create' | 'rename', initialValue = '') => {
		resetDeleteArm();
		formMode = mode;
		formWrap.hidden = false;
		newBtn.hidden = true;
		nameInput.value = initialValue;
		statusEl.textContent = '';
		nameInput.focus?.();
	};

	const translateError = (err?: string): string => {
		if (!err) return t('操作失败，请重试', 'Action failed');
		if (err.includes('empty')) return t('请输入专辑名称', 'Enter an album name');
		if (err.includes('exists')) return t('已存在同名专辑', 'Album name already exists');
		if (err.includes('not found')) return t('专辑不存在', 'Album not found');
		return t('保存失败，已回滚', 'Save failed; reverted');
	};

	const submitForm = async () => {
		if (busy || !formMode) return;
		const mode = formMode;
		const rawName = nameInput.value.trim();
		if (!rawName) { statusEl.textContent = t('请输入专辑名称', 'Enter an album name'); return; }
		busy = true;
		confirmBtn.disabled = true;
		try {
			const res = mode === 'create'
				? await opts.onCreateAlbum(rawName)
				: await opts.onRenameAlbum(currentActiveId, rawName);
			if (!res.ok) {
				statusEl.textContent = translateError(res.error);
				return;
			}
			closeForm();
			statusEl.textContent = mode === 'create'
				? t(`已创建专辑「${res.album?.name ?? rawName}」`, `Created "${res.album?.name ?? rawName}"`)
				: t(`已重命名为「${res.album?.name ?? rawName}」`, `Renamed to "${res.album?.name ?? rawName}"`);
		} finally {
			busy = false;
			confirmBtn.disabled = false;
		}
	};

	newBtn.addEventListener('click', () => { openForm('create', ''); });
	renameBtn.addEventListener('click', () => {
		const active = currentAlbums.find((alb) => alb.id === currentActiveId);
		if (active) openForm('rename', active.name);
	});
	cancelBtn.addEventListener('click', () => { closeForm(); statusEl.textContent = ''; });
	confirmBtn.addEventListener('click', () => { void submitForm(); });
	nameInput.addEventListener('keydown', (ev) => {
		const ke = ev as KeyboardEvent;
		if (ke.key === 'Enter') {
			ev.preventDefault();
			ev.stopPropagation();
			void submitForm();
		} else if (ke.key === 'Escape') {
			ev.preventDefault();
			ev.stopPropagation();
			closeForm();
		}
	});

	deleteBtn.addEventListener('click', async () => {
		if (busy || !currentActiveId) return;
		const active = currentAlbums.find((alb) => alb.id === currentActiveId);
		if (!active) return;
		if (deleteArmedFor !== active.id) {
			deleteArmedFor = active.id;
			deleteBtn.setAttribute('data-confirm', 'true');
			const labelSpan = deleteBtn.querySelector('span');
			if (labelSpan) labelSpan.textContent = t('确认删除（保留图片）', 'Confirm delete (keep images)');
			statusEl.textContent = t('再次点击确认删除专辑，原图与子图将完整保留', 'Click again to delete album; images stay intact');
			return;
		}
		busy = true;
		deleteBtn.disabled = true;
		try {
			const ok = await opts.onDeleteAlbum(active.id);
			resetDeleteArm();
			statusEl.textContent = ok
				? t(`已删除专辑「${active.name}」，原图与子图已保留`, `Deleted "${active.name}"; figures kept`)
				: t('删除专辑失败，已回滚', 'Failed to delete album');
		} finally {
			busy = false;
			deleteBtn.disabled = false;
		}
	});

	exportMdBtn.addEventListener('click', () => {
		const active = currentAlbums.find((alb) => alb.id === currentActiveId);
		if (!active || exportMdBtn.disabled) return;
		opts.onExportAlbumMarkdown(active);
		statusEl.textContent = t(`已导出专辑「${active.name}」Markdown`, `Exported "${active.name}" Markdown`);
	});

	exportPngBtn.addEventListener('click', () => {
		const active = currentAlbums.find((alb) => alb.id === currentActiveId);
		if (!active || exportPngBtn.disabled || busy) return;
		busy = true;
		exportPngBtn.disabled = true;
		void opts.onExportAlbumPng(active).finally(() => {
			busy = false;
			exportPngBtn.disabled = false;
		});
	});

	resetDeleteArm();

	return {
		bar,
		setStatus: (msg) => { statusEl.textContent = msg; },
		sync: ({ visible, albums, scopeItems, shownCount, activeAlbumId }) => {
			currentAlbums = albums;
			bar.hidden = !visible;
			if (!visible) {
				closeForm();
				resetDeleteArm();
				currentActiveId = '';
				return '';
			}
			const validActive = albums.some((alb) => alb.id === activeAlbumId) ? activeAlbumId : '';
			if (validActive !== currentActiveId) {
				if (formMode === 'rename') closeForm();
				resetDeleteArm();
			}
			currentActiveId = validActive;

			const counts = new Map<string, number>();
			for (const item of scopeItems) {
				for (const albId of item.albumIds) {
					counts.set(albId, (counts.get(albId) ?? 0) + 1);
				}
			}

			chipsWrap.replaceChildren();
			const addChip = (id: string, label: string, count: number, color?: string) => {
				const chip = el(doc, 'button', 'zbf-fl-album-chip', undefined, {
					'data-album-id': id,
					'aria-pressed': String(id === currentActiveId),
				});
				chip.type = 'button';
				if (color) {
					const dot = el(doc, 'span', 'zbf-fl-album-dot');
					dot.style.backgroundColor = color;
					chip.appendChild(dot);
				} else {
					chip.appendChild(createGalleryIcon(doc, 'album', 12) as unknown as Node);
				}
				chip.append(el(doc, 'span', '', label), el(doc, 'span', 'zbf-fl-cat-count', String(count)));
				chip.addEventListener('click', () => {
					resetDeleteArm();
					opts.onSelectAlbum(id);
				});
				chipsWrap.appendChild(chip);
			};

			addChip('', t('全部图库', 'All figures'), scopeItems.length);
			for (const alb of albums) {
				addChip(alb.id, alb.name, counts.get(alb.id) ?? 0, alb.color || '#2563eb');
			}

			const hasActive = Boolean(currentActiveId);
			activeWrap.hidden = !hasActive;
			exportMdBtn.disabled = !hasActive || shownCount <= 0;
			exportPngBtn.disabled = !hasActive || shownCount <= 0 || busy;
			return currentActiveId;
		},
	};
}
