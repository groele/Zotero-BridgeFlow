const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';

let toolbarGradSeq = 0;

export function createToolbarArt(doc: Document, kind: 'gallery' | 'notes' | 'palette'): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('aria-hidden', 'true');
	const uid = `zbf-tb-${++toolbarGradSeq}`;
	const defs = doc.createElementNS(SVG_NS, 'defs');
	svg.appendChild(defs);

	const grad = (name: string, c1: string, c2: string, x2 = '100%', y2 = '100%'): string => {
		const id = `${uid}-${name}`;
		const lg = doc.createElementNS(SVG_NS, 'linearGradient');
		lg.setAttribute('id', id);
		lg.setAttribute('x1', '0%'); lg.setAttribute('y1', '0%');
		lg.setAttribute('x2', x2); lg.setAttribute('y2', y2);
		for (const [offset, color] of [['0%', c1], ['100%', c2]] as const) {
			const st = doc.createElementNS(SVG_NS, 'stop');
			st.setAttribute('offset', offset); st.setAttribute('stop-color', color);
			lg.appendChild(st);
		}
		defs.appendChild(lg);
		return `url(#${id})`;
	};
	const el = (tag: string, attrs: Record<string, string>) => {
		const n = doc.createElementNS(SVG_NS, tag);
		for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
		svg.appendChild(n);
	};

	if (kind === 'gallery') {
		const gBlue = grad('b', '#60A5FA', '#4F46E5');
		const gTeal = grad('t', '#2DD4BF', '#0284C7');
		const gSoft = grad('s', '#C4B5FD', '#818CF8');
		el('rect', { x: '2.5', y: '2.5', width: '9.5', height: '11.5', rx: '2.6', fill: gBlue });
		el('rect', { x: '13.5', y: '2.5', width: '8', height: '8', rx: '2.4', fill: gTeal });
		el('rect', { x: '2.5', y: '15.5', width: '9.5', height: '6', rx: '2.2', fill: gSoft });
		el('rect', { x: '13.5', y: '12', width: '8', height: '9.5', rx: '2.4', fill: gBlue, opacity: '0.88' });
		el('rect', { x: '4.7', y: '5.3', width: '5.1', height: '1.5', rx: '0.75', fill: '#fff', opacity: '0.9' });
		el('rect', { x: '4.7', y: '8', width: '3.4', height: '1.3', rx: '0.65', fill: '#fff', opacity: '0.65' });
		el('circle', { cx: '17.5', cy: '6.5', r: '1.6', fill: '#fff', opacity: '0.88' });
	} else if (kind === 'palette') {
		const gCoral = grad('c', '#FB7185', '#E11D48');
		const gSky = grad('k', '#38BDF8', '#2563EB');
		const gMint = grad('m', '#34D399', '#0D9488');
		// Modern Pantone swatch fan: 3 overlapping rounded cards pivoting from bottom-left
		el('rect', { x: '3.2', y: '4.2', width: '7.4', height: '16', rx: '2.6', fill: gCoral, transform: 'rotate(-14 7 18)' });
		el('rect', { x: '8.3', y: '3.2', width: '7.4', height: '16.5', rx: '2.6', fill: gSky, transform: 'rotate(7 11 18)' });
		el('rect', { x: '12.6', y: '5.4', width: '7.4', height: '15.2', rx: '2.6', fill: gMint, transform: 'rotate(28 14 18)' });
		el('circle', { cx: '8.6', cy: '17.4', r: '2.35', fill: '#fff' });
		el('circle', { cx: '8.6', cy: '17.4', r: '1.05', fill: '#3B82F6' });
	} else {
		const gLeft = grad('l', '#818CF8', '#4F46E5');
		const gRight = grad('r', '#38BDF8', '#0EA5E9');
		const gGold = grad('g', '#FDE047', '#F59E0B');
		el('path', { d: 'M2.5 5.4c0-1.1.9-1.9 2-1.8 2.6.2 5 .9 6.8 2.1v14.8c-1.8-1-4.2-1.6-6.9-1.7-1.1 0-1.9-.9-1.9-1.9V5.4z', fill: gLeft });
		el('path', { d: 'M21.5 5.4c0-1.1-.9-1.9-2-1.8-2.6.2-5 .9-6.8 2.1v14.8c1.8-1 4.2-1.6 6.9-1.7 1.1 0 1.9-.9 1.9-1.9V5.4z', fill: gRight });
		el('path', { d: 'M15.4 3.4h3.2v7.6l-1.6-1.3-1.6 1.3V3.4z', fill: gGold });
		el('rect', { x: '4.6', y: '8', width: '4.4', height: '1.35', rx: '0.67', fill: '#fff', opacity: '0.88' });
		el('rect', { x: '4.6', y: '11', width: '3.6', height: '1.35', rx: '0.67', fill: '#fff', opacity: '0.68' });
		el('rect', { x: '4.6', y: '14', width: '4.1', height: '1.35', rx: '0.67', fill: '#fff', opacity: '0.52' });
	}
	return svg;
}

