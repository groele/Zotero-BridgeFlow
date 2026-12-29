import { resetTocJobs } from './toc-service.ts';
import { clearing, clearCoverFiles, isValidJpegDataUrl, readDiskEnvelope, storeCoverEnvelope } from './cover-disk-cache.ts';
export { configurePdfCoverCacheDirectory, triggerCoverCacheSweep } from './cover-disk-cache.ts';
import { backgroundPool } from './task-pool.ts';
import {
	computeCoverCacheEvictions,
	createGalleryScrollIdle,
	createGalleryWorkQueue,
	makeAbortController,
} from './pdf-cover-queue.ts';
import { renderAttachmentPreviewCover, renderFallbackPdfJsCover, waitWithSignal } from './pdf-cover-renderer.ts';

export { computeCoverCacheEvictions, createGalleryScrollIdle, createGalleryWorkQueue, makeAbortController };

const MEM_CACHE_LIMIT = 512;
const MEM_CACHE_BASE64_LIMIT = 16 * 1024 * 1024;
const META_MAP_LIMIT = 1024;
const TARGET_COVER_WIDTH = 480;
const COVER_ASPECT_RATIO = 1.28;
const FAIL_COOLDOWN_MS = 45_000;

export const COVER_RENDER_SPEC = {
	targetWidth: TARGET_COVER_WIDTH,
	aspectRatio: COVER_ASPECT_RATIO,
	cacheVersion: 'v3',
} as const;

const memCoverCache = new Map<string, string>();
let memCacheSize = 0;
const rejectedDiskCovers = new Map<string, true>();
const failedRetryAt = new Map<string, number>();
let cacheEpoch = 0;
function setBounded<K, V>(map: Map<K, V>, key: K, val: V, limit = META_MAP_LIMIT): void {
	if (map.has(key)) map.delete(key);
	else if (map.size >= limit) {
		const oldest = map.keys().next().value;
		if (oldest !== undefined) map.delete(oldest);
	}
	map.set(key, val);
}

function removeMemCover(key: string): void {
	memCacheSize -= memCoverCache.get(key)?.length || 0;
	memCoverCache.delete(key);
}

function setMemLru(attID: number, width: number | string, url: string): void {
	const key = `${attID}:${width}`;
	removeMemCover(key);
	memCoverCache.set(key, url);
	memCacheSize += url.length;
	while (memCoverCache.size > MEM_CACHE_LIMIT || memCacheSize > MEM_CACHE_BASE64_LIMIT) {
		const oldest = memCoverCache.keys().next().value;
		if (!oldest) break;
		removeMemCover(oldest);
	}
}

export function rejectGalleryPdfCover(attID: number, url: string, variant = ''): void {
	const key = `${attID}:${TARGET_COVER_WIDTH}${variant}`;
	if (memCoverCache.get(key) !== url) return;
	removeMemCover(key);
	setBounded(rejectedDiskCovers, key, true);
}

export function getCachedPdfCoverSync(attID: number, width: number | string = TARGET_COVER_WIDTH): string | null {
	const key = `${attID}:${width}`;
	const hit = memCoverCache.get(key);
	if (!hit) return null;
	memCoverCache.delete(key);
	memCoverCache.set(key, hit);
	return hit;
}

export async function locateAttachmentPdf(attID: number, width: number): Promise<{ key: string; path: string; size: number; stamp: string } | null> {
	try {
		const zotero = (globalThis as any).Zotero;
		const ioUtils = (globalThis as any).IOUtils || zotero?.getMainWindow?.()?.IOUtils;
		const item = zotero?.Items?.get?.(attID) || (await zotero?.Items?.getAsync?.(attID));
		if (!item || item.deleted || item.isPDFAttachment?.() === false) return null;
		const pdfPath = (await item.getFilePathAsync?.().catch(() => null)) || item.getFilePath?.();
		if (!pdfPath || !ioUtils?.stat) return null;
		const stat = await ioUtils.stat(pdfPath);
		if (stat.type !== 'regular' || !Number.isFinite(stat.lastModified) || !Number.isFinite(stat.size)) return null;
		return {
			key: `${item.libraryID || 1}-${encodeURIComponent(String(item.key || attID))}-${width}`,
			path: pdfPath,
			size: stat.size,
			stamp: JSON.stringify([stat.lastModified, stat.size]),
		};
	} catch { return null; }
}

