const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

export const FIGURE_LIBRARY_TAB_TYPE = 'bridgeflow-figure-library';
export const FIGURE_LIBRARY_TAB_ICON_STYLE_ID = `zbf-tab-icon-style-${FIGURE_LIBRARY_TAB_TYPE}`;
export const FIGURE_LIBRARY_ICON_VIEWBOX = '0 0 24 24';

interface GradientSpec {
	readonly key: 'sky' | 'hill' | 'mark';
	readonly c1: string;
	readonly c2: string;
}

interface ShapeSpec {
	readonly tag: 'rect' | 'circle' | 'path';
	readonly attrs: Readonly<Record<string, string>>;
	readonly fillGradient?: GradientSpec['key'];
}

const GRADIENTS: readonly GradientSpec[] = [
	{ key: 'sky', c1: '#4F8BFF', c2: '#4338CA' },
	{ key: 'hill', c1: '#A5F3FC', c2: '#38BDF8' },
	{ key: 'mark', c1: '#FCD34D', c2: '#F59E0B' },
];

// Single visual source for main toolbar button, Zotero tab icon, and page header:
// refined sapphire-indigo gallery frame with luminous scientific landscape peaks
// and a crisp warm-amber bookmark ribbon notched cleanly at top-right.
const SHAPES: readonly ShapeSpec[] = [
	{
		tag: 'rect',
		attrs: { x: '2', y: '4.5', width: '17.6', height: '16.5', rx: '4' },
		fillGradient: 'sky',
	},
	{
		tag: 'rect',
		attrs: {
			x: '2.5',
			y: '5',
			width: '16.6',
			height: '15.5',
			rx: '3.5',
			fill: 'none',
			stroke: '#FFFFFF',
			'stroke-opacity': '0.24',
			'stroke-width': '0.9',
		},
	},
	{
		tag: 'circle',
		attrs: { cx: '7.4', cy: '9.8', r: '1.65', fill: '#FEF3C7' },
	},
	{
		tag: 'path',
		attrs: { d: 'M9.2 18.8l3.5-4.3a1 1 0 0 1 1.56 0l3.44 4.3c.26.34.02.82-.4.82H9.6c-.42 0-.66-.48-.4-.82z', opacity: '0.88' },
		fillGradient: 'hill',
	},
	{
		tag: 'path',
		attrs: { d: 'M4.1 18.8l3.7-5a1.05 1.05 0 0 1 1.68 0l3.72 5c.26.34.02.82-.42.82H4.52c-.44 0-.68-.48-.42-.82z', fill: '#FFFFFF', opacity: '0.95' },
	},
	{
		tag: 'path',
		attrs: {
			d: 'M14.6 3.1A1.6 1.6 0 0 1 16.2 1.5h3.8a1.6 1.6 0 0 1 1.6 1.6v8.8a.6.6 0 0 1-.96.48L18.1 10.5l-2.54 1.88a.6.6 0 0 1-.96-.48V3.1z',
			stroke: '#FFFFFF',
			'stroke-width': '1.05',
			'stroke-linejoin': 'round',
		},
		fillGradient: 'mark',
	},
];

function serializeFigureLibraryIconSvg(): string {
	const defs = GRADIENTS.map((g) => (
		`<linearGradient id="${g.key}" x1="0%" y1="0%" x2="100%" y2="100%">`
		+ `<stop offset="0%" stop-color="${g.c1}"/>`
		+ `<stop offset="100%" stop-color="${g.c2}"/>`
		+ '</linearGradient>'
	)).join('');
	const body = SHAPES.map((shape) => {
		const pairs = Object.entries(shape.attrs).map(([k, v]) => `${k}="${v}"`);
		if (shape.fillGradient) pairs.push(`fill="url(#${shape.fillGradient})"`);
		return `<${shape.tag} ${pairs.join(' ')}/>`;
	}).join('');
	return `<svg xmlns="${SVG_NS}" viewBox="${FIGURE_LIBRARY_ICON_VIEWBOX}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
}

export const FIGURE_LIBRARY_ICON_SVG = serializeFigureLibraryIconSvg();
export const FIGURE_LIBRARY_ICON_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FIGURE_LIBRARY_ICON_SVG)}`;

// Matches Zotero's native `.tab .tab-icon` / `.icon-item-type` 16x16 box and
// overrides light/dark/selected item-type rules strictly for this tab key only.
export const FIGURE_LIBRARY_TAB_ICON_CSS = [
	`.icon-item-type[data-item-type="${FIGURE_LIBRARY_TAB_TYPE}"]`,
	`.tab-icon[data-item-type="${FIGURE_LIBRARY_TAB_TYPE}"]`,
	`.tab .tab-icon[data-item-type="${FIGURE_LIBRARY_TAB_TYPE}"]`,
	`.tab.selected .tab-icon[data-item-type="${FIGURE_LIBRARY_TAB_TYPE}"]`,
].join(',') + `{width:16px !important;height:16px !important;flex:0 0 16px;background:url("${FIGURE_LIBRARY_ICON_DATA_URI}") no-repeat center/contain !important;}`;

let iconGradSeq = 0;

export function createFigureLibraryIcon(doc: Document, size = 20): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('viewBox', FIGURE_LIBRARY_ICON_VIEWBOX);
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('aria-hidden', 'true');
	const uid = `zbf-fl-icon-${++iconGradSeq}`;
	const defs = doc.createElementNS(SVG_NS, 'defs');
	svg.appendChild(defs);
	const gradIds = new Map<GradientSpec['key'], string>();
	for (const g of GRADIENTS) {
		const id = `${uid}-${g.key}`;
		gradIds.set(g.key, id);
		const lg = doc.createElementNS(SVG_NS, 'linearGradient');
		lg.setAttribute('id', id);
		lg.setAttribute('x1', '0%');
		lg.setAttribute('y1', '0%');
		lg.setAttribute('x2', '100%');
		lg.setAttribute('y2', '100%');
		for (const [offset, color] of [['0%', g.c1], ['100%', g.c2]] as const) {
			const st = doc.createElementNS(SVG_NS, 'stop');
			st.setAttribute('offset', offset);
			st.setAttribute('stop-color', color);
			lg.appendChild(st);
		}
		defs.appendChild(lg);
	}
	for (const shape of SHAPES) {
		const node = doc.createElementNS(SVG_NS, shape.tag);
		for (const [k, v] of Object.entries(shape.attrs)) node.setAttribute(k, v);
		if (shape.fillGradient) node.setAttribute('fill', `url(#${gradIds.get(shape.fillGradient)})`);
		svg.appendChild(node);
	}
	return svg;
}

export function ensureFigureLibraryTabIconStyle(doc: Document | null | undefined): void {
	if (!doc) return;
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const existing = doc.getElementById?.(FIGURE_LIBRARY_TAB_ICON_STYLE_ID);
	if (existing) {
		if (existing.textContent !== FIGURE_LIBRARY_TAB_ICON_CSS) {
			existing.textContent = FIGURE_LIBRARY_TAB_ICON_CSS;
		}
		return;
	}
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = FIGURE_LIBRARY_TAB_ICON_STYLE_ID;
	style.textContent = FIGURE_LIBRARY_TAB_ICON_CSS;
	head.appendChild(style);
}
