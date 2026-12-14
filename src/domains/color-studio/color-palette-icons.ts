const SVG_NS = 'http://www.w3.org/2000/svg';

export type StudioIconName =
	| 'lock'
	| 'unlock'
	| 'copy'
	| 'check'
	| 'left'
	| 'picker'
	| 'close'
	| 'plus'
	| 'spark'
	| 'image'
	| 'export'
	| 'undo'
	| 'redo'
	| 'link'
	| 'sidebar'
	| 'tune'
	| 'edit';

const ICON_PATHS: Record<StudioIconName, readonly string[]> = {
	tune: ['M2 5h3m3 0h6M2 11h6m3 0h3', 'M8 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M11 11a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'],
	sidebar: ['M2 2.5h12v11H2Z', 'M6 2.5v11'],
	lock: [
		'M4.5 7V5a3.5 3.5 0 0 1 7 0v2',
		'M3.5 7h9a1 1 0 0 1 1 1v5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13V8a1 1 0 0 1 1-1Z',
	],
	unlock: [
		'M4.5 7V4.8a3.5 3.5 0 0 1 6.7-1.4',
		'M3.5 7h9a1 1 0 0 1 1 1v5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 13V8a1 1 0 0 1 1-1Z',
	],
	copy: [
		'M6 5.5h6.5a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z',
		'M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5',
	],
	check: ['M3 8.5 6.5 12 13 4.5'],
	left: ['M12.5 8h-9', 'M7 4.5 3.5 8 7 11.5'],
	picker: [
		'm10.5 3 2.5 2.5-7 7H3.5V10l7-7Z',
		'm9 4.5 2.5 2.5',
	],
	close: ['M4.5 4.5 11.5 11.5', 'M11.5 4.5 4.5 11.5'],
	plus: ['M8 3.2v9.6', 'M3.2 8h9.6'],
	spark: [
		'M8 2.2 9.4 6.6 13.8 8 9.4 9.4 8 13.8 6.6 9.4 2.2 8 6.6 6.6 8 2.2Z',
	],
	image: [
		'M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V4Z',
		'm3 11.5 3.2-3.2a1 1 0 0 1 1.4 0L10 10.7l1.4-1.4a1 1 0 0 1 1.4 0l.7.7',
		'M5.8 6a.8.8 0 1 1 0-.01',
	],
	export: ['M8 2.5v7.5', 'm5 7 3 3 3-3', 'M3 12.5h10'],
	undo: ['M3.5 6.5h6a3.5 3.5 0 1 1 0 7H6', 'M6 4 3.5 6.5 6 9'],
	redo: ['M12.5 6.5h-6a3.5 3.5 0 1 0 0 7H10', 'M10 4l2.5 2.5L10 9'],
	link: ['M6.5 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5', 'M9.5 2.5h4v4', 'M13.5 2.5 7.5 8.5'],
	edit: ['M11.2 2.8a1.4 1.4 0 0 1 2 2L5.8 12.2 3 13l.8-2.8 7.4-7.4Z'],
};

export function createStudioIcon(doc: Document, name: StudioIconName, size = 13): SVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 16 16');
	svg.setAttribute('width', String(size));
	svg.setAttribute('height', String(size));
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '1.5');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
	svg.setAttribute('aria-hidden', 'true');
	for (const d of ICON_PATHS[name]) {
		const path = doc.createElementNS(SVG_NS, 'path');
		path.setAttribute('d', d);
		svg.appendChild(path);
	}
	return svg;
}
