import { tLocale } from '../../../kernel/locale.ts';
import {
	addPopupButton,
	addPopupSeparator,
	addPopupSubmenuSection,
	createFloatingPopup,
} from './popup-menu-helpers.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';
import type { WorkspaceIconName } from '../workspace-icons.ts';
import { GROUP_PALETTE } from '../types.ts';

const GROUP_COLOR_NAMES: Record<string, readonly [string, string]> = {
	'#2563EB': ['蓝色', 'Blue'],
	'#0D9488': ['青绿', 'Teal'],
	'#D97706': ['琥珀', 'Amber'],
	'#DC2626': ['红色', 'Red'],
	'#7C3AED': ['紫色', 'Purple'],
	'#DB2777': ['玫红', 'Rose'],
	'#059669': ['翠绿', 'Emerald'],
	'#4F46E5': ['靛蓝', 'Indigo'],
};

function buildColorDotDataUri(hex: string): string {
	const safe = /^#[0-9a-fA-F]{3,8}$/.test(hex.trim()) ? hex.trim() : '#2563EB';
	return `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="${encodeURIComponent(safe)}"/></svg>`;
}

function getColorLabel(hex: string, doc: Document): string {
	const pair = GROUP_COLOR_NAMES[hex.toUpperCase()];
	return pair ? tLocale(pair[0], pair[1], doc) : hex;
}

export interface MenuItemOptions {
	icon?: WorkspaceIconName;
	danger?: boolean;
	disabled?: boolean;
	badge?: string;
	checked?: boolean;
	dotColor?: string;
}

export interface MenuBuilder {
	addItem(label: string, onClick: () => void, options?: MenuItemOptions): void;
	addSeparator(): void;
	addSubmenu(label: string, icon: WorkspaceIconName, build: (sub: MenuBuilder) => void, dotColor?: string): void;
	addColorPicker?(currentColor: string, onPick: (hex: string) => void, onCustom: () => void): void;
}

export interface ActiveMenuHandle {
	close(): void;
}

function createXulElement(doc: Document, tag: string): any {
	const d = doc as Document & { createXULElement?: (name: string) => Element };
	if (typeof d.createXULElement === 'function') {
		return d.createXULElement(tag);
	}
	return doc.createElementNS('http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul', tag);
}

function getPopupSet(doc: Document): Element | null {
	return doc.getElementById('mainPopupSet') || doc.querySelector('popupset');
}

function canUseNativeXulMenu(doc: Document): boolean {
	const d = doc as Document & { createXULElement?: (name: string) => Element };
	return typeof d.createXULElement === 'function' && Boolean(getPopupSet(doc));
}

function buildXulMenuSection(win: Window, doc: Document, popup: any): MenuBuilder {
	const defer = (fn: () => void) => {
		if (typeof win.setTimeout === 'function') win.setTimeout(fn, 0);
		else fn();
	};
	return {
		addItem(label, onClick, options = {}) {
			const mi = createXulElement(doc, 'menuitem');
			const suffix = options.badge ? ` (${options.badge})` : '';
			if (options.dotColor) {
				mi.className = 'menuitem-iconic';
				mi.setAttribute('image', buildColorDotDataUri(options.dotColor));
				mi.setAttribute('label', `${label}${suffix}${options.checked ? ' ✓' : ''}`);
			} else {
				const prefix = options.checked ? '✓ ' : '';
				mi.setAttribute('label', `${prefix}${label}${suffix}`);
			}
			if (options.disabled) mi.setAttribute('disabled', 'true');
			mi.addEventListener('command', () => defer(onClick));
			popup.append(mi);
		},
		addSeparator() {
			popup.append(createXulElement(doc, 'menuseparator'));
		},
		addSubmenu(label, _icon, build, dotColor) {
			const menu = createXulElement(doc, 'menu');
			menu.setAttribute('label', label);
			if (dotColor) {
				menu.className = 'menu-iconic';
				menu.setAttribute('image', buildColorDotDataUri(dotColor));
			}
			const subPopup = createXulElement(doc, 'menupopup');
			menu.append(subPopup);
			popup.append(menu);
			build(buildXulMenuSection(win, doc, subPopup));
		},
		addColorPicker(currentColor, onPick, onCustom) {
			const normCurrent = currentColor.trim().toUpperCase();
			let matchedPreset = false;
			for (const hex of GROUP_PALETTE) {
				const mi = createXulElement(doc, 'menuitem');
				const active = hex.toUpperCase() === normCurrent;
				if (active) matchedPreset = true;
				const label = getColorLabel(hex, doc);
				mi.className = 'menuitem-iconic';
				mi.setAttribute('image', buildColorDotDataUri(hex));
				mi.setAttribute('label', active ? `${label} ✓` : label);
				mi.addEventListener('command', () => defer(() => onPick(hex)));
				popup.append(mi);
			}
			if (!matchedPreset && /^#[0-9A-F]{3,8}$/.test(normCurrent)) {
				const cur = createXulElement(doc, 'menuitem');
				cur.className = 'menuitem-iconic';
				cur.setAttribute('image', buildColorDotDataUri(normCurrent));
				cur.setAttribute('label', `${tLocale('自定义', 'Custom', doc)} (${normCurrent}) ✓`);
				cur.addEventListener('command', () => defer(() => onPick(currentColor)));
				popup.append(cur);
			}
			popup.append(createXulElement(doc, 'menuseparator'));
			const custom = createXulElement(doc, 'menuitem');
			custom.setAttribute('label', tLocale('自定义颜色…', 'Custom Color…', doc));
			custom.addEventListener('command', () => defer(onCustom));
			popup.append(custom);
		},
	};
}

