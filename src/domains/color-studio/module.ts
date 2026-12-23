import { librarySelected } from '../../services/host/library-tabs.ts';
import { DisposableStack } from '../../kernel/disposable.ts';
import type {
	FigurePaletteExtractInput,
	FigurePaletteExtractResult,
	FigurePaletteOpenInput,
	FigurePaletteOpenResult,
} from '../../kernel/domain-ports.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { PrefKey } from '../../kernel/pref-schema.ts';
import type { DomainModule } from '../../kernel/types.ts';
import { openLibraryItem } from '../../services/open-library-item.ts';
import { getSharedColorPaletteStore, type ColorPaletteStore } from '../../services/color-palette-store.ts';
import { insertInMainToolbarSlot } from '../../services/main-toolbar-slot.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import { ReaderColorPaletteController } from './color-palette-controller.ts';
import {
	buildPaletteLibrarySeed,
	extractColorStudioPaletteFromImage,
	saveFigurePaletteSeed,
} from './color-palette-intake.ts';
import { closePaletteLibraryModal, openPaletteLibraryModal } from './color-palette-library-modal.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
export const COLOR_STUDIO_PALETTE_BTN_ID = 'zbf-tb-palette-library';
const COLOR_STUDIO_TB_STYLE_ID = 'zbf-cs-toolbar-style';

const COLOR_STUDIO_WATCHED_PREFS: readonly PrefKey[] = [
	'visualNotes.colorPalette.enable',
	'figureStudio.palette.algorithm',
	'figureStudio.palette.excludeEdgeMix',
	'figureStudio.palette.diskCache',
	'figureStudio.showToolbarButton',
];

let csGradSeq = 0;

export function createPaletteStudioToolbarIcon(doc: Document): SVGSVGElement {
	const svg = doc.createElementNS(SVG_NS, 'svg') as unknown as SVGSVGElement;
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '20');
	svg.setAttribute('height', '20');
	svg.setAttribute('aria-hidden', 'true');
	const uid = `zbf-cs-${++csGradSeq}`;
	const defs = doc.createElementNS(SVG_NS, 'defs');
	svg.appendChild(defs);
	const grad = (name: string, c1: string, c2: string): string => {
		const id = `${uid}-${name}`;
		const lg = doc.createElementNS(SVG_NS, 'linearGradient');
		lg.setAttribute('id', id); lg.setAttribute('x1', '0%'); lg.setAttribute('y1', '0%');
		lg.setAttribute('x2', '100%'); lg.setAttribute('y2', '100%');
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
	el('rect', { x: '3.2', y: '4.2', width: '7.4', height: '16', rx: '2.6', fill: grad('c', '#FB7185', '#E11D48'), transform: 'rotate(-14 7 18)' });
	el('rect', { x: '8.3', y: '3.2', width: '7.4', height: '16.5', rx: '2.6', fill: grad('k', '#38BDF8', '#2563EB'), transform: 'rotate(7 11 18)' });
	el('rect', { x: '12.6', y: '5.4', width: '7.4', height: '15.2', rx: '2.6', fill: grad('m', '#34D399', '#0D9488'), transform: 'rotate(28 14 18)' });
	el('circle', { cx: '8.6', cy: '17.4', r: '2.35', fill: '#fff' });
	el('circle', { cx: '8.6', cy: '17.4', r: '1.05', fill: '#3B82F6' });
	return svg;
}

