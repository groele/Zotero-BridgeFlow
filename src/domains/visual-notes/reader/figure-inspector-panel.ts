import { tLocale } from '../../../kernel/locale.ts';
import type { PdfFigureEntry } from './figure-index-extract.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const FIG_INSPECTOR_STYLE_ID = 'zbf-fig-inspector-style';
export const FIG_INSPECTOR_PANEL_ID = 'zbf-fig-inspector-panel';

const PANEL_CSS = `
#${FIG_INSPECTOR_PANEL_ID}{position:fixed;top:14px;left:14px;z-index:2147483641;width:320px;max-width:calc(100vw - 24px);max-height:min(480px,74vh);display:flex;flex-direction:column;gap:8px;padding:11px 12px;border-radius:10px;background:var(--material-background,#fff);color:var(--fill-primary,#0f172a);border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));box-shadow:0 14px 36px rgba(15,23,42,0.2);font-family:system-ui,"Microsoft YaHei UI",sans-serif;font-size:12.5px;box-sizing:border-box}
.zbf-fi-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.zbf-fi-title{font-weight:600;font-size:13.5px}
.zbf-fi-close,.zbf-fi-back{border:1px solid var(--fill-quinary,rgba(15,23,42,0.14));background:var(--material-sidepane,rgba(248,250,252,0.9));color:inherit;border-radius:6px;padding:2px 8px;font-size:11.5px;cursor:pointer}
.zbf-fi-close:hover,.zbf-fi-back:hover{background:rgba(59,130,246,0.1)}
.zbf-fi-controls{display:flex;align-items:center;gap:6px}
.zbf-fi-search{flex:1 1 auto;min-width:0;padding:4px 8px;border-radius:6px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:transparent;color:inherit;font-size:12px}
.zbf-fi-tabs{display:flex;gap:4px}
.zbf-fi-tab{border:1px solid var(--fill-quinary,rgba(15,23,42,0.14));background:transparent;color:inherit;border-radius:999px;padding:2px 9px;font-size:11.5px;cursor:pointer}
.zbf-fi-tab.is-active{background:#2563eb;border-color:#2563eb;color:#fff}
.zbf-fi-list{overflow-y:auto;display:flex;flex-direction:column;gap:5px;min-height:48px}
.zbf-fi-item{text-align:left;padding:7px 9px;border-radius:8px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.11));background:var(--material-sidepane,rgba(248,250,252,0.85));color:inherit;cursor:pointer;display:flex;flex-direction:column;gap:3px}
.zbf-fi-item:hover{border-color:rgba(59,130,246,0.45);background:rgba(59,130,246,0.08)}
.zbf-fi-item-top{display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:600;font-size:12.5px}
.zbf-fi-page{font-size:11px;opacity:0.68;font-weight:500}
.zbf-fi-cap{font-size:11.5px;opacity:0.82;line-height:1.38;word-break:break-word}
.zbf-fi-empty{padding:14px 8px;text-align:center;opacity:0.68;font-size:12px}
`;

export function ensureFigureInspectorStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head || doc.getElementById?.(FIG_INSPECTOR_STYLE_ID)) return;
	const style = doc.createElementNS(HTML_NS, 'style');
	style.id = FIG_INSPECTOR_STYLE_ID;
	style.textContent = PANEL_CSS;
	head.appendChild(style);
}

export class FigureInspectorPanel {
	private readonly doc: Document;
	private readonly onJump: (entry: PdfFigureEntry) => void;
	private readonly onBack: () => void;
	private readonly onClose?: () => void;
	private panelEl: HTMLElement | null = null;
	private entries: readonly PdfFigureEntry[] = [];
	private filterKind: 'all' | 'figure' | 'table' = 'all';
	private searchText = '';
	private canReturn = false;

	constructor(doc: Document, opts: { onJump: (entry: PdfFigureEntry) => void; onBack: () => void; onClose?: () => void }) {
		this.doc = doc;
		this.onJump = opts.onJump;
		this.onBack = opts.onBack;
		this.onClose = opts.onClose;
	}

	isOpen(): boolean {
		return Boolean(this.panelEl && this.panelEl.isConnected);
	}

	setCanReturn(canReturn: boolean): void {
		this.canReturn = canReturn;
		const backBtn = this.panelEl?.querySelector?.('.zbf-fi-back') as HTMLButtonElement | null;
		if (backBtn) backBtn.hidden = !canReturn;
	}

	showLoading(): void {
		const panel = this.ensurePanel();
		const list = panel.querySelector?.('.zbf-fi-list') as HTMLElement | null;
		if (list) {
			list.textContent = '';
			list.appendChild(this.el('div', 'zbf-fi-empty', tLocale('正在扫描图表题注…', 'Scanning figures & tables…', this.doc)));
		}
	}