const defaultScrollIdle = createGalleryScrollIdle(100);
const renderQueue = createGalleryWorkQueue((sig) => defaultScrollIdle.wait(sig), 2);
const ioQueue = createGalleryWorkQueue(async () => {}, 8);
interface CoverSubscriber {
	priority(): number;
	finish(value: string | null): void;
}
const activeJobs = new Map<string, {
	controller: AbortController;
	subscribers: Set<CoverSubscriber>;
}>();

const draggingViewports = new Set<HTMLElement>();
export function notifyGalleryCoverScroll(): void { defaultScrollIdle.touch(); }

export function setGalleryCoverDragging(viewport: HTMLElement, dragging: boolean): void {
	if (dragging) draggingViewports.add(viewport);
	else draggingViewports.delete(viewport);
	defaultScrollIdle.setPaused(draggingViewports.size > 0);
}

export function requestGalleryPdfCover(opts: {
	attID: number;
	doc: Document;
	width?: number;
	signal?: AbortSignal;
	priority?: () => number;
	figure?: { variant: string; ready?: { stamp: string; url: string }; render: (pdf: import('./pdf-figures/figure-index-extract.ts').PdfIndexDocLike, signal: AbortSignal, stamp: string) => Promise<string | false> };
}): Promise<string | null> {
	const { attID, doc } = opts;
	const width = opts.width ?? TARGET_COVER_WIDTH;
	const callerSignal = opts.signal ?? makeAbortController(doc?.defaultView).signal;
	const priority = opts.priority ?? (() => 0);
	if (!attID || callerSignal.aborted) return Promise.resolve(null);
	if (clearing) return clearing.then(() => requestGalleryPdfCover(opts));
	const variant = opts.figure?.variant ?? '';
	if (opts.figure && !/^_[a-z0-9_]{1,100}$/i.test(variant)) return Promise.resolve(null);
	const slot = String(width) + variant;
	const mem = getCachedPdfCoverSync(attID, slot);
	if (mem) return Promise.resolve(mem);
	const jobKey = `${attID}:${slot}`;
	const cooldown = failedRetryAt.get(jobKey) || 0;
	if (cooldown > Date.now()) return Promise.resolve(null);
	if (cooldown) failedRetryAt.delete(jobKey);

	let job = activeJobs.get(jobKey);
	if (!job) {
		const controller = makeAbortController(doc?.defaultView);
		const subscribers = new Set<CoverSubscriber>();
		const rank = () => {
			let best = 0;
			for (const sub of subscribers) {
				try {
					const value = sub.priority();
					if (Number.isFinite(value) && value > best) best = value;
				} catch { /* Ignore a detached view, keep the other subscribers. */ }
			}
			return best;
		};
		const settle = (value: string | null) => {
			if (activeJobs.get(jobKey)?.controller === controller) activeJobs.delete(jobKey);
			controller.signal.removeEventListener('abort', cancel);
			for (const sub of subscribers) sub.finish(value);
		};
		const cancel = () => settle(null);
		controller.signal.addEventListener('abort', cancel, { once: true });
		job = { controller, subscribers };
		activeJobs.set(jobKey, job);
		const jobEpoch = cacheEpoch;
		void (async (): Promise<string | null> => {
			const sig = controller.signal;
			const cached = await ioQueue(async () => {
				// Native path/stat calls may never settle after a volume disappears.
				// Release this worker even if the underlying host has no canceller.
				const timer = setTimeout(() => controller.abort(), 15_000);
				try {
					const hint = await waitWithSignal(locateAttachmentPdf(attID, width), sig);
					if (hint && variant) hint.key = hint.key.replace(/-(\d+)$/, variant + '-$1');
					const cover = hint && !sig.aborted && !rejectedDiskCovers.has(jobKey)
						? await waitWithSignal(readDiskEnvelope(hint.key), sig) : null;
					return { hint, cover };
				} finally { clearTimeout(timer); }
			}, sig, rank);
			if (!cached || sig.aborted) return null;
			const { hint, cover: cand } = cached;
			if (hint) {
				// Fast O(1) stat [lastModified, size] match avoids reading & SHA-256 hashing multi-MB PDFs on disk cache hits.
				if (cand && (cand.stamp === hint.stamp || (!cand.stamp && cand.revision))) {
					setMemLru(attID, slot, cand.url);
					return cand.url;
				}
			}
			const ready = opts.figure?.ready;
			const rendered = ready && ready.stamp === hint?.stamp && isValidJpegDataUrl(ready.url) ? ready.url : await renderQueue(() => backgroundPool.submit(async () => {
				if (sig.aborted) return false;
				const timeoutCtrl = makeAbortController(doc?.defaultView);
				const onParentAbort = () => timeoutCtrl.abort();
				sig.addEventListener('abort', onParentAbort, { once: true });
				const timer = setTimeout(() => timeoutCtrl.abort(), 15_000);
				try {
					const host = (globalThis as any).Zotero;
					// Direct PDF.js page-1 rasterization is ~20x faster than spawning an offscreen <attachment-preview> reader iframe.
					const viaDirect = await renderFallbackPdfJsCover(attID, width, timeoutCtrl.signal, doc, host, hint?.path, hint?.size, opts.figure ? pdf => opts.figure!.render(pdf, timeoutCtrl.signal, hint?.stamp ?? '') : undefined);
					if (opts.figure || viaDirect) return viaDirect;
					return await renderAttachmentPreviewCover(attID, width, timeoutCtrl.signal, doc, host, (s) => defaultScrollIdle.wait(s));
				} finally {
					clearTimeout(timer);
					sig.removeEventListener('abort', onParentAbort);
				}
			}, 1, sig), sig, rank);
			if (rendered === undefined || sig.aborted || jobEpoch !== cacheEpoch) return null;
			if (!isValidJpegDataUrl(rendered)) {
				setBounded(failedRetryAt, jobKey, Date.now() + FAIL_COOLDOWN_MS);
				return null;
			}
			setMemLru(attID, slot, rendered);
			if (hint && !sig.aborted && jobEpoch === cacheEpoch) {
				void storeCoverEnvelope(hint.key, hint.stamp, rendered);
			}
			return rendered;
		})().then(settle, cancel);
	}

	const currentJob = job;
	return new Promise(resolve => {
		const sub: CoverSubscriber = { priority, finish(value) {
			callerSignal.removeEventListener('abort', onCallerAbort);
			currentJob.subscribers.delete(sub);
			resolve(value);
		} };
		const onCallerAbort = () => {
			sub.finish(null);
			if (!currentJob.subscribers.size) currentJob.controller.abort();
		};
		currentJob.subscribers.add(sub);
		callerSignal.addEventListener('abort', onCallerAbort, { once: true });
		if (callerSignal.aborted || currentJob.controller.signal.aborted) onCallerAbort();
	});
}

