import type { PrefKey, PrefValue } from '../../kernel/pref-schema.ts';
import type { FigureThumbnailRendererOptions } from '../host/reader-figure-thumbnail.ts';

export type FigureExtractScope = 'all' | 'figure' | 'table';

export interface FigureExtractConfig {
	readonly scope: FigureExtractScope;
	readonly thumbnailMaxSide: number;
	readonly snapshotMaxSide: number;
	readonly autoCrop: boolean;
	readonly trimWhitespace: boolean;
	readonly fallbackFullPage: boolean;
}

export const FIGURE_THUMBNAIL_MIN_SIDE = 240;
export const FIGURE_THUMBNAIL_MAX_SIDE = 1024;
export const FIGURE_SNAPSHOT_MIN_SIDE = 480;
export const FIGURE_SNAPSHOT_MAX_SIDE = 2048;

export const FIGURE_EXTRACT_PREF_KEYS: readonly PrefKey[] = [
	'images.extract.scope',
	'images.extract.thumbnailMaxSide',
	'images.extract.snapshotMaxSide',
	'images.extract.autoCrop',
	'images.extract.trimWhitespace',
	'images.extract.fallbackFullPage',
];

export const FIGURE_EXTRACT_DEFAULTS: FigureExtractConfig = {
	scope: 'all',
	thumbnailMaxSide: 440,
	snapshotMaxSide: 880,
	autoCrop: true,
	trimWhitespace: true,
	fallbackFullPage: true,
};

interface PrefReader {
	get<K extends PrefKey>(key: K): PrefValue<K>;
}

function clampSide(raw: unknown, min: number, max: number, fallback: number): number {
	const n = Number(raw);
	if (!Number.isFinite(n)) return fallback;
	return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeFigureExtractScope(raw: unknown): FigureExtractScope {
	return raw === 'figure' || raw === 'table' || raw === 'all' ? raw : FIGURE_EXTRACT_DEFAULTS.scope;
}

export function readFigureExtractConfig(prefs?: PrefReader | null): FigureExtractConfig {
	if (!prefs) return { ...FIGURE_EXTRACT_DEFAULTS };
	return {
		scope: normalizeFigureExtractScope(prefs.get('images.extract.scope')),
		thumbnailMaxSide: clampSide(
			prefs.get('images.extract.thumbnailMaxSide'),
			FIGURE_THUMBNAIL_MIN_SIDE,
			FIGURE_THUMBNAIL_MAX_SIDE,
			FIGURE_EXTRACT_DEFAULTS.thumbnailMaxSide,
		),
		snapshotMaxSide: clampSide(
			prefs.get('images.extract.snapshotMaxSide'),
			FIGURE_SNAPSHOT_MIN_SIDE,
			FIGURE_SNAPSHOT_MAX_SIDE,
			FIGURE_EXTRACT_DEFAULTS.snapshotMaxSide,
		),
		autoCrop: Boolean(prefs.get('images.extract.autoCrop')),
		trimWhitespace: Boolean(prefs.get('images.extract.trimWhitespace')),
		fallbackFullPage: Boolean(prefs.get('images.extract.fallbackFullPage')),
	};
}

export function filterEntriesByExtractScope<T extends { readonly kind: 'figure' | 'table' }>(
	entries: readonly T[],
	scope: FigureExtractScope = 'all',
): readonly T[] {
	if (scope === 'all') return entries;
	return entries.filter((entry) => entry.kind === scope);
}

export function buildThumbnailRendererOptions(
	config: FigureExtractConfig,
	mode: 'thumbnail' | 'snapshot',
	extra?: Pick<FigureThumbnailRendererOptions, 'includePixels'>,
): FigureThumbnailRendererOptions {
	return {
		...(extra?.includePixels ? { includePixels: true } : {}),
		maxSide: mode === 'snapshot' ? config.snapshotMaxSide : config.thumbnailMaxSide,
		autoCrop: config.autoCrop,
		trimWhitespace: config.trimWhitespace,
		fallbackFullPage: config.fallbackFullPage,
	};
}

export function computeDetailUpgradeMinSide(config: FigureExtractConfig): number {
	return Math.max(400, Math.round(config.snapshotMaxSide * 0.9));
}
