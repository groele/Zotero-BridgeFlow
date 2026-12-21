import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import {
	buildFallbackImageIcon,
	createFigureDetailStage,
	type FigureZoomMode,
} from './figure-gallery-detail-stage.ts';
import { formatPageBadge, type VisualFigureItem } from './figure-gallery-model.ts';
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
	readonly onJump: (item: VisualFigureItem) => Promise<boolean>;
	readonly onOpenResearchDesk: (item: VisualFigureItem) => void;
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

function isTextInputNode(node: unknown): boolean {
	if (!node || typeof node !== 'object') return false;
	const target = node as {
		tagName?: string;
		isContentEditable?: boolean;
		getAttribute?(name: string): string | null;
	};
	const tag = String(target.tagName || '').toUpperCase();
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
	if (target.isContentEditable) return true;
	const ce = target.getAttribute?.('contenteditable');
	return ce === '' || ce === 'true' || ce === 'plaintext-only';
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
	const stageRight = el(doc, 'div', 'zbf-fl-stage-actions');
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

	const zoomBtn = el(doc, 'button', 'zbf-fl-btn', t('原尺寸', '100%'));
	zoomBtn.type = 'button';
	const syncZoomButton = (mode: FigureZoomMode) => {
		zoomBtn.textContent = mode === 'actual' ? t('适应窗口', 'Fit view') : t('原尺寸', '100%');
		zoomBtn.setAttribute('aria-pressed', String(mode === 'actual'));
	};

	const stageCtrl = createFigureDetailStage({
		doc,
		stageView,
		loadImage: opts.loadImage,
		onZoomChange: syncZoomButton,
	});
	zoomBtn.addEventListener('click', () => { stageCtrl.toggleZoom(); });

	const jumpBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary', t('返回 PDF 位置', 'Go to PDF'));
	jumpBtn.type = 'button';
	jumpBtn.addEventListener('click', async () => {
		jumpBtn.disabled = true;
		try {
			const ok = await opts.onJump(currentItem());
			if (!ok) status.textContent = t('原 PDF 或条目不可用', 'Source PDF or item unavailable');
		} finally { jumpBtn.disabled = false; }
	});

	const infoBtn = el(doc, 'button', 'zbf-fl-btn', t('信息', 'Info'));
	infoBtn.type = 'button';
	infoBtn.setAttribute('aria-pressed', 'true');
	infoBtn.addEventListener('click', () => {
		sideOpen = !sideOpen;
		modal.setAttribute('data-side-open', String(sideOpen));
		infoBtn.setAttribute('aria-pressed', String(sideOpen));
	});

	const deskBtn = el(doc, 'button', 'zbf-fl-btn', t('高级科研工作区', 'Research Desk'));
	deskBtn.type = 'button';

	const closeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-icon-btn', '✕');
	closeBtn.type = 'button';
	closeBtn.title = t('关闭 (Esc)', 'Close (Esc)');
	closeBtn.setAttribute('aria-label', closeBtn.title);

	stageNav.append(prevBtn, counterEl, nextBtn, zoomBtn);
	stageRight.append(jumpBtn, infoBtn, deskBtn, closeBtn);
	stageBar.append(stageNav, stageRight);
	stage.append(stageBar, stageView);

	const side = el(doc, 'aside', 'zbf-fl-side');
	const sideHead = el(doc, 'div', 'zbf-fl-side-head');
	const sideTitle = el(doc, 'h2', 'zbf-fl-side-title', '');
	sideHead.appendChild(sideTitle);

	const meta = el(doc, 'div', 'zbf-fl-side-meta');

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

	const noteField = el(doc, 'label', 'zbf-fl-field', t('备注', 'Note'));
	const noteInput = el(doc, 'textarea');
	noteInput.placeholder = t('简短记录…', 'Brief note…');
	noteField.appendChild(noteInput);

	const status = el(doc, 'div', 'zbf-fl-side-status', '');
	status.setAttribute('role', 'status');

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
		const viewed = currentItem();
		stageCtrl.dispose();
		doc.removeEventListener?.('keydown', onKeyDown, true);
		backdrop.remove();
		opts.onClose?.(viewed);
	};

	const renderCurrent = () => {
		const item = currentItem();
		const label = item.figure || t('未命名图表', 'Untitled figure');
		backdrop.setAttribute('aria-label', label);
		backdrop.setAttribute('data-figure-id', item.id);
		sideTitle.textContent = label;
		counterEl.textContent = `${currentIndex + 1} / ${navItems.length}`;
		prevBtn.disabled = currentIndex <= 0;
		nextBtn.disabled = currentIndex >= navItems.length - 1;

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

		figInput.value = item.figure;
		catInput.value = item.category;
		noteInput.value = item.note || item.caption;
		status.textContent = '';

		removeSlot.replaceChildren();
		if (item.origin === 'bookmark') {
			const removeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-danger', t('取消收藏', 'Remove bookmark'));
			removeBtn.type = 'button';
			removeBtn.addEventListener('click', async () => {
				removeBtn.disabled = true;
				try {
					if (await opts.onRemove(item)) close();
					else status.textContent = t('移除失败', 'Remove failed');
				} finally { removeBtn.disabled = false; }
			});
			removeSlot.appendChild(removeBtn);
		} else if (!item.hasEvidenceFields) {
			const removeBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-danger', t('移除图表记录', 'Remove record'));
			removeBtn.type = 'button';
			removeBtn.addEventListener('click', async () => {
				if (win?.confirm && !win.confirm(t('移除这条旧图表记录？', 'Remove this legacy figure record?'))) return;
				removeBtn.disabled = true;
				try {
					if (await opts.onRemove(item)) close();
					else status.textContent = t('移除失败', 'Remove failed');
				} finally { removeBtn.disabled = false; }
			});
			removeSlot.appendChild(removeBtn);
		}

		const previewUrl = opts.getPreviewUrl?.(item)
			?? (item.id === opts.item.id ? opts.initialImageUrl : undefined);
		stageCtrl.showItem(item, previewUrl, false);
	};

	const navigate = (delta: -1 | 1) => {
		const next = currentIndex + delta;
		if (next < 0 || next >= navItems.length) return;
		currentIndex = next;
		renderCurrent();
	};

	prevBtn.addEventListener('click', () => { navigate(-1); });
	nextBtn.addEventListener('click', () => { navigate(1); });
	deskBtn.addEventListener('click', () => { const target = currentItem(); close(); opts.onOpenResearchDesk(target); });
	closeBtn.addEventListener('click', close);
	backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); });

	const onKeyDown = (ev: Event) => {
		const ke = ev as KeyboardEvent;
		if (ke.isComposing) return;
		if (ke.key === 'Escape') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			close();
			return;
		}
		if (ke.ctrlKey || ke.metaKey || ke.altKey) return;
		if (isTextInputNode(ev.target) || isTextInputNode(doc.activeElement)) return;
		if (ke.key === 'ArrowLeft') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			navigate(-1);
		} else if (ke.key === 'ArrowRight') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			navigate(1);
		}
	};

	doc.addEventListener?.('keydown', onKeyDown, true);
	host.appendChild(backdrop);
	renderCurrent();
	try { stage.focus?.({ preventScroll: true }); } catch {
		try { stage.focus?.(); } catch { /* ignore */ }
	}
	return close;
}
