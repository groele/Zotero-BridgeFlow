import { isDarkSwatch, type PaletteColorSwatch } from './color-palette-extract.ts';
import { evaluatePaletteDiagnostics } from './color-palette-recommend.ts';
import { simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface PaletteImageOptions {
	readonly title: string;
	readonly paperTitle?: string;
	readonly swatches: readonly PaletteColorSwatch[];
	readonly vision?: VisionSimulationMode;
}

function drawRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
): void {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.lineTo(x + w - r, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + r);
	ctx.lineTo(x + w, y + h - r);
	ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
	ctx.lineTo(x + r, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - r);
	ctx.lineTo(x, y + r);
	ctx.quadraticCurveTo(x, y, x + r, y);
	ctx.closePath();
}

export function renderPaletteCardCanvas(doc: Document, opts: PaletteImageOptions): HTMLCanvasElement | null {
	const swatches = opts.swatches.slice(0, 8);
	if (!swatches.length) return null;
	const canvas = doc.createElementNS(HTML_NS, 'canvas') as HTMLCanvasElement;
	const scale = 2;
	const width = 920;
	const height = 310;
	canvas.width = width * scale;
	canvas.height = height * scale;
	const ctx = canvas.getContext?.('2d');
	if (!ctx) return null;
	ctx.scale(scale, scale);

	// Card background
	ctx.fillStyle = '#ffffff';
	drawRoundedRect(ctx, 0, 0, width, height, 18);
	ctx.fill();
	ctx.strokeStyle = 'rgba(15,23,42,0.12)';
	ctx.lineWidth = 1.5;
	drawRoundedRect(ctx, 1, 1, width - 2, height - 2, 17);
	ctx.stroke();

	// Header
	const diag = evaluatePaletteDiagnostics(swatches);
	ctx.fillStyle = '#0f172a';
	ctx.font = '700 22px system-ui, "Segoe UI", "Microsoft YaHei UI", sans-serif';
	ctx.fillText(opts.title || 'Scientific Color Palette', 28, 42);

	const cleanPaper = String(opts.paperTitle || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
	if (cleanPaper) {
		ctx.fillStyle = '#64748b';
		ctx.font = '400 13px system-ui, "Segoe UI", "Microsoft YaHei UI", sans-serif';
		const clipped = cleanPaper.length > 78 ? `${cleanPaper.slice(0, 77)}…` : cleanPaper;
		ctx.fillText(clipped, 28, 65);
	}

	// Diagnostic pill on top right
	const badgeText = `CVD ${diag.cvdScore} · Gray ${diag.grayScore} · CR ${diag.minWhiteContrast.toFixed(1)}:1`;
	ctx.font = '600 12px ui-monospace, Consolas, monospace';
	const bw = ctx.measureText(badgeText).width + 24;
	ctx.fillStyle = 'rgba(10, 102, 194, 0.1)';
	drawRoundedRect(ctx, width - bw - 28, 22, bw, 28, 14);
	ctx.fill();
	ctx.fillStyle = '#0a66c2';
	ctx.fillText(badgeText, width - bw - 16, 40);

	// Color pillars
	const gap = 12;
	const padX = 28;
	const topY = 86;
	const pillarH = 178;
	const availW = width - padX * 2 - gap * (swatches.length - 1);
	const colW = availW / swatches.length;
	const vision = opts.vision ?? 'normal';

	swatches.forEach((sw, i) => {
		const x = padX + i * (colW + gap);
		const dispHex = simulateColorVision(sw.r, sw.g, sw.b, vision).hex;
		const dark = isDarkSwatch(sw.luminance);
		ctx.fillStyle = dispHex;
		drawRoundedRect(ctx, x, topY, colW, pillarH, 12);
		ctx.fill();

		ctx.fillStyle = dark ? '#ffffff' : '#0f172a';
		ctx.font = '700 14px ui-monospace, Consolas, monospace';
		ctx.fillText(sw.hex, x + 12, topY + pillarH - 34);
		ctx.font = '500 11px system-ui, "Segoe UI", sans-serif';
		ctx.globalAlpha = 0.85;
		ctx.fillText(`${Math.round(sw.ratio * 100)}% · L${Math.round(sw.luminance * 100)}`, x + 12, topY + pillarH - 14);
		ctx.globalAlpha = 1;
	});

	// Footer
	ctx.fillStyle = '#94a3b8';
	ctx.font = '500 11.5px system-ui, "Segoe UI", sans-serif';
	ctx.fillText('Zotero BridgeFlow · Scientific Palette Studio', 28, height - 16);
	return canvas;
}

export async function copyPaletteCardAsImage(win: Window, doc: Document, opts: PaletteImageOptions): Promise<'copied' | 'downloaded' | 'failed'> {
	const canvas = renderPaletteCardCanvas(doc, opts);
	if (!canvas) return 'failed';
	const blob: Blob | null = await new Promise((resolve) => {
		if (typeof canvas.toBlob === 'function') canvas.toBlob((b) => resolve(b), 'image/png');
		else resolve(null);
	});
	if (blob) {
		const ClipboardItemCtor = (win as Window & { ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem }).ClipboardItem;
		const navClip = win.navigator?.clipboard;
		if (ClipboardItemCtor && typeof navClip?.write === 'function') {
			try {
				await navClip.write([new ClipboardItemCtor({ 'image/png': blob })]);
				return 'copied';
			} catch { /* fallback below */ }
		}
	}
	// Fallback: download PNG file via data URL
	if (typeof canvas.toDataURL === 'function') {
		try {
			const url = canvas.toDataURL('image/png');
			const a = doc.createElementNS(HTML_NS, 'a') as HTMLAnchorElement;
			a.href = url;
			a.download = `${(opts.title || 'palette').replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}.png`;
			a.click();
			return 'downloaded';
		} catch { /* ignore */ }
	}
	return 'failed';
}
