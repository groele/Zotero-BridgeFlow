import { isChineseLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { decodeBase64Bytes, encodeBase64Bytes, mimeForFilename, type LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import type { FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { loadHighResFigureImage } from './figure-gallery-detail-loader.ts';
import { downloadTextFile } from './figure-gallery-export.ts';
import { buildFigureHandoutHtml } from './figure-gallery-handout-html.ts';
import {
	DEFAULT_HANDOUT_MAX_SINGLE_IMAGE_BYTES,
	DEFAULT_HANDOUT_MAX_TOTAL_BYTES,
	extractFigureHandoutSource,
	formatHandoutPageText,
	sanitizeHandoutFilename,
	sanitizeHandoutText,
	type HandoutFigureEntry,
	type HandoutImageState,
	type HandoutMemoryBudget,
} from './figure-gallery-handout-model.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { isHandoutEnabled } from './figure-gallery-view-state.ts';
import type { Sources } from './sources.ts';

export type HandoutImageLoader = (
	item: VisualFigureItem,
	signal: AbortSignal,
) => Promise<LoadedFigureImage | null>;

export interface BuildHandoutEntriesOptions {
	readonly store: WorkspaceStateStore;
	readonly win: Window;
	readonly kernel: PluginKernel;
	readonly api?: Sources;
	readonly signal: AbortSignal;
	readonly locale?: 'zh-CN' | 'en-US';
	readonly includePersonalNotes?: boolean;
	readonly budget?: Partial<HandoutMemoryBudget>;
	readonly loadImage?: HandoutImageLoader;
	readonly onProgress?: (progress: { readonly current: number; readonly total: number }) => void;
}

export interface BuildHandoutEntriesResult {
	readonly canceled: boolean;
	readonly entries: HandoutFigureEntry[];
	readonly embeddedCount: number;
	readonly missingCount: number;
	readonly budgetOmittedCount: number;
	readonly embeddedBytes: number;
}

export interface ExportFigureHandoutOptions extends Omit<BuildHandoutEntriesOptions, 'signal'> {
	readonly doc: Document;
	readonly items: readonly VisualFigureItem[];
	readonly album?: FigureAlbumRecord | null;
	readonly title?: string;
	readonly signal?: AbortSignal;
	readonly generatedAt?: Date | number;
	readonly downloadHtml?: (html: string, filename: string) => boolean;
}

export interface HandoutExportResult {
	readonly ok: boolean;
	readonly canceled: boolean;
	readonly disabled: boolean;
	readonly total: number;
	readonly embeddedCount: number;
	readonly missingCount: number;
	readonly budgetOmittedCount: number;
	readonly embeddedBytes: number;
	readonly filename: string;
	readonly html?: string;
}

const EMBEDDABLE_DATA_URI_RE = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function normalizeMime(raw: string, fallbackFile = ''): string | null {
	const low = String(raw || '').split(';')[0].trim().toLowerCase();
	if (low === 'image/jpg') return 'image/jpeg';
	if (ALLOWED_MIMES.has(low)) return low;
	if (!low && fallbackFile) return mimeForFilename(fallbackFile);
	return null;
}

function resolveBudget(budget?: Partial<HandoutMemoryBudget>): HandoutMemoryBudget {
	const maxTotalBytes = typeof budget?.maxTotalBytes === 'number' && Number.isFinite(budget.maxTotalBytes) && budget.maxTotalBytes >= 0
		? Math.floor(budget.maxTotalBytes)
		: DEFAULT_HANDOUT_MAX_TOTAL_BYTES;
	const maxSingleImageBytes = typeof budget?.maxSingleImageBytes === 'number' && Number.isFinite(budget.maxSingleImageBytes) && budget.maxSingleImageBytes >= 0
		? Math.floor(budget.maxSingleImageBytes)
		: DEFAULT_HANDOUT_MAX_SINGLE_IMAGE_BYTES;
	return { maxTotalBytes, maxSingleImageBytes };
}

type DecodedImageResult =
	| { readonly status: 'aborted' }
	| { readonly status: 'missing' }
	| { readonly status: 'budget-exceeded' }
	| { readonly status: 'ready'; readonly mime: string; readonly bytes: Uint8Array };

async function readBytesFromCache(
	item: VisualFigureItem,
	store: WorkspaceStateStore,
	signal: AbortSignal,
	maxSingleImageBytes: number,
): Promise<DecodedImageResult> {
	if (signal.aborted) return { status: 'aborted' };
	if (!item.imageFile || typeof store.figureBookmarks.images?.readBytes !== 'function') {
		return { status: 'missing' };
	}
	try {
		const bytes = await store.figureBookmarks.images.readBytes(item.imageFile);
		if (signal.aborted) return { status: 'aborted' };
		if (!bytes || !bytes.byteLength) return { status: 'missing' };
		if (bytes.byteLength > maxSingleImageBytes) return { status: 'budget-exceeded' };
		return { status: 'ready', mime: mimeForFilename(item.imageFile), bytes };
	} catch {
		return { status: 'missing' };
	}
}

async function resolveImageBytes(
	item: VisualFigureItem,
	opts: BuildHandoutEntriesOptions,
	maxSingleImageBytes: number,
): Promise<DecodedImageResult> {
	const { store, win, kernel, api, signal } = opts;
	if (signal.aborted) return { status: 'aborted' };

	let loaded: LoadedFigureImage | null = null;
	try {
		loaded = opts.loadImage
			? await opts.loadImage(item, signal)
			: (api ? await loadHighResFigureImage(item, store, win, kernel, api, signal) : null);
	} catch {
		loaded = null;
	}

	try {
		if (signal.aborted) return { status: 'aborted' };
		const url = String(loaded?.url || '').trim();
		if (!url) return await readBytesFromCache(item, store, signal, maxSingleImageBytes);

		if (url.startsWith('data:')) {
			const match = EMBEDDABLE_DATA_URI_RE.exec(url);
			if (!match) return { status: 'missing' };
			const mime = normalizeMime(match[1]);
			const bytes = decodeBase64Bytes(match[2]);
			if (!mime || !bytes || !bytes.byteLength) return { status: 'missing' };
			if (bytes.byteLength > maxSingleImageBytes) return { status: 'budget-exceeded' };
			return { status: 'ready', mime, bytes };
		}

		if (url.startsWith('blob:')) {
			const fetchFn = (win as (Window & typeof globalThis) | null)?.fetch ?? globalThis.fetch;
			if (typeof fetchFn === 'function') {
				try {
					const res = await fetchFn(url, { signal });
					if (signal.aborted) return { status: 'aborted' };
					if (res && res.ok !== false && typeof res.blob === 'function') {
						const blob = await res.blob();
						if (signal.aborted) return { status: 'aborted' };
						const mime = normalizeMime(blob.type, item.imageFile) ?? 'image/png';
						if (typeof blob.size === 'number' && blob.size > maxSingleImageBytes) {
							return { status: 'budget-exceeded' };
						}
						if (typeof blob.arrayBuffer === 'function') {
							const buf = await blob.arrayBuffer();
							if (signal.aborted) return { status: 'aborted' };
							const bytes = new Uint8Array(buf);
							if (!bytes.byteLength) return { status: 'missing' };
							if (bytes.byteLength > maxSingleImageBytes) return { status: 'budget-exceeded' };
							return { status: 'ready', mime, bytes };
						}
					}
				} catch {
					if (signal.aborted) return { status: 'aborted' };
				}
			}
			return await readBytesFromCache(item, store, signal, maxSingleImageBytes);
		}

		return { status: 'missing' };
	} finally {
		try { loaded?.revoke?.(); } catch { /* ignore */ }
	}
}

function yieldTurn(win: Window | null): Promise<void> {
	return new Promise((resolve) => {
		const schedule = win?.setTimeout?.bind(win) ?? globalThis.setTimeout;
		schedule(resolve, 0);
	});
}

export async function buildHandoutEntries(
	items: readonly VisualFigureItem[],
	opts: BuildHandoutEntriesOptions,
): Promise<BuildHandoutEntriesResult> {
	const budget = resolveBudget(opts.budget);
	const isZh = opts.locale ? opts.locale === 'zh-CN' : isChineseLocale(opts.win?.document);
	const includePersonalNotes = Boolean(opts.includePersonalNotes);
	const entries: HandoutFigureEntry[] = [];
	let embeddedCount = 0;
	let missingCount = 0;
	let budgetOmittedCount = 0;
	let embeddedBytes = 0;

	for (let i = 0; i < items.length; i += 1) {
		if (opts.signal.aborted) {
			entries.length = 0;
			return { canceled: true, entries, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0 };
		}
		opts.onProgress?.({ current: i + 1, total: items.length });
		const item = items[i];
		const decoded = await resolveImageBytes(item, opts, budget.maxSingleImageBytes);
		if (opts.signal.aborted || decoded.status === 'aborted') {
			entries.length = 0;
			return { canceled: true, entries, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0 };
		}

		let imageState: HandoutImageState = 'missing';
		let imageDataUrl = '';
		let imageBytes = 0;
		if (decoded.status === 'ready') {
			if (embeddedBytes + decoded.bytes.byteLength <= budget.maxTotalBytes) {
				imageState = 'embedded';
				imageBytes = decoded.bytes.byteLength;
				imageDataUrl = `data:${decoded.mime};base64,${encodeBase64Bytes(decoded.bytes)}`;
				embeddedBytes += imageBytes;
				embeddedCount += 1;
			} else {
				imageState = 'budget-exceeded';
				budgetOmittedCount += 1;
			}
		} else if (decoded.status === 'budget-exceeded') {
			imageState = 'budget-exceeded';
			budgetOmittedCount += 1;
		} else {
			missingCount += 1;
		}

		const source = extractFigureHandoutSource(item, opts.api);
		const caption = item.origin === 'bookmark' ? sanitizeHandoutText(item.caption) : '';
		const rawNote = includePersonalNotes ? sanitizeHandoutText(item.note) : '';
		entries.push({
			index: i + 1,
			total: items.length,
			figure: sanitizeHandoutText(item.figure) || (isZh ? `图表 ${i + 1}` : `Figure ${i + 1}`),
			kind: item.kind,
			isSubfigure: item.isSubfigure,
			parentFigure: sanitizeHandoutText(item.parentFigure || ''),
			pageText: formatHandoutPageText(item, isZh),
			category: sanitizeHandoutText(item.category),
			source,
			caption,
			personalNote: rawNote && rawNote !== caption ? rawNote : '',
			imageState,
			imageDataUrl,
			imageBytes,
			width: item.width,
			height: item.height,
		});

		if (i < items.length - 1) {
			await yieldTurn(opts.win);
		}
	}

	if (opts.signal.aborted) {
		entries.length = 0;
		return { canceled: true, entries, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0 };
	}

	return { canceled: false, entries, embeddedCount, missingCount, budgetOmittedCount, embeddedBytes };
}

export async function exportFigureHandout(opts: ExportFigureHandoutOptions): Promise<HandoutExportResult> {
	const total = opts.items.length;
	const filename = sanitizeHandoutFilename(opts.album?.name || opts.title || '');
	if (!isHandoutEnabled(opts.kernel)) {
		return { ok: false, canceled: false, disabled: true, total, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}
	if (total === 0) {
		return { ok: false, canceled: false, disabled: false, total: 0, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}
	const AbortCtor = (opts.win as Window & typeof globalThis)?.AbortController ?? globalThis.AbortController;
	const signal = opts.signal ?? new AbortCtor().signal;
	if (signal.aborted) {
		return { ok: false, canceled: true, disabled: false, total, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}

	const locale = opts.locale ?? (isChineseLocale(opts.doc) ? 'zh-CN' : 'en-US');
	const built = await buildHandoutEntries(opts.items, { ...opts, locale, signal });
	if (built.canceled || signal.aborted) {
		return { ok: false, canceled: true, disabled: false, total, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}
	if (!isHandoutEnabled(opts.kernel)) {
		built.entries.length = 0;
		return { ok: false, canceled: true, disabled: true, total, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}

	const budget = resolveBudget(opts.budget);
	const html = buildFigureHandoutHtml({
		entries: built.entries,
		title: opts.title || opts.album?.name,
		subtitle: opts.album?.description,
		locale,
		generatedAt: opts.generatedAt,
		includePersonalNotes: Boolean(opts.includePersonalNotes),
		totalEmbeddedBytes: built.embeddedBytes,
		maxTotalBytes: budget.maxTotalBytes,
	});
	built.entries.length = 0;

	if (signal.aborted || !isHandoutEnabled(opts.kernel)) {
		return { ok: false, canceled: true, disabled: !isHandoutEnabled(opts.kernel), total, embeddedCount: 0, missingCount: 0, budgetOmittedCount: 0, embeddedBytes: 0, filename };
	}

	const downloaded = opts.downloadHtml
		? opts.downloadHtml(html, filename)
		: downloadTextFile(opts.win, opts.doc, html, filename, 'text/html;charset=utf-8');

	return {
		ok: downloaded,
		canceled: false,
		disabled: false,
		total,
		embeddedCount: built.embeddedCount,
		missingCount: built.missingCount,
		budgetOmittedCount: built.budgetOmittedCount,
		embeddedBytes: built.embeddedBytes,
		filename,
		html,
	};
}
