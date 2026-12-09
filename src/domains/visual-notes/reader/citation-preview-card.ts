import { tLocale } from '../../../kernel/locale.ts';
import type { InspectorLookupCandidate } from '../../../kernel/domain-ports.ts';
import { formatMatchedItemSummary } from './citation-preview-extract.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const CITE_PREVIEW_STYLE_ID = 'zbf-cite-preview-style';
export const CITE_PREVIEW_CARD_ID = 'zbf-cite-preview-card';
const POPUP_PREVIEW_BTN_CLASS = 'zbf-popup-cite-preview-btn';

export function attachSelectionPopupCiteButton(
	chromeDoc: Document | null,
	ownerWin: (Window & { MutationObserver?: typeof MutationObserver }) | null,
	getSelectionInfo: (btn: HTMLButtonElement) => { rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>; text: string } | null,
	onTrigger: (rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>, selectedText: string) => void,
): () => void {
	if (!chromeDoc) return () => {};
	const Obs = ownerWin?.MutationObserver
		|| (globalThis as { MutationObserver?: typeof MutationObserver }).MutationObserver;
	const root = chromeDoc.body || chromeDoc.documentElement;
	if (!Obs || !root) return () => {};

	const decorate = () => {
		const popup = chromeDoc.querySelector?.('.selection-popup');
		if (!popup || popup.querySelector?.(`.${POPUP_PREVIEW_BTN_CLASS}`)) return;
		const row = popup.querySelector?.('.buttons') || popup;
		const btn = chromeDoc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = `button ${POPUP_PREVIEW_BTN_CLASS}`;
		btn.title = tLocale('预览引文并匹配本地文献库', 'Preview citation & match local library', chromeDoc);
		btn.textContent = tLocale('引文', 'Cite', chromeDoc);
		btn.style.cssText = 'font-size:11.5px;font-weight:600;padding:2px 7px;border-radius:5px;margin-inline-start:2px;cursor:pointer;';
		btn.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			const info = getSelectionInfo(btn);
			if (info) onTrigger(info.rect, info.text);
		});
		row.appendChild(btn);
	};

	decorate();
	let obs: MutationObserver | null = null;
	try {
		obs = new Obs(() => { decorate(); });
		obs.observe(root, { childList: true, subtree: true });
	} catch {
		obs = null;
	}
	return () => {
		obs?.disconnect();
		chromeDoc.querySelectorAll?.(`.${POPUP_PREVIEW_BTN_CLASS}`).forEach((el) => el.remove());
	};
}

const CARD_CSS = `
#${CITE_PREVIEW_CARD_ID}{position:fixed;z-index:2147483642;width:360px;min-width:260px;max-width:560px;min-height:110px;max-height:420px;display:flex;flex-direction:column;gap:8px;padding:11px 13px 13px;border-radius:10px;background:var(--material-background,#fff);color:var(--fill-primary,#0f172a);border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));box-shadow:0 14px 36px rgba(15,23,42,0.2);font-family:system-ui,"Microsoft YaHei UI",sans-serif;font-size:13px;line-height:1.45;box-sizing:border-box;overflow:hidden}
.zbf-cp-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.zbf-cp-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:600}
.zbf-cp-badge.is-matched{background:rgba(16,185,129,0.14);color:#047857}
.zbf-cp-badge.is-unmatched{background:rgba(100,116,139,0.12);color:var(--fill-secondary,#475569)}
.zbf-cp-badge.is-loading{background:rgba(59,130,246,0.12);color:#1d4ed8}
.zbf-cp-close{border:none;background:transparent;color:inherit;opacity:0.65;cursor:pointer;font-size:14px;line-height:1;padding:2px 5px;border-radius:4px}
.zbf-cp-close:hover{opacity:1;background:rgba(15,23,42,0.08)}
.zbf-cp-body{overflow-y:auto;display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-height:0}
.zbf-cp-title{font-weight:600;font-size:13.5px;color:var(--fill-primary,#0f172a);word-break:break-word}
.zbf-cp-meta{font-size:12px;color:var(--fill-secondary,#475569);word-break:break-word}
.zbf-cp-quote{font-size:12px;color:var(--fill-secondary,#475569);padding:6px 8px;border-radius:6px;background:var(--material-sidepane,rgba(248,250,252,0.9));border-left:2.5px solid rgba(59,130,246,0.45);word-break:break-word}
.zbf-cp-actions{display:flex;flex-wrap:wrap;gap:6px;padding-top:2px}
.zbf-cp-btn{border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:var(--material-sidepane,rgba(248,250,252,0.9));color:inherit;border-radius:6px;padding:3px 9px;font-size:12px;font-weight:500;cursor:pointer}
.zbf-cp-btn:hover{background:rgba(59,130,246,0.1);border-color:rgba(59,130,246,0.35)}
.zbf-cp-btn.is-primary{background:#2563eb;border-color:#2563eb;color:#fff}
.zbf-cp-btn.is-primary:hover{background:#1d4ed8}
.zbf-cp-resize{position:absolute;right:3px;bottom:3px;width:12px;height:12px;cursor:nwse-resize;opacity:0.45;background:linear-gradient(135deg,transparent 50%,currentColor 50%,currentColor 62%,transparent 62%,transparent 76%,currentColor 76%)}
.zbf-cp-resize:hover{opacity:0.85}
`;