function ensureToolbarBtnStyle(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(COLOR_STUDIO_TB_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = COLOR_STUDIO_TB_STYLE_ID;
	style.textContent = `.zbf-cs-tb-btn{appearance:none;margin:0 2px;padding:0;width:28px;height:28px;border:1px solid transparent;border-radius:6px;background:transparent;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}.zbf-cs-tb-btn:hover{background:var(--fill-quinary,rgba(15,23,42,0.08))}`;
	head.appendChild(style);
}

export class ColorStudioDomainModule implements DomainModule {
	public readonly id = 'color-studio' as const;
	public readonly enabledPref = 'modules.colorStudio.enable' as const;
	public readonly colorPalette: ReaderColorPaletteController;

	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;
	private readonly storeOverride?: ColorPaletteStore;
	private readonly disposables = new DisposableStack();
	private readonly windows = new Map<Window, HTMLButtonElement | null>();
	private active = false;

	constructor(kernel: PluginKernel, services: ServiceContainer, storeOverride?: ColorPaletteStore) {
		this.kernel = kernel;
		this.services = services;
		this.storeOverride = storeOverride;
		this.colorPalette = new ReaderColorPaletteController(kernel, services?.clipboard, (win) => this.openPaletteLibrary(win), storeOverride);
	}

	private getStore(): ColorPaletteStore {
		return this.storeOverride ?? getSharedColorPaletteStore();
	}

	isActive(): boolean { return this.active; }

	start(): void {
		if (this.active) return;
		this.active = true;
		this.disposables.reset();
		this.syncCachePolicy();
		this.colorPalette.start();

		if (this.kernel.ports?.register) {
			this.disposables.add(this.kernel.ports.register('color-studio', {
				isAvailable: () => this.active,
				openPaletteLibrary: (win, seedInput) => this.openPaletteLibrary(win, seedInput),
				extractPaletteFromImage: (win, input, signal) => this.extractPaletteFromImage(win, input, signal),
				openExtractedPalette: (win, input) => this.openExtractedPalette(win, input),
				findSavedPaletteId: (sourceKey) => this.getStore().findBySourceKey(sourceKey)?.id ?? null,
			}));
		}

		this.disposables.add(this.kernel.prefs.observeKeys([...COLOR_STUDIO_WATCHED_PREFS], () => {
			if (!this.active) return;
			this.syncCachePolicy();
			this.colorPalette.sync();
			for (const win of this.windows.keys()) this.syncWindowButton(win);
		}));

		this.disposables.add(this.kernel.commands.register({
			id: 'color-studio-commands',
			owner: 'color-studio',
			priority: 54,
			isEnabled: () => this.active && Boolean(this.kernel.prefs.get('fusion.spotlightCrossDomain')),
			build: (win, doc) => {
				const activeTabID = String((win as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID || '');
				const isReaderTab = Boolean(activeTabID && !librarySelected(win));
				return [
					...(isReaderTab && this.kernel.prefs.get('visualNotes.colorPalette.enable') ? [{
						id: 'cmd:toggle-color-palette',
						title: tLocale('> 打开当前 PDF 配色参考', '> Open PDF Figure Color Palette', doc),
						subtitle: tLocale('提取当前 PDF 插图主色调、比例排序并一键复制颜色编码', 'Extract dominant colors and ratios from PDF figures with one-click copy', doc),
						badge: tLocale('配色', 'Colors', doc),
						keywords: 'color palette swatch hex rgb 配色 颜色 色卡 色号',
						action: () => { this.colorPalette.toggleActiveReader(activeTabID); },
					}] : []),
					{
						id: 'cmd:open-palette-library',
						title: tLocale('> 打开科研配色工作台与收藏库', '> Open Research Palette Studio & Library', doc),
						subtitle: tLocale('交互式精调色柱、光谱与聚类散点校样、顶刊标准色板与多语言代码导出', 'Interactive swatch editor, spectra and scatter previews, journal presets, and code export', doc),
						badge: tLocale('色库', 'Studio', doc),
						keywords: 'palette library studio saved colors 配色库 工作台 收藏 顶刊',
						action: () => { this.openPaletteLibrary(win); },
					},
				];
			},
		}));

		const wins = (globalThis as { Zotero?: { getMainWindows?: () => Window[] } }).Zotero?.getMainWindows?.() || [];
		for (const win of wins) this.onMainWindowLoad(win);
	}

	onMainWindowLoad(win: Window): void {
		if (!this.active || !win || this.windows.has(win)) return;
		this.windows.set(win, null);
		this.syncWindowButton(win);
	}

	onMainWindowUnload(win: Window): void {
		closePaletteLibraryModal(win);
		this.windows.get(win)?.remove();
		this.windows.delete(win);
	}

	openPaletteLibrary(win?: Window, seedInput?: FigurePaletteOpenInput): boolean {
		const targetWin = win || this.getTargetWindow();
		if (!this.active || !targetWin) return false;
		const seed = seedInput ? buildPaletteLibrarySeed(seedInput, targetWin.document) ?? undefined : undefined;
		openPaletteLibraryModal({
			win: targetWin,
			store: this.getStore(),
			clipboard: this.services?.clipboard,
			seed,
			onFallbackOpenItem: (id) => { void openLibraryItem(id, targetWin, this.kernel.ports?.get?.('workspace')); },
		});
		return true;
	}

	async extractPaletteFromImage(
		win: Window,
		input: FigurePaletteExtractInput,
		signal?: AbortSignal,
	): Promise<FigurePaletteExtractResult> {
		if (!this.active) {
			return {
				ok: false,
				swatches: [],
				errorCode: 'disabled',
				error: tLocale('科研配色模块已关闭', 'Color Studio is disabled', win?.document),
			};
		}
		const algo = this.kernel.prefs.get('figureStudio.palette.algorithm') === 'chroma-weighted' ? 'chroma-weighted' : 'oklab';
		const excludeEdgeMix = Boolean(this.kernel.prefs.get('figureStudio.palette.excludeEdgeMix'));
		return extractColorStudioPaletteFromImage(win, input, {
			algorithm: algo,
			excludeEdgeMix,
			store: this.getStore(),
		}, signal);
	}

	async openExtractedPalette(win: Window, input: FigurePaletteOpenInput): Promise<FigurePaletteOpenResult> {
		const targetWin = win || this.getTargetWindow();
		const doc = targetWin?.document ?? null;
		if (!this.active || !targetWin) {
			return {
				ok: false,
				opened: false,
				errorCode: 'disabled',
				error: tLocale('科研配色模块已关闭', 'Color Studio is disabled', doc),
			};
		}
		const seed = buildPaletteLibrarySeed(input, doc);
		if (!seed) {
			return {
				ok: false,
				opened: false,
				errorCode: 'no-swatches',
				error: tLocale('暂无可载入的配色方案', 'No palette colors to open', doc),
			};
		}
		let savedId: string | undefined;
		if (input.save) {
			const saved = await saveFigurePaletteSeed(this.getStore(), seed);
			if (!saved) {
				return {
					ok: false,
					opened: false,
					errorCode: 'save-failed',
					error: tLocale('保存配色失败，请检查存储空间或收藏上限', 'Could not save palette; check storage or library limit', doc),
				};
			}
			savedId = saved.id;
		}
		const shouldOpen = input.openStudio !== false;
		if (shouldOpen) {
			openPaletteLibraryModal({
				win: targetWin,
				store: this.getStore(),
				clipboard: this.services?.clipboard,
				seed,
				onFallbackOpenItem: (id) => { void openLibraryItem(id, targetWin, this.kernel.ports?.get?.('workspace')); },
			});
		}
		return { ok: true, opened: shouldOpen, savedId };
	}

	private getTargetWindow(): Window | null {
		const hostWin = (globalThis as { Zotero?: { getMainWindow?: () => Window | null } }).Zotero?.getMainWindow?.();
		if (hostWin && !(hostWin as Window & { closed?: boolean }).closed) return hostWin;
		return this.windows.keys().next().value ?? null;
	}

	async exportSavedPalettesJson(): Promise<string | undefined> {
		const store = this.getStore();
		await store.ensureLoaded();
		return store.readOnly && !store.listSaved().length ? undefined : store.exportSavedJson();
	}

	clearFigureCache(): Promise<boolean> {
		return this.getStore().clearPaperCache();
	}

	clearSavedPalettes(): Promise<boolean> {
		return this.getStore().clearSaved();
	}

	private syncCachePolicy(): void {
		const enabled = this.kernel.prefs.get('visualNotes.colorPalette.enable');
		this.getStore().figures.configure(enabled && this.kernel.prefs.get('figureStudio.palette.diskCache'), !enabled);
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		this.colorPalette.stop();
		this.getStore().figures.configure(false, true);
		for (const [win, btn] of this.windows.entries()) {
			closePaletteLibraryModal(win);
			btn?.remove();
		}
		this.windows.clear();
		this.disposables.disposeAll();
	}

	private syncWindowButton(win: Window, attempt = 0): void {
		const doc = win?.document;
		if (!doc || !this.windows.has(win)) return;
		const prev = this.windows.get(win);
		if (!this.kernel.prefs.get('figureStudio.showToolbarButton')) {
			prev?.remove();
			doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID)?.remove();
			this.windows.set(win, null);
			return;
		}
		if (prev?.isConnected) return;
		const toolbar = doc.getElementById('zotero-items-toolbar');
		if (!toolbar) {
			if (attempt < 6) win.setTimeout?.(() => { if (this.active && this.windows.has(win)) this.syncWindowButton(win, attempt + 1); }, 250);
			return;
		}
		doc.getElementById(COLOR_STUDIO_PALETTE_BTN_ID)?.remove();
		ensureToolbarBtnStyle(doc);
		const tip = tLocale('打开科研配色工作台与收藏库', 'Open Research Palette Studio & Library', doc);
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.id = COLOR_STUDIO_PALETTE_BTN_ID;
		btn.type = 'button';
		btn.className = 'zbf-cs-tb-btn';
		btn.title = tip;
		btn.setAttribute('aria-label', tip);
		btn.appendChild(createPaletteStudioToolbarIcon(doc) as unknown as Node);
		btn.addEventListener('click', () => { this.openPaletteLibrary(win); });
		insertInMainToolbarSlot(doc, toolbar, btn, COLOR_STUDIO_PALETTE_BTN_ID);
		this.windows.set(win, btn);
	}
}
