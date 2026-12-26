import { setPanelText, setPanelProperty, setPanelAttribute } from './panel-text.ts';
import { createActionBadge, createWordCiteSvgIcon } from './word-cite-icons.ts';

const captions = new WeakMap<HTMLButtonElement, { label: HTMLElement; hint?: HTMLElement }>();

export function buildCitationTiles(doc: Document, insert: HTMLButtonElement, refresh: HTMLButtonElement) {
	const span = (cls: string) => {
		const el = doc.createElementNS?.('http://www.w3.org/1999/xhtml', 'span') ?? doc.createElement('span');
		el.className = cls;
		return el as HTMLElement;
	};
	function tile(button: HTMLButtonElement, kind: 'insert' | 'refresh') {
		const icon = span('zbf-wc-tile-icon');
		icon.setAttribute('aria-hidden', 'true');
		const glyph = createWordCiteSvgIcon(doc, kind);
		icon.append(createActionBadge(doc), glyph);
		const text = span('zbf-wc-tile-text');
		const label = span('zbf-wc-tile-label');
		const hint = kind === 'insert' ? span('zbf-wc-tile-hint') : undefined;
		text.append(label);
		if (hint) text.append(hint);
		button.append(icon, text);
		captions.set(button, { label, hint });
		return glyph;
	}
	tile(insert, 'insert');
	return tile(refresh, 'refresh');
}

interface ActionModel {
	zh: boolean;
	insertLabel: string;
}

export function updateCitationTiles(insert: HTMLButtonElement, refresh: HTMLButtonElement, vm: ActionModel, count: number) {
	const first = captions.get(insert), second = captions.get(refresh);
	if (!first || !second) return;
	const { zh } = vm;
	setPanelText(first.label, count > 1 ? (zh ? '合并插入' : 'Insert together') : (zh ? '插入引文' : 'Insert citation'));
	if (first.hint) setPanelText(first.hint, count > 1
		? (zh ? count + ' 篇 · Word 光标处' : count + ' items at cursor')
		: (zh ? 'Word 光标处' : 'At Word cursor'));
	setPanelProperty(insert, 'title', vm.insertLabel);
	setPanelAttribute(insert, 'aria-label', vm.insertLabel);
	setPanelText(second.label, zh ? '刷新' : 'Refresh');
}
