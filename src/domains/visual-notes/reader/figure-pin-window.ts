import { isChineseLocale } from '../../../kernel/locale.ts';
import { getHostReaders, openAttachmentReaderTab } from '../../../services/host/host-queries.ts';
import { sanitizeMarginDisplayText } from '../../../services/annotations/margin-text-sanitize.ts';
import {
	ensurePinStyles,
	localPathToFileUrl,
	PIN_STYLE_ID,
	type FigurePinOptions,
	type PinnedCardState,
} from './figure-pin-styles.ts';

export { localPathToFileUrl, type FigurePinOptions, type PinnedCardState };

const HTML_NS = 'http://www.w3.org/1999/xhtml';

interface ManagedPinEntry {
	readonly state: PinnedCardState;
	readonly doc: Document;
	readonly el: HTMLElement | null;
	readonly cleanup: () => void;
}

export class FigurePinManager {
	private readonly pins = new Map<string, ManagedPinEntry>();
	private nextSeq = 1;
	private topZIndex = 2147483638;

	getCount(): number { return this.pins.size; }
	getPinnedIds(): string[] { return [...this.pins.keys()]; }
	getState(id: string): PinnedCardState | null { return this.pins.get(id)?.state ?? null; }
	has(id: string): boolean { return this.pins.has(id); }

	pin(doc: Document, opts: FigurePinOptions): PinnedCardState | null {
		if (!doc) return null;
		this.pruneDisconnected();
		const id = opts.id || `zbf-pin-${this.nextSeq++}`;
		if (this.pins.has(id)) this.close(id);

		const offset = (this.pins.size % 6) * 26;
		const state: PinnedCardState = {
			id,
			title: opts.title || 'Pinned Figure',
			opacity: 1,
			collapsed: false,
			left: 48 + offset,
			top: 64 + offset,
		};
		const host = doc.body || doc.documentElement;
		if (!host || typeof doc.createElementNS !== 'function') {
			this.pins.set(id, { state, doc, el: null, cleanup: () => {} });
			return state;
		}

		ensurePinStyles(doc);
		const zh = isChineseLocale(doc);
		const accent = opts.color || '#3b63f6';
		const card = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		card.className = 'zbf-fig-pin';
		card.setAttribute('data-pin-id', id);
		card.style.setProperty?.('--zbf-pin-color', accent);
		card.style.left = `${state.left}px`;
		card.style.top = `${state.top}px`;
		card.style.zIndex = String(++this.topZIndex);

		const head = this.buildHeader(doc, id, state.title, accent, zh, opts.onNavigate);
		card.appendChild(head);
		card.appendChild(this.buildBody(doc, state.title, opts));
		host.appendChild(card);

		const cleanup = this.bindDrag(doc, card, head, state);
		this.pins.set(id, { state, doc, el: card, cleanup });
		return state;
	}

	toggleOpacity(id: string): number {
		const entry = this.pins.get(id);
		if (!entry) return 1;
		entry.state.opacity = entry.state.opacity >= 1 ? 0.75 : 1;
		if (entry.el) {
			entry.el.style.opacity = String(entry.state.opacity);
			entry.el.setAttribute('data-opacity', String(Math.round(entry.state.opacity * 100)));
		}
		return entry.state.opacity;
	}

	toggleCollapse(id: string): boolean {
		const entry = this.pins.get(id);
		if (!entry) return false;
		entry.state.collapsed = !entry.state.collapsed;
		if (entry.el) {
			if (entry.state.collapsed) entry.el.setAttribute('data-collapsed', 'true');
			else entry.el.removeAttribute('data-collapsed');
		}
		return entry.state.collapsed;
	}

	close(id: string): boolean {
		const entry = this.pins.get(id);
		if (!entry) return false;
		try { entry.cleanup(); } catch { /* ignore */ }
		entry.el?.remove?.();
		this.pins.delete(id);
		return true;
	}

	closeAll(): void {
		const docs = new Set<Document>();
		for (const [id, entry] of [...this.pins.entries()]) {
			docs.add(entry.doc);
			this.close(id);
		}
		for (const doc of docs) doc?.getElementById?.(PIN_STYLE_ID)?.remove?.();
	}

	pruneDisconnected(): void {
		for (const [id, entry] of [...this.pins.entries()]) {
			const win = entry.doc?.defaultView as any;
			if (win === null || win?.closed === true || entry.el?.isConnected === false) {
				this.close(id);
			}
		}
	}

