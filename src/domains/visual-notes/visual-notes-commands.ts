import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { CommandDefinition } from '../../kernel/command-registry.ts';
import { getHostTabs } from '../../services/host/index.ts';

export function buildVisualNotesCommands(
	kernel: PluginKernel,
	win: Window,
	doc: Document | null,
	handlers: {
		toggleGalleryBoard: (win: Window) => void;
		openCollectionHub: (win: Window) => void;
		toggleFigureInspector?: (tabID: string) => void;
		toggleFigureDarkProtect?: (tabID: string) => void;
	},
): CommandDefinition[] {
	const activeTabID = String((win as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID || '');
	const isReaderTab = Boolean(activeTabID && activeTabID !== 'zotero-pane');
	return [
		...(kernel.prefs.get('visualNotes.gallery.enable') ? [{
			id: 'cmd:toggle-gallery-board',
			title: tLocale('> 切换文献画廊 / 多维看板视图', '> Toggle Literature Gallery / Kanban Board', doc),
			subtitle: tLocale('在主文献列表与卡片画廊、状态/星级拖拽看板间切换', 'Switch between item list, card gallery, and status/rating Kanban board', doc),
			badge: tLocale('画廊', 'Gallery', doc),
			keywords: 'gallery kanban board 画廊 看板 卡片',
			action: () => handlers.toggleGalleryBoard(win),
		}] : []),
		...(kernel.prefs.get('visualNotes.collectionHub.enable') ? [{
			id: 'cmd:open-collection-hub',
			title: tLocale('> 打开当前分类集中笔记与标注管理中心', '> Open Collection Notes & Annotations Hub', doc),
			subtitle: tLocale('集中浏览与筛选分类下全部文献的 PDF 批注、独立子笔记与条目简记', 'Browse & filter PDF annotations, child notes, and brief notes in collection', doc),
			badge: tLocale('汇总', 'Hub', doc),
			keywords: 'notes hub annotations 笔记 标注 汇总 简记',
			action: () => handlers.openCollectionHub(win),
		}] : []),
		...(isReaderTab && kernel.prefs.get('visualNotes.figureInspector.enable') && handlers.toggleFigureInspector ? [{
			id: 'cmd:toggle-figure-inspector',
			title: tLocale('> 打开当前 PDF 图表目录', '> Browse PDF Figures & Tables', doc),
			subtitle: tLocale('按需提取当前 PDF 的 Figure / Table 题注并支持快速跳转', 'Extract Figure / Table captions in the active PDF for quick jump', doc),
			badge: tLocale('图表', 'Figs', doc),
			keywords: 'figure table figs 图表 目录',
			action: () => handlers.toggleFigureInspector?.(activeTabID),
		}] : []),
		...(isReaderTab && kernel.prefs.get('visualNotes.readerFigureDarkProtect.enable') && handlers.toggleFigureDarkProtect ? [{
			id: 'cmd:toggle-figure-dark-protect',
			title: tLocale('> 切换深色模式图表反色保护', '> Toggle PDF Dark-Mode Figure Protection', doc),
			subtitle: tLocale('在深色阅读模式下保持 PDF 内嵌插图与悬浮图窗原色', 'Keep embedded PDF figures un-inverted in dark reading mode', doc),
			badge: tLocale('深色', 'Dark', doc),
			keywords: 'dark mode figure invert noir 深色 图表 反色',
			action: () => handlers.toggleFigureDarkProtect?.(activeTabID),
		}] : []),
	];
}

export function collectCurrentMatrixItemIDs(win: Window): { ids: number[]; hasSelection: boolean } {
	const ids: number[] = [];
	const seen = new Set<number>();
	const pushItem = (raw: any) => {
		if (!raw) return;
		const pid = Number(raw.parentItemID || raw.id || 0);
		if (pid > 0 && !seen.has(pid)) {
			seen.add(pid);
			ids.push(pid);
		}
	};
	const selected = (win as any).ZoteroPane?.getSelectedItems?.() || [];
	for (const item of selected) pushItem(item);
	const tabs = getHostTabs(win);
	const hostItems = (globalThis as any).Zotero?.Items;
	for (const t of tabs) {
		const itemID = Number(t?.data?.itemID || 0);
		if (itemID > 0) pushItem(hostItems?.get?.(itemID) || { id: itemID });
	}
	return { ids, hasSelection: selected.length > 0 };
}
