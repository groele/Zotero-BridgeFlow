import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import {
	addSelectedItemsToDailyCollection,
	gotoDailyCollection,
	type DailyCollectionOptions,
} from './collection-tree.ts';
import { openDailyCollectionInMatrix, openDailyCollectionInWorkspace } from './daily-bridges.ts';
import { buildDailyReadingDigestMarkdown, type DailyDigestReadingNotes } from './daily-digest.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export function buildDateCellContextMenu(opts: {
	readonly win: Window;
	readonly doc: Document;
	readonly ev: MouseEvent;
	readonly cellDate: Date;
	readonly key: string;
	readonly itemCount: number;
	readonly exists: boolean;
	readonly cfg: DailyCollectionOptions;
	readonly kernel?: PluginKernel;
	readonly clipboard?: UnifiedClipboardService;
	readonly readingNotes?: DailyDigestReadingNotes;
	readonly onCloseMenu: () => void;
	readonly onClosePopup: () => void;
	readonly onHint: (msg: string) => void;
}): HTMLElement {
	const { win, doc, ev, cellDate, key, itemCount, exists, cfg, kernel, clipboard, readingNotes, onCloseMenu, onClosePopup, onHint } = opts;
	const menu = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
	menu.className = 'zbf-df-ctx-menu';

	const addItem = (label: string, disabled: boolean, onClick: () => void) => {
		const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		btn.type = 'button';
		btn.className = 'zbf-df-ctx-item';
		btn.textContent = label;
		btn.disabled = disabled;
		btn.addEventListener('click', () => {
			onCloseMenu();
			onClick();
		});
		menu.appendChild(btn);
	};

	addItem(tLocale('打开/新建当天集合', 'Open / Create Collection', doc), false, () => {
		void gotoDailyCollection(win, cellDate, { ...cfg, createIfMissing: true }).then(() => onClosePopup());
	});
	if (kernel?.ports.get('workspace')) {
		addItem(tLocale(`在工作区成组阅读 (${itemCount})`, `Open in Workspace (${itemCount})`, doc), itemCount === 0, () => {
			void openDailyCollectionInWorkspace(kernel, win, cellDate, cfg).then(() => onClosePopup());
		});
	}
	if (kernel?.ports.get('visual-notes')) {
		addItem(tLocale('在批注对比矩阵中查看', 'Compare in Matrix', doc), itemCount === 0, () => {
			void openDailyCollectionInMatrix(kernel, win, cellDate, cfg).then(() => onClosePopup());
		});
	}
	addItem(tLocale('将选中文献归档到此日', 'File Selected to This Date', doc), false, () => {
		void addSelectedItemsToDailyCollection(win, cellDate, cfg).then((res) => {
			if (res.collection) onClosePopup();
			else onHint(tLocale('请先在文献列表中选中至少一篇条目', 'Select at least one item first', doc));
		});
	});
	addItem(tLocale('复制当日阅读日报 (MD)', 'Copy Daily Digest (MD)', doc), !exists || itemCount === 0, () => {
		void buildDailyReadingDigestMarkdown(win, cellDate, cfg, readingNotes).then((res) => {
			if (clipboard) clipboard.writePayload('', res.markdown, true);
			onHint(tLocale(`已复制 ${key} 阅读日报 (${res.count} 篇)`, `Copied digest for ${key} (${res.count})`, doc));
		});
	});

	menu.style.left = `${Math.max(8, ev.clientX)}px`;
	menu.style.top = `${Math.max(8, ev.clientY)}px`;
	(doc.documentElement || doc.body).appendChild(menu);
	const rect = menu.getBoundingClientRect?.();
	const mw = rect?.width || 196;
	const mh = rect?.height || 180;
	menu.style.left = `${Math.max(8, Math.min(ev.clientX, (win.innerWidth || 1200) - mw - 8))}px`;
	menu.style.top = `${Math.max(8, Math.min(ev.clientY, (win.innerHeight || 800) - mh - 8))}px`;
	return menu;
}