	dispose(): void { this.closeAll(); }

	private buildHeader(doc: Document, id: string, title: string, accent: string, zh: boolean, onNavigate?: () => void): HTMLElement {
		const head = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		head.className = 'zbf-fig-pin-head';
		const dot = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		dot.className = 'zbf-fig-pin-dot';
		dot.style.backgroundColor = accent;
		const titleEl = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
		titleEl.className = 'zbf-fig-pin-title';
		titleEl.textContent = title;
		const actions = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		actions.className = 'zbf-fig-pin-actions';

		const opacityBtn = this.makeButton(doc, '100%', zh ? '切换透明度（100% / 75%）' : 'Toggle Opacity (100% / 75%)');
		opacityBtn.addEventListener('click', (ev) => { ev.stopPropagation(); opacityBtn.textContent = this.toggleOpacity(id) < 1 ? '75%' : '100%'; });
		const collapseBtn = this.makeButton(doc, '−', zh ? '折叠 / 展开' : 'Collapse / Expand');
		collapseBtn.addEventListener('click', (ev) => { ev.stopPropagation(); collapseBtn.textContent = this.toggleCollapse(id) ? '+' : '−'; });
		actions.appendChild(opacityBtn);
		actions.appendChild(collapseBtn);
		if (onNavigate) {
			const jumpBtn = this.makeButton(doc, '↗', zh ? '跳转回原页' : 'Jump Back to Page');
			jumpBtn.addEventListener('click', (ev) => { ev.stopPropagation(); try { onNavigate(); } catch { /* ignore */ } });
			actions.appendChild(jumpBtn);
		}
		const closeBtn = this.makeButton(doc, '×', zh ? '关闭悬浮窗' : 'Close Floating Pin');
		closeBtn.addEventListener('click', (ev) => { ev.stopPropagation(); this.close(id); });
		actions.appendChild(closeBtn);
		head.appendChild(dot);
		head.appendChild(titleEl);
		head.appendChild(actions);
		return head;
	}

	private buildBody(doc: Document, title: string, opts: FigurePinOptions): HTMLElement {
		const body = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		body.className = 'zbf-fig-pin-body';
		if (opts.imageUrl) {
			const img = doc.createElementNS(HTML_NS, 'img') as HTMLImageElement;
			img.className = 'zbf-fig-pin-img';
			img.src = opts.imageUrl;
			img.alt = title;
			img.addEventListener('error', () => { img.style.display = 'none'; });
			body.appendChild(img);
		}
		if (opts.quoteText) {
			const quote = doc.createElementNS(HTML_NS, 'blockquote') as HTMLElement;
			quote.className = 'zbf-fig-pin-quote';
			quote.textContent = opts.quoteText;
			body.appendChild(quote);
		}
		if (opts.commentText) {
			const comment = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			comment.className = 'zbf-fig-pin-comment';
			comment.textContent = opts.commentText;
			body.appendChild(comment);
		}
		return body;
	}

	private makeButton(doc: Document, text: string, title: string): HTMLButtonElement {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-fig-pin-btn';
		btn.textContent = text;
		btn.title = title;
		return btn;
	}

	private bindDrag(doc: Document, card: HTMLElement, handle: HTMLElement, state: PinnedCardState): () => void {
		const win = doc.defaultView;
		let dragging = false;
		let startX = 0;
		let startY = 0;
		let origLeft = state.left;
		let origTop = state.top;
		const bringToFront = () => { card.style.zIndex = String(++this.topZIndex); };
		const onMove = (ev: MouseEvent) => {
			if (!dragging) return;
			const maxX = Math.max(40, (win?.innerWidth || 1200) - 80);
			const maxY = Math.max(40, (win?.innerHeight || 800) - 48);
			state.left = Math.max(8, Math.min(maxX, origLeft + (ev.clientX - startX)));
			state.top = Math.max(8, Math.min(maxY, origTop + (ev.clientY - startY)));
			card.style.left = `${Math.round(state.left)}px`;
			card.style.top = `${Math.round(state.top)}px`;
		};
		const onUp = () => {
			dragging = false;
			win?.removeEventListener?.('mousemove', onMove);
			win?.removeEventListener?.('mouseup', onUp);
			win?.removeEventListener?.('blur', onUp);
		};
		const onDown = (ev: MouseEvent) => {
			if (ev.button !== 0 || (ev.target as HTMLElement | null)?.closest?.('button')) return;
			dragging = true;
			startX = ev.clientX;
			startY = ev.clientY;
			origLeft = state.left;
			origTop = state.top;
			bringToFront();
			win?.addEventListener?.('mousemove', onMove);
			win?.addEventListener?.('mouseup', onUp);
			win?.addEventListener?.('blur', onUp);
		};
		card.addEventListener('mousedown', bringToFront);
		handle.addEventListener('mousedown', onDown);
		return () => {
			card.removeEventListener('mousedown', bringToFront);
			handle.removeEventListener('mousedown', onDown);
			win?.removeEventListener?.('mousemove', onMove);
			win?.removeEventListener?.('mouseup', onUp);
			win?.removeEventListener?.('blur', onUp);
		};
	}
}

