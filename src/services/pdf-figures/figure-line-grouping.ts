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

const CAPTION_LEAD_ONLY_RE = /^(?:(?:Supplementary|Supplemental|Supporting|Extended\s+Data|Appendix)\s+)?(?:Fig(?:ure|s\.?|\.)?|Table|Tab\.|Scheme|Chart|Plate|Box|Algorithm|附图|图|附表|表|算法)\s*(?:[SA]?(?:\d+(?:[.\-]\d+)*[A-Za-z]?|[IVX]{1,7}))\s*[:：.|—\-]?$/i;

export function groupPageLines(items: readonly PdfTextItemLike[]): {
	lines: GroupedPdfLine[];
	medianFontSize: number;
	dominantFont: string;
} {
	type Row = { y: number; dir: 0 | 1 | -1; parts: RawLinePart[] };
	const buckets: Row[] = [];
	const bandsByDir = new Map<number, Map<number, Row[]>>();
	const fontSizes: number[] = [];
	const fontCharCounts = new Map<string, number>();
	let totalFontChars = 0;

	for (const rawItem of items) {
		const item = unwrapXray(rawItem) as PdfTextItemLike & { height?: number; fontName?: string };
		const str = String(item?.str || '');
		const trimmed = str.trim();
		if (!trimmed) continue;
		const a = Number(item.transform?.[0] ?? 1);
		const b = Number(item.transform?.[1] ?? 0);
		let dir: 0 | 1 | -1 = 0;
		if (Math.abs(b) > Math.abs(a) * 2) dir = b > 0 ? 1 : -1;
		const rawX = Number(item.transform?.[4] ?? 0);
		const rawY = Number(item.transform?.[5] ?? 0);
		if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
		const x = dir === 0 ? rawX : dir === 1 ? rawY : -rawY;
		const y = dir === 0 ? rawY : dir === 1 ? -rawX : rawX;
		const scaleY = Math.hypot(a, b);
		const fontSize = Number(item.height || scaleY || 0);
		const fontName = String(item.fontName || '');
		if (fontSize > 4 && trimmed.length >= 3) {
			fontSizes.push(fontSize);
			if (fontName) {
				fontCharCounts.set(fontName, (fontCharCounts.get(fontName) ?? 0) + trimmed.length);
				totalFontChars += trimmed.length;
			}
		}
		const w = Number(item.width ?? 0);
		const hasWidth = w > 0;
		const endX = x + (hasWidth ? w : str.length * 4.2);
		const band = Math.floor(y / 4.5);
		if (!Number.isSafeInteger(band)) continue;
		let bands = bandsByDir.get(dir);
		if (!bands) {
			bands = new Map<number, Row[]>();
			bandsByDir.set(dir, bands);
		}
		let match = bands.get(band)?.find((row) => Math.abs(row.y - y) <= 4.5);
		if (!match) {
			match = { y, dir, parts: [] };
			buckets.push(match);
			// Insert in neighboring bands to preserve the first matching baseline.
			for (let i = band - 1; i <= band + 1; i++) {
				const rows = bands.get(i);
				if (rows) rows.push(match);
				else bands.set(i, [match]);
			}
		}
		match.parts.push({ x, endX, hasWidth, str, fontSize, fontName });
	}
	buckets.sort((a, b) => (a.dir - b.dir) || (b.y - a.y));
	fontSizes.sort((a, b) => a - b);
	const medianFontSize = fontSizes.length ? fontSizes[Math.floor(fontSizes.length / 2)] : 0;
	let dominantFont = '';
	let topChars = 0;
	for (const [fn, count] of fontCharCounts) {
		if (count > topChars) {
			topChars = count;
			dominantFont = fn;
		}
	}
	if (totalFontChars < 40 || topChars < totalFontChars * 0.38) dominantFont = '';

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
			const cleaned = accText
				.replace(/ﬁ/g, 'fi')
				.replace(/ﬂ/g, 'fl')
				.replace(/ﬀ/g, 'ff')
				.replace(/ﬃ/g, 'ffi')
				.replace(/ﬄ/g, 'ffl')
				.replace(/[\u00a0\u2000-\u200b\u3000]+/g, ' ')
				.replace(/\s+/g, ' ')
				.trim();
			if (cleaned) {
				lines.push({
					x: startX,
					endX: prevEndX,
					y: bucket.y,
					text: cleaned,
					fontSize: lineFontSize,
					firstFont,
					hasFontSwitch,
					...(bucket.dir !== 0 ? { rotated: true } : {}),
				});
			}
			accText = '';
			hasFontSwitch = false;
			firstFont = '';
			lineFontSize = 0;
		};

		for (const p of bucket.parts) {
			if (accText) {
				const gap = p.x - prevEndX;
				const isCaptionLead = prevEndX - startX <= 115 && CAPTION_LEAD_ONLY_RE.test(accText.trim());
				const maxGap = isCaptionLead ? 28 : Math.min(10.2, Math.max(7.8, (lineFontSize || 9) * 1.02));
				if (gap > maxGap) flush();
			}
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
	return { lines, medianFontSize, dominantFont };
}

