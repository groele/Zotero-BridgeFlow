const SVG_NS = 'http://www.w3.org/2000/svg' as const;

export type GalleryIconName =
	| 'search'
	| 'clear'
	| 'copy'
	| 'check'
	| 'download'
	| 'zoomIn'
	| 'zoomOut'
	| 'compare'
	| 'info'
	| 'close'
	| 'prev'
	| 'next'
	| 'gridUniform'
	| 'gridMasonry'
	| 'groupPaper'
	| 'batch'
	| 'help';

interface SvgShapeSpec {
	tag: 'path' | 'circle' | 'rect';
	attrs: Record<string, string>;
}

const ICON_SHAPES: Record<GalleryIconName, readonly SvgShapeSpec[]> = {
	search: [
		{ tag: 'circle', attrs: { cx: '11', cy: '11', r: '7' } },
		{ tag: 'path', attrs: { d: 'M20 20l-3.5-3.5' } },
	],
	clear: [
		{ tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
		{ tag: 'path', attrs: { d: 'M15 9l-6 6' } },
		{ tag: 'path', attrs: { d: 'M9 9l6 6' } },
	],
	copy: [
		{ tag: 'rect', attrs: { x: '9', y: '9', width: '12', height: '12', rx: '2', ry: '2' } },
		{ tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } },
	],
	check: [
		{ tag: 'path', attrs: { d: 'M20 6L9 17l-5-5' } },
	],
	download: [
		{ tag: 'path', attrs: { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' } },
		{ tag: 'path', attrs: { d: 'M7 10l5 5 5-5' } },
		{ tag: 'path', attrs: { d: 'M12 15V3' } },
	],
	zoomIn: [
		{ tag: 'circle', attrs: { cx: '11', cy: '11', r: '7' } },
		{ tag: 'path', attrs: { d: 'M20 20l-3.5-3.5' } },
		{ tag: 'path', attrs: { d: 'M11 8v6' } },
		{ tag: 'path', attrs: { d: 'M8 11h6' } },
	],
	zoomOut: [
		{ tag: 'circle', attrs: { cx: '11', cy: '11', r: '7' } },
		{ tag: 'path', attrs: { d: 'M20 20l-3.5-3.5' } },
		{ tag: 'path', attrs: { d: 'M8 11h6' } },
	],
	compare: [
		{ tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
		{ tag: 'path', attrs: { d: 'M12 4v16' } },
	],
	info: [
		{ tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
		{ tag: 'path', attrs: { d: 'M12 16v-4' } },
		{ tag: 'path', attrs: { d: 'M12 8h.01' } },
	],
	close: [
		{ tag: 'path', attrs: { d: 'M18 6L6 18' } },
		{ tag: 'path', attrs: { d: 'M6 6l12 12' } },
	],
	prev: [
		{ tag: 'path', attrs: { d: 'M15 18l-6-6 6-6' } },
	],
	next: [
		{ tag: 'path', attrs: { d: 'M9 18l6-6-6-6' } },
	],
	gridUniform: [
		{ tag: 'rect', attrs: { x: '3', y: '3', width: '7', height: '7', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '14', y: '3', width: '7', height: '7', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '3', y: '14', width: '7', height: '7', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '14', y: '14', width: '7', height: '7', rx: '1.5' } },
	],
	gridMasonry: [
		{ tag: 'rect', attrs: { x: '3', y: '3', width: '7', height: '9', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '14', y: '3', width: '7', height: '5', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '14', y: '12', width: '7', height: '9', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '3', y: '16', width: '7', height: '5', rx: '1.5' } },
	],
	groupPaper: [
		{ tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '5', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '3', y: '12', width: '8', height: '8', rx: '1.5' } },
		{ tag: 'rect', attrs: { x: '13', y: '12', width: '8', height: '8', rx: '1.5' } },
	],
	batch: [
		{ tag: 'rect', attrs: { x: '3', y: '4.5', width: '6', height: '6', rx: '1.2' } },
		{ tag: 'path', attrs: { d: 'M4.5 7.5l1.1 1.1L7.6 6.4' } },
		{ tag: 'path', attrs: { d: 'M13 7.5h8' } },
		{ tag: 'rect', attrs: { x: '3', y: '13.5', width: '6', height: '6', rx: '1.2' } },
		{ tag: 'path', attrs: { d: 'M13 16.5h8' } },
	],
	help: [
		{ tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
		{ tag: 'path', attrs: { d: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4' } },
		{ tag: 'path', attrs: { d: 'M12 17.5h.01' } },
	],
};

export function createGalleryIcon(doc: Document, name: GalleryIconName, size = 15): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '1.8');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
	svg.setAttribute('aria-hidden', 'true');
	for (const spec of ICON_SHAPES[name]) {
		const el = doc.createElementNS(SVG_NS, spec.tag);
		for (const [key, value] of Object.entries(spec.attrs)) {
			el.setAttribute(key, value);
		}
		svg.appendChild(el);
	}
	return svg;
}
