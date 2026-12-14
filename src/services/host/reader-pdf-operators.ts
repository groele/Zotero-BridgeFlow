import { unwrapXray } from './host-queries.ts';
import type { Rect } from './reader-figure-crop-zones.ts';

type Matrix = [number, number, number, number, number, number];
export type OperatorList = { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> };

interface StackFrame {
	readonly prevMatrix: Matrix;
	readonly formBox: Rect | null;
	readonly countBefore: number;
}

// PDF.js operator constants in Zotero 10 (resource/document-worker/worker.js).
const OPS = {
	save: 10, restore: 11, transform: 12,
	endPath: 28, clip: 29, eoClip: 30,
	formStart: 74, formEnd: 75, groupStart: 76, groupEnd: 77,
	imageMask: 83, imageMaskGroup: 84, image: 85, inlineImage: 86, inlineImageGroup: 87, imageRepeat: 88,
	path: 91,
} as const;

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const IMAGE_RECT: Rect = [0, 0, 1, 1];

function multiply(a: Matrix, b: Matrix): Matrix {
	return [
		a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
		a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
		a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
	];
}

function transformRect([left, bottom, right, top]: Rect, [a, b, c, d, e, f]: Matrix): Rect {
	const x1 = a * left + c * bottom + e;
	const y1 = b * left + d * bottom + f;
	const x2 = a * left + c * top + e;
	const y2 = b * left + d * top + f;
	const x3 = a * right + c * bottom + e;
	const y3 = b * right + d * bottom + f;
	const x4 = a * right + c * top + e;
	const y4 = b * right + d * top + f;
	return [
		Math.min(x1, x2, x3, x4),
		Math.min(y1, y2, y3, y4),
		Math.max(x1, x2, x3, x4),
		Math.max(y1, y2, y3, y4),
	];
}

export function isTuple4(v: unknown): v is Rect {
	const t = v as ArrayLike<number> | null;
	return Boolean(t && t.length === 4 && Number.isFinite(t[0]) && Number.isFinite(t[1]) && Number.isFinite(t[2]) && Number.isFinite(t[3]));
}

function isTuple6(v: unknown): v is Matrix {
	const t = v as ArrayLike<number> | null;
	return Boolean(
		t && t.length === 6
		&& Number.isFinite(t[0]) && Number.isFinite(t[1]) && Number.isFinite(t[2])
		&& Number.isFinite(t[3]) && Number.isFinite(t[4]) && Number.isFinite(t[5]),
	);
}

