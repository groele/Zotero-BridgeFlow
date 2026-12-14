import { cloneIntoWindow, unwrapXray } from './host-queries.ts';
import type { Rect } from './reader-figure-crop-zones.ts';
import { resolveFigureCrop, type FigureThumbnailTarget } from './reader-figure-thumbnail.ts';
import { getReaderPdfSurface } from './reader-margin-adapter.ts';

interface PageViewport {
	width: number;
	height: number;
	convertToViewportPoint(x: number, y: number): number[];
	convertToPdfPoint(x: number, y: number): number[];
}

interface ReaderApplication {
	page: number;
	pdfDocument?: { getPage?(pageNumber: number): unknown };
	pdfViewer?: {
		getPageView?(index: number): { viewport?: PageViewport } | undefined;
		scrollPageIntoView?(params: { pageNumber: number; destArray?: unknown[] }): void;
	};
}

function axisStart(a: number, b: number, size: number, pageSize: number): number {
	// Center a fitting figure. At high zoom, reveal its beginning with a small gutter.
	const spare = size - Math.abs(b - a);
	const inset = spare >= 0 ? spare / 2 : 16;
	return Math.max(0, Math.min(Math.min(a, b) - inset, pageSize - size));
}

export function figureDestination(
	viewport: PageViewport,
	container: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>,
	target: FigureThumbnailTarget,
	crop: Rect | null,
): unknown[] | undefined {
	const { clientWidth: width, clientHeight: height } = container;
	if (!(width > 0 && height > 0)) return undefined;
	let bounds = crop;
	if (target.kind === 'table' && crop && target.y !== undefined) {
		bounds = [crop[0], crop[1], crop[2], Math.max(crop[3], target.y + 12)];
	}
	let left: number;
	let top: number;
	if (bounds) {
		const [x1, y1] = viewport.convertToViewportPoint(bounds[0], bounds[1]);
		const [x2, y2] = viewport.convertToViewportPoint(bounds[2], bounds[3]);
		left = axisStart(x1, x2, width, viewport.width);
		top = axisStart(y1, y2, height, viewport.height);
	} else {
		if (target.y === undefined) return undefined;
		// A page-only preview has no graphics bounds. Leave room above a figure caption.
		const x = target.x ?? 0;
		const [cx, cy] = viewport.convertToViewportPoint(x, target.y);
		left = Math.max(0, cx - 24);
		top = Math.max(0, cy - (target.kind === 'table' ? 32 : height * 0.75));
	}
	const [x, y] = viewport.convertToPdfPoint(left, top);
	if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
	return [null, { name: 'XYZ' }, x, y, null];
}

export function createFigureNavigation(reader: object) {
	let revision = 0;
	let restore: (() => void) | undefined;

	function goToPage(pageNumber: number, app?: ReaderApplication): void {
		const host = reader as { navigate?(location: { pageIndex: number }): void };
		try {
			if (host.navigate) return host.navigate({ pageIndex: pageNumber - 1 });
		} catch { /* Try the PDF viewer directly. */ }
		if (app) app.page = pageNumber;
	}

	function jump(target: FigureThumbnailTarget): boolean {
		const request = ++revision;
		const surface = getReaderPdfSurface(reader);
		const win = unwrapXray(surface?.primaryWin as (Window & { PDFViewerApplication?: ReaderApplication }) | undefined);
		const app = unwrapXray(win?.PDFViewerApplication);
		const container = surface?.viewerContainer;
		const viewer = app?.pdfViewer;
		if (!restore && app && app.page > 0) {
			const page = app.page;
			const left = container?.scrollLeft ?? 0;
			const top = container?.scrollTop ?? 0;
			restore = () => {
				if (container?.isConnected && getReaderPdfSurface(reader)?.viewerContainer === container) {
					container.scrollTo(left, top);
				} else goToPage(page, app);
			};
		}
		const { pageNumber } = target;
		if (!win || !viewer?.scrollPageIntoView || !app?.pdfDocument) {
			goToPage(pageNumber, app);
			return Boolean(restore);
		}
		const pdf = unwrapXray(app.pdfDocument);
		void resolveFigureCrop(win, pdf, target).catch(() => null).then(crop => {
			if (request !== revision || getReaderPdfSurface(reader)?.primaryDoc !== surface?.primaryDoc
				|| unwrapXray(app.pdfDocument) !== pdf) return;
			const viewport = viewer.getPageView?.(pageNumber - 1)?.viewport;
			const destArray = viewport && container ? figureDestination(viewport, container, target, crop) : undefined;
			viewer.scrollPageIntoView?.(cloneIntoWindow({ pageNumber, destArray }, win));
		}).catch(() => {
			if (request === revision && getReaderPdfSurface(reader)?.primaryDoc === surface?.primaryDoc) goToPage(pageNumber, app);
		});
		return Boolean(restore);
	}

	function cancel(): void { revision++; }
	function back(): void {
		cancel();
		restore?.();
		restore = undefined;
	}
	return { jump, back, cancel };
}
