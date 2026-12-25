import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import { galleryCover, readChoice } from '../../../services/gallery-figure-covers.ts';
import { makeAbortController } from '../../../services/pdf-cover-queue.ts';
import { tocPaper } from '../../../services/toc-fetch.ts';
import { resolveToc, type TocOptions } from '../../../services/toc-service.ts';
import type { TocResult, TocPaper } from '../../../services/toc-sources.ts';
import type { GalleryCardModel } from './gallery-board-helpers.ts';
import { galEl } from './gallery-styles.ts';

export function readTocOptions(prefs: UnifiedPrefService): TocOptions | undefined {
	if (!['toc','tocOnly'].includes(prefs.get('visualNotes.gallery.coverSource'))) return;
	const snapshots = prefs.get('visualNotes.gallery.tocSnapshots');
	const online = prefs.get('visualNotes.gallery.tocOnline');
	if (!online && !snapshots) return;
	return {
		snapshots, online,
		auto: prefs.get('visualNotes.gallery.tocAuto'),
		publisher: prefs.get('visualNotes.gallery.tocPublisher'),
		preferWeb: online && prefs.get('visualNotes.gallery.tocPreferWeb'),
		cache: prefs.get('visualNotes.gallery.tocCache'),
	};
}

interface CardState {
	cover: HTMLElement;
	attachment: number;
	paper?: TocPaper;
	button?: HTMLButtonElement;
	pending?: HTMLImageElement;
	ctrl?: AbortController;
	timer?: ReturnType<typeof setTimeout>;
	visible: boolean;
}

// Keep the last usable image in the card until the replacement has loaded.
export function stageTocImage(s: CardState, img: HTMLImageElement, retry: string, allowed: () => boolean) {
	s.pending = img;
	img.onerror = () => { if (s.pending === img) s.pending = undefined; };
	img.onload = () => {
		if (s.pending !== img) return;
		s.pending = undefined;
		if (!s.cover.isConnected || !allowed()) return;
		s.cover.querySelector('.zbf-toc-image')?.remove();
		img.hidden = false;
		s.cover.prepend(img);
		if (s.button) s.button.title = img.title + ' · ' + retry;
	};
}

