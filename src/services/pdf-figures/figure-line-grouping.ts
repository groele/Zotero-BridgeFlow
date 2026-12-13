import { unwrapXray } from '../host/host-queries.ts';
import type { GroupedPdfLine } from './figure-caption-scoring.ts';

export interface PdfTextItemLike {
	str?: string;
	transform?: readonly number[];
	width?: number;
	height?: number;
	fontName?: string;
}

interface RawLinePart {
	readonly x: number;
	readonly endX: number;
	readonly hasWidth: boolean;
	readonly str: string;
	readonly fontSize: number;
	readonly fontName: string;
}

export function groupPageLines(items: readonly PdfTextItemLike[]): { lines: GroupedPdfLine[]; medianFontSize: number } {
	const buckets: Array<{ y: number; parts: RawLinePart[] }> = [];
	const fontSizes: number[] = [];
	for (const rawItem of items) {
		const item = unwrapXray(rawItem) as PdfTextItemLike & { height?: number; fontName?: string };
		const str = String(item?.str || '');
		if (!str.trim()) continue;
		const x = Number(item.transform?.[4] ?? 0);
		const y = Number(item.transform?.[5] ?? 0);
		const scaleY = Math.hypot(Number(item.transform?.[0] ?? 0), Number(item.transform?.[1] ?? 0));
		const fontSize = Number(item.height || scaleY || 0);
		if (fontSize > 4 && str.length >= 4) fontSizes.push(fontSize);
		const fontName = String(item.fontName || '');
		const w = Number(item.width ?? 0);
		const hasWidth = w > 0;
		const endX = x + (hasWidth ? w : str.length * 4.2);
		const match = buckets.find((l) => Math.abs(l.y - y) <= 4.5);
		if (match) {
			match.parts.push({ x, endX, hasWidth, str, fontSize, fontName });
		} else {
			buckets.push({ y, parts: [{ x, endX, hasWidth, str, fontSize, fontName }] });
		}
	}
	buckets.sort((a, b) => b.y - a.y);
	fontSizes.sort((a, b) => a - b);
	const medianFontSize = fontSizes.length ? fontSizes[Math.floor(fontSizes.length / 2)] : 0;

	const lines: GroupedPdfLine[] = [];
	for (const bucket of buckets) {
		bucket.parts.sort((a, b) => a.x - b.x);
		let accText = '';
		let startX = 0;
		let prevEndX = -Infinity;
		let prevHasWidth = false;
		let firstFont = '';
		let hasFontSwitch = false;
		let lineFontSize = 0;

		const flush = () => {
			const cleaned = accText.replace(/\s+/g, ' ').trim();
			if (cleaned) {
				lines.push({
					x: startX,
					endX: prevEndX,
					y: bucket.y,
					text: cleaned,
					fontSize: lineFontSize,
					firstFont,
					hasFontSwitch,
				});
			}
			accText = '';
			hasFontSwitch = false;
			firstFont = '';
			lineFontSize = 0;
		};

		for (const p of bucket.parts) {
			if (accText && p.x - prevEndX > 14) flush();
			if (!accText) {
				startX = p.x;
				firstFont = p.fontName;
				lineFontSize = p.fontSize;
				accText = p.str;
			} else {
				if (firstFont && p.fontName && p.fontName !== firstFont) hasFontSwitch = true;
				const gap = p.x - prevEndX;
				// When exact glyph width is reported, intra-word kerning splits ("Fig"+"ure", "1"+".", "Fig. 1"+"(a)") have gap <= 1.35pt
				const intraWordKern = prevHasWidth && gap <= 1.35 && !/:$/.test(accText);
				const punctGlue = gap <= 1.1 && (/^[(),.:;\[\]–—\-]/.test(p.str) || /[(\[–—\-]$/.test(accText));
				accText += intraWordKern || punctGlue || /\s$/.test(accText) || /^\s/.test(p.str) ? p.str : ` ${p.str}`;
			}
			prevEndX = Math.max(prevEndX, p.endX);
			prevHasWidth = p.hasWidth;
		}
		if (accText) flush();
	}
	return { lines, medianFontSize };
}