export type GalleryIconName =
	| 'image' | 'restore' | 'check' | 'close'
	| 'grid'
	| 'board'
	| 'hub'
	| 'doc'
	| 'user'
	| 'calendar'
	| 'book'
	| 'clock'
	| 'tag'
	| 'search'
	| 'sort'
	| 'star'
	| 'note';

const ICON_PATHS: Readonly<Record<GalleryIconName, readonly string[]>> = {
	image: ['M2 4Q2 2.5 3.5 2.5H14.5Q16 2.5 16 4V14Q16 15.5 14.5 15.5H3.5Q2 15.5 2 14Z', 'M2 13l4-4 3 3 3-4 4 5', 'M6.8 6.2a1 1 0 1 1-2 0 1 1 0 1 1 2 0'],
	restore: ['M2.5 3v4.5H7', 'M3 7a6.1 6.1 0 1 1 .7 5.5'],
	check: ['M3 9l4 4 8-8'],
	close: ['M4.5 4.5l9 9m0-9-9 9'],
	grid: [
		'M3.5 3.5h4.2v4.2H3.5z',
		'M10.3 3.5h4.2v4.2h-4.2z',
		'M3.5 10.3h4.2v4.2H3.5z',
		'M10.3 10.3h4.2v4.2h-4.2z',
	],
	board: [
		'M2.8 3.2h12.4a1 1 0 0 1 1 1v9.6a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1z',
		'M6.9 3.2v11.6',
		'M11.1 3.2v11.6',
	],
	hub: [
		'M4 2.8h8.5L15 5.3v9.9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1z',
		'M6 7.5h6',
		'M6 10.5h6',
		'M6 13.2h3.8',
	],
	doc: [
		'M4.5 2.5h5.8L13.5 5.7v7.8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z',
		'M10 2.5v3.4h3.4',
		'M6.2 8.5h5.2',
		'M6.2 11.2h3.8',
	],
	user: [
		'M9 8.2a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4z',
		'M3.8 14.6c0-2.4 2.3-4.1 5.2-4.1s5.2 1.7 5.2 4.1',
	],
	calendar: [
		'M3.2 4.2h11.6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z',
		'M5.8 2.4v2.6',
		'M12.2 2.4v2.6',
		'M2.2 7.4h13.6',
	],
	book: [
		'M2.5 3.6c1.8-.5 3.8-.5 5.5.4 1.7-.9 3.7-.9 5.5-.4v10.2c-1.8-.5-3.8-.5-5.5.4-1.7-.9-3.7-.9-5.5-.4z',
		'M8 4v10.2',
	],
	clock: [
		'M9 15.2a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4z',
		'M9 5.5V9l2.4 1.6',
	],
	tag: [
		'M2.8 9.1V3.8a1 1 0 0 1 1-1h5.3l6.1 6.1a1 1 0 0 1 0 1.4l-4.9 4.9a1 1 0 0 1-1.4 0z',
		'M5.8 5.8h.01',
	],
	search: [
		'M8.2 13.4a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4z',
		'M12.1 12.1l3.2 3.2',
	],
	sort: [
		'M5.5 3.5v11',
		'M3 6l2.5-2.5L8 6',
		'M12.5 14.5v-11',
		'M10 12l2.5 2.5L15 12',
	],
	star: [
		'M9 2.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L9 12.4l-3.8 2 .7-4.3-3.1-3 4.3-.6z',
	],
	note: [
		'M3.5 3.2h11a1 1 0 0 1 1 1v7.6l-3.2 3.2H3.5a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1z',
		'M11.8 11.5v3.2',
	],
};

