import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { PrefKey } from '../../../kernel/pref-schema.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export const HANDOUT_PREF_KEY = 'images.gallery.handout';

interface HostZoteroPrefsLike {
	registerObserver?(key: string, handler: () => void, global?: boolean): symbol | string | number;
	unregisterObserver?(token: symbol | string | number): void;
}

function parseBoolPref(raw: unknown, fallback = true): boolean {
	if (raw === undefined || raw === null || raw === 'undefined' || raw === 'null') return fallback;
	if (typeof raw === 'boolean') return raw;
	if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false;
	if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true;
	return fallback;
}

function hasPrefInSchema(kernel: PluginKernel | null | undefined, key: string): boolean {
	const schema = (kernel as { prefSchema?: Record<string, unknown> } | null | undefined)?.prefSchema;
	return Boolean(schema && key in schema);
}

export type FigureCardSize = 'small' | 'medium' | 'large';
const CARD_SIZES: readonly FigureCardSize[] = ['small', 'medium', 'large'];
const CARD_SIZE_LS_KEY = 'zbf:fl:cardSize';
const IMAGE_ONLY_LS_KEY = 'zbf:fl:imageOnly';

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
	attrs?: Record<string, string>,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
	return node;
}

function hasRealPrefService(kernel: PluginKernel | null | undefined): boolean {
	return Boolean(kernel?.prefs && typeof (kernel.prefs as { set?: unknown }).set === 'function');
}

export function readGalleryPref<T extends string>(
	win: Window,
	key: string,
	allowed: readonly T[],
	fallback: T,
): T {
	try {
		const v = win.localStorage?.getItem?.(key) as T | null;
		return v && allowed.includes(v) ? v : fallback;
	} catch {
		return fallback;
	}
}

export function writeGalleryPref(win: Window, key: string, val: string): void {
	try { win.localStorage?.setItem?.(key, val); } catch { /* ignore */ }
}

export function isSamePaperFilterEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.samePaperFilter') !== false;
	} catch {
		return true;
	}
}

export function isViewControlsEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.viewControls') !== false;
	} catch {
		return true;
	}
}

export function isCropSubfigureEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.cropSubfigure') !== false;
	} catch {
		return true;
	}
}

export function isAlbumsEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.albums') !== false;
	} catch {
		return true;
	}
}

export function isPaletteLinkEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.paletteLink') !== false;
	} catch {
		return true;
	}
}

export function isAssetBackupEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		return kernel?.prefs?.get?.('images.gallery.assetBackup') !== false;
	} catch {
		return true;
	}
}

export function isHandoutEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		if (hasPrefInSchema(kernel, HANDOUT_PREF_KEY)) {
			return kernel!.prefs.get(HANDOUT_PREF_KEY as PrefKey) !== false;
		}
		if (typeof kernel?.prefs?.readRaw === 'function') {
			const prefix = (kernel as { prefPrefix?: string } | null | undefined)?.prefPrefix ?? 'extensions.zotero.bridgeflow.';
			return parseBoolPref(kernel.prefs.readRaw(`${prefix}${HANDOUT_PREF_KEY}`), true);
		}
		return kernel?.prefs?.get?.(HANDOUT_PREF_KEY as PrefKey) !== false;
	} catch {
		return true;
	}
}

export function readGalleryCardSize(win: Window, kernel: PluginKernel | null | undefined): FigureCardSize {
	if (hasRealPrefService(kernel)) {
		try {
			const raw = kernel!.prefs.get('images.gallery.cardSize') as FigureCardSize;
			if (CARD_SIZES.includes(raw)) return raw;
		} catch { /* fall back to localStorage */ }
	}
	return readGalleryPref(win, CARD_SIZE_LS_KEY, CARD_SIZES, 'medium');
}

export function writeGalleryCardSize(
	win: Window,
	kernel: PluginKernel | null | undefined,
	size: FigureCardSize,
): void {
	writeGalleryPref(win, CARD_SIZE_LS_KEY, size);
	if (hasRealPrefService(kernel)) {
		try { kernel!.prefs.set('images.gallery.cardSize', size); } catch { /* ignore */ }
	}
}

export function readGalleryImageOnly(win: Window, kernel: PluginKernel | null | undefined): boolean {
	if (hasRealPrefService(kernel)) {
		try {
			return Boolean(kernel!.prefs.get('images.gallery.imageOnly'));
		} catch { /* fall back to localStorage */ }
	}
	return readGalleryPref(win, IMAGE_ONLY_LS_KEY, ['true', 'false'] as const, 'false') === 'true';
}

export function writeGalleryImageOnly(
	win: Window,
	kernel: PluginKernel | null | undefined,
	imageOnly: boolean,
): void {
	writeGalleryPref(win, IMAGE_ONLY_LS_KEY, String(imageOnly));
	if (hasRealPrefService(kernel)) {
		try { kernel!.prefs.set('images.gallery.imageOnly', imageOnly); } catch { /* ignore */ }
	}
}

