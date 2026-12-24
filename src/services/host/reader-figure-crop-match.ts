import {
	expandWithAxisLabels,
	hasBlockingBarrier,
	overlapsHorizontally,
	type PageTextZones,
	type Rect,
} from './reader-figure-crop-zones.ts';

export interface FigureThumbnailTarget {
	readonly kind: 'figure' | 'table';
	readonly pageNumber: number;
	readonly rect?: Rect;
	readonly x?: number;
	readonly endX?: number;
	readonly y?: number;
	readonly bottomY?: number;
}

function rectArea([l, b, r, t]: Rect): number {
	return Math.max(0, r - l) * Math.max(0, t - b);
}

function isTableRuleRect([l, b, r, t]: Rect): boolean {
	return t - b <= 5 && r - l >= 48;
}

function mergeCoherentBoxes(
	seed: Rect,
	candidates: readonly Rect[],
	options: {
		readonly maxHGap: number;
		readonly maxVGap: number;
		readonly minVOverlap: number;
		readonly minHOverlap: number;
		readonly passes: number;
		readonly singleLeftCol: boolean;
		readonly pageMid: number;
		readonly zones?: PageTextZones;
		readonly labelMinY: number;
		readonly labelMaxY: number;
	},
): Rect {
	const merged: Rect = [...seed];
	const {
		maxHGap,
		maxVGap,
		minVOverlap,
		minHOverlap,
		passes,
		singleLeftCol,
		pageMid,
		zones,
		labelMinY,
		labelMaxY,
	} = options;

	for (let pass = 0; pass < passes; pass++) {
		let grew = false;
		for (const box of candidates) {
			const [left, bottom, right, top] = box;
			if (left >= merged[0] && bottom >= merged[1] && right <= merged[2] && top <= merged[3]) continue;
			if (singleLeftCol && merged[2] <= pageMid + 12 && left >= pageMid - 2) continue;
			const verticalOverlap = Math.min(merged[3], top) - Math.max(merged[1], bottom);
			const horizontalOverlap = Math.min(merged[2], right) - Math.max(merged[0], left);
			const horizontalGap = Math.max(merged[0] - right, left - merged[2]);
			const verticalGap = Math.max(merged[1] - top, bottom - merged[3]);
			const alignedV = Math.abs(left - merged[0]) <= 24 || Math.abs(right - merged[2]) <= 24;
			const effVGap = alignedV ? maxVGap : Math.min(maxVGap, 46);
			if (
				((verticalOverlap >= minVOverlap && horizontalGap <= maxHGap)
					|| (horizontalOverlap >= minHOverlap && verticalGap <= effVGap))
				&& !hasBlockingBarrier(merged, box, zones?.barriers)
			) {
				merged[0] = Math.min(merged[0], left);
				merged[1] = Math.min(merged[1], bottom);
				merged[2] = Math.max(merged[2], right);
				merged[3] = Math.max(merged[3], top);
				grew = true;
			}
		}
		if (zones?.labels.length) {
			expandWithAxisLabels(merged, zones.labels, labelMinY, labelMaxY, zones.barriers);
		}
		if (!grew) break;
	}
	return merged;
}

function findBelowCaptionCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones?: PageTextZones,
): Rect | null {
	const { x, y } = target;
	if (x === undefined || y === undefined) return null;
	const hasSpan = typeof target.endX === 'number' && target.endX > x + 36;
	const pageMid = (page[0] + page[2]) / 2;
	const spanLeft = Math.max(page[0], x - 24);
	const spanRight = hasSpan && target.endX! <= pageMid + 24 ? Math.min(page[2], target.endX! + 28) : page[2];
	const capBottom = target.bottomY !== undefined ? Math.min(y - 8, target.bottomY - 6) : y - 20;

	let floorY = page[1] + 28;
	for (const [bl, , br, bt] of zones?.barriers ?? []) {
		if (bt < capBottom - 12 && overlapsHorizontally(bl, br, spanLeft + 16, spanRight - 16)) {
			floorY = Math.max(floorY, bt + 3);
		}
	}

	const pool: Rect[] = [
		...graphics.filter(([l, b, r, t]) => t <= y - 2 && b >= floorY && overlapsHorizontally(l, r, spanLeft, spanRight)),
		...(zones?.tableRules ?? []).filter(([l, b, r, t]) => t <= y - 2 && b >= floorY && overlapsHorizontally(l, r, spanLeft, spanRight)),
	];
	if (!pool.length) return null;
	pool.sort((a, b) => b[3] - a[3]);
	if (pool[0][3] < capBottom - 96) return null;

	const merged: Rect = [...pool[0]];
	let hasTableRule = isTableRuleRect(pool[0]);
	for (let pass = 0; pass < 4; pass++) {
		for (const box of pool) {
			const [l, b, r, t] = box;
			const sameRuleSpan = Math.abs(l - merged[0]) <= 18 && Math.abs(r - merged[2]) <= 18;
			const alignedTableRule = hasTableRule && isTableRuleRect(box) && l >= merged[0] - 28 && r <= merged[2] + 28;
			const maxGap = alignedTableRule ? 320 : sameRuleSpan ? 180 : 56;
			if (
				merged[1] - t <= maxGap
				&& overlapsHorizontally(l, r, merged[0] - 36, merged[2] + 36)
				&& !hasBlockingBarrier(merged, box, zones?.barriers)
			) {
				merged[0] = Math.min(merged[0], l);
				merged[1] = Math.min(merged[1], b);
				merged[2] = Math.max(merged[2], r);
				merged[3] = Math.max(merged[3], t);
				if (isTableRuleRect(box)) hasTableRule = true;
			}
		}
		if (zones?.labels.length) expandWithAxisLabels(merged, zones.labels, floorY, y - 3, zones.barriers);
	}
	if (merged[3] - merged[1] < 22) return null;
	const pad = 6;
	return [
		Math.max(page[0], merged[0] - pad),
		Math.max(page[1], merged[1] - pad),
		Math.min(page[2], merged[2] + pad),
		Math.min(page[3], y - 3, merged[3] + pad),
	];
}

function findAboveCaptionCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones?: PageTextZones,
): Rect | null {
	const { x, y } = target;
	if (x === undefined || y === undefined) return null;

	const hasSpan = typeof target.endX === 'number' && target.endX > x + 36;
	const pageMid = (page[0] + page[2]) / 2;
	const rightColCaption = x >= pageMid - 22;
	const singleLeftCol = hasSpan && target.endX! <= pageMid + 24;
	const minLeft = rightColCaption ? Math.max(page[0], x - 28) : page[0];

	let ceilingY = zones ? page[3] - 18 : y + 430;
	for (const [bl, bb, br] of zones?.barriers ?? []) {
		if (bb > y + 18 && overlapsHorizontally(bl, br, x, hasSpan ? target.endX! : x + 180)) {
			ceilingY = Math.min(ceilingY, bb - 1);
		}
	}

	const candidates = graphics.filter(([left, bottom, right, top]) =>
		bottom >= y - 4 && top <= ceilingY && right >= minLeft && left <= page[2],
	);
	const score = ([left, bottom, right]: Rect) =>
		Math.abs(bottom - y) + Math.max(left - x, x - right, 0) * 0.65;
	const seedMaxRight = hasSpan ? Math.max(x + 200, target.endX!) : x + 200;
	const eligibleSeeds = candidates.filter(([left, , right]) => left <= seedMaxRight && right >= x + 20);
	const substantiveSeeds = eligibleSeeds.filter((box) => rectArea(box) >= 120);
	const seed = (substantiveSeeds.length ? substantiveSeeds : eligibleSeeds)
		.sort((a, b) => score(a) - score(b))[0];

	if (!seed || seed[1] > y + 130) return null;

	const richContext = hasSpan || Boolean(zones);
	const merged = mergeCoherentBoxes(seed, candidates, {
		maxHGap: richContext ? 76 : 14,
		maxVGap: richContext ? 62 : 16,
		minVOverlap: richContext ? 6 : 16,
		minHOverlap: richContext ? 8 : 24,
		passes: richContext ? 6 : 3,
		singleLeftCol,
		pageMid,
		zones,
		labelMinY: y + 8,
		labelMaxY: ceilingY,
	});
	const pad = 6;
	return [
		Math.max(page[0], merged[0] - pad),
		Math.max(page[1], y + 9, merged[1] - pad),
		Math.min(page[2], merged[2] + pad),
		// Clip the margin at the preceding text, never the graphic itself.
		Math.min(page[3], merged[3] + pad, zones ? Math.max(merged[3], ceilingY - 2) : page[3]),
	];
}

function findSideCaptionCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones: PageTextZones,
): Rect | null {
	const { x, y, endX } = target;
	if (x === undefined || y === undefined || typeof endX !== 'number') return null;
	const pageWidth = page[2] - page[0];
	if (endX - x > pageWidth * 0.48) return null;

	const pageMid = (page[0] + page[2]) / 2;
	const rightColCaption = x >= pageMid - 22;
	const minY = Math.max(page[1] + 24, y - 160);
	const maxY = Math.min(page[3] - 24, y + 260);
	const candidates = graphics.filter(([l, b, r, t]) =>
		b >= minY && t <= maxY && (rightColCaption ? r <= x - 8 : l >= endX + 8),
	);
	if (!candidates.length) return null;

	const anchorBox: Rect = [x, y, endX, y + 12];
	const seed = candidates
		.filter((box) => !hasBlockingBarrier(anchorBox, box, zones.barriers))
		.sort((a, b) => rectArea(b) - rectArea(a))[0];
	if (!seed) return null;

	const merged = mergeCoherentBoxes(seed, candidates, {
		maxHGap: 64,
		maxVGap: 56,
		minVOverlap: 6,
		minHOverlap: 8,
		passes: 5,
		singleLeftCol: false,
		pageMid,
		zones,
		labelMinY: minY,
		labelMaxY: maxY,
	});
	if (merged[2] - merged[0] < 40 || merged[3] - merged[1] < 40) return null;
	const pad = 6;
	return [
		Math.max(page[0], merged[0] - pad),
		Math.max(page[1], merged[1] - pad),
		Math.min(page[2], merged[2] + pad),
		Math.min(page[3], merged[3] + pad),
	];
}

export function findPdfFigureCrop(
	graphics: readonly Rect[],
	page: Rect,
	target: FigureThumbnailTarget,
	zones?: PageTextZones,
): Rect | null {
	const { x, y } = target;
	if (x === undefined || y === undefined) return null;
	if (target.kind === 'table') {
		return findBelowCaptionCrop(graphics, page, target, zones);
	}

	const above = findAboveCaptionCrop(graphics, page, target, zones);
	if (!zones) return above;

	const below = findBelowCaptionCrop(graphics, page, target, zones);
	if (!above) {
		return below ?? findSideCaptionCrop(graphics, page, target, zones);
	}
	if (below) {
		const aboveArea = rectArea(above);
		const aboveHeight = above[3] - above[1];
		const belowArea = rectArea(below);
		const belowHeight = below[3] - below[1];
		if ((aboveArea < 4000 || aboveHeight < 45) && belowArea >= aboveArea * 2.5 && belowHeight >= 60) {
			return below;
		}
	}
	return above;
}