export function openContextMenu(
	win: Window,
	anchor: HTMLElement,
	event: MouseEvent | undefined,
	minWidth: number,
	build: (builder: MenuBuilder) => void,
): ActiveMenuHandle | null {
	const doc = win.document;
	if (!doc) return null;

	if (canUseNativeXulMenu(doc)) {
		const popupset = getPopupSet(doc);
		if (!popupset) return null;
		const popup = createXulElement(doc, 'menupopup');
		let closed = false;
		const cleanup = () => {
			if (closed) return;
			closed = true;
			try { popup.hidePopup?.(); } catch {}
			popup.remove?.();
		};
		popup.addEventListener('popuphidden', (e: Event) => {
			if (e.target === popup) {
				closed = true;
				popup.remove?.();
			}
		});
		try {
			popupset.append(popup);
			build(buildXulMenuSection(win, doc, popup));

			const hasScreen = Boolean(event && (event.screenX > 0 || event.screenY > 0));
			if (hasScreen && typeof popup.openPopupAtScreen === 'function') {
				popup.openPopupAtScreen(event!.screenX, event!.screenY, true);
			} else if (typeof popup.openPopup === 'function') {
				popup.openPopup(anchor, 'after_start', 0, 0, true, false);
			} else {
				cleanup();
				return null;
			}
			if (closed || popup.state === 'closed') {
				cleanup();
				return null;
			}
		} catch {
			cleanup();
			return null;
		}
		return { close: cleanup };
	}

	const pop = createFloatingPopup(doc, anchor, event, minWidth);
	if (!pop) return null;

	let closed = false;
	let boundOutside: ((e: Event) => void) | null = null;
	let boundKeydown: ((e: Event) => void) | null = null;
	let boundBlur: (() => void) | null = null;
	const cleanup = () => {
		if (closed) return;
		closed = true;
		pop.remove();
		if (boundOutside) doc.removeEventListener('mousedown', boundOutside, true);
		if (boundKeydown) doc.removeEventListener('keydown', boundKeydown, true);
		if (boundBlur) win.removeEventListener('blur', boundBlur);
		boundOutside = null;
		boundKeydown = null;
		boundBlur = null;
	};

	const buildHtmlSection = (container: HTMLElement): MenuBuilder => ({
		addItem(label, onClick, options = {}) {
			const text = options.checked !== undefined
				? `${options.checked ? '✓ ' : '   '}${label}`
				: label;
			addPopupButton(doc, container, text, onClick, cleanup, options);
		},
		addSeparator() {
			addPopupSeparator(doc, container);
		},
		addSubmenu(label, icon, subBuild, dotColor) {
			addPopupSubmenuSection(doc, container, label, icon, (sub) => {
				subBuild(buildHtmlSection(sub));
			}, dotColor);
		},
		addColorPicker(currentColor, onPick, onCustom) {
			const normCurrent = currentColor.trim().toUpperCase();
			const swatchRow = createWorkspaceElement(doc, 'div');
			swatchRow.className = 'zbf-color-row';
			for (const color of GROUP_PALETTE) {
				const swatch = createWorkspaceElement(doc, 'button');
				swatch.type = 'button';
				swatch.className = `zbf-color-swatch${color.toUpperCase() === normCurrent ? ' active' : ''}`;
				swatch.style.backgroundColor = color;
				swatch.title = `${getColorLabel(color, doc)} (${color})`;
				swatch.addEventListener('click', () => {
					cleanup();
					onPick(color);
				});
				swatchRow.appendChild(swatch);
			}
			container.appendChild(swatchRow);
			addPopupButton(doc, container, tLocale('自定义颜色…', 'Custom Color…', doc), onCustom, cleanup, { icon: 'palette' });
		},
	});

	try { build(buildHtmlSection(pop)); } catch { cleanup(); return null; }

	boundOutside = (e: Event) => {
		if (!pop.contains(e.target as Node)) cleanup();
	};
	boundKeydown = (e: Event) => {
		if ((e as KeyboardEvent).key === 'Escape') {
			e.preventDefault();
			cleanup();
		}
	};
	boundBlur = () => cleanup();

	win.setTimeout(() => {
		if (closed) return;
		if (boundOutside) doc.addEventListener('mousedown', boundOutside, true);
		if (boundKeydown) doc.addEventListener('keydown', boundKeydown, true);
		if (boundBlur) win.addEventListener('blur', boundBlur);
	}, 15);

	return { close: cleanup };
}
