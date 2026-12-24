import { stripCoordinatedPanels } from '../../services/pdf-figures/figure-caption-scoring.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { FigureThumbnail, FigureThumbnailTarget } from '../../services/host/reader-figure-thumbnail.ts';
import { makeAbortController } from '../../services/pdf-cover-queue.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
export const FIG_INSPECTOR_PANEL_ID = 'zbf-fig-inspector-panel';
export const FIG_INSPECTOR_BTN_CLASS = 'zbf-fig-inspector-btn';
export type FigureThumbnailRenderer = (target: FigureThumbnailTarget, signal: AbortSignal) => Promise<FigureThumbnail | null>;

export function summarizeCaptionLead(raw: string): string {
	let text = String(raw || '').replace(/\s+/g, ' ').trim();
	if (!text) return '';
	text = stripCoordinatedPanels(text).replace(/^(?:\([a-zA-Z0-9,\s–—\-]{1,11}\)(?:\s*,\s*\([a-zA-Z0-9,\s–—\-]{1,7}\))*|[a-zA-Z](?:\s*[,–—\-]\s*[a-zA-Z0-9])*\))\s*[:：.—\-]?\s*/, '');
	text = text.replace(/^[:：—\-]+\s*/, '');
	const subIdx = text.search(/\s+\([a-zA-Z0-9]\)\s+/);
	if (subIdx >= 8) text = text.slice(0, subIdx).replace(/[.;:,\s]+$/, '');
	const dotMatch = /^(.{8,96}?)[.。](?:\s|$)/.exec(text);
	if (dotMatch) return dotMatch[1].trim();
	return text;
}

export function findReaderSidebarTablist(chromeDoc: Document): Element | null {
	return chromeDoc.getElementById?.('viewOutline')?.parentElement
		|| chromeDoc.getElementById?.('viewThumbnail')?.parentElement
		|| chromeDoc.querySelector?.('.start[role="tablist"]')
		|| null;
}

export function buildFigureInspectorIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const frame = doc.createElementNS(SVG_NS, 'rect');
	frame.setAttribute('x', '2.75');
	frame.setAttribute('y', '3.5');
	frame.setAttribute('width', '14.5');
	frame.setAttribute('height', '13');
	frame.setAttribute('rx', '1.75');
	frame.setAttribute('stroke', 'currentColor');
	frame.setAttribute('stroke-width', '1.35');
	const dot = doc.createElementNS(SVG_NS, 'circle');
	dot.setAttribute('cx', '7');
	dot.setAttribute('cy', '7.75');
	dot.setAttribute('r', '1.25');
	dot.setAttribute('fill', 'currentColor');
	const wave = doc.createElementNS(SVG_NS, 'path');
	wave.setAttribute('d', 'M3.5 14.25 L7.75 10.25 L10.75 13 L13.25 10.75 L16.5 14.25');
	wave.setAttribute('stroke', 'currentColor');
	wave.setAttribute('stroke-width', '1.35');
	wave.setAttribute('stroke-linecap', 'round');
	wave.setAttribute('stroke-linejoin', 'round');
	svg.append(frame, dot, wave);
	return svg;
}

export function buildBookmarkIcon(doc: Document, saved: boolean): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '16');
	svg.setAttribute('height', '16');
	svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const add = (tag: string, attrs: Record<string, string>) => {
		const node = doc.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
		svg.appendChild(node);
	};
	add('path', {
		d: 'M10.4 3.5H5.4C4.07 3.5 3 4.57 3 5.9V14.1C3 15.43 4.07 16.5 5.4 16.5H13.6C14.93 16.5 16 15.43 16 14.1V9.8',
		stroke: 'currentColor',
		'stroke-width': '1.6',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
		fill: saved ? 'currentColor' : 'none',
		...(saved ? { 'fill-opacity': '0.16' } : {}),
	});
	add('circle', { cx: '6.6', cy: '7.5', r: '1.05', fill: 'currentColor' });
	add('path', {
		d: 'M3.6 13.7L7.2 10.3L9.8 12.6L12 10.7L15.4 13.9',
		stroke: 'currentColor',
		'stroke-width': '1.45',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
	});
	if (saved) {
		add('circle', { cx: '15', cy: '5', r: '4.1', fill: '#f59e0b', stroke: '#ffffff', 'stroke-width': '1.1' });
		add('path', {
			d: 'M13.15 5.05L14.45 6.35L17 3.85',
			stroke: '#ffffff',
			'stroke-width': '1.55',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
		});
	} else {
		add('path', {
			d: 'M15 2.4V7.6M12.4 5H17.6',
			stroke: 'var(--accent-blue,#2563eb)',
			'stroke-width': '1.85',
			'stroke-linecap': 'round',
		});
	}
	return svg;
}

export function buildFigureLibraryIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', '14');
	svg.setAttribute('height', '14');
	svg.setAttribute('viewBox', '0 0 20 20');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	for (const [x, y, w, h] of [
		['2.5', '2.5', '6.2', '8.2'],
		['11.3', '2.5', '6.2', '5.5'],
		['2.5', '13', '6.2', '4.5'],
		['11.3', '10.3', '6.2', '7.2'],
	] as const) {
		const rect = doc.createElementNS(SVG_NS, 'rect');
		rect.setAttribute('x', x);
		rect.setAttribute('y', y);
		rect.setAttribute('width', w);
		rect.setAttribute('height', h);
		rect.setAttribute('rx', '1.4');
		rect.setAttribute('stroke', 'currentColor');
		rect.setAttribute('stroke-width', '1.5');
		svg.appendChild(rect);
	}
	return svg;
}