export function loadPdfCoverDataUrl(attID: number, doc: Document): Promise<string | null> {
	return requestGalleryPdfCover({ attID, doc });
}

export function invalidatePdfCover(attID: number): void {
	const prefix = `${attID}:`;
	for (const key of memCoverCache.keys()) if (key.startsWith(prefix)) removeMemCover(key);
	for (const key of failedRetryAt.keys()) if (key.startsWith(prefix)) failedRetryAt.delete(key);
	for (const [k, job] of activeJobs.entries()) {
		if (k.startsWith(`${attID}:`)) { job.controller.abort(); activeJobs.delete(k); }
	}
}

export function disposePdfCoverService(): void {
	resetTocJobs();
	cacheEpoch++;
	memCoverCache.clear();
	memCacheSize = 0;
	failedRetryAt.clear();
	rejectedDiskCovers.clear();
	draggingViewports.clear();
	for (const job of activeJobs.values()) job.controller.abort();
	activeJobs.clear();
	defaultScrollIdle.setPaused(false);
	defaultScrollIdle.destroy();
}

export function clearPdfCoverCache(customDir = ''): Promise<boolean> {
	if (clearing) return clearing;
	resetTocJobs();
	cacheEpoch++;
	memCoverCache.clear();
	memCacheSize = 0;
	failedRetryAt.clear();
	rejectedDiskCovers.clear();
	for (const job of activeJobs.values()) job.controller.abort();
	activeJobs.clear();
	return clearCoverFiles(customDir);
}
