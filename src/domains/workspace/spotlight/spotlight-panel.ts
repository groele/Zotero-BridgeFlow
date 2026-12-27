import { isLibraryRecord } from '../../../services/host/library-tabs.ts';
import { tLocale } from '../../../kernel/locale.ts';
import { getHostTabs, getReaderPrimaryDocument } from '../../../services/host/index.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import type { WorkspaceSpotlightEngine } from './spotlight-engine.ts';
import { createWorkspaceIcon } from '../workspace-icons.ts';
import { extractSpotlightHighlightTokens, renderSpotlightOptionRow } from './spotlight-row-renderer.ts';
import { partitionSections } from './spotlight-sections.ts';
import { isProjectNavigation } from './project-evidence.ts';
import { spotlightPanelText, spotlightPlaceholder } from './spotlight-panel-text.ts';

export class WorkspaceSpotlightPanel {
	private readonly win: Window;
	private readonly doc: Document;
	private readonly engine: WorkspaceSpotlightEngine;
	private panelEl: HTMLElement | null = null;
	private inputEl: HTMLInputElement | null = null;
	private listEl: HTMLElement | null = null;
	private results: SpotlightItemResult[] = [];
	private activeIndex = 0;
	private rows: HTMLElement[] = [];
	private timer = 0;
	private pendingSearch?: AbortController;
	private readonly detachEvidence?: () => void;
	private unobserveEvidence?: () => void;
	private readerDismissCleanups: Array<() => void> = [];
	private readonly dismissOutside = (event: Event) => {
		if (this.panelEl && !event.composedPath().includes(this.panelEl)
			&& !event.composedPath().some(node => (node as Element).getAttribute?.('data-action') === 'search')) this.close();
	};
	private readonly onResize = () => {
		if (this.isOpen()) this.positionNearAnchor();
	};
	private scheduleResults(delay: number): void {
		this.pendingSearch?.abort();
		this.win.clearTimeout(this.timer);
		this.timer = this.win.setTimeout(() => {
			this.timer = 0;
			if (this.inputEl) this.renderResults(this.inputEl.value);
		}, delay);
	}
	private readonly collapsedSections = new Set<string>(['groups']);

	constructor(win: Window, engine: WorkspaceSpotlightEngine) {
		this.win = win;
		this.doc = win.document;
		this.engine = engine;
		this.detachEvidence = engine.evidence?.attach(win, query => {
			this.activeIndex = 0;
			this.open(query);
			this.inputEl?.setSelectionRange?.(1, query.length);
		});
	}

	isOpen(): boolean {
		return Boolean(this.panelEl?.isConnected);
	}

