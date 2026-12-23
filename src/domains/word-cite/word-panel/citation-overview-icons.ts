const paths = {
	refresh: 'M20 5v6h-6 M4 19v-6h6 M4.5 9a8 8 0 0 1 14-2L20 11 M4 13l1.5 4a8 8 0 0 0 14-2',
	check: 'M4 12l5 5L20 6',
	overview: 'M3 20h18 M5 16V9h2v7z M11 16V4h2v12z M17 16v-5h2v5z',
	file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z M14 3v5h5 M9 12h6 M9 16h5',
	books: 'M3 4h4v16H3z M7 5h4v15H7z M14 5l4-1 4 15-4 1z M3 9h4 M7 16h4 M17 16l4-1',
	journal: 'M3 5q4-2 9 1 5-3 9-1v14q-4-2-9 1-5-3-9-1z M12 6v14 M6 9h3 M15 9h3 M6 12h3 M15 12h3',
	quote: 'M4 12h6V5H3v7q0 5 5 7l1-2q-4-2-4-5 M15 12h6V5h-7v7q0 5 5 7l1-2q-4-2-4-5',
	calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2z M3 10h18 M8 3v4 M16 3v4 M8 14h1 M12 14h1 M16 14h1 M8 17h1 M12 17h1',
	bars: 'M3 4v16h18 M7 6h13 M7 11h9 M7 16h5',
	list: 'M4 6h1 M4 12h1 M4 18h1 M9 6h11 M9 12h11 M9 18h11',
	copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2z M4 15q-1 0-1-2V5q0-2 2-2h8q2 0 2 1',
} as const;

export type OverviewIcon = keyof typeof paths;

export function addIcon(parent: Element, key: OverviewIcon) {
	const svgNS = 'http://www.w3.org/2000/svg';
	const svg = parent.ownerDocument.createElementNS(svgNS, 'svg');
	const path = parent.ownerDocument.createElementNS(svgNS, 'path');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('class', 'co-icon co-icon-' + key);
	path.setAttribute('d', paths[key]);
	svg.append(path);
	parent.prepend(svg);
}