export function createGallerySvgIcon(doc: Document, name: GalleryIconName, size = 14): SVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('viewBox', '0 0 18 18');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '1.45');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
	svg.setAttribute('aria-hidden', 'true');
	svg.style.flex = 'none';
	for (const d of ICON_PATHS[name] || []) {
		const path = doc.createElementNS(SVG_NS, 'path');
		path.setAttribute('d', d);
		svg.appendChild(path);
	}
	return svg;
}

const RICH_TAG_RE = /<(\/?)(sub|sup|i|em|b|strong|span)(?:\s[^>]*)?>/gi;

/**
 * Safely renders academic titles containing inline <sub>, <sup>, <i>, <b> tags
 * (e.g. MoS<sub>2</sub>, WSe<sub>2</sub>) into real DOM nodes without innerHTML.
 */
export function renderRichTitleNodes(doc: Document, container: HTMLElement, rawTitle: string): void {
	const text = String(rawTitle || '');
	container.textContent = '';
	if (!text.includes('<') || !doc.createTextNode) {
		container.textContent = text;
		return;
	}
	const stack: HTMLElement[] = [container];
	let lastIdx = 0;
	for (const match of text.matchAll(RICH_TAG_RE)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx) {
			stack[stack.length - 1].appendChild(doc.createTextNode(text.slice(lastIdx, idx)));
		}
		const isClose = match[1] === '/';
		const rawTag = match[2].toLowerCase();
		const normTag = rawTag === 'em' ? 'i' : rawTag === 'strong' ? 'b' : rawTag;
		if (!isClose) {
			if (normTag === 'span') {
				// Keep text inline without pushing structural styling
				stack.push(doc.createElementNS(XHTML_NS, 'span') as HTMLElement);
				stack[stack.length - 2].appendChild(stack[stack.length - 1]);
			} else {
				const node = doc.createElementNS(XHTML_NS, normTag) as HTMLElement;
				stack[stack.length - 1].appendChild(node);
				stack.push(node);
			}
		} else if (stack.length > 1) {
			stack.pop();
		}
		lastIdx = idx + match[0].length;
	}
	if (lastIdx < text.length) {
		stack[stack.length - 1].appendChild(doc.createTextNode(text.slice(lastIdx)));
	}
}

export interface PastelPillStyle {
	readonly bg: string;
	readonly fg: string;
	readonly darkBg: string;
	readonly darkFg: string;
}

const PASTEL_PALETTE: readonly PastelPillStyle[] = [
	{ bg: '#ffe4e6', fg: '#9f1239', darkBg: 'rgba(244,63,94,0.2)', darkFg: '#fda4af' },
	{ bg: '#ffedd5', fg: '#9a3412', darkBg: 'rgba(249,115,22,0.2)', darkFg: '#fdba74' },
	{ bg: '#dcfce7', fg: '#166534', darkBg: 'rgba(34,197,94,0.2)', darkFg: '#86efac' },
	{ bg: '#e0f2fe', fg: '#075985', darkBg: 'rgba(14,165,233,0.2)', darkFg: '#7dd3fc' },
	{ bg: '#ede9fe', fg: '#5b21b6', darkBg: 'rgba(139,92,246,0.2)', darkFg: '#c4b5fd' },
	{ bg: '#fef3c7', fg: '#92400e', darkBg: 'rgba(245,158,11,0.2)', darkFg: '#fcd34d' },
	{ bg: '#f1f5f9', fg: '#334155', darkBg: 'rgba(148,163,184,0.2)', darkFg: '#cbd5e1' },
];

export function resolvePastelTagStyle(tag: string): PastelPillStyle {
	let h = 0;
	const s = String(tag || '');
	for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
	return PASTEL_PALETTE[Math.abs(h) % PASTEL_PALETTE.length];
}
