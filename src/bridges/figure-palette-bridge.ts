import { DisposableStack } from '../kernel/disposable.ts';
import type {
	FigurePaletteExtractInput,
	FigurePaletteExtractResult,
	FigurePaletteOpenInput,
	FigurePaletteOpenResult,
	FigurePaletteSource,
} from '../kernel/domain-ports.ts';
import { tLocale } from '../kernel/locale.ts';
import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import type { PrefKey } from '../kernel/pref-schema.ts';
import type { BridgeModule, Disposable } from '../kernel/types.ts';

export const FIGURE_PALETTE_LINK_PREF = 'images.gallery.paletteLink' as const;

interface ZoteroItemLike {
	readonly id?: number;
	readonly parentItemID?: number;
	readonly deleted?: boolean;
}

interface ZoteroItemsHost {
	readonly Zotero?: {
		readonly Items?: {
			readonly getByLibraryAndKey?: (libraryID: number, key: string) => ZoteroItemLike | undefined;
		};
	};
}

function parseBoolPref(raw: unknown, fallback = true): boolean {
	if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false;
	if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true;
	return fallback;
}

export function isFigurePaletteLinkPrefEnabled(kernel: PluginKernel | null | undefined): boolean {
	try {
		const prefs = kernel?.prefs as {
			get?: (key: string) => unknown;
			readRaw?: (fullKey: string) => unknown;
		} | undefined;
		if (!prefs) return true;
		const schema = (kernel as { prefSchema?: Record<string, unknown> } | undefined)?.prefSchema;
		if (schema && FIGURE_PALETTE_LINK_PREF in schema && typeof prefs.get === 'function') {
			return parseBoolPref(prefs.get(FIGURE_PALETTE_LINK_PREF), true);
		}
		if (typeof prefs.readRaw === 'function') {
			const prefix = kernel?.prefPrefix ?? 'extensions.zotero.bridgeflow.';
			const raw = prefs.readRaw(`${prefix}${FIGURE_PALETTE_LINK_PREF}`);
			if (raw !== undefined && raw !== null && raw !== 'undefined' && raw !== 'null') {
				return parseBoolPref(raw, true);
			}
		}
		if (!schema && typeof prefs.get === 'function') {
			return parseBoolPref(prefs.get(FIGURE_PALETTE_LINK_PREF), true);
		}
		return true;
	} catch {
		return true;
	}
}

