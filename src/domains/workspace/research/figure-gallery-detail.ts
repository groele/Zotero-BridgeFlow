import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { createBackdropToneControls, createFigureDetailActions, createFigureZoomControls, renderDetailRemoveSlot } from './figure-gallery-detail-actions.ts';
import { buildFallbackImageIcon, createFigureDetailStage } from './figure-gallery-detail-stage.ts';
import { formatPageBadge, type VisualFigureItem } from './figure-gallery-model.ts';
import { createFigureDetailKeyHandler, createFigureDetailNavControls, createShortcutHintBar, trapModalFocus } from './figure-gallery-nav.ts';
import { appendSafeInlineTitle, toPlainTitleText } from './figure-gallery-title.ts';

export { buildFallbackImageIcon };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface FigureDetailPatch {
	readonly figure: string;
	readonly category: string;
	readonly note: string;
}

export interface FigureDetailOptions {
	readonly host: HTMLElement;
	readonly doc: Document;
	readonly item: VisualFigureItem;
	readonly items?: readonly VisualFigureItem[];
	readonly categories: readonly string[];
	readonly initialImageUrl?: string;
	readonly getPreviewUrl?: (item: VisualFigureItem) => string | undefined;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly onPreloadNeighbors?: (items: readonly VisualFigureItem[], currentIndex: number) => () => void;
	readonly onJump: (item: VisualFigureItem) => Promise<boolean>;
	readonly onCopyImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
	readonly onDownloadImage?: (item: VisualFigureItem, imageUrl: string | null, imgEl: HTMLImageElement | null) => Promise<boolean>;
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

export function openFigureDetailModal(opts: FigureDetailOptions): () => void {
	const { host, doc, categories } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const win = doc.defaultView as (Window & typeof globalThis) | null;
	const rawList = opts.items?.length ? [...opts.items] : [opts.item];
	const initialIdx = rawList.findIndex((it) => it.id === opts.item.id);
	const navItems: VisualFigureItem[] = initialIdx >= 0 ? rawList : [opts.item];
	let currentIndex = initialIdx >= 0 ? initialIdx : 0;
	let closed = false;
	let sideOpen = true;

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
	prevBtn.type = 'button';
	prevBtn.setAttribute('data-nav', 'prev');
	prevBtn.title = t('上一张 (←)', 'Previous (←)');
	prevBtn.setAttribute('aria-label', prevBtn.title);

	const counterEl = el(doc, 'span', 'zbf-fl-counter', '1 / 1');

	const nextBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '›');
	nextBtn.type = 'button';
	nextBtn.setAttribute('data-nav', 'next');
	nextBtn.title = t('下一张 (→)', 'Next (→)');
	nextBtn.setAttribute('aria-label', nextBtn.title);

	let cancelPreload: (() => void) | null = null;
	const dimBadge = el(doc, 'span', 'zbf-fl-chip', '');
	dimBadge.hidden = true;

	const zoomControls = createFigureZoomControls(doc, () => stageCtrl);
	const stageCtrl = createFigureDetailStage({
		doc,
		stageView,
		loadImage: opts.loadImage,
		onZoomChange: zoomControls.syncZoom,
		onScaleChange: zoomControls.syncScale,
		onImageDimensions: (w, h) => {
			if (w > 0 && h > 0) {
				dimBadge.textContent = `${w} × ${h} px`;
				dimBadge.hidden = false;
			}
		},
	});
	const bgSwatches = createBackdropToneControls(doc, stage);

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

	const status = el(doc, 'div', 'zbf-fl-side-status', '');
	status.setAttribute('role', 'status');

	const noteInput = el(doc, 'textarea');
	noteInput.placeholder = t('简短记录…', 'Brief note…');

	const actions = createFigureDetailActions({
		doc,
		win,
		statusEl: status,
		isClosed: () => closed,
		getCurrentItem: currentItem,
		getNoteText: () => noteInput.value,
		getStage: () => stageCtrl,
		getPreviewUrl: opts.getPreviewUrl,
		loadImage: opts.loadImage,
		onCopyImage: opts.onCopyImage,
		onDownloadImage: opts.onDownloadImage,
	});

	navGroup.append(prevBtn, counterEl, nextBtn);
	stageNav.append(navGroup, zoomControls.zoomGroup, bgSwatches);
	stageRight.append(actions.copyBtn, actions.downloadBtn, jumpBtn, infoBtn, closeBtn);
	stageBar.append(stageNav, stageRight);
	stageBody.appendChild(stageView);
	stage.append(stageBar, stageBody);

	const side = el(doc, 'aside', 'zbf-fl-side');
	const sideHead = el(doc, 'div', 'zbf-fl-side-head');
	const sideTitle = el(doc, 'h2', 'zbf-fl-side-title', '');
	sideHead.appendChild(sideTitle);

	const meta = el(doc, 'div', 'zbf-fl-meta-card');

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