export function ensureCitationPreviewStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(CITE_PREVIEW_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = CITE_PREVIEW_STYLE_ID;
	style.textContent = CARD_CSS;
	head.appendChild(style);
}

export interface CitationPreviewCardHandlers {
	readonly onOpenPdf: (itemID: number) => void;
	readonly onLocateLibrary: (itemID: number) => void;
	readonly onCopyCitation: (item: unknown) => void;
	readonly onCopyText: (text: string) => void;
	readonly onOpenLookup?: (query: string) => void;
}

export class CitationPreviewCard {
	private readonly doc: Document;
	private readonly handlers: CitationPreviewCardHandlers;
	private cardEl: HTMLElement | null = null;
	private activeResizeCleanup: (() => void) | null = null;
	private pointerInside = false;
	private widthPx = 360;
	private heightPx = 0;

	constructor(doc: Document, handlers: CitationPreviewCardHandlers) {
		this.doc = doc;
		this.handlers = handlers;
	}

	isPointerInside(): boolean {
		return this.pointerInside;
	}

	isOpen(): boolean {
		return Boolean(this.cardEl && this.cardEl.isConnected);
	}

	hide(): void {
		this.activeResizeCleanup?.();
		this.activeResizeCleanup = null;
		this.pointerInside = false;
		this.cardEl?.remove?.();
		this.cardEl = null;
	}

	showLoading(anchorRect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>, rawQuery: string): void {
		const card = this.ensureCard(anchorRect);
		card.textContent = '';
		const head = this.el('div', 'zbf-cp-head');
		const badge = this.el('span', 'zbf-cp-badge is-loading', tLocale('正在检索本地文献库…', 'Matching local library…', this.doc));
		head.append(badge, this.makeCloseBtn());
		const body = this.el('div', 'zbf-cp-body');
		if (rawQuery) {
			body.appendChild(this.el('div', 'zbf-cp-quote', rawQuery));
		}
		card.append(head, body, this.makeResizeHandle(card));
	}

	showResult(
		anchorRect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>,
		rawQuery: string,
		candidates: readonly InspectorLookupCandidate[],
	): void {
		const card = this.ensureCard(anchorRect);
		card.textContent = '';
		const top = candidates[0];
		const matched = Boolean(top && top.itemID > 0);

		const head = this.el('div', 'zbf-cp-head');
		const badge = this.el(
			'span',
			`zbf-cp-badge ${matched ? 'is-matched' : 'is-unmatched'}`,
			matched
				? tLocale('✓ 本地文献库已有', '✓ In Library', this.doc)
				: tLocale('未在本地库中找到', 'Not in Library', this.doc),
		);
		head.append(badge, this.makeCloseBtn());

		const body = this.el('div', 'zbf-cp-body');
		if (matched && top) {
			const summary = top.item ? formatMatchedItemSummary(top.item) : { title: top.title, authorsYear: '', venue: '', doi: '' };
			body.appendChild(this.el('div', 'zbf-cp-title', summary.title || top.title));
			const metaParts = [summary.authorsYear, summary.venue, summary.doi ? `DOI: ${summary.doi}` : ''].filter(Boolean);
			if (metaParts.length) {
				body.appendChild(this.el('div', 'zbf-cp-meta', metaParts.join(' · ')));
			}
		}
		if (rawQuery) {
			body.appendChild(this.el('div', 'zbf-cp-quote', rawQuery));
		}

		const actions = this.el('div', 'zbf-cp-actions');
		if (matched && top) {
			const openBtn = this.makeActionBtn(tLocale('打开阅读', 'Open PDF', this.doc), true, () => {
				this.handlers.onOpenPdf(top.itemID);
				this.hide();
			});
			const locateBtn = this.makeActionBtn(tLocale('在库中定位', 'Show in Library', this.doc), false, () => {
				this.handlers.onLocateLibrary(top.itemID);
				this.hide();
			});
			actions.append(openBtn, locateBtn);
			if (top.item) {
				actions.append(this.makeActionBtn(tLocale('复制引文', 'Copy Citation', this.doc), false, () => {
					this.handlers.onCopyCitation(top.item);
				}));
			}
		} else if (rawQuery) {
			actions.append(this.makeActionBtn(tLocale('复制文本', 'Copy Text', this.doc), false, () => {
				this.handlers.onCopyText(rawQuery);
			}));
			if (this.handlers.onOpenLookup) {
				actions.append(this.makeActionBtn(tLocale('在右侧反查面板中查找', 'Find in Lookup Panel', this.doc), true, () => {
					this.handlers.onOpenLookup?.(rawQuery);
					this.hide();
				}));
			}
		}

		card.append(head, body, actions, this.makeResizeHandle(card));
		this.positionCard(card, anchorRect);
	}