export function mountFigureInspectorButton(
	chromeDoc: Document,
	onClick: () => void,
	toolbarAppend?: (...els: Element[]) => void,
): HTMLButtonElement | null {
	chromeDoc.querySelectorAll?.(`.${FIG_INSPECTOR_BTN_CLASS}`).forEach((el) => {
		const sec = el.parentElement;
		el.remove();
		if (sec?.classList?.contains?.('section') && sec.childElementCount === 0) sec.remove();
	});
	const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = `toolbar-button ${FIG_INSPECTOR_BTN_CLASS}`;
	btn.id = FIG_INSPECTOR_BTN_CLASS;
	btn.title = tLocale('图表目录（按需解析 PDF 图表）', 'Figures & Tables (Lazy PDF Inspector)', chromeDoc);
	btn.setAttribute('aria-label', btn.title);
	btn.setAttribute('aria-controls', FIG_INSPECTOR_PANEL_ID);
	btn.setAttribute('aria-expanded', 'false');
	btn.appendChild(buildFigureInspectorIcon(chromeDoc) as unknown as Node);
	btn.addEventListener('click', (ev) => {
		ev.preventDefault();
		ev.stopPropagation();
		onClick();
	});
	const sidebarTablist = findReaderSidebarTablist(chromeDoc);
	if (sidebarTablist) {
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-selected', 'false');
		btn.tabIndex = -1;
		sidebarTablist.appendChild(btn);
		return btn;
	}
	if (typeof toolbarAppend === 'function') {
		toolbarAppend(btn);
		return btn;
	}
	const container = chromeDoc.querySelector?.('.toolbar .custom-sections') || chromeDoc.querySelector?.('.toolbar .end');
	if (!container) return null;
	if (container.classList?.contains?.('custom-sections')) {
		const sec = chromeDoc.createElementNS(HTML_NS, 'div') as HTMLDivElement;
		sec.className = 'section';
		sec.appendChild(btn);
		container.appendChild(sec);
	} else {
		container.appendChild(btn);
	}
	return btn;
}

export interface FigureThumbnailSlot {
	readonly id: string;
	readonly target: FigureThumbnailTarget;
	readonly frame: HTMLElement;
	readonly note: HTMLElement;
}

export function bindFigureThumbnailList(
	list: HTMLElement,
	slots: readonly FigureThumbnailSlot[],
	render: FigureThumbnailRenderer,
	cache: Map<string, FigureThumbnail>,
) {
	const doc = list.ownerDocument;
	const win = doc.defaultView;
	const lifetime = makeAbortController(win);
	const pending = new Set(slots);
	let busy = false;
	let scheduled: ReturnType<typeof setTimeout> | undefined;

	const show = ({ frame, note }: FigureThumbnailSlot, image: FigureThumbnail | null) => {
		frame.setAttribute('aria-busy', 'false');
		if (!image) {
			frame.hidden = true;
			note.textContent = tLocale('无预览', 'No preview', doc);
			return;
		}
		frame.setAttribute('data-crop', image.cropped ? 'crop' : 'page');
		const thumbnail = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
		thumbnail.alt = '';
		thumbnail.src = image.url;
		frame.replaceChildren(thumbnail);
		note.textContent = '';
	};

	const pump = async () => {
		if (busy || lifetime.signal.aborted || !list.isConnected || list.clientHeight === 0) return;
		const viewport = list.getBoundingClientRect();
		for (const slot of pending) {
			const rect = slot.frame.getBoundingClientRect();
			if (rect.bottom < viewport.top - 160 || rect.top > viewport.bottom + 240) continue;
			pending.delete(slot);
			const cached = cache.get(slot.id);
			if (cached) {
				show(slot, cached);
				continue;
			}
			busy = true;
			try {
				const image = await render(slot.target, lifetime.signal);
				if (lifetime.signal.aborted) return;
				if (image) {
					cache.set(slot.id, image);
					if (cache.size > 48) cache.delete(cache.keys().next().value!);
				}
				show(slot, image);
			} catch {
				if (!lifetime.signal.aborted) show(slot, null);
			} finally {
				busy = false;
			}
			schedule();
			return;
		}
	};

	function schedule() {
		if (scheduled !== undefined || lifetime.signal.aborted) return;
		scheduled = setTimeout(() => {
			scheduled = undefined;
			void pump();
		}, 0);
	}

	list.addEventListener('scroll', schedule, { passive: true });
	win?.addEventListener?.('resize', schedule);
	schedule();
	const stop = () => {
		lifetime.abort();
		if (scheduled !== undefined) clearTimeout(scheduled);
		list.removeEventListener('scroll', schedule);
		win?.removeEventListener?.('resize', schedule);
	};
	return Object.assign(stop, {
		append(more: FigureThumbnailSlot[]) {
			for (const slot of more) pending.add(slot);
			schedule();
		},
	});
}
