import { tLocale } from '../../../kernel/locale.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function buildChevronIcon(doc: Document, dir: 'prev' | 'next'): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '22');
	svg.setAttribute('height', '22');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', dir === 'prev' ? 'M15 5L8 12L15 19' : 'M9 5L16 12L9 19');
	path.setAttribute('stroke', 'currentColor');
	path.setAttribute('stroke-width', '2.2');
	path.setAttribute('stroke-linecap', 'round');
	path.setAttribute('stroke-linejoin', 'round');
	svg.appendChild(path);
	return svg;
}

export interface FigureDetailNavOptions {
	readonly doc: Document;
	readonly items: readonly VisualFigureItem[];
	readonly getPreviewUrl?: (item: VisualFigureItem) => string | undefined;
	readonly onNavigate: (delta: -1 | 1) => void;
	readonly onSelectIndex: (index: number) => void;
}

export interface FigureDetailNavControls {
	readonly edgePrevBtn: HTMLButtonElement;
	readonly edgeNextBtn: HTMLButtonElement;
	readonly filmstrip: HTMLElement | null;
	readonly sync: (index: number) => void;
}

export function createFigureDetailNavControls(opts: FigureDetailNavOptions): FigureDetailNavControls {
	const { doc, items, getPreviewUrl, onNavigate, onSelectIndex } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const edgePrevBtn = el(doc, 'button', 'zbf-fl-edge-nav zbf-fl-edge-nav-prev');
	edgePrevBtn.type = 'button';
	edgePrevBtn.setAttribute('data-edge-nav', 'prev');
	edgePrevBtn.appendChild(buildChevronIcon(doc, 'prev') as unknown as Node);
	edgePrevBtn.addEventListener('click', (ev) => {
		ev.stopPropagation?.();
		onNavigate(-1);
	});

	const edgeNextBtn = el(doc, 'button', 'zbf-fl-edge-nav zbf-fl-edge-nav-next');
	edgeNextBtn.type = 'button';
	edgeNextBtn.setAttribute('data-edge-nav', 'next');
	edgeNextBtn.appendChild(buildChevronIcon(doc, 'next') as unknown as Node);
	edgeNextBtn.addEventListener('click', (ev) => {
		ev.stopPropagation?.();
		onNavigate(1);
	});

	const thumbBtns: HTMLButtonElement[] = [];
	let filmstrip: HTMLElement | null = null;

	if (items.length > 1) {
		filmstrip = el(doc, 'div', 'zbf-fl-filmstrip');
		filmstrip.setAttribute('role', 'tablist');
		filmstrip.setAttribute('aria-label', t('快速切换图表', 'Quick figure switcher'));

		items.forEach((item, idx) => {
			const label = toPlainTitleText(item.figure) || `#${idx + 1}`;
			const btn = el(doc, 'button', 'zbf-fl-thumb');
			btn.type = 'button';
			btn.setAttribute('role', 'tab');
			btn.setAttribute('data-thumb-index', String(idx));
			btn.title = label;
			btn.setAttribute('aria-label', label);

			const previewUrl = getPreviewUrl?.(item);
			if (previewUrl) {
				const img = el(doc, 'img', 'zbf-fl-thumb-img');
				img.src = previewUrl;
				img.alt = label;
				img.draggable = false;
				btn.appendChild(img);
			} else {
				btn.appendChild(el(doc, 'span', 'zbf-fl-thumb-text', label));
			}

			btn.addEventListener('click', () => { onSelectIndex(idx); });
			thumbBtns.push(btn);
			filmstrip!.appendChild(btn);
		});
	}

	const formatNeighborTip = (dir: 'prev' | 'next', neighbor?: VisualFigureItem): string => {
		const base = dir === 'prev' ? t('上一张 (←)', 'Previous (←)') : t('下一张 (→)', 'Next (→)');
		const label = neighbor ? toPlainTitleText(neighbor.figure) : '';
		return label ? `${base} · ${label}` : base;
	};

	const sync = (index: number) => {
		const multi = items.length > 1;
		const atStart = index <= 0;
		const atEnd = index >= items.length - 1;

		edgePrevBtn.hidden = !multi;
		edgeNextBtn.hidden = !multi;
		edgePrevBtn.disabled = !multi || atStart;
		edgeNextBtn.disabled = !multi || atEnd;

		const prevTip = formatNeighborTip('prev', atStart ? undefined : items[index - 1]);
		const nextTip = formatNeighborTip('next', atEnd ? undefined : items[index + 1]);
		edgePrevBtn.title = prevTip;
		edgePrevBtn.setAttribute('aria-label', prevTip);
		edgeNextBtn.title = nextTip;
		edgeNextBtn.setAttribute('aria-label', nextTip);

		for (let i = 0; i < thumbBtns.length; i++) {
			const btn = thumbBtns[i];
			const active = i === index;
			btn.setAttribute('aria-selected', String(active));
			btn.setAttribute('data-active', String(active));
			if (active) {
				try {
					(btn as HTMLElement & { scrollIntoView?(opts?: ScrollIntoViewOptions): void })
						.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
				} catch { /* ignore */ }
			}
		}
	};

	return { edgePrevBtn, edgeNextBtn, filmstrip, sync };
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

export function createFigureDetailKeyHandler(opts: {
	readonly doc: Document;
	readonly win: (Window & typeof globalThis) | null;
	readonly itemCount: number;
	readonly onClose: () => void;
	readonly onCopy: () => void;
	readonly onNavigate: (delta: -1 | 1) => void;
	readonly onSelectIndex: (index: number) => void;
	readonly onZoomIn?: () => void;
	readonly onZoomOut?: () => void;
	readonly onZoomReset?: () => void;
	readonly onToggleInfo?: () => void;
	readonly onRotate?: () => void;
	readonly onToggleCrop?: () => void;
}): (ev: Event) => void {
	return (ev: Event) => {
		const ke = ev as KeyboardEvent;
		if (ke.isComposing) return;
		if (ke.key === 'Escape') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onClose();
			return;
		}
		if ((ke.ctrlKey || ke.metaKey) && !ke.altKey && ke.key.toLowerCase() === 'c') {
			if (isTextInputNode(ev.target) || isTextInputNode(opts.doc.activeElement)) return;
			const sel = String(opts.win?.getSelection?.()?.toString?.() || '').trim();
			if (sel) return;
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onCopy();
			return;
		}
		if (ke.ctrlKey || ke.metaKey || ke.altKey) return;
		if (isTextInputNode(ev.target) || isTextInputNode(opts.doc.activeElement)) return;
		if (ke.key === 'ArrowLeft' || ke.key === 'PageUp') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onNavigate(-1);
		} else if (ke.key === 'ArrowRight' || ke.key === 'PageDown') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onNavigate(1);
		} else if (ke.key === 'Home') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onSelectIndex(0);
		} else if (ke.key === 'End') {
			ev.preventDefault?.();
			ev.stopPropagation?.();
			opts.onSelectIndex(opts.itemCount - 1);
		} else if (ke.key === '+' || ke.key === '=') {
			if (opts.onZoomIn) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onZoomIn();
			}
		} else if (ke.key === '-' || ke.key === '_') {
			if (opts.onZoomOut) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onZoomOut();
			}
		} else if (ke.key === '0') {
			if (opts.onZoomReset) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onZoomReset();
			}
		} else if (ke.key === 'i' || ke.key === 'I') {
			if (opts.onToggleInfo) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onToggleInfo();
			}
		} else if (ke.key === 'r' || ke.key === 'R') {
			if (opts.onRotate) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onRotate();
			}
		} else if (ke.key === 'x' || ke.key === 'X') {
			if (opts.onToggleCrop) {
				ev.preventDefault?.();
				ev.stopPropagation?.();
				opts.onToggleCrop();
			}
		}
	};
}