	setEntries(entries: readonly PdfFigureEntry[]): void {
		this.entries = entries;
		this.renderList();
	}

	hide(): void {
		const wasOpen = this.isOpen();
		this.panelEl?.remove?.();
		this.panelEl = null;
		if (wasOpen) this.onClose?.();
	}

	private ensurePanel(): HTMLElement {
		ensureFigureInspectorStyles(this.doc);
		let panel = this.doc.getElementById?.(FIG_INSPECTOR_PANEL_ID) as HTMLElement | null;
		if (panel) {
			this.panelEl = panel;
			return panel;
		}
		panel = this.doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		panel.id = FIG_INSPECTOR_PANEL_ID;

		const head = this.el('div', 'zbf-fi-head');
		const title = this.el('div', 'zbf-fi-title', tLocale('图表目录', 'Figures & Tables', this.doc));
		const headBtns = this.el('div', 'zbf-fi-controls');

		const backBtn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		backBtn.type = 'button';
		backBtn.className = 'zbf-fi-back';
		backBtn.textContent = tLocale('← 返回阅读位置', '← Back', this.doc);
		backBtn.hidden = !this.canReturn;
		backBtn.addEventListener('click', () => { this.onBack(); });

		const closeBtn = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		closeBtn.type = 'button';
		closeBtn.className = 'zbf-fi-close';
		closeBtn.textContent = '✕';
		closeBtn.addEventListener('click', () => { this.hide(); });
		headBtns.append(backBtn, closeBtn);
		head.append(title, headBtns);

		const controls = this.el('div', 'zbf-fi-controls');
		const search = this.doc.createElementNS(HTML_NS, 'input') as HTMLInputElement;
		search.type = 'text';
		search.className = 'zbf-fi-search';
		search.placeholder = tLocale('筛选图表编号或关键词…', 'Filter figure/table or keyword…', this.doc);
		search.addEventListener('input', () => {
			this.searchText = search.value.trim().toLowerCase();
			this.renderList();
		});
		controls.appendChild(search);

		const tabs = this.el('div', 'zbf-fi-tabs');
		const tabSpecs: ReadonlyArray<{ kind: 'all' | 'figure' | 'table'; label: string }> = [
			{ kind: 'all', label: tLocale('全部', 'All', this.doc) },
			{ kind: 'figure', label: tLocale('插图', 'Figures', this.doc) },
			{ kind: 'table', label: tLocale('表格', 'Tables', this.doc) },
		];
		for (const spec of tabSpecs) {
			const tb = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			tb.type = 'button';
			tb.className = `zbf-fi-tab${this.filterKind === spec.kind ? ' is-active' : ''}`;
			tb.textContent = spec.label;
			tb.addEventListener('click', () => {
				this.filterKind = spec.kind;
				tabs.querySelectorAll?.('.zbf-fi-tab').forEach((b) => b.classList?.remove?.('is-active'));
				tb.classList.add('is-active');
				this.renderList();
			});
			tabs.appendChild(tb);
		}

		const list = this.el('div', 'zbf-fi-list');
		panel.append(head, controls, tabs, list);
		(this.doc.body || this.doc.documentElement)?.appendChild(panel);
		this.panelEl = panel;
		return panel;
	}

	private renderList(): void {
		const panel = this.ensurePanel();
		const list = panel.querySelector?.('.zbf-fi-list') as HTMLElement | null;
		if (!list) return;
		list.textContent = '';

		const filtered = this.entries.filter((e) => {
			if (this.filterKind !== 'all' && e.kind !== this.filterKind) return false;
			if (!this.searchText) return true;
			return `${e.label} ${e.caption}`.toLowerCase().includes(this.searchText);
		});

		if (!filtered.length) {
			list.appendChild(this.el('div', 'zbf-fi-empty', tLocale('未检测到匹配的图表题注', 'No matching figure or table captions found', this.doc)));
			return;
		}

		for (const entry of filtered) {
			const row = this.doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			row.type = 'button';
			row.className = 'zbf-fi-item';
			const top = this.el('div', 'zbf-fi-item-top');
			top.append(
				this.el('span', '', entry.label),
				this.el('span', 'zbf-fi-page', `P.${entry.pageNumber}`),
			);
			row.appendChild(top);
			if (entry.caption) row.appendChild(this.el('div', 'zbf-fi-cap', entry.caption));
			row.addEventListener('click', () => { this.onJump(entry); });
			list.appendChild(row);
		}
	}

	private el(tag: string, className: string, text?: string): HTMLElement {
		const node = this.doc.createElementNS(HTML_NS, tag) as HTMLElement;
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}
}
