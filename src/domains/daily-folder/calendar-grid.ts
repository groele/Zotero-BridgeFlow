import { isChineseLocale, tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import {
	addSelectedItemsToDailyCollection,
	formatIsoDateKey,
	gotoDailyCollection,
	type DailyCollectionOptions,
} from './collection-tree.ts';
import { buildDateCellContextMenu } from './date-context-menu.ts';
import type { DailyDigestReadingNotes } from './daily-digest.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K): HTMLElementTagNameMap[K] {
	return doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
}

export function renderCalendarYearsGrid(opts: {
	readonly doc: Document;
	readonly yearsView: HTMLElement;
	readonly current: Date;
	readonly onSelectYear: (year: number) => void;
}): void {
	const { doc, yearsView, current, onSelectYear } = opts;
	yearsView.textContent = '';
	const nowYear = new Date().getFullYear();
	const startYear = Math.min(2020, current.getFullYear());
	for (let yr = startYear; yr <= nowYear + 1; yr++) {
		const btn = el(doc, 'button');
		btn.type = 'button';
		btn.className = 'zbf-df-cell';
		btn.textContent = String(yr);
		if (yr === current.getFullYear()) btn.setAttribute('data-today', 'true');
		btn.addEventListener('click', () => onSelectYear(yr));
		yearsView.appendChild(btn);
	}
}

export function renderCalendarDaysGrid(opts: {
	readonly win: Window;
	readonly doc: Document;
	readonly grid: HTMLElement;
	readonly statsEl: HTMLElement;
	readonly titleBtn: HTMLElement;
	readonly resetBtn: HTMLElement;
	readonly current: Date;
	readonly existingMap: ReadonlyMap<string, number>;
	readonly cfg: DailyCollectionOptions & { readonly createOnDateClick: boolean };
	readonly kernel?: PluginKernel;
	readonly clipboard?: UnifiedClipboardService;
	readonly readingNotes?: DailyDigestReadingNotes;
	readonly onOpenCtxMenu: (menu: HTMLElement) => void;
	readonly onCloseCtxMenu: () => void;
	readonly onClosePopup: () => void;
	readonly onHint: (msg?: string) => void;
}): void {
	const {
		win, doc, grid, statsEl, titleBtn, resetBtn, current, existingMap,
		cfg, kernel, clipboard, readingNotes, onOpenCtxMenu, onCloseCtxMenu, onClosePopup, onHint,
	} = opts;
	grid.textContent = '';
	const y = current.getFullYear();
	const m = current.getMonth();
	titleBtn.textContent = `${y}-${String(m + 1).padStart(2, '0')}`;

	const zh = isChineseLocale(doc);
	const weeks = zh ? ['一', '二', '三', '四', '五', '六', '日'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
	weeks.forEach((w, idx) => {
		const wk = el(doc, 'div');
		wk.className = 'zbf-df-wk';
		if (idx >= 5) wk.setAttribute('data-weekend', 'true');
		wk.textContent = w;
		grid.appendChild(wk);
	});

	const first = new Date(y, m, 1).getDay();
	const offset = first === 0 ? 6 : first - 1;
	for (let i = 0; i < offset; i++) grid.appendChild(el(doc, 'div'));

	const daysInMonth = new Date(y, m + 1, 0).getDate();
	const todayKey = formatIsoDateKey(new Date());
	const nowRef = new Date();
	const monthPrefix = `${y}-${String(m + 1).padStart(2, '0')}-`;
	let activeDays = 0;
	let emptyFolders = 0;
	let monthItems = 0;
	for (const [k, cnt] of existingMap.entries()) {
		if (k.startsWith(monthPrefix)) {
			if (cnt > 0) {
				activeDays++;
				monthItems += cnt;
			} else {
				emptyFolders++;
			}
		}
	}
	statsEl.textContent = '';
	const leftStat = el(doc, 'span');
	leftStat.textContent = activeDays > 0 || emptyFolders === 0
		? tLocale(`本月归档 ${activeDays} 天`, `${activeDays} active days`, doc)
		: tLocale(`本月 ${emptyFolders} 个空文件夹`, `${emptyFolders} empty folder(s)`, doc);
	const rightStat = el(doc, 'span');
	rightStat.textContent = tLocale(`共 ${monthItems} 篇文献`, `${monthItems} items`, doc);
	statsEl.append(leftStat, rightStat);
	resetBtn.style.display = (y === nowRef.getFullYear() && m === nowRef.getMonth()) ? 'none' : 'inline-flex';

	for (let d = 1; d <= daysInMonth; d++) {
		const cellDate = new Date(y, m, d);
		const key = formatIsoDateKey(cellDate);
		const cell = el(doc, 'button');
		cell.type = 'button';
		cell.className = 'zbf-df-cell';
		cell.textContent = String(d);
		if (key === todayKey) cell.setAttribute('data-today', 'true');
		const cnt = existingMap.get(key) ?? 0;
		const exists = existingMap.has(key);
		if (exists) {
			cell.setAttribute('data-exists', 'true');
			if (cnt === 0) cell.setAttribute('data-empty', 'true');
			else if (cnt >= 7) cell.setAttribute('data-heat', '4');
			else if (cnt >= 4) cell.setAttribute('data-heat', '3');
			else if (cnt >= 2) cell.setAttribute('data-heat', '2');
			else cell.setAttribute('data-heat', '1');
			cell.title = cnt > 0
				? tLocale(`${key} · ${cnt} 篇文献（右键更多操作）`, `${key} · ${cnt} items (Right-click for actions)`, doc)
				: tLocale(`${key} · 空文件夹（右键更多操作）`, `${key} · empty folder (Right-click for actions)`, doc);
			if (cnt > 0) {
				const badge = el(doc, 'span');
				badge.className = 'zbf-df-badge';
				badge.textContent = cnt > 99 ? '99+' : String(cnt);
				cell.appendChild(badge);
			}
		}
		cell.addEventListener('contextmenu', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			onCloseCtxMenu();
			onOpenCtxMenu(buildDateCellContextMenu({
				win, doc, ev, cellDate, key, itemCount: cnt, exists, cfg, kernel, clipboard, readingNotes,
				onCloseMenu: onCloseCtxMenu, onClosePopup, onHint,
			}));
		});
		cell.addEventListener('click', (ev) => {
			onCloseCtxMenu();
			if (ev.altKey) {
				void addSelectedItemsToDailyCollection(win, cellDate, cfg).then((res) => {
					if (res.collection) onClosePopup();
					else onHint(tLocale('请先在文献列表中选中至少一篇条目', 'Select at least one item first', doc));
				});
				return;
			}
			const shouldCreate = cfg.createOnDateClick || ev.shiftKey;
			if (!exists && !shouldCreate) {
				onHint(tLocale('该日期暂无文件夹（Shift+点击可新建）', 'No folder yet (Shift+Click to create)', doc));
				return;
			}
			void gotoDailyCollection(win, cellDate, { ...cfg, createIfMissing: shouldCreate }).then((coll) => {
				if (coll) onClosePopup();
				else onHint(tLocale('当前文库只读或无法打开该日期文件夹', 'Read-only library or cannot open folder', doc));
			});
		});
		grid.appendChild(cell);
	}
}