	open(initialQuery = '', anchor?: HTMLElement | null): void {
		if (this.isOpen()) {
			if (this.inputEl && initialQuery) {
				this.inputEl.value = initialQuery;
				this.panelEl?.querySelector('.zbf-spot-clear')?.removeAttribute('hidden');
				this.renderResults(initialQuery);
			}
			this.positionNearAnchor(anchor);
			this.inputEl?.focus();
			return;
		}

		const host = this.doc.documentElement || this.doc.body;
		if (!host) return;

		const panel = createWorkspaceElement(this.doc, 'div');
		panel.id = 'zbf-spotlight-panel';

		const inputWrap = createWorkspaceElement(this.doc, 'div');
		inputWrap.className = 'zbf-spot-input-wrap';
		inputWrap.appendChild(createWorkspaceIcon(this.doc, 'search', 14));

		const input = createWorkspaceElement(this.doc, 'input') as HTMLInputElement;
		input.id = 'zbf-spotlight-input';
		input.type = 'text';
		input.inputMode = 'search';
		input.setAttribute('role', 'combobox');
		input.setAttribute('aria-expanded', 'true');
		input.setAttribute('aria-controls', 'zbf-spotlight-list');
		input.placeholder = spotlightPlaceholder(this.engine, this.win);
		input.value = initialQuery;
		const clearBtn = createWorkspaceElement(this.doc, 'button') as HTMLButtonElement;
		clearBtn.type = 'button';
		clearBtn.className = 'zbf-spot-clear';
		clearBtn.textContent = '✕';
		clearBtn.title = tLocale('清空搜索', 'Clear search', this.doc);
		clearBtn.hidden = !initialQuery;
		clearBtn.addEventListener('click', () => {
			input.value = '';
			clearBtn.hidden = true;
			this.activeIndex = 0;
			this.renderResults('');
			input.focus();
		});
		input.addEventListener('input', () => {
			clearBtn.hidden = !input.value;
			this.activeIndex = 0;
			this.scheduleResults(75);
		});
		panel.addEventListener('keydown', (e) => this.handleKeydown(e as KeyboardEvent));
		inputWrap.append(input, clearBtn);

		const list = createWorkspaceElement(this.doc, 'div');
		list.id = 'zbf-spotlight-list';
		list.setAttribute('role', 'listbox');

		const footer = createWorkspaceElement(this.doc, 'div');
		footer.className = 'zbf-spot-footer';
		footer.textContent = spotlightPanelText(this.engine, this.win, initialQuery).footer;
		panel.append(inputWrap, list, footer);
		host.appendChild(panel);

		this.panelEl = panel;
		this.inputEl = input;
		this.listEl = list;
		this.positionNearAnchor(anchor);
		input.focus();
		if (/^[/@#>?]$/.test(initialQuery)) input.setSelectionRange?.(1, 1);
		else input.select();
		this.unobserveEvidence = this.engine.evidence?.observe(() => {
			input.placeholder = spotlightPlaceholder(this.engine, this.win);
			if (input.value.trim().startsWith('?') && !this.engine.evidence.enabled()) this.close();
			else this.renderResults(input.value);
		});
		this.doc.addEventListener('pointerdown', this.dismissOutside, true);
		const readerDismiss = () => { if (this.isOpen()) this.close(); };
		const readerApi = (globalThis as { Zotero?: { Reader?: { getByTabID?: (id: string) => unknown } } }).Zotero?.Reader;
		for (const tab of getHostTabs(this.win)) {
			if (!tab?.id || isLibraryRecord(tab)) continue;
			try {
				const rDoc = getReaderPrimaryDocument(readerApi?.getByTabID?.(tab.id));
				if (rDoc && rDoc !== this.doc) {
					rDoc.addEventListener('pointerdown', readerDismiss, true);
					this.readerDismissCleanups.push(() => { try { rDoc.removeEventListener('pointerdown', readerDismiss, true); } catch { /* ignore */ } });
				}
			} catch { /* ignore */ }
		}
		this.win.addEventListener?.('resize', this.onResize);
		this.scheduleResults(16);
	}

	toggle(anchor?: HTMLElement | null): void {
		if (this.isOpen()) this.close();
		else this.open('', anchor);
	}

	close(): void {
		this.pendingSearch?.abort();
		this.unobserveEvidence?.();
		this.unobserveEvidence = undefined;
		this.engine.annotationCache?.clear();
		this.doc.removeEventListener('pointerdown', this.dismissOutside, true);
		for (const fn of this.readerDismissCleanups) fn();
		this.readerDismissCleanups = [];
		this.win.removeEventListener?.('resize', this.onResize);
		this.win.clearTimeout(this.timer);
		this.panelEl?.remove();
		this.panelEl = null;
		this.inputEl = null;
		this.activeIndex = 0;
		this.timer = 0;
		this.listEl = null;
		this.results = [];
		this.rows = [];
	}

	destroy(): void {
		this.close();
		this.detachEvidence?.();
	}

	private positionNearAnchor(explicitAnchor?: HTMLElement | null): void {
		if (!this.panelEl) return;
		const anchor = explicitAnchor
			|| (this.doc.querySelector('#zbf-toolbar-actions [data-action="search"]') as HTMLElement | null)
			|| (this.doc.getElementById('zbf-toolbar-actions') as HTMLElement | null);
		const winW = this.win.innerWidth || 1200;
		const winH = this.win.innerHeight || 800;
		const panelW = Math.min(520, winW - 24);
		this.panelEl.style.width = `${panelW}px`;

		let top = 44;
		let left = Math.max(12, Math.round(winW - panelW - 16));
		if (anchor && typeof anchor.getBoundingClientRect === 'function') {
			const rect = anchor.getBoundingClientRect();
			if (rect.width > 0 || rect.height > 0) {
				top = Math.max(8, Math.min(Math.round(rect.bottom + 6), Math.max(8, winH - 220)));
				left = Math.max(12, Math.min(Math.round(rect.right - panelW), winW - panelW - 12));
			}
		}
		this.panelEl.style.top = `${top}px`;
		this.panelEl.style.left = `${left}px`;
		if (this.listEl) this.listEl.style.maxHeight = `${Math.max(52, Math.min(440, winH - top - 116))}px`;
	}

	private async renderResults(rawQuery: string, page = 1): Promise<void> {
		if (!this.listEl) return;
		this.pendingSearch?.abort();
		const task = new ((this.win as Window & typeof globalThis).AbortController ?? globalThis.AbortController)();
		this.pendingSearch = task;
		let all: SpotlightItemResult[];
		if (rawQuery.trim().startsWith('@') && this.engine.queryAnnotations) {
			this.results = [];
			this.rows = [];
			this.syncAccessibleSelection();
			this.listEl.textContent = tLocale('正在检索批注…', 'Searching annotations…', this.doc);
			try {
				all = await this.engine.queryAnnotations(rawQuery, this.win, page, task.signal);
			} catch {
				if (!task.signal.aborted) this.listEl.textContent = tLocale('批注检索失败，请重试', 'Annotation search failed. Try again.', this.doc);
				return;
			}
			if (task.signal.aborted || this.inputEl?.value !== rawQuery) return;
		} else all = this.engine.query(rawQuery, this.win, page);
		const fragment = this.doc.createDocumentFragment();
		const view = spotlightPanelText(this.engine, this.win, rawQuery);
		const foot = this.panelEl?.querySelector?.('.zbf-spot-footer');
		if (foot) foot.textContent = view.footer;
		const limit = this.engine.pageSize * page;
		const more = (view.evidence || rawQuery.trim().startsWith('@')) && all.length > limit;
		if (more) all.pop();
		const hasQuery = rawQuery.trim().length > 0;
		const sections = partitionSections(this.doc, all);

		if (!sections.length) {
			this.results = [];
			this.rows = [];
			this.syncAccessibleSelection();
			const empty = createWorkspaceElement(this.doc, 'div');
			empty.className = 'zbf-spotlight-empty';
			empty.textContent = view.empty;
			this.listEl.replaceChildren(empty);
			return;
		}

		const visible: SpotlightItemResult[] = [];
		const tokens = extractSpotlightHighlightTokens(rawQuery);
		this.rows = [];
		let rowIdx = 0;

		for (const sec of sections) {
			const collapsed = !hasQuery && this.collapsedSections.has(sec.key);
			const secHead = createWorkspaceElement(this.doc, 'div');
			secHead.className = 'zbf-spot-sec-head';
			secHead.setAttribute('data-collapsed', collapsed ? 'true' : 'false');
			const secTitle = createWorkspaceElement(this.doc, 'span');
			secTitle.textContent = (view.title || sec.title) + '  (' + sec.items.length + (more ? '+' : '') + ')';
			const secArrow = createWorkspaceElement(this.doc, 'span');
			secArrow.className = 'zbf-spot-sec-arrow';
			secArrow.textContent = view.evidence ? tLocale('切换项目 ??', 'Switch project ??', this.doc) : collapsed ? '▸' : '▾';
			if (view.evidence) {
				secTitle.title = view.title;
				Object.assign(secTitle.style, { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' });
				secArrow.style.flexShrink = '0';
			}
			secHead.append(secTitle, secArrow);
			secHead.addEventListener('click', () => {
				if (view.evidence) { this.activeIndex = 0; this.open('??'); return; }
				if (this.collapsedSections.has(sec.key)) this.collapsedSections.delete(sec.key);
				else this.collapsedSections.add(sec.key);
				this.renderResults(this.inputEl?.value || '');
			});
			fragment.appendChild(secHead);

			if (collapsed) continue;
			for (const item of sec.items) {
				const idx = rowIdx++;
				visible.push(item);
				const row = renderSpotlightOptionRow({
					doc: this.doc,
					item,
					idx,
					tokens,
					onHover: (i) => this.setActive(i, false),
					onSelect: (picked) => { if (!task.signal.aborted) this.activate(picked); },
				});
				fragment.appendChild(row);
				this.rows.push(row);
			}
		}
		if (more) {
			const next = createWorkspaceElement(this.doc, 'button');
			next.textContent = view.evidence ? tLocale('加载更多', 'Load more', this.doc) : tLocale('已开标签 · 加载更多', 'Open tabs · Load more', this.doc);
			next.onclick = () => { if (!task.signal.aborted) this.renderResults(rawQuery, page + 1); };
			fragment.appendChild(next);
		}
		this.listEl.replaceChildren(fragment);
		this.results = visible;
		this.activeIndex = Math.min(this.activeIndex, Math.max(0, this.results.length - 1));
		this.rows[this.activeIndex]?.classList.add('active');
		this.syncAccessibleSelection();
	}

	private setActive(idx: number, scroll = true): void {
		if (!this.results.length || !this.listEl) return;
		const next = (idx + this.results.length) % this.results.length;
		if (next !== this.activeIndex) {
			this.rows[this.activeIndex]?.classList.remove('active');
			this.rows[next]?.classList.add('active');
			this.activeIndex = next;
		}
		this.syncAccessibleSelection();
		if (scroll) this.rows[next]?.scrollIntoView?.({ block: 'nearest' });
	}

	private syncAccessibleSelection(): void {
		const row = this.rows[this.activeIndex];
		if (row) this.inputEl?.setAttribute('aria-activedescendant', row.id);
		else this.inputEl?.removeAttribute('aria-activedescendant');
	}

	private activate(picked: SpotlightItemResult, e?: KeyboardEvent): void {
		if (e?.altKey && picked.id?.startsWith('evidence:') && !picked.secondaryActions?.copyCitation) {
			this.win.alert(tLocale('此记录没有可核验的原文摘录。', 'No verifiable source excerpt is available.', this.doc));
			return;
		}
		const fn = (e?.ctrlKey || e?.metaKey) && picked.secondaryActions?.citeWord
			? picked.secondaryActions.citeWord
			: (e?.altKey && picked.secondaryActions?.copyCitation ? picked.secondaryActions.copyCitation : picked.action);
		if (!picked.id || !isProjectNavigation(picked)) this.close();
		try { void Promise.resolve(fn()).catch((err) => { (globalThis as any).Zotero?.logError?.(err); }); }
		catch (err) { (globalThis as any).Zotero?.logError?.(err); }
	}

	private handleKeydown(e: KeyboardEvent): void {
		if (e.isComposing || e.keyCode === 229) return;
		if (this.timer && this.inputEl && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
			this.win.clearTimeout(this.timer);
			this.timer = 0;
			this.renderResults(this.inputEl.value);
		}
		if (e.key === 'Escape') {
			e.preventDefault();
			this.close();
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			this.setActive(this.activeIndex + 1);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			this.setActive(this.activeIndex - 1);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const picked = this.results[this.activeIndex];
			if (picked) this.activate(picked, e);
		}
	}
}
