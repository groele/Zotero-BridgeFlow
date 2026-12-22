import { tLocale } from '../../../kernel/locale.ts';
import type { LoadedFigureImage } from '../../../services/figure-image-cache.ts';
import { buildFallbackImageIcon } from './figure-gallery-detail.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { toPlainTitleText } from './figure-gallery-title.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

interface CachedMediaEntry {
	readonly id: string;
	readonly url: string;
	readonly revokeOnce: () => void;
	lastUsedSeq: number;
	media: HTMLElement | null;
}

interface QueuedMediaTask {
	readonly item: VisualFigureItem;
	media: HTMLElement;
	priority: number;
}

interface InFlightMediaTask {
	readonly item: VisualFigureItem;
	readonly abort: AbortController;
	media: HTMLElement;
}

export interface MediaPoolMetrics {
	readonly inFlightLoads: number;
	readonly peakConcurrentLoads: number;
	readonly completedLoads: number;
	readonly activeCachedUrls: number;
	readonly peakCachedUrls: number;
	readonly evictedUrls: number;
}

export interface FigureGalleryMediaPoolOptions {
	readonly doc: Document;
	readonly win: Window;
	readonly signal: AbortSignal;
	readonly cardImageUrls: Map<string, string>;
	readonly revokers: Array<() => void>;
	readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	readonly maxConcurrent: number;
	readonly maxCached: number;
	readonly warmOffscreenBudget: number;
	readonly throttleEnabled: boolean;
}

export class FigureGalleryMediaPool {
	private readonly doc: Document;
	private readonly win: Window;
	private readonly signal: AbortSignal;
	private readonly cardImageUrls: Map<string, string>;
	private readonly loadImage: (item: VisualFigureItem, signal: AbortSignal) => Promise<LoadedFigureImage | null>;
	private readonly maxConcurrent: number;
	private readonly maxCached: number;
	private readonly warmOffscreenBudget: number;
	private readonly throttleEnabled: boolean;

	private readonly cached = new Map<string, CachedMediaEntry>();
	private readonly queued = new Map<string, QueuedMediaTask>();
	private readonly inFlight = new Map<string, InFlightMediaTask>();
	private readonly attachedMedia = new Map<string, HTMLElement>();

	private useSeq = 0;
	private peakConcurrent = 0;
	private completedLoads = 0;
	private peakCached = 0;
	private evictedUrls = 0;
	private stopped = false;

	constructor(opts: FigureGalleryMediaPoolOptions) {
		this.doc = opts.doc;
		this.win = opts.win;
		this.signal = opts.signal;
		this.cardImageUrls = opts.cardImageUrls;
		this.loadImage = opts.loadImage;
		this.maxConcurrent = Math.max(1, opts.maxConcurrent);
		this.maxCached = Math.max(8, opts.maxCached);
		this.warmOffscreenBudget = Math.max(0, Math.min(this.maxCached, opts.warmOffscreenBudget));
		this.throttleEnabled = opts.throttleEnabled;

		opts.revokers.push(() => { this.revokeAll(); });
	}

	private t(zh: string, en: string): string {
		return tLocale(zh, en, this.doc);
	}

	private applyFallbackMedia(media: HTMLElement, item: VisualFigureItem): void {
		media.setAttribute('data-state', 'fallback');
		media.replaceChildren(
			buildFallbackImageIcon(this.doc, 26) as unknown as Node,
			el(this.doc, 'div', 'zbf-fl-fallback-label', item.figure || this.t('图表', 'Figure')),
			el(this.doc, 'div', 'zbf-fl-fallback-note', this.t('预览暂不可用', 'Preview unavailable')),
		);
	}

	private mountImgIntoMedia(media: HTMLElement, item: VisualFigureItem, url: string): void {
		const img = el(this.doc, 'img');
		img.alt = toPlainTitleText(item.figure || item.title);
		img.setAttribute('loading', 'lazy');
		img.setAttribute('decoding', 'async');
		img.addEventListener('error', () => {
			if (!this.stopped && !this.signal.aborted && media.isConnected) {
				this.applyFallbackMedia(media, item);
			}
		});
		img.src = url;
		media.setAttribute('data-loaded', '1');
		media.setAttribute('data-state', 'ready');
		media.replaceChildren(img);
	}

