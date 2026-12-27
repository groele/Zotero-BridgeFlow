import { readReaderPageMetricsByTabID, resolveReaderOwnerWindow } from '../../services/host/host-queries.ts';
import { getReaderPdfSurface } from '../../services/host/reader-margin-adapter.ts';
import { openSiPage } from '../../services/host/si-reader.ts';
import { locateAttachmentPdf } from '../../services/pdf-cover-service.ts';
import { samePaper, stillLocal, type LocalFile, type Paper, type SiAttachment } from './si-local.ts';

export interface SiHost {
	Reader: { getByTabID(id: string): object | undefined };
	Items: { get(id: number): SiAttachment | undefined };
}
export interface TabWindow extends Window {
	Zotero_Tabs?: { selectedID?: string; select?(id: string): void };
}

interface ReturnPoint extends Paper {
	id: number;
	tab: string;
	pageIndex: number | null;
	file: LocalFile | null;
	position?: {
		left: number; top: number; scale: number;
		anchor?: { x: number; y: number };
	};
}

// A return belongs to the destination reader, never to unrelated tabs in its window.
const history = new WeakMap<object, { source: ReturnPoint; tab: string; id: number }>();

export function rememberReturn(target: { reader: object; tab: string }, id: number, source: ReturnPoint) {
	history.set(target.reader, { source, tab: target.tab, id });
}

export function previousLocation(reader: object | undefined, tab: string) {
	if (!reader) return;
	const entry = history.get(reader);
	if (entry?.tab === tab && getReaderPdfSurface(reader)?.attachmentID === entry.id) return entry.source;
}

function pageRect(container: HTMLElement, pageIndex: number | null) {
	if (pageIndex === null) return;
	const page = container.querySelector?.<HTMLElement>(`.page[data-page-number="${pageIndex + 1}"]`);
	const rect = page?.getBoundingClientRect();
	if (!rect?.height || !rect.width) return;
	const box = container.getBoundingClientRect();
	return { left: rect.left - box.left, top: rect.top - box.top, width: rect.width, height: rect.height };
}

export async function savePosition(tab: string, reader: object, id: number, paper: Paper): Promise<ReturnPoint> {
	const file = await locateAttachmentPdf(id, 0);
	const surface = getReaderPdfSurface(reader);
	const container = surface?.viewerContainer;
	const { pageIndex } = readReaderPageMetricsByTabID(tab);
	const page = container && pageRect(container, pageIndex);
	const position = container && {
		left: container.scrollLeft, top: container.scrollTop, scale: surface.scale,
		anchor: page ? { x: -page.left / page.width, y: -page.top / page.height } : undefined,
	};
	return { ...paper, id, pageIndex, file, tab, position: position || undefined };
}

function afterPaint(win: Window, signal: AbortSignal): Promise<void> {
	if (!win.requestAnimationFrame || signal.aborted) return Promise.resolve();
	return new Promise(resolve => {
		const finish = () => {
			win.clearTimeout(timer);
			win.cancelAnimationFrame(frame);
			signal.removeEventListener('abort', finish);
			resolve();
		};
		const timer = win.setTimeout(finish, 120);
		const frame = win.requestAnimationFrame(finish);
		signal.addEventListener('abort', finish, { once: true });
	});
}

export async function restorePosition(
	host: SiHost, win: TabWindow, tab: string, dest: object, prev: ReturnPoint,
	signal: AbortSignal, enabled: () => boolean,
): Promise<'exact' | 'page' | 'failed' | 'changed' | 'cancelled'> {
	const active = () => enabled() && !signal.aborted && !win.closed && history.get(dest)?.source === prev;
	const fromTarget = () => active() && (!win.Zotero_Tabs?.selectedID || win.Zotero_Tabs.selectedID === tab)
		&& host.Reader.getByTabID(tab) === dest;
	const changed = prev.file && !await stillLocal(prev.id, prev.file);
	if (!fromTarget()) return 'cancelled';
	if (!samePaper(host.Items.get(prev.id), prev) || changed) return 'changed';
	const reader = host.Reader.getByTabID(prev.tab);
	const origin: TabWindow | null = reader ? resolveReaderOwnerWindow(reader) : null;
	const surface = getReaderPdfSurface(reader);
	const { position } = prev;
	let selected = false;
	if (origin && !origin.closed && origin.Zotero_Tabs?.select && surface?.attachmentID === prev.id) {
		origin.Zotero_Tabs.select(prev.tab);
		if (origin !== win) origin.focus?.();
		selected = true;
		// Selecting a hidden reader can resize its viewport. Resolve its current DOM
		// after layout instead of comparing a cached cross-compartment DOM wrapper.
		for (let frame = 0; position && frame < 3; frame++) {
			await afterPaint(origin, signal);
			if (!active() || origin.closed || origin.Zotero_Tabs.selectedID !== prev.tab
				|| host.Reader.getByTabID(prev.tab) !== reader) return 'cancelled';
			const current = getReaderPdfSurface(reader);
			if (current?.attachmentID !== prev.id) return 'cancelled';
			const box = current.viewerContainer;
			if (!box?.isConnected || box.clientHeight === 0) continue;
			const page = pageRect(box, prev.pageIndex);
			const anchor = position.anchor;
			if ((!anchor || !page) && current.scale !== position.scale) continue;
			// Centered pages can move horizontally on resize even without any horizontal scroll.
			const left = box.scrollWidth <= box.clientWidth ? 0
				: page && anchor ? box.scrollLeft + page.left + page.width * anchor.x : position.left;
			const top = page && anchor ? box.scrollTop + page.top + page.height * anchor.y : position.top;
			if (Math.abs(box.scrollTop - top) >= 2 || Math.abs(box.scrollLeft - left) >= 2) box.scrollTo(left, top);
			if (frame < 1 || Math.abs(box.scrollTop - top) >= 2 || Math.abs(box.scrollLeft - left) >= 2) continue;
			if (prev.pageIndex !== null && readReaderPageMetricsByTabID(prev.tab).pageIndex !== prev.pageIndex) continue;
			history.delete(dest);
			return 'exact';
		}
	}
	if (!active() || (!selected && !fromTarget())) return 'cancelled';
	if ((!selected && !prev.file) || prev.pageIndex === null) return 'failed';
	const target = await openSiPage(selected && origin ? origin : win, selected ? prev.tab : tab,
		prev.id, prev.pageIndex, signal, active);
	if (!active()) return 'cancelled';
	if (!target) return 'failed';
	history.delete(dest);
	return 'page';
}