export function collectPdfGraphics(rawOperators: OperatorList, page: Rect, tableRulesOut?: Rect[], imagesOut?: Rect[]): Rect[] {
	const operators = unwrapXray(rawOperators);
	const fnArr = operators.fnArray;
	const argsArr = operators.argsArray;
	const graphics: Rect[] = [];
	const stack: StackFrame[] = [];
	const microGrid = new Map<number, { count: number; box: Rect }>();
	let matrix = IDENTITY;
	const pageWidth = page[2] - page[0];
	const pageHeight = page[3] - page[1];
	const totalOps = fnArr?.length ?? 0;
	if (!totalOps || totalOps > 1_200_000) return graphics;
	const densePage = totalOps > 85_000;
	const minW = densePage ? 24 : 20;
	const minH = densePage ? 20 : 16;

	for (let i = 0; i < totalOps; i++) {
		const op = fnArr[i];
		if (op === OPS.save || op === OPS.groupStart) {
			stack.push({ prevMatrix: matrix, formBox: null, countBefore: graphics.length });
		} else if (op === OPS.formStart) {
			const prev = matrix;
			const args = unwrapXray(argsArr[i]) as unknown[] | undefined;
			const formMatrix = args?.[0];
			if (isTuple6(formMatrix)) matrix = multiply(matrix, formMatrix);
			const rawBbox = args?.[1];
			const formBox = isTuple4(rawBbox) ? transformRect(rawBbox, matrix) : null;
			stack.push({ prevMatrix: prev, formBox, countBefore: graphics.length });
		} else if (op === OPS.restore || op === OPS.groupEnd || op === OPS.formEnd) {
			const frame = stack.pop();
			if (op === OPS.formEnd && frame?.formBox && graphics.length === frame.countBefore) {
				const fw = frame.formBox[2] - frame.formBox[0];
				const fh = frame.formBox[3] - frame.formBox[1];
				if (fw >= 20 && fh >= 16 && fw <= pageWidth * 0.94 && fh <= pageHeight * 0.86) {
					graphics.push(frame.formBox);
				}
			}
			matrix = frame?.prevMatrix ?? IDENTITY;
		} else if (op === OPS.transform) {
			const args = unwrapXray(argsArr[i]);
			if (isTuple6(args)) matrix = multiply(matrix, args);
		} else if (op >= OPS.imageMask && op <= OPS.imageRepeat) {
			const box = transformRect(IMAGE_RECT, matrix);
			const width = box[2] - box[0];
			const height = box[3] - box[1];
			if (width >= 14 && height >= 14) {
				if (width <= pageWidth * 0.97 && height <= pageHeight * 0.90) {
					graphics.push(box);
				}
				if (op === OPS.image || op === OPS.inlineImage) imagesOut?.push(box);
			}
		} else if (op === OPS.path && !imagesOut) {
			const args = unwrapXray(argsArr[i]) as unknown[] | undefined;
			const drawOp = Number(args?.[0]);
			// Filter out invisible PDF clipping paths (re W n -> OPS.endPath = 28)
			if (drawOp === OPS.endPath || drawOp === OPS.clip || drawOp === OPS.eoClip) continue;
			const bounds = args?.[2];
			if (!isTuple4(bounds)) continue;
			const box = transformRect(bounds, matrix);
			const width = box[2] - box[0];
			const height = box[3] - box[1];
			if (width > pageWidth * 0.97 || height > pageHeight * 0.90) continue;
			const inBodyBand = box[1] > page[1] + 38 && box[3] < page[3] - 38;
			if (tableRulesOut && height <= 4.5 && width >= 64 && width <= pageWidth * 0.94) {
				tableRulesOut.push(box);
			}
			const isAxisSegment = inBodyBand && ((width >= 48 && height <= 4.5) || (height >= 40 && width <= 4.5));
			if (isAxisSegment || (width >= minW && height >= minH)) {
				if (graphics.length < 5000) {
					graphics.push(box);
				} else if (width < 90 && height < 90) {
					const last = graphics[graphics.length - 1];
					if (last && Math.min(last[2], box[2]) - Math.max(last[0], box[0]) >= -6 && Math.min(last[3], box[3]) - Math.max(last[1], box[1]) >= -6) {
						last[0] = Math.min(last[0], box[0]);
						last[1] = Math.min(last[1], box[1]);
						last[2] = Math.max(last[2], box[2]);
						last[3] = Math.max(last[3], box[3]);
					}
				}
			} else if (inBodyBand && (width >= 1.5 || height >= 1.5) && microGrid.size < 450) {
				const gx = Math.floor(((box[0] + box[2]) * 0.5) / 28);
				const gy = Math.floor(((box[1] + box[3]) * 0.5) / 28);
				const key = (gy << 12) ^ (gx & 0xfff);
				const cell = microGrid.get(key);
				if (cell) {
					cell.count++;
					cell.box[0] = Math.min(cell.box[0], box[0]);
					cell.box[1] = Math.min(cell.box[1], box[1]);
					cell.box[2] = Math.max(cell.box[2], box[2]);
					cell.box[3] = Math.max(cell.box[3], box[3]);
				} else {
					microGrid.set(key, { count: 1, box: [box[0], box[1], box[2], box[3]] });
				}
			}
		}
	}

	for (const { count, box } of microGrid.values()) {
		if (count >= 5 && (box[2] - box[0] >= 14 || box[3] - box[1] >= 14) && graphics.length < 5200) {
			graphics.push(box);
		}
	}
	return graphics;
}