	private clearMediaNode(media: HTMLElement | null): void {
		if (!media) return;
		const existingImg = media.querySelector?.('img') as HTMLImageElement | null;
		if (existingImg) {
			try { existingImg.removeAttribute?.('src'); } catch { /* ignore */ }
			try { existingImg.src = ''; } catch { /* ignore */ }
		}
		media.removeAttribute('data-loaded');
		media.setAttribute('data-state', 'loading');
		media.replaceChildren();
	}

	private makeRevokeOnce(revoke?: () => void): () => void {
		let done = false;
		return () => {
			if (done) return;
			done = true;
			try { revoke?.(); } catch { /* ignore */ }
		};
	}

	public attachMedia(item: VisualFigureItem, media: HTMLElement, priority = 1): void {
		if (this.stopped || this.signal.aborted) return;
		this.attachedMedia.set(item.id, media);
		const hit = this.cached.get(item.id);
		if (hit) {
			hit.lastUsedSeq = ++this.useSeq;
			hit.media = media;
			this.cardImageUrls.set(item.id, hit.url);
			if (media.getAttribute('data-loaded') !== '1' || media.getAttribute('data-state') !== 'ready') {
				this.mountImgIntoMedia(media, item, hit.url);
			}
			return;
		}
		if (media.getAttribute('data-loaded') === '1' && media.getAttribute('data-state') === 'ready') return;
		const activeFlight = this.inFlight.get(item.id);
		if (activeFlight) {
			activeFlight.media = media;
			return;
		}
		const prevQueued = this.queued.get(item.id);
		if (prevQueued) {
			prevQueued.media = media;
			if (priority > prevQueued.priority) prevQueued.priority = priority;
			return;
		}
		this.queued.set(item.id, { item, media, priority });
		this.drainQueue();
	}

	public detachMedia(itemId: string, media?: HTMLElement): void {
		const current = this.attachedMedia.get(itemId);
		if (!media || current === media) this.attachedMedia.delete(itemId);
		this.queued.delete(itemId);
		const running = this.inFlight.get(itemId);
		if (running && (!media || running.media === media)) {
			this.inFlight.delete(itemId);
			try { running.abort.abort(); } catch { /* ignore */ }
		}
		const cached = this.cached.get(itemId);
		if (cached && (!media || cached.media === media)) {
			cached.media = null;
		}
		if (media) this.clearMediaNode(media);
		this.drainQueue();
	}

	public cancelQueued(itemId: string): void {
		this.queued.delete(itemId);
	}

	public reclaimOffscreen(
		activeIds: ReadonlySet<string>,
		pinnedIds?: ReadonlySet<string>,
	): number {
		if (!this.throttleEnabled) return 0;
		const isProtected = (id: string) => activeIds.has(id) || Boolean(pinnedIds?.has(id));
		for (const id of [...this.queued.keys()]) {
			if (!isProtected(id)) this.queued.delete(id);
		}
		for (const [id, task] of [...this.inFlight.entries()]) {
			if (!isProtected(id) && !task.media.isConnected) {
				this.inFlight.delete(id);
				try { task.abort.abort(); } catch { /* ignore */ }
			}
		}

		const targetLimit = Math.min(this.maxCached, activeIds.size + this.warmOffscreenBudget);
		if (this.cached.size <= targetLimit) return 0;

		const evictable: CachedMediaEntry[] = [];
		for (const entry of this.cached.values()) {
			if (!isProtected(entry.id)) evictable.push(entry);
		}
		if (!evictable.length) return 0;
		evictable.sort((a, b) => a.lastUsedSeq - b.lastUsedSeq);

		let evicted = 0;
		for (const entry of evictable) {
			if (this.cached.size <= targetLimit) break;
			this.cached.delete(entry.id);
			this.cardImageUrls.delete(entry.id);
			if (entry.media) this.clearMediaNode(entry.media);
			entry.media = null;
			entry.revokeOnce();
			this.evictedUrls += 1;
			evicted += 1;
		}
		return evicted;
	}