const defaultPinManager = new FigurePinManager();

function parseAnnotationPageIndex(ann: any): number {
	try {
		const raw = ann?.annotationPosition;
		const pos = typeof raw === 'string' ? JSON.parse(raw) : raw;
		const idx = Number(pos?.pageIndex);
		if (Number.isFinite(idx) && idx >= 0) return Math.floor(idx);
	} catch { /* ignore */ }
	const labelNum = Number(ann?.annotationPageLabel);
	return Number.isFinite(labelNum) && labelNum > 0 ? Math.floor(labelNum) - 1 : 0;
}

export async function pinAnnotationAsFloatingCard(
	doc: Document,
	ann: any,
	titleHint?: string,
	manager: FigurePinManager = defaultPinManager,
): Promise<boolean> {
	if (!doc || !ann) return false;
	const zotero = (globalThis as any).Zotero;
	const zh = isChineseLocale(doc);
	const annKey = String(ann.key || '').trim();
	const pageIndex = parseAnnotationPageIndex(ann);
	const pageLabel = String(ann.annotationPageLabel || pageIndex + 1);
	const quoteText = String(ann.annotationText || '').trim();
	const commentText = sanitizeMarginDisplayText(String(ann.annotationComment || '').trim());

	let imageUrl = '';
	if ((ann.annotationType === 'image' || ann.annotationType === 'ink') && typeof zotero?.Annotations?.getCacheImagePath === 'function') {
		try {
			const cachePath = zotero.Annotations.getCacheImagePath(ann);
			const exists = cachePath && (typeof zotero.Annotations.hasCacheImage === 'function'
				? await zotero.Annotations.hasCacheImage(ann)
				: (typeof (globalThis as any).IOUtils?.exists !== 'function' || await (globalThis as any).IOUtils.exists(cachePath)));
			if (exists && typeof cachePath === 'string' && cachePath.trim()) {
				imageUrl = (typeof zotero?.File?.generateDataURI === 'function'
					? await zotero.File.generateDataURI(cachePath, 'image/png').catch(() => '')
					: '') || localPathToFileUrl(cachePath);
			}
		} catch { /* ignore */ }
	}
	if (!imageUrl && !quoteText && !commentText) return false;

	const title = titleHint?.trim() || `${imageUrl ? (zh ? '图表对照' : 'Pinned Figure') : (zh ? '批注对照' : 'Pinned Note')} · P.${pageLabel}`;
	const attachmentID = Number(ann.parentItemID || ann.parentItem?.id || 0);
	const onNavigate = () => {
		const loc: Record<string, unknown> = annKey ? { pageIndex, annotationID: annKey } : { pageIndex };
		if (attachmentID > 0) {
			const existing = getHostReaders().find((r) => Number(r?.itemID) === attachmentID && !r._isTabClosed);
			if (existing && typeof existing.navigate === 'function') {
				try { existing.navigate(loc); return; } catch { /* fallback */ }
			}
			void openAttachmentReaderTab(attachmentID, loc);
		}
	};
	return Boolean(manager.pin(doc, {
		id: annKey ? `zbf-pin-${annKey}` : undefined,
		title,
		color: String(ann.annotationColor || '#3b63f6'),
		imageUrl: imageUrl || undefined,
		quoteText: quoteText || undefined,
		commentText: commentText || undefined,
		onNavigate: attachmentID > 0 ? onNavigate : undefined,
	}));
}
