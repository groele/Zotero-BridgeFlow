import { getHostReaders, openAttachmentReaderTab } from '../../../services/host/host-queries.ts';
import { sanitizeMarginDisplayText } from '../../../services/annotations/margin-text-sanitize.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const PIN_STYLE_ID = 'zbf-figure-pin-style';

const FIGURE_PIN_CSS = [
	'.zbf-fig-pin{position:fixed;z-index:2147483638;width:340px;min-width:220px;min-height:110px;max-width:82vw;max-height:82vh;resize:both;overflow:hidden;display:flex;flex-direction:column;border-radius:10px;border:1px solid light-dark(rgba(15,23,42,0.16),rgba(148,163,184,0.28));background:light-dark(rgba(255,255,255,0.98),rgba(22,29,42,0.98));color:light-dark(#18202c,#e5ecf6);box-shadow:0 14px 36px light-dark(rgba(15,23,42,0.18),rgba(0,0,0,0.5));font-family:system-ui,-apple-system,"Microsoft YaHei UI",sans-serif;font-size:12.5px;line-height:1.48;box-sizing:border-box;}',
	'.zbf-fig-pin[data-collapsed="true"]{height:auto!important;min-height:0!important;resize:none;}',
	'.zbf-fig-pin[data-collapsed="true"] .zbf-fig-pin-body{display:none;}',
	'.zbf-fig-pin-head{display:flex;align-items:center;gap:6px;padding:6px 8px 6px 10px;cursor:move;user-select:none;background:light-dark(rgba(15,23,42,0.045),rgba(255,255,255,0.06));border-bottom:1px solid light-dark(rgba(15,23,42,0.08),rgba(148,163,184,0.16));flex:none;}',
	'.zbf-fig-pin-dot{width:8px;height:8px;border-radius:50%;flex:none;}',
	'.zbf-fig-pin-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
	'.zbf-fig-pin-actions{display:inline-flex;align-items:center;gap:2px;flex:none;}',
	'.zbf-fig-pin-btn{border:0;border-radius:5px;padding:2px 5px;min-width:22px;height:22px;background:transparent;color:light-dark(#475569,#cbd5e1);font-size:11px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}',
	'.zbf-fig-pin-btn:hover{background:light-dark(rgba(59,99,246,0.12),rgba(108,142,255,0.22));color:light-dark(#2563eb,#93c5fd);}',
	'.zbf-fig-pin-body{flex:1 1 auto;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px;}',
	'.zbf-fig-pin-img{display:block;width:100%;height:auto;border-radius:6px;border:1px solid light-dark(rgba(15,23,42,0.08),rgba(148,163,184,0.16));background:#ffffff;}',
	'.zbf-fig-pin-quote{margin:0;padding:6px 9px;border-inline-start:3px solid var(--zbf-pin-color,#3b63f6);background:light-dark(rgba(15,23,42,0.035),rgba(255,255,255,0.05));border-radius:4px;white-space:pre-wrap;word-break:break-word;}',
	'.zbf-fig-pin-comment{white-space:pre-wrap;word-break:break-word;color:light-dark(#334155,#cbd5e1);}',
].join('\n');

export interface FigurePinOptions {
	readonly id?: string;
	readonly title: string;
	readonly color?: string;
	readonly imageUrl?: string;
	readonly quoteText?: string;
	readonly commentText?: string;
	readonly onNavigate?: () => void;
}

export interface PinnedCardState {
	readonly id: string;
	readonly title: string;
	opacity: number;
	collapsed: boolean;
	left: number;
	top: number;
}

interface ManagedPinEntry {
	readonly state: PinnedCardState;
	readonly doc: Document;
	readonly el: HTMLElement | null;
	readonly cleanup: () => void;
}

export function localPathToFileUrl(rawPath: string): string {
	const trimmed = String(rawPath || '').trim();
	if (!trimmed) return '';
	if (/^file:\/\//i.test(trimmed)) return trimmed;
	try {
		const pathUtils = (globalThis as any).PathUtils;
		if (typeof pathUtils?.toFileURI === 'function') return String(pathUtils.toFileURI(trimmed));
	} catch { /* fallback below */ }
	const encoded = trimmed
		.replace(/\\/g, '/')
		.split('/')
		.map((seg, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
		.join('/');
	return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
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

		this.ensureStyles(doc);
		const zh = Boolean((globalThis as any).Zotero?.locale?.startsWith?.('zh'));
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
			if (!win || win.closed || (entry.el && !entry.el.isConnected)) {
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

	private ensureStyles(doc: Document): void {
		const head = doc.head || doc.documentElement;
		if (!head) return;
		const existing = doc.getElementById?.(PIN_STYLE_ID);
		if (existing) {
			if (existing.textContent !== FIGURE_PIN_CSS) existing.textContent = FIGURE_PIN_CSS;
			return;
		}
		const styleEl = doc.createElementNS(HTML_NS, 'style');
		styleEl.id = PIN_STYLE_ID;
		styleEl.textContent = FIGURE_PIN_CSS;
		head.appendChild(styleEl);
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
		};
		card.addEventListener('mousedown', bringToFront);
		handle.addEventListener('mousedown', onDown);
		return () => {
			card.removeEventListener('mousedown', bringToFront);
			handle.removeEventListener('mousedown', onDown);
			win?.removeEventListener?.('mousemove', onMove);
			win?.removeEventListener?.('mouseup', onUp);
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
	const zh = Boolean(zotero?.locale?.startsWith?.('zh'));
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