	private ensureCard(anchorRect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>): HTMLElement {
		ensureCitationPreviewStyles(this.doc);
		let card = this.doc.getElementById?.(CITE_PREVIEW_CARD_ID) as HTMLElement | null;
		if (!card) {
			card = this.doc.createElementNS(HTML_NS, 'div') as HTMLElement;
			card.id = CITE_PREVIEW_CARD_ID;
			card.addEventListener('mouseenter', () => { this.pointerInside = true; });
			card.addEventListener('mouseleave', () => { this.pointerInside = false; });
			(this.doc.body || this.doc.documentElement)?.appendChild(card);
		}
		card.style.width = `${this.widthPx}px`;
		if (this.heightPx > 0) card.style.height = `${this.heightPx}px`;
		this.cardEl = card;
		this.positionCard(card, anchorRect);
		return card;
	}

	private positionCard(card: HTMLElement, anchorRect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>): void {
		const viewW = this.doc.defaultView?.innerWidth || 1000;
		const viewH = this.doc.defaultView?.innerHeight || 720;
		const left = Math.max(10, Math.min(anchorRect.left, viewW - this.widthPx - 12));
		const preferBelow = anchorRect.bottom + 180 <= viewH;
		const top = preferBelow ? anchorRect.bottom + 6 : Math.max(10, anchorRect.top - 180);
		card.style.left = `${Math.round(left)}px`;
		card.style.top = `${Math.round(top)}px`;
	}

	private el(tag: string, className: string, text?: string): HTMLElement {
		const node = this.doc.createElementNS(HTML_NS, tag) as HTMLElement;
		node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}

	private makeCloseBtn(): HTMLButtonElement {
		const btn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-cp-close';
		btn.textContent = '✕';
		btn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			this.hide();
		});
		return btn;
	}

	private makeActionBtn(label: string, primary: boolean, onClick: () => void): HTMLButtonElement {
		const btn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = primary ? 'zbf-cp-btn is-primary' : 'zbf-cp-btn';
		btn.textContent = label;
		btn.addEventListener('click', (ev) => {
			ev.stopPropagation();
			onClick();
		});
		return btn;
	}

	private makeResizeHandle(card: HTMLElement): HTMLElement {
		const handle = this.el('div', 'zbf-cp-resize');
		handle.addEventListener('mousedown', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			const startX = ev.clientX;
			const startY = ev.clientY;
			const rect = card.getBoundingClientRect();
			const startW = rect.width || this.widthPx;
			const startH = rect.height || 160;
			const onMove = (me: MouseEvent) => {
				this.widthPx = Math.max(260, Math.min(560, Math.round(startW + (me.clientX - startX))));
				this.heightPx = Math.max(120, Math.min(420, Math.round(startH + (me.clientY - startY))));
				card.style.width = `${this.widthPx}px`;
				card.style.height = `${this.heightPx}px`;
			};
			const onUp = () => {
				this.doc.removeEventListener('mousemove', onMove, true);
				this.doc.removeEventListener('mouseup', onUp, true);
				this.doc.defaultView?.removeEventListener?.('blur', onUp);
				if (this.activeResizeCleanup === onUp) this.activeResizeCleanup = null;
			};
			this.activeResizeCleanup?.();
			this.activeResizeCleanup = onUp;
			this.doc.addEventListener('mousemove', onMove, true);
			this.doc.addEventListener('mouseup', onUp, true);
			this.doc.defaultView?.addEventListener?.('blur', onUp);
		});
		return handle;
	}
}
