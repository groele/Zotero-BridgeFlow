const SVG_NS = 'http://www.w3.org/2000/svg' as const;

export type GalleryIconName =
	| 'search'
	| 'clear'
	| 'copy'
	| 'check'
	| 'download'
	| 'zoomIn'
	| 'zoomOut'
	| 'rotate'
	| 'info'
	| 'close'
	| 'prev'
	| 'next'
	| 'gridUniform'
	| 'gridMasonry'
	| 'groupPaper'
	| 'batch'
	| 'imageOnly'
	| 'back'
	| 'crop'
	| 'album'
	| 'plus'
	| 'edit'
	| 'trash'
	| 'help'
	| 'backup'
	| 'handout'
	| 'bookmarkRemove';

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
	rotate: [
		{ tag: 'path', attrs: { d: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' } },
		{ tag: 'path', attrs: { d: 'M21 3v5h-5' } },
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
	imageOnly: [
		{ tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
		{ tag: 'circle', attrs: { cx: '8.5', cy: '9.5', r: '1.5' } },
		{ tag: 'path', attrs: { d: 'M21 16l-5-5-6 6-3-3-4 4' } },
	],
	back: [
		{ tag: 'path', attrs: { d: 'M19 12H5' } },
		{ tag: 'path', attrs: { d: 'M12 19l-7-7 7-7' } },
	],
	crop: [
		{ tag: 'path', attrs: { d: 'M6 2v14a2 2 0 0 0 2 2h14' } },
		{ tag: 'path', attrs: { d: 'M18 22V8a2 2 0 0 0-2-2H2' } },
	],
	album: [
		{ tag: 'path', attrs: { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' } },
	],
	plus: [
		{ tag: 'path', attrs: { d: 'M12 5v14' } },
		{ tag: 'path', attrs: { d: 'M5 12h14' } },
	],
	edit: [
		{ tag: 'path', attrs: { d: 'M12 20h9' } },
		{ tag: 'path', attrs: { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' } },
	],
	trash: [
		{ tag: 'path', attrs: { d: 'M3 6h18' } },
		{ tag: 'path', attrs: { d: 'M8 6V4h8v2' } },
		{ tag: 'path', attrs: { d: 'M6 6l1 14h10l1-14' } },
	],
	help: [
		{ tag: 'circle', attrs: { cx: '12', cy: '12', r: '9' } },
		{ tag: 'path', attrs: { d: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4' } },
		{ tag: 'path', attrs: { d: 'M12 17.5h.01' } },
	],
	backup: [
		{ tag: 'path', attrs: { d: 'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z' } },
		{ tag: 'path', attrs: { d: 'M9.2 12.2l2 2 3.8-4' } },
	],
	handout: [
		{ tag: 'rect', attrs: { x: '4', y: '3', width: '16', height: '18', rx: '2' } },
		{ tag: 'rect', attrs: { x: '7.5', y: '6.5', width: '9', height: '6', rx: '1' } },
		{ tag: 'path', attrs: { d: 'M7.5 16h9' } },
		{ tag: 'path', attrs: { d: 'M7.5 18.5h6' } },
	],
	bookmarkRemove: [
		{ tag: 'path', attrs: { d: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' } },
		{ tag: 'path', attrs: { d: 'M14.5 7.5l-5 5' } },
		{ tag: 'path', attrs: { d: 'M9.5 7.5l5 5' } },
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

export function buildFallbackImageIcon(doc: Document, size = 26): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('aria-hidden', 'true');
	const rect = doc.createElementNS(SVG_NS, 'rect');
	rect.setAttribute('x', '3'); rect.setAttribute('y', '4');
	rect.setAttribute('width', '18'); rect.setAttribute('height', '16'); rect.setAttribute('rx', '2.5');
	rect.setAttribute('stroke', 'currentColor'); rect.setAttribute('stroke-width', '1.6');
	const path = doc.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', 'M5 16.5L9.5 12L13 15L16.2 11.5L19 15');
	path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.6');
	path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
	svg.append(rect, path);
	return svg;
}