function isFocusableVisible(node: HTMLElement, container: HTMLElement): boolean {
	if ((node as HTMLButtonElement).disabled) return false;
	if (node.getAttribute?.('tabindex') === '-1' || node.tabIndex === -1) return false;
	let cur: HTMLElement | null = node;
	while (cur && cur !== container) {
		if (cur.hidden || cur.style?.display === 'none' || cur.style?.visibility === 'hidden') return false;
		cur = cur.parentElement;
	}
	return true;
}

export function trapModalFocus(container: HTMLElement, ev: KeyboardEvent): void {
	if (ev.key !== 'Tab') return;
	const nodes = Array.from(
		container.querySelectorAll('button, input, textarea, select, [tabindex]')
	) as HTMLElement[];
	const focusable = nodes.filter((node) => isFocusableVisible(node, container));
	if (focusable.length === 0) return;

	const first = focusable[0];
	const last = focusable[focusable.length - 1];
	const active = container.ownerDocument?.activeElement as HTMLElement | null;
	if (ev.shiftKey) {
		if (!active || active === first || !container.contains(active)) {
			ev.preventDefault?.();
			last.focus();
		}
	} else if (!active || active === last || !container.contains(active)) {
		ev.preventDefault?.();
		first.focus();
	}
}

export function createShortcutHintBar(doc: Document, cropEnabled = true): HTMLElement {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	return el(
		doc,
		'div',
		'zbf-fl-shortcut-hint',
		cropEnabled
			? t(
				'←/→ 切换 · +/- 缩放 · R 旋转 · X 裁剪 · Ctrl+C 复制 · I 信息栏 · Esc 关闭',
				'←/→ Nav · +/- Zoom · R Rotate · X Crop · Ctrl+C Copy · I Info · Esc Close',
			)
			: t(
				'←/→ 切换 · +/- 缩放 · R 旋转 · Ctrl+C 复制 · I 信息栏 · Esc 关闭',
				'←/→ Nav · +/- Zoom · R Rotate · Ctrl+C Copy · I Info · Esc Close',
			),
	);
}
