import { tLocale } from '../../../kernel/locale.ts';
import type { AlbumMutationResult, FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import { createDetailAlbumPicker } from './figure-gallery-album-picker.ts';
import { renderDetailParentSlot, renderDetailRemoveSlot } from './figure-gallery-detail-actions.ts';
import { formatPageBadge, type VisualFigureItem } from './figure-gallery-model.ts';
import { appendSafeInlineTitle, toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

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

export interface FigureDetailPatch {
	readonly figure: string;
	readonly category: string;
	readonly note: string;
}

export interface FigureDetailSidebarController {
	readonly side: HTMLElement;
	readonly renderItem: (item: VisualFigureItem, parentItem: VisualFigureItem | null) => void;
	readonly syncAlbums: (albums: readonly FigureAlbumRecord[], enabled: boolean) => void;
	readonly syncPaletteVisibility: () => void;
	readonly setDimensions: (width: number, height: number) => void;
	readonly setHdVisible: (visible: boolean) => void;
	readonly showCreatedSubfigure: (created: VisualFigureItem, onOpen: (sub: VisualFigureItem) => void) => void;
}

export function createFigureDetailSidebar(opts: {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly backdrop: HTMLElement;
	readonly categories: readonly string[];
	readonly status: HTMLElement;
	readonly noteInput: HTMLTextAreaElement;
	readonly captionCopyBtn: HTMLButtonElement;
	readonly paletteBtn?: HTMLButtonElement;
	readonly paletteBar?: HTMLElement;
	readonly albumsEnabled?: boolean;
	readonly getAlbums?: () => readonly FigureAlbumRecord[];
	readonly onSetItemAlbums?: (item: VisualFigureItem, albumIds: readonly string[]) => Promise<boolean>;
	readonly onCreateAlbumAndAssign?: (item: VisualFigureItem, name: string) => Promise<AlbumMutationResult>;
	readonly getCurrentItem: () => VisualFigureItem;
	readonly onSaveEdit: (item: VisualFigureItem, patch: FigureDetailPatch) => Promise<boolean>;
	readonly onItemPatched: (patch: Partial<Pick<VisualFigureItem, 'figure' | 'category' | 'note' | 'albumIds'>>) => void;
	readonly onRemove: (item: VisualFigureItem) => Promise<boolean>;
	readonly onRemoved: () => void;
	readonly onOpenParent: (parent: VisualFigureItem) => void;
}): FigureDetailSidebarController {
	const { doc, win, backdrop, categories, status, noteInput } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const side = el(doc, 'aside', 'zbf-fl-side');
	const sideHead = el(doc, 'div', 'zbf-fl-side-head');
	const sideTitle = el(doc, 'h2', 'zbf-fl-side-title', '');
	sideHead.appendChild(sideTitle);

	const meta = el(doc, 'div', 'zbf-fl-meta-card');
	const dimBadge = el(doc, 'span', 'zbf-fl-chip', '');
	dimBadge.hidden = true;
	const hdBadge = el(doc, 'span', 'zbf-fl-hd-badge', t('高清原图', 'HD'));
	hdBadge.hidden = true;
	const subBadge = el(doc, 'span', 'zbf-fl-chip zbf-fl-chip-sub', t('子图', 'Subfigure'));
	subBadge.hidden = true;
	const parentSlot = el(doc, 'div', 'zbf-fl-parent-source');
	parentSlot.hidden = true;

	const datalistId = 'zbf-fl-cat-datalist';
	const datalist = el(doc, 'datalist');
	datalist.id = datalistId;
	for (const cat of categories) {
		const opt = el(doc, 'option');
		opt.value = cat;
		datalist.appendChild(opt);
	}

	const figField = el(doc, 'label', 'zbf-fl-field', t('图号', 'Label'));
	const figInput = el(doc, 'input');
	figField.appendChild(figInput);

	const catField = el(doc, 'label', 'zbf-fl-field', t('分类', 'Tag'));
	const catInput = el(doc, 'input');
	catInput.setAttribute('list', datalistId);
	catInput.placeholder = t('机制图 / 光谱 / 对比表', 'Mechanism, Spectra, Table');
	catField.appendChild(catInput);

	noteInput.placeholder = t('简短记录…', 'Brief note…');
	const noteField = el(doc, 'label', 'zbf-fl-field');
	const noteHead = el(doc, 'div', 'zbf-fl-side-note-head');
	const noteTitle = el(doc, 'span', '', t('备注', 'Note'));
	noteHead.append(noteTitle, opts.captionCopyBtn);
	const noteValue = (item: VisualFigureItem) => item.evidence?.interpretation !== undefined ? item.note : item.note || item.caption;
	noteField.append(noteHead, noteInput);

	const statusRow = el(doc, 'div', 'zbf-fl-status-row');
	const createdJumpSlot = el(doc, 'span');
	statusRow.append(status, createdJumpSlot);

	const saveBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary', t('保存修改', 'Save changes'));
	saveBtn.type = 'button';

	const syncDirty = () => {
		const cur = opts.getCurrentItem();
		const dirty = figInput.value.trim() !== cur.figure.trim()
			|| catInput.value.trim() !== cur.category.trim()
			|| noteInput.value.trim() !== noteValue(cur).trim();
		if (dirty) saveBtn.setAttribute('data-dirty', 'true');
		else saveBtn.removeAttribute('data-dirty');
	};
	const onFieldKeyDown = (ev: Event) => {
		const ke = ev as KeyboardEvent;
		if ((ke.ctrlKey || ke.metaKey) && ke.key === 'Enter') {
			ev.preventDefault?.();
			saveBtn.click();
		}
	};
	for (const inp of [figInput, catInput, noteInput]) {
		inp.addEventListener('input', syncDirty);
		inp.addEventListener('keydown', onFieldKeyDown);
	}

	saveBtn.addEventListener('click', async () => {
		const target = opts.getCurrentItem();
		const nextFigure = figInput.value.trim();
		if (!nextFigure) { status.textContent = t('请填写图号', 'Enter a label'); return; }
		const patch = { figure: nextFigure, category: catInput.value.trim(), note: noteInput.value.trim() };
		saveBtn.disabled = true;
		status.textContent = '';
		createdJumpSlot.replaceChildren();
		try {
			const ok = await opts.onSaveEdit(target, patch);
			if (ok) {
				opts.onItemPatched(patch);
				sideTitle.textContent = nextFigure;
				backdrop.setAttribute('aria-label', nextFigure);
				saveBtn.removeAttribute('data-dirty');
			}
			status.textContent = ok ? t('已保存', 'Saved') : t('保存失败，已回滚', 'Save failed; reverted');
		} finally { saveBtn.disabled = false; }
	});

	let albumsEnabled = Boolean(opts.albumsEnabled && opts.onSetItemAlbums);
	let currentAlbums: readonly FigureAlbumRecord[] = opts.getAlbums?.() ?? [];
	const albumPicker = opts.onSetItemAlbums
		? createDetailAlbumPicker({
			doc,
			statusEl: status,
			onSetItemAlbums: async (item, albumIds) => {
				const ok = await opts.onSetItemAlbums!(item, albumIds);
				if (ok) opts.onItemPatched({ albumIds });
				return ok;
			},
			onCreateAlbumAndAssign: opts.onCreateAlbumAndAssign
				? async (item, name) => {
					const res = await opts.onCreateAlbumAndAssign!(item, name);
					if (res.ok && res.album) {
						const next = item.albumIds.includes(res.album.id) ? item.albumIds : [...item.albumIds, res.album.id];
						opts.onItemPatched({ albumIds: next });
					}
					return res;
				}
				: undefined,
		})
		: null;

	let paletteSection: HTMLElement | null = null;
	const syncPaletteVisibility = () => {
		if (paletteSection && opts.paletteBtn) paletteSection.hidden = Boolean(opts.paletteBtn.hidden);
	};
	if (opts.paletteBtn && opts.paletteBar) {
		paletteSection = el(doc, 'div', 'zbf-fl-side-palette');
		paletteSection.setAttribute('data-palette-section', 'true');
		const paletteHead = el(doc, 'div', 'zbf-fl-side-palette-head');
		paletteHead.append(el(doc, 'span', 'zbf-fl-side-palette-title', t('科研配色', 'Color Palette')), opts.paletteBtn);
		paletteSection.append(paletteHead, opts.paletteBar);
		syncPaletteVisibility();
	}

	const foot = el(doc, 'div', 'zbf-fl-side-foot');
	const removeSlot = el(doc, 'div', 'zbf-fl-side-remove-slot');
	foot.append(saveBtn, removeSlot);
	side.append(sideHead, meta, datalist, figField, catField);
	if (albumPicker) side.appendChild(albumPicker.root);
	side.append(noteField, statusRow);
	if (paletteSection) side.appendChild(paletteSection);
	side.appendChild(foot);

	const renderItem = (item: VisualFigureItem, parentItem: VisualFigureItem | null) => {
		const label = item.figure || t('未命名图表', 'Untitled figure');
		sideTitle.textContent = label;
		meta.replaceChildren();
		const pageBadge = formatPageBadge(item);
		const plainTitle = toPlainTitleText(item.title);
		const lineParts = [plainTitle, pageBadge].filter(Boolean);
		if (lineParts.length) {
			const line = el(doc, 'div', 'zbf-fl-side-meta-line');
			if (item.title) appendSafeInlineTitle(doc, line, item.title);
			if (item.title && pageBadge) appendSafeInlineTitle(doc, line, ` · ${pageBadge}`);
			else if (pageBadge) appendSafeInlineTitle(doc, line, pageBadge);
			line.title = lineParts.join(' · ');
			meta.appendChild(line);
		}
		const badges = el(doc, 'div', 'zbf-fl-meta-badges');
		subBadge.hidden = !item.isSubfigure;
		dimBadge.textContent = item.width > 0 && item.height > 0 ? `${item.width} × ${item.height} px` : '';
		dimBadge.hidden = !dimBadge.textContent;
		badges.append(subBadge, dimBadge, hdBadge);
		meta.appendChild(badges);
		renderDetailParentSlot({
			doc,
			container: parentSlot,
			item,
			parentItem,
			onOpenParent: opts.onOpenParent,
		});
		if (!parentSlot.hidden) meta.appendChild(parentSlot);

		figInput.value = item.figure;
		catInput.value = item.category;
		const captured = item.evidence?.interpretation !== undefined;
		noteTitle.textContent = captured ? t('我的解读', 'My interpretation') : item.evidence && !item.evidence.figureNote
			? t('历史摘录与评注', 'Legacy mixed excerpt and notes') : t('备注', 'Note');
		if (captured && item.caption) {
			const quote = el(doc, 'div', 'zbf-fl-side-meta-line', t('原文快照 · ', 'Source snapshot · ') + item.caption);
			quote.style.cssText = 'max-height:7em;white-space:pre-wrap;overflow:auto;user-select:text';
			meta.appendChild(quote);
		}
		noteInput.value = noteValue(item);
		saveBtn.removeAttribute('data-dirty');
		status.textContent = '';
		createdJumpSlot.replaceChildren();
		if (opts.getAlbums) currentAlbums = opts.getAlbums();
		albumPicker?.render(item, currentAlbums, albumsEnabled);
		syncPaletteVisibility();

		renderDetailRemoveSlot({
			doc,
			win,
			slot: removeSlot,
			item,
			statusEl: status,
			onRemove: opts.onRemove,
			onRemoved: opts.onRemoved,
		});
	};

	return {
		side,
		renderItem,
		syncAlbums: (albums, enabled) => {
			currentAlbums = albums;
			albumsEnabled = Boolean(enabled && opts.onSetItemAlbums);
			albumPicker?.render(opts.getCurrentItem(), currentAlbums, albumsEnabled);
		},
		syncPaletteVisibility,
		setDimensions: (w, h) => {
			if (w > 0 && h > 0) {
				dimBadge.textContent = `${w} × ${h} px`;
				dimBadge.hidden = false;
			}
		},
		setHdVisible: (visible) => { hdBadge.hidden = !visible; },
		showCreatedSubfigure: (created, onOpen) => {
			const plain = toPlainTitleText(created.figure) || t('子图', 'Subfigure');
			status.textContent = t(`已保存子图 ${plain}`, `Saved subfigure ${plain}`);
			createdJumpSlot.replaceChildren();
			const openBtn = el(doc, 'button', 'zbf-fl-mini-btn', t('查看子图', 'View subfigure'));
			openBtn.type = 'button';
			openBtn.setAttribute('data-action', 'open-created-subfigure');
			openBtn.addEventListener('click', () => { onOpen(created); });
			createdJumpSlot.appendChild(openBtn);
		},
	};
}