export function createTocEnhancer(viewport: HTMLElement, doc: Document, opts: TocOptions,
	zh: boolean, manual: boolean, models: readonly GalleryCardModel[]) {
	const cards = new Map<HTMLElement, CardState>();
	const controller = () => makeAbortController(doc.defaultView);
	const pinned = (id: number) => manual && !!id && !!readChoice(id);
	const source = {pmc:'PMC', publisher:zh ? '出版社' : 'Publisher', snapshot:zh ? '网页快照' : 'Snapshot'};
	const retry = zh ? '重新查找在线 TOC' : 'Look up the TOC again';
	const empty = zh ? '未找到可验证的 TOC，保留原封面' : 'No verified TOC found. Cover unchanged.';
	let batch: HTMLButtonElement | undefined;
	let running: AbortController | undefined;
	const cancel = (state: CardState) => {
		clearTimeout(state.timer);
		state.pending = undefined;
		state.ctrl?.abort();
		state.ctrl = undefined;
		if (state.button) { state.button.disabled = false; state.button.textContent = 'TOC ↻'; }
	};
	const reset = (state: CardState) => {
		cancel(state);
		state.button?.remove();
		state.button = undefined;
		state.cover.querySelector('.zbf-toc-image')?.remove();
		delete state.cover.dataset.localCover;
	};
	const allowed = (s: CardState) => !pinned(s.attachment) && (opts.preferWeb || s.cover.dataset.localCover !== '_toc_only');

	function show(s: CardState, result: TocResult) {
		if (!s.cover.isConnected || !allowed(s)) return;
		const img = galEl(doc,'img');
		img.className = 'zbf-toc-image';
		img.alt = img.title = 'TOC · ' + source[result.source];
		img.dataset.source = result.source;
		img.draggable = false;
		img.hidden = true;
		stageTocImage(s, img, retry, () => allowed(s));
		img.src = result.url;
	}

	async function lookup(s: CardState, refresh = false) {
		if (!s.visible || !s.cover.isConnected || !allowed(s) || !s.paper) return;
		cancel(s);
		const ctrl = s.ctrl = controller();
		const btn = s.button;
		if (btn && refresh) { btn.disabled = true; btn.textContent = 'TOC …'; }
		const result = await resolveToc(doc, s.paper, opts, ctrl.signal, refresh ? 'refresh' : 'visible');
		if (ctrl.signal.aborted || s.ctrl !== ctrl) return;
		s.ctrl = undefined;
		if (btn) {
			btn.disabled = false;
			btn.textContent = refresh && !result ? (zh ? '未找到' : 'No TOC') : 'TOC ↻';
			if (refresh && !result) btn.title = empty + ' · ' + retry;
		}
		if (result) show(s, result);
	}

	function prepare(card: HTMLElement, s: CardState) {
		if (!s.visible || !s.cover.isConnected || !allowed(s)) return;
		if (s.attachment && s.cover.dataset.localCover === undefined) return;
		s.paper ??= tocPaper(Number(card.dataset.itemId), opts.snapshots);
		if (!s.paper || (!opts.online && !s.paper.snapshots.length)) return;
		if (opts.online && s.paper.doi && !s.button) {
			const btn = s.button = galEl(doc,'button');
			btn.type = 'button';
			btn.className = 'zbf-toc-retry';
			btn.textContent = 'TOC ↻';
			btn.title = retry;
			btn.setAttribute('aria-label', retry);
			for (const name of ['dblclick','mousedown','keydown','dragstart']) btn.addEventListener(name, ev => ev.stopPropagation());
			btn.onclick = ev => { ev.stopPropagation(); void lookup(s, true); };
			s.cover.append(btn);
		}
		clearTimeout(s.timer);
		if (!s.cover.querySelector('.zbf-toc-image')) s.timer = setTimeout(() => void lookup(s), 350);
	}

	const IO = doc.defaultView?.IntersectionObserver;
	const observer = IO && new IO(entries => {
		for (const entry of entries) {
			const card = entry.target as HTMLElement;
			const s = cards.get(card);
			if (!s) continue;
			s.visible = entry.isIntersecting;
			if (s.visible) prepare(card, s);
			else cancel(s);
		}
	}, {root:viewport});

	async function complete(btn: HTMLButtonElement) {
		if (running) { running.abort(); return; }
		const ctrl = running = controller();
		const signal = ctrl.signal;
		let done = 0, hits = 0;
		try {
			for (const model of models) {
				if (signal.aborted) break;
				btn.textContent = (zh ? '停止 ' : 'Stop ') + done + '/' + models.length;
				if (++done % 25 === 0) await new Promise(resolve => setTimeout(resolve, 0));
				const attID = model.pdfAttachmentID;
				if (signal.aborted || pinned(attID)) continue;
				const paper = tocPaper(model.itemID, opts.snapshots);
				if (!paper) continue;
				if (attID && !opts.preferWeb) {
					const pdf = await galleryCover({attID, doc, signal}, 'tocOnly', false, undefined, true);
					if (signal.aborted || pinned(attID)) continue;
					if (pdf.url) { hits++; continue; }
				}
				const found = await resolveToc(doc, paper, opts, signal, 'batch');
				if (!found || signal.aborted || pinned(attID)) continue;
				hits++;
				for (const [card,s] of cards) if (Number(card.dataset.itemId) === paper.id) show(s, found);
			}
			btn.textContent = (signal.aborted ? (zh ? '已停止' : 'Stopped') : (zh ? '匹配 TOC' : 'Matched TOCs')) + ' · ' + hits + '/' + done;
		} catch {
			btn.textContent = zh ? '补全中断 · 重试' : 'Interrupted · Retry';
		} finally { running = undefined; }
	}

	return {
		observe(card: HTMLElement) {
			const cover = card.querySelector<HTMLElement>('.zbf-gal-cover');
			if (!cover || cards.has(card)) return;
			const s = {cover, attachment:Number(cover.dataset.pdfAttId), visible:!observer};
			cards.set(card,s);
			observer?.observe(card);
			if (!observer) prepare(card,s);
		},
		separate(card: HTMLElement) {
			const s = cards.get(card);
			if (!s) return false;
			s.paper ??= tocPaper(Number(card.dataset.itemId), opts.snapshots);
			return !!s.paper && (opts.online || !!s.paper.snapshots.length);
		},
		ready(card: HTMLElement, variant: string) {
			const s = cards.get(card);
			if (!s) return;
			s.cover.dataset.localCover = variant;
			if (!allowed(s)) { reset(s); s.cover.dataset.localCover = variant; }
			else prepare(card,s);
		},
		reset(card: HTMLElement) {
			const s = cards.get(card);
			if (s) reset(s);
		},
		unobserve(card: HTMLElement) {
			const s = cards.get(card);
			if (s) { cancel(s); s.button?.remove(); s.cover.querySelector('.zbf-toc-image')?.remove(); }
			observer?.unobserve(card);
			cards.delete(card);
		},
		activate() {
			if (!observer) for (const [card,s] of cards) prepare(card,s);
			if (batch || !opts.online || !models.length) return;
			const bar = viewport.closest('.zbf-gallery-panel')?.querySelector('.zbf-gal-bar-left');
			if (!bar) return;
			const btn = batch = galEl(doc,'button');
			btn.className = 'zbf-toc-batch';
			btn.type = 'button';
			btn.textContent = (zh ? '补全 TOC' : 'Find TOCs') + ' · ' + models.length;
			btn.title = zh ? '检查当前筛选结果，跳过手选封面。再点一次停止。' : 'Check filtered items, skipping manual covers. Click again to stop.';
			btn.onclick = () => void complete(btn);
			bar.append(btn);
		},
		dispose() {
			running?.abort();
			batch?.remove();
			observer?.disconnect();
			for (const s of cards.values()) cancel(s);
			cards.clear();
		},
	};
}
