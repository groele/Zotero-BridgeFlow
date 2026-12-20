import { tLocale } from '../../kernel/locale.ts';
import { rgbToHsl, type PaletteColorSwatch } from './color-palette-extract.ts';
import { oklabDistance, rgbToOklab, simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const number = (i: number) => String(i + 1).padStart(2, '0');

export function buildSwatchValues(
	doc: Document, colors: readonly PaletteColorSwatch[], index: number,
	vision: VisionSimulationMode, select: (pos: number) => void, copy: (value: string, feedback: string) => void,
): HTMLElement {
	const section = createHtmlEl(doc, 'section', 'zbf-a1-insp-group zbf-a1-swatch-values');
	const head = createHtmlEl(doc, 'div', 'zbf-a1-sec-head');
	head.appendChild(createHtmlEl(doc, 'span', '', tLocale('色值与色差', 'Values & distances', doc)));
	const meta = createHtmlEl(doc, 'div', 'zbf-a1-insp-meta');
	const { r, g, b } = colors[index];
	const hsl = rgbToHsl(r, g, b);
	const lab = rgbToOklab(r, g, b);
	const channels = [
		['RGB', r, g, b],
		['HSL', hsl.h + '°', hsl.s + '%', hsl.l + '%'],
		['OKLab', lab.L.toFixed(3), lab.a.toFixed(3), lab.b.toFixed(3)],
	];
	for (const values of channels) {
		const row = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		row.type = 'button';
		row.className = 'zbf-a1-channel-row';
		const code = values[0] === 'RGB' ? colors[index].rgb : values[0] === 'HSL' ? colors[index].hsl
			: 'oklab(' + values.slice(1).join(' ') + ')';
		row.title = tLocale('点击复制 ', 'Copy ', doc) + code;
		row.setAttribute('aria-label', row.title);
		row.addEventListener('click', () => copy(code, tLocale('已复制 ', 'Copied ', doc) + code));
		for (const part of values) row.appendChild(createHtmlEl(doc, 'span', '', String(part)));
		meta.appendChild(row);
	}
	const body = createHtmlEl(doc, 'div', 'zbf-a1-values-body');
	body.appendChild(meta);
	section.append(head, body);
	if (colors.length < 2) return section;

	// Channel values describe the actual swatch. Distances follow the active vision simulation.
	const simulated = colors.map((sw) => simulateColorVision(sw.r, sw.g, sw.b, vision));
	const peers = simulated.map((sample, pos) => ({ sample, pos, distance: oklabDistance(simulated[index], sample) }))
		.filter(({ pos }) => pos !== index);
	const closest = peers.reduce((a, b) => a.distance <= b.distance ? a : b);
	const range = Math.max(.1, ...peers.map(peer => peer.distance));
	const hint = createHtmlEl(doc, 'span', 'zbf-a1-nearest');
	const label = createHtmlEl(doc, 'span', '');
	const value = createHtmlEl(doc, 'span', 'zbf-a1-de-val');
	const sample = createHtmlEl(doc, 'span', 'zbf-a1-nearest-sample');
	hint.append(sample, label);
	head.append(hint, value);
	let hovered: typeof closest | undefined;
	let focused: typeof closest | undefined;
	const update = () => {
		const peer = hovered ?? focused ?? closest;
		sample.style.setProperty('background-color', peer.sample.hex, 'important');
		label.textContent = (peer === closest ? tLocale('最近色 ', 'Closest ', doc) : tLocale('色号 ', 'Color ', doc)) + number(peer.pos);
		value.textContent = 'ΔE ' + peer.distance.toFixed(3);
		value.setAttribute('data-warn', String(peer.distance < .08));
	};
	update();
	const grid = createHtmlEl(doc, 'div', 'zbf-a1-de-grid');
	grid.setAttribute('role', 'group');
	grid.setAttribute('aria-label', tLocale('当前视图下与所选颜色的 OKLab 色差', 'OKLab distances to the selected color in this view', doc));
	for (const peer of peers) {
		const { pos, distance, sample } = peer;
		const pill = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		pill.type = 'button';
		pill.className = 'zbf-a1-de-pill';
		pill.setAttribute('data-nearest', String(peer === closest));
		pill.setAttribute('data-warn', String(distance < .08));
		const description = tLocale('精修色号 ', 'Edit swatch ', doc) + number(pos) + ' · ' + colors[pos].hex + ' · ΔE ' + distance.toFixed(3);
		pill.setAttribute('aria-label', description);
		const bar = createHtmlEl(doc, 'span', 'zbf-a1-de-bar');
		bar.style.setProperty('background-color', sample.hex, 'important');
		bar.style.setProperty('height', (100 * distance / range) + '%');
		const track = createHtmlEl(doc, 'span', 'zbf-a1-de-track');
		track.appendChild(bar);
		pill.append(track, createHtmlEl(doc, 'span', 'zbf-a1-de-idx', String(pos + 1)));
		pill.addEventListener('pointerenter', () => { hovered = peer; update(); });
		pill.addEventListener('pointerleave', () => { hovered = undefined; update(); });
		pill.addEventListener('focus', () => { focused = peer; update(); });
		pill.addEventListener('blur', () => { focused = undefined; update(); });
		pill.addEventListener('click', () => select(pos));
		grid.appendChild(pill);
	}
	body.appendChild(grid);
	return section;
}