	private pickNextQueued(): QueuedMediaTask | null {
		let bestKey: string | null = null;
		let bestTask: QueuedMediaTask | null = null;
		for (const [key, task] of this.queued.entries()) {
			if (!task.media.isConnected) {
				this.queued.delete(key);
				continue;
			}
			if (!bestTask || task.priority > bestTask.priority) {
				bestKey = key;
				bestTask = task;
			}
		}
		if (bestKey) this.queued.delete(bestKey);
		return bestTask;
	}

	private drainQueue(): void {
		if (this.stopped || this.signal.aborted) {
			this.queued.clear();
			return;
		}
		const limit = this.throttleEnabled ? this.maxConcurrent : Number.POSITIVE_INFINITY;
		while (this.inFlight.size < limit && this.queued.size > 0) {
			const next = this.pickNextQueued();
			if (!next) break;
			this.startTask(next);
		}
	}

	private startTask(task: QueuedMediaTask): void {
		const { item } = task;
		const AbortCtor = (this.win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
		const taskAbort = new AbortCtor();
		const onParentAbort = () => { try { taskAbort.abort(); } catch { /* ignore */ } };
		if (this.signal.aborted) {
			onParentAbort();
			return;
		}
		this.signal.addEventListener?.('abort', onParentAbort, { once: true });

		const flight: InFlightMediaTask = { item, abort: taskAbort, media: task.media };
		this.inFlight.set(item.id, flight);
		if (this.inFlight.size > this.peakConcurrent) this.peakConcurrent = this.inFlight.size;

		void this.loadImage(item, taskAbort.signal).then((loaded) => {
			this.signal.removeEventListener?.('abort', onParentAbort);
			const active = this.inFlight.get(item.id) === flight;
			if (active) this.inFlight.delete(item.id);
			const revokeOnce = this.makeRevokeOnce(loaded?.revoke);
			const targetMedia = this.attachedMedia.get(item.id) ?? flight.media;
			if (this.stopped || this.signal.aborted || taskAbort.signal.aborted || !targetMedia.isConnected) {
				revokeOnce();
				return;
			}
			this.completedLoads += 1;
			if (!loaded?.url) {
				this.applyFallbackMedia(targetMedia, item);
				return;
			}
			const prev = this.cached.get(item.id);
			if (prev && prev.url !== loaded.url) prev.revokeOnce();
			this.cached.set(item.id, {
				id: item.id,
				url: loaded.url,
				revokeOnce,
				lastUsedSeq: ++this.useSeq,
				media: targetMedia,
			});
			if (this.cached.size > this.peakCached) this.peakCached = this.cached.size;
			this.cardImageUrls.set(item.id, loaded.url);
			this.mountImgIntoMedia(targetMedia, item, loaded.url);
			if (this.throttleEnabled && this.cached.size > this.maxCached) {
				this.reclaimOffscreen(new Set(this.attachedMedia.keys()));
			}
		}).catch(() => {
			this.signal.removeEventListener?.('abort', onParentAbort);
			if (this.inFlight.get(item.id) === flight) this.inFlight.delete(item.id);
			const targetMedia = this.attachedMedia.get(item.id) ?? flight.media;
			if (!this.stopped && !this.signal.aborted && !taskAbort.signal.aborted && targetMedia.isConnected) {
				this.applyFallbackMedia(targetMedia, item);
			}
		}).finally(() => {
			this.drainQueue();
		});
	}

	public stopPending(): void {
		this.stopped = true;
		this.queued.clear();
		for (const flight of this.inFlight.values()) {
			try { flight.abort.abort(); } catch { /* ignore */ }
		}
		this.inFlight.clear();
		this.attachedMedia.clear();
	}

	public revokeAll(): void {
		this.stopPending();
		for (const entry of this.cached.values()) {
			entry.media = null;
			entry.revokeOnce();
		}
		this.cached.clear();
	}

	public getMetrics(): MediaPoolMetrics {
		return {
			inFlightLoads: this.inFlight.size,
			peakConcurrentLoads: this.peakConcurrent,
			completedLoads: this.completedLoads,
			activeCachedUrls: this.cached.size,
			peakCachedUrls: this.peakCached,
			evictedUrls: this.evictedUrls,
		};
	}
}
