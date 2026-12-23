import { isLibraryRecord } from '../../../services/host/library-tabs.ts';
import { tLocale } from '../../../kernel/locale.ts';
import { getHostTabs, getReaderPrimaryDocument } from '../../../services/host/index.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import type { WorkspaceSpotlightEngine } from './spotlight-engine.ts';
import { createWorkspaceIcon } from '../workspace-icons.ts';
import { extractSpotlightHighlightTokens, renderSpotlightOptionRow } from './spotlight-row-renderer.ts';
import { partitionSections } from './spotlight-sections.ts';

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
		input.placeholder = this.engine.libraryTabsEnabled?.(this.win) ? tLocale(
			'查找标签 · / 文库页 · @ 批注 · # 标签 · > 命令',
			'Tabs · / Library tabs · @ Annotations · # Tags · > Commands', this.doc,
		) : tLocale(
			'查找标签、备注或会话；@ 查批注 · # 筛标签 · > 命令…',
			'Search tabs, notes, sessions; @ annotations · # tags · > commands…',
			this.doc,
		);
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
		footer.textContent = tLocale(
			'↑↓ 选择 · Enter 打开 · Ctrl+Enter 插 Word · Alt+Enter 复制引文 · @ 批注 · > 命令',
			'↑↓ Select · Enter Open · Ctrl+Enter Word · Alt+Enter Copy CSL · @ Notes · > Cmd',
			this.doc,
		);

		panel.append(inputWrap, list, footer);
		host.appendChild(panel);

		this.panelEl = panel;
		this.inputEl = input;
		this.listEl = list;
		this.positionNearAnchor(anchor);
		input.focus();
		if (/^[/@#>]$/.test(initialQuery)) input.setSelectionRange?.(1, 1);
		else input.select();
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
		const task = new AbortController();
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
		const compare = rawQuery.trim().startsWith('//') && this.engine.canCompare?.(this.win);
		const libraries = compare || (rawQuery.trim().startsWith('/') && this.engine.libraryTabsEnabled?.(this.win));
		const foot = this.panelEl?.querySelector?.('.zbf-spot-footer');
		if (foot) foot.textContent = compare ? tLocale('↑↓ 选择对照页　 Enter 对比　 Esc 关闭', '↑↓ Select　 Enter Compare　 Esc Close', this.doc) : libraries
			? this.engine.canCompare?.(this.win) ? tLocale('↑↓ 选择　 Enter 切换文库页　 // 对比两页', '↑↓ Select　 Enter Switch tab　 // Compare', this.doc) : tLocale('↑↓ 选择　 Enter 切换文库页　 Esc 关闭', '↑↓ Select　 Enter Switch tab　 Esc Close', this.doc)
			: tLocale('↑↓ 选择　 Enter 打开　 Ctrl+Enter 插引　 Alt+Enter 复制', '↑↓ Select　 Enter Open　 Ctrl+Enter Cite　 Alt+Enter Copy', this.doc);
		const limit = this.engine.pageSize * page;
		const more = rawQuery.trim().startsWith('@') && all.length > limit;
		if (more) all.pop();
		const hasQuery = rawQuery.trim().length > 0;
		const sections = partitionSections(this.doc, all);

		if (!sections.length) {
			this.results = [];
			this.rows = [];
			this.syncAccessibleSelection();
			const empty = createWorkspaceElement(this.doc, 'div');
			empty.className = 'zbf-spotlight-empty';
			empty.textContent = compare ? tLocale('没有匹配的已加载文库页。请先打开另一结果页。', 'No matching loaded tab. Open another library tab first.', this.doc) : hasQuery ? tLocale('没有匹配项。搜索整库请使用 Zotero 主文库搜索框。', 'No matches. Use the library search to search all items.', this.doc) : tLocale('当前没有打开的阅读标签。输入分组、会话名称，或输入 > 查看命令。', 'No open reader tabs. Search groups or sessions, or type > for commands.', this.doc);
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
			secTitle.textContent = (compare ? tLocale('选择对照页', 'Compare with', this.doc) : libraries ? tLocale('文库标签页', 'Library tabs', this.doc) : sec.title) + '  (' + sec.items.length + ')';
			const secArrow = createWorkspaceElement(this.doc, 'span');
			secArrow.className = 'zbf-spot-sec-arrow';
			secArrow.textContent = collapsed ? '▸' : '▾';
			secHead.append(secTitle, secArrow);
			secHead.addEventListener('click', () => {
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
					onSelect: (picked) => {
						this.close();
						try { void Promise.resolve(picked.action()).catch((err) => { (globalThis as any).Zotero?.logError?.(err); }); }
						catch (err) { (globalThis as any).Zotero?.logError?.(err); }
					},
				});
				fragment.appendChild(row);
				this.rows.push(row);
			}
		}
		if (more) {
			const next = createWorkspaceElement(this.doc, 'button');
			next.textContent = tLocale('已开标签 · 加载更多', 'Open tabs · Load more', this.doc);
			next.onclick = () => this.renderResults(rawQuery, page + 1);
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
			if (picked) {
				const fn = (e.ctrlKey || e.metaKey) && picked.secondaryActions?.citeWord
					? picked.secondaryActions.citeWord
					: (e.altKey && picked.secondaryActions?.copyCitation ? picked.secondaryActions.copyCitation : picked.action);
				this.close();
				try { void Promise.resolve(fn()).catch((err) => { (globalThis as any).Zotero?.logError?.(err); }); }
				catch (err) { (globalThis as any).Zotero?.logError?.(err); }
			}
		}
	}
}