	const noteField = el(doc, 'label', 'zbf-fl-field');
	const noteHead = el(doc, 'div', 'zbf-fl-side-note-head');
	noteHead.append(el(doc, 'span', '', t('备注', 'Note')), actions.captionCopyBtn);
	noteField.append(noteHead, noteInput);

	const syncDirty = () => {
		const cur = currentItem();
		const dirty = figInput.value.trim() !== cur.figure.trim()
			|| catInput.value.trim() !== cur.category.trim()
			|| noteInput.value.trim() !== (cur.note || cur.caption).trim();
		if (dirty) saveBtn.setAttribute('data-dirty', 'true');
		else saveBtn.removeAttribute('data-dirty');
	};
	figInput.addEventListener('input', syncDirty);
	catInput.addEventListener('input', syncDirty);
	noteInput.addEventListener('input', syncDirty);

	const saveBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary', t('保存修改', 'Save changes'));
	saveBtn.type = 'button';
	saveBtn.addEventListener('click', async () => {
		const target = currentItem();
		const nextFigure = figInput.value.trim();
		if (!nextFigure) {
			status.textContent = t('请填写图号', 'Enter a label');
			return;
		}
		const nextCategory = catInput.value.trim();
		const nextNote = noteInput.value.trim();
		saveBtn.disabled = true;
		status.textContent = '';
		try {
			const ok = await opts.onSaveEdit(target, {
				figure: nextFigure,
				category: nextCategory,
				note: nextNote,
			});
			if (ok) {
				navItems[currentIndex] = { ...target, figure: nextFigure, category: nextCategory, note: nextNote };
				sideTitle.textContent = nextFigure;
				backdrop.setAttribute('aria-label', nextFigure);
				saveBtn.removeAttribute('data-dirty');
			}
			status.textContent = ok
				? t('已保存', 'Saved')
				: t('保存失败，已回滚', 'Save failed; reverted');
		} finally { saveBtn.disabled = false; }
	});

	const foot = el(doc, 'div', 'zbf-fl-side-foot');
	const removeSlot = el(doc, 'div', 'zbf-fl-side-remove-slot');
	foot.append(saveBtn, removeSlot);
	side.append(sideHead, meta, datalist, figField, catField, noteField, status, foot);
	modal.append(stage, side);
	backdrop.appendChild(modal);

	const close = () => {
		if (closed) return;
		closed = true;
		cancelPreload?.();
		cancelPreload = null;
		actions.dispose();
		const viewed = currentItem();
		stageCtrl.dispose();
		doc.removeEventListener?.('keydown', onKeyDown, true);
		backdrop.remove();
		opts.onClose?.(viewed);
	};

	const goToIndex = (next: number) => {
		if (next < 0 || next >= navItems.length || next === currentIndex) return;
		currentIndex = next;
		renderCurrent();
	};

	const navigate = (delta: -1 | 1) => {
		goToIndex(currentIndex + delta);
	};

	const navControls = createFigureDetailNavControls({
		doc,
		items: navItems,
		getPreviewUrl: opts.getPreviewUrl,
		onNavigate: navigate,
		onSelectIndex: goToIndex,
	});
	stageBody.append(navControls.edgePrevBtn, navControls.edgeNextBtn);
	if (navControls.filmstrip) stage.appendChild(navControls.filmstrip);
	stage.appendChild(createShortcutHintBar(doc));

	const renderCurrent = () => {
		const item = currentItem();
		const label = item.figure || t('未命名图表', 'Untitled figure');
		backdrop.setAttribute('aria-label', label);
		backdrop.setAttribute('data-figure-id', item.id);
		sideTitle.textContent = label;
		counterEl.textContent = `${currentIndex + 1} / ${navItems.length}`;
		prevBtn.disabled = currentIndex <= 0;
		nextBtn.disabled = currentIndex >= navItems.length - 1;
		navControls.sync(currentIndex);
		actions.reset();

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
		dimBadge.textContent = item.width > 0 && item.height > 0 ? `${item.width} × ${item.height} px` : '';
		dimBadge.hidden = !dimBadge.textContent;
		badges.appendChild(dimBadge);
		meta.appendChild(badges);

		figInput.value = item.figure;
		catInput.value = item.category;
		noteInput.value = item.note || item.caption;
		saveBtn.removeAttribute('data-dirty');
		status.textContent = '';

		renderDetailRemoveSlot({ doc, win, slot: removeSlot, item, statusEl: status, onRemove: opts.onRemove, onRemoved: close });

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
		onToggleInfo: toggleSide,
	});
	const onKeyDown = (ev: Event) => {
		const ke = ev as KeyboardEvent;
		if (ke.key === 'Tab') {
			trapModalFocus(modal, ke);
			return;
		}
		baseKeyDown(ev);
	};

	doc.addEventListener?.('keydown', onKeyDown, true);
	host.appendChild(backdrop);
	renderCurrent();
	try { stage.focus?.({ preventScroll: true }); } catch {
		try { stage.focus?.(); } catch { /* ignore */ }
	}
	return close;
}
