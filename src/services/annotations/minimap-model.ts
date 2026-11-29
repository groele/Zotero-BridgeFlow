import type { MarginAnnotationItem } from './margin-layout.ts';

export interface MinimapTick {
	readonly annotationKey: string;
	readonly pageIndex: number;
	readonly pageLabel: string;
	/** Vertical coordinate on the minimap rail, normalized to [0, 1]. */
	readonly ratioY: number;
	readonly color: string;
	readonly colorLabel: string;
	readonly preview: string;
}

export interface MinimapHeatSlice {
	/** 0-based page index. */
	readonly pageIndex: number;
	/** Normalized dwell intensity in [0, 1]. */
	readonly intensity: number;
}

export interface MinimapModel {
	readonly totalPages: number;
	readonly ticks: readonly MinimapTick[];
	readonly heatSlices: readonly MinimapHeatSlice[];
	readonly hasData: boolean;
}

export interface BuildMinimapOptions {
	readonly totalPages: number;
	readonly annotations: readonly MarginAnnotationItem[];
	/** 1-based page number keys mapped to dwell seconds (from TabReadingProgress.pageSeconds). */
	readonly pageSeconds?: Readonly<Record<string, number>>;
}

function clamp01(value: number): number {
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}

function roundRatio(value: number): number {
	return Math.round(clamp01(value) * 1_000_000) / 1_000_000;
}

function buildPreview(item: MarginAnnotationItem, maxLen = 96): string {
	const raw = (item.comment || item.text || '').replace(/\s+/g, ' ').trim();
	if (!raw) return '';
	if (raw.length <= maxLen) return raw;
	return `${raw.slice(0, maxLen - 1)}…`;
}

export function buildMinimapModel(opts: BuildMinimapOptions): MinimapModel {
	const rawTotal = Number(opts?.totalPages ?? 0);
	const totalPages = Number.isFinite(rawTotal) ? Math.floor(rawTotal) : 0;
	if (totalPages <= 0) {
		return { totalPages: 0, ticks: [], heatSlices: [], hasData: false };
	}

	const ticks: MinimapTick[] = [];
	const annotations = Array.isArray(opts.annotations) ? opts.annotations : [];
	for (const ann of annotations) {
		if (!ann || !ann.key) continue;
		const rawPage = Number(ann.pageIndex);
		const pageIndex = Number.isFinite(rawPage)
			? Math.max(0, Math.min(totalPages - 1, Math.floor(rawPage)))
			: 0;
		const y1 = clamp01(Number(ann.rect?.y1 ?? 0));
		const ratioY = roundRatio((pageIndex + y1) / totalPages);
		ticks.push({
			annotationKey: String(ann.key),
			pageIndex,
			pageLabel: String(ann.pageLabel || pageIndex + 1),
			ratioY,
			color: String(ann.color || '#ffd400'),
			colorLabel: String(ann.colorLabel || ''),
			preview: buildPreview(ann),
		});
	}
	ticks.sort((a, b) => (a.ratioY - b.ratioY) || (a.pageIndex - b.pageIndex) || a.annotationKey.localeCompare(b.annotationKey));

	const heatEntries: Array<{ pageIndex: number; seconds: number }> = [];
	const pageSeconds = opts.pageSeconds;
	if (pageSeconds && typeof pageSeconds === 'object') {
		for (const [rawKey, rawSec] of Object.entries(pageSeconds)) {
			const pageNum = Math.floor(Number(rawKey));
			const seconds = Number(rawSec);
			if (!Number.isFinite(pageNum) || pageNum < 1 || pageNum > totalPages) continue;
			if (!Number.isFinite(seconds) || seconds <= 0) continue;
			heatEntries.push({ pageIndex: pageNum - 1, seconds });
		}
	}

	let heatSlices: MinimapHeatSlice[] = [];
	if (heatEntries.length > 0) {
		let maxSeconds = 0;
		for (const entry of heatEntries) {
			if (entry.seconds > maxSeconds) maxSeconds = entry.seconds;
		}
		if (maxSeconds > 0) {
			heatSlices = heatEntries
				.sort((a, b) => a.pageIndex - b.pageIndex)
				.map((entry) => ({
					pageIndex: entry.pageIndex,
					intensity: roundRatio(entry.seconds / maxSeconds),
				}));
		}
	}

	return {
		totalPages,
		ticks,
		heatSlices,
		hasData: ticks.length > 0 || heatSlices.length > 0,
	};
}