function positiveInt(value: unknown): number {
	const n = Number(value);
	return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function resolveRef(win: Window | null | undefined, ref: string | undefined): { id: number; parentItemID: number } | null {
	const raw = String(ref || '').trim();
	const sep = raw.indexOf(':');
	if (sep <= 0) return null;
	const lib = Number(raw.slice(0, sep));
	const key = raw.slice(sep + 1).trim();
	if (!Number.isSafeInteger(lib) || lib <= 0 || !key) return null;
	const host = (win as unknown as ZoteroItemsHost | null)?.Zotero
		?? (globalThis as unknown as ZoteroItemsHost).Zotero;
	try {
		const found = host?.Items?.getByLibraryAndKey?.(lib, key);
		if (!found || found.deleted) return null;
		const id = positiveInt(found.id);
		if (!id) return null;
		return { id, parentItemID: positiveInt(found.parentItemID) };
	} catch {
		return null;
	}
}

export function resolveFigurePaletteSource(
	win: Window | null | undefined,
	source: FigurePaletteSource,
): FigurePaletteSource {
	let itemID = positiveInt(source.itemID);
	let attachmentID = positiveInt(source.attachmentID);
	if (!attachmentID && source.attachmentRef) {
		const att = resolveRef(win, source.attachmentRef);
		if (att) {
			attachmentID = att.id;
			if (!itemID && att.parentItemID) itemID = att.parentItemID;
		}
	}
	if (!itemID && source.itemRef) {
		const item = resolveRef(win, source.itemRef);
		if (item) itemID = item.id;
	}
	if (!itemID && attachmentID) itemID = attachmentID;
	return {
		...source,
		itemID,
		attachmentID,
		pageNumber: positiveInt(source.pageNumber),
	};
}

/**
 * Cross-domain bridge connecting Figure Library (Images) and Scientific Color Studio
 * strictly via kernel DomainPortRegistry without cross-domain imports.
 */
export class FigurePaletteBridge implements BridgeModule {
	public readonly id = 'figure-palette-bridge';
	public readonly requires = ['images', 'color-studio'] as const;

	private readonly kernel: PluginKernel;
	private readonly disposables = new DisposableStack();
	private readonly availabilityListeners = new Set<(available: boolean) => void>();
	private active = false;
	private lastAvailable = false;

	constructor(kernel: PluginKernel) {
		this.kernel = kernel;
	}

	isAvailable(): boolean {
		if (!this.active) return false;
		if (!this.kernel.prefs.get('modules.colorStudio.enable')) return false;
		if (!this.kernel.prefs.get('modules.images.enable')) return false;
		if (!this.kernel.prefs.get('workspace.research.figures')) return false;
		if (!isFigurePaletteLinkPrefEnabled(this.kernel)) return false;
		return Boolean(this.kernel.ports.get('color-studio')?.isAvailable());
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.disposables.reset();
		this.lastAvailable = this.isAvailable();

		this.disposables.add(this.kernel.ports.register('figure-palette', {
			isAvailable: () => this.isAvailable(),
			extractPaletteFromImage: (win, input, signal) => this.extractPaletteFromImage(win, input, signal),
			openInColorStudio: (win, input) => this.openInColorStudio(win, input),
			subscribeAvailability: (listener) => this.subscribeAvailability(listener),
		}));

		const watchedKeys: PrefKey[] = [
			'modules.colorStudio.enable',
			'modules.images.enable',
			'workspace.research.figures',
		];
		const schema = (this.kernel as { prefSchema?: Record<string, unknown> }).prefSchema;
		if (schema && FIGURE_PALETTE_LINK_PREF in schema) {
			watchedKeys.push(FIGURE_PALETTE_LINK_PREF as PrefKey);
		}
		this.disposables.add(this.kernel.prefs.observeKeys(watchedKeys, () => {
			this.syncAvailability();
		}));
		this.disposables.add(this.kernel.bus.on('prefs:changed', ({ key }) => {
			if (key === FIGURE_PALETTE_LINK_PREF || key === 'modules.colorStudio.enable' || key === 'modules.images.enable' || key === 'workspace.research.figures') {
				this.syncAvailability();
			}
		}));
		this.disposables.add(this.kernel.bus.on('images:availability', () => {
			this.syncAvailability();
		}));
		this.notifyAvailability(this.lastAvailable);
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		this.disposables.disposeAll();
		if (this.lastAvailable) {
			this.lastAvailable = false;
			this.notifyAvailability(false);
		}
	}

	subscribeAvailability(listener: (available: boolean) => void): Disposable {
		this.availabilityListeners.add(listener);
		return () => { this.availabilityListeners.delete(listener); };
	}

	async extractPaletteFromImage(
		win: Window,
		input: FigurePaletteExtractInput,
		signal?: AbortSignal,
	): Promise<FigurePaletteExtractResult> {
		const doc = win?.document ?? null;
		if (!this.isAvailable()) {
			return {
				ok: false,
				swatches: [],
				errorCode: 'disabled',
				error: tLocale('科研配色或图库配色联动已关闭', 'Color Studio or gallery palette linkage is disabled', doc),
			};
		}
		if (signal?.aborted) {
			return {
				ok: false,
				swatches: [],
				errorCode: 'unavailable',
				error: tLocale('已取消配色提取', 'Palette extraction cancelled', doc),
			};
		}
		const studio = this.kernel.ports.get('color-studio');
		if (!studio?.isAvailable()) {
			return {
				ok: false,
				swatches: [],
				errorCode: 'unavailable',
				error: tLocale('科研配色工作台暂不可用', 'Color Studio is currently unavailable', doc),
			};
		}
		try {
			return await studio.extractPaletteFromImage(win, {
				...input,
				source: resolveFigurePaletteSource(win, input.source),
			}, signal);
		} catch {
			return {
				ok: false,
				swatches: [],
				errorCode: 'extract-failed',
				error: tLocale('提取当前图表配色失败', 'Failed to extract palette from this figure', doc),
			};
		}
	}

	async openInColorStudio(
		win: Window,
		input: FigurePaletteOpenInput,
	): Promise<FigurePaletteOpenResult> {
		const doc = win?.document ?? null;
		if (!this.isAvailable()) {
			return {
				ok: false,
				opened: false,
				errorCode: 'disabled',
				error: tLocale('科研配色或图库配色联动已关闭', 'Color Studio or gallery palette linkage is disabled', doc),
			};
		}
		if (!input.swatches?.length) {
			return {
				ok: false,
				opened: false,
				errorCode: 'no-swatches',
				error: tLocale('暂无可载入的配色方案', 'No extracted colors to open', doc),
			};
		}
		const studio = this.kernel.ports.get('color-studio');
		if (!studio?.isAvailable()) {
			return {
				ok: false,
				opened: false,
				errorCode: 'unavailable',
				error: tLocale('科研配色工作台暂不可用', 'Color Studio is currently unavailable', doc),
			};
		}
		try {
			return await studio.openExtractedPalette(win, {
				...input,
				source: resolveFigurePaletteSource(win, input.source),
			});
		} catch {
			return {
				ok: false,
				opened: false,
				errorCode: 'unavailable',
				error: tLocale('无法打开科研配色工作台', 'Unable to open Color Studio', doc),
			};
		}
	}

	private syncAvailability(): void {
		const next = this.isAvailable();
		if (next === this.lastAvailable) return;
		this.lastAvailable = next;
		this.notifyAvailability(next);
	}

	private notifyAvailability(available: boolean): void {
		for (const listener of [...this.availabilityListeners]) {
			try { listener(available); } catch { /* ignore listener error */ }
		}
	}
}