export function observeGalleryPrefChanges(
	kernel: PluginKernel | null | undefined,
	onChange: () => void,
): () => void {
	const disposers: Array<() => void> = [];
	const observe = (kernel?.prefs as {
		observeKeys?: (keys: readonly string[], fn: () => void) => () => void;
	} | undefined)?.observeKeys;
	const schemaHasHandout = hasPrefInSchema(kernel, HANDOUT_PREF_KEY);
	if (typeof observe === 'function') {
		const keys: string[] = [
			'images.gallery.projectView', 'images.gallery.largeLibrary', 'images.gallery.samePaperFilter',
			'images.gallery.viewControls',
			'images.gallery.cardSize',
			'images.gallery.imageOnly',
			'images.gallery.cropSubfigure',
			'images.gallery.albums',
			'images.gallery.paletteLink',
			'images.gallery.assetBackup',
		];
		if (schemaHasHandout) keys.push(HANDOUT_PREF_KEY);
		disposers.push(observe.call(kernel!.prefs, keys, onChange));
	}
	if (!schemaHasHandout) {
		const busOn = kernel?.bus?.on?.bind(kernel.bus);
		if (typeof busOn === 'function') {
			disposers.push(busOn('prefs:changed', ({ key }) => {
				if (String(key) === HANDOUT_PREF_KEY) onChange();
			}));
		}
		const hostPrefs = (globalThis as { Zotero?: { Prefs?: HostZoteroPrefsLike } }).Zotero?.Prefs;
		if (hostPrefs?.registerObserver) {
			const prefix = (kernel as { prefPrefix?: string } | null | undefined)?.prefPrefix ?? 'extensions.zotero.bridgeflow.';
			try {
				const token = hostPrefs.registerObserver(`${prefix}${HANDOUT_PREF_KEY}`, () => onChange(), true);
				disposers.push(() => {
					try { hostPrefs.unregisterObserver?.(token); } catch { /* ignore */ }
				});
			} catch { /* ignore */ }
		}
	}
	return () => {
		for (const dispose of disposers) {
			try { dispose(); } catch { /* ignore */ }
		}
	};
}

export interface GalleryViewControlsController {
	readonly root: HTMLElement;
	readonly sync: (state: {
		readonly visible: boolean;
		readonly cardSize: FigureCardSize;
		readonly imageOnly: boolean;
	}) => void;
}

export function createGalleryViewControls(opts: {
	readonly doc: Document;
	readonly initialCardSize: FigureCardSize;
	readonly initialImageOnly: boolean;
	readonly visible: boolean;
	readonly onCardSizeChange: (size: FigureCardSize) => void;
	readonly onImageOnlyChange: (imageOnly: boolean) => void;
}): GalleryViewControlsController {
	const { doc } = opts;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const root = el(doc, 'div', 'zbf-fl-view-controls');
	root.hidden = !opts.visible;

	const sizeGroup = el(doc, 'div', 'zbf-fl-size-group', undefined, {
		role: 'group',
		'aria-label': t('图卡大小', 'Card size'),
	});
	const sizeButtons: HTMLButtonElement[] = [];
	const sizeSpecs: ReadonlyArray<{ value: FigureCardSize; short: string; tip: string }> = [
		{ value: 'small', short: t('小', 'S'), tip: t('小图卡（高密度总览）', 'Small cards (compact overview)') },
		{ value: 'medium', short: t('中', 'M'), tip: t('中图卡（标准视图）', 'Medium cards (standard view)') },
		{ value: 'large', short: t('大', 'L'), tip: t('大图卡（细节浏览）', 'Large cards (detail preview)') },
	];
	let activeSize: FigureCardSize = opts.initialCardSize;
	for (const spec of sizeSpecs) {
		const btn = el(doc, 'button', 'zbf-fl-size-btn', spec.short, {
			'data-card-size': spec.value,
			'aria-pressed': String(activeSize === spec.value),
			'aria-label': spec.tip,
		});
		btn.type = 'button';
		btn.title = spec.tip;
		btn.addEventListener('click', () => {
			if (activeSize === spec.value) return;
			activeSize = spec.value;
			for (const b of sizeButtons) b.setAttribute('aria-pressed', String(b.getAttribute('data-card-size') === activeSize));
			opts.onCardSizeChange(activeSize);
		});
		sizeButtons.push(btn);
		sizeGroup.appendChild(btn);
	}

	let imageOnly = opts.initialImageOnly;
	const imageOnlyTip = t('纯图浏览（悬停或键盘聚焦查看来源与操作）', 'Image-only view (hover or focus for source & actions)');
	const imageOnlyBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-image-only-btn', undefined, {
		'data-action': 'toggle-image-only',
		'aria-pressed': String(imageOnly),
		'aria-label': imageOnlyTip,
	});
	imageOnlyBtn.type = 'button';
	imageOnlyBtn.title = imageOnlyTip;
	imageOnlyBtn.append(
		createGalleryIcon(doc, 'imageOnly', 14) as unknown as Node,
		el(doc, 'span', '', t('纯图', 'Images')),
	);
	imageOnlyBtn.addEventListener('click', () => {
		imageOnly = !imageOnly;
		imageOnlyBtn.setAttribute('aria-pressed', String(imageOnly));
		opts.onImageOnlyChange(imageOnly);
	});

	root.append(sizeGroup, imageOnlyBtn);

	return {
		root,
		sync: ({ visible, cardSize, imageOnly: nextImageOnly }) => {
			root.hidden = !visible;
			activeSize = cardSize;
			imageOnly = nextImageOnly;
			for (const b of sizeButtons) b.setAttribute('aria-pressed', String(b.getAttribute('data-card-size') === activeSize));
			imageOnlyBtn.setAttribute('aria-pressed', String(imageOnly));
		},
	};
}
