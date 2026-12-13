import { tLocale } from '../../kernel/locale.ts';
import type { SavedColorPalette } from '../../services/color-palette-store.ts';
import { buildScientificCodeSnippet, type CodeSnippetLang } from './color-palette-charts.ts';
import { formatSvgPalette, type PaletteColorSwatch } from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { simulateColorVision, type VisionSimulationMode } from './color-palette-science.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export interface PaletteTabHost {
	add(options: { type: string; title: string; data: object; select: boolean; onClose(): void }): { id: string; container: HTMLElement };
	select?(id: string): void;
	close(id: string): void;
}

export interface PaletteSourceTarget {
	readonly itemID: number;
	readonly attachmentID: number;
	readonly pageNumber: number;
}

export interface PaletteListEntry {
	readonly id: string;
	readonly title: string;
	readonly paperTitle: string;
	readonly swatches: readonly PaletteColorSwatch[];
	readonly saved?: SavedColorPalette;
}

export function condensePaperTitle(raw: string, maxChars = 30): string {
	const clean = String(raw || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
	if (!clean || clean.length <= maxChars) return clean;
	const slice = clean.slice(0, maxChars);
	const lastSpace = slice.lastIndexOf(' ');
	const cut = lastSpace >= Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice;
	return `${cut.replace(/[,;:\-–—\s]+$/, '')}…`;
}

export function formatCondensedCardTitle(pal: SavedColorPalette): string {
	const figPart = pal.figureLabel ? (pal.pageNumber > 0 ? `${pal.figureLabel} · P.${pal.pageNumber}` : pal.figureLabel) : '';
	const rawName = String(pal.name || '').trim();
	const looksAutoPrefix = Boolean(
		pal.paperTitle && rawName.includes(' · ')
		&& pal.paperTitle.toLowerCase().startsWith(rawName.split(' · ')[0].replace(/…$/, '').trim().toLowerCase()),
	);
	if (!rawName || looksAutoPrefix) return figPart || condensePaperTitle(pal.paperTitle, 24) || 'Palette';
	return condensePaperTitle(rawName, 28);
}

export function openPaletteSourceInZotero(win: Window, target: PaletteSourceTarget, fallbackOpenItem?: (itemID: number) => void): void {
	const { itemID, attachmentID, pageNumber } = target;
	const readerApi = (globalThis as {
		Zotero?: { Reader?: { open?: (id: number, loc?: { pageIndex?: number }) => Promise<unknown>; getByItemID?: (id: number) => { tabID?: string; navigate?: (loc: { pageIndex: number }) => void } | null } };
	}).Zotero?.Reader;
	const loc = pageNumber > 0 ? { pageIndex: pageNumber - 1 } : undefined;
	if (attachmentID > 0 && readerApi) {
		const existing = readerApi.getByItemID?.(attachmentID);
		if (existing?.tabID) {
			try { (win as Window & { Zotero_Tabs?: PaletteTabHost }).Zotero_Tabs?.select?.(existing.tabID); } catch { /* ignore */ }
			if (loc) try { existing.navigate?.(loc); } catch { /* ignore */ }
			return;
		}
		if (typeof readerApi.open === 'function') {
			void Promise.resolve(readerApi.open(attachmentID, loc)).catch(() => { if (itemID > 0) fallbackOpenItem?.(itemID); });
			return;
		}
	}
	if (itemID > 0) fallbackOpenItem?.(itemID);
}

export function renderPaletteRailList(
	doc: Document,
	win: Window,
	container: HTMLElement,
	entries: readonly PaletteListEntry[],
	selectedID: string,
	vision: VisionSimulationMode,
	callbacks: {
		onSelect(id: string): void;
		onRename(id: string, nextName: string): void;
		onDelete(id: string): void;
	},
): void {
	container.textContent = '';
	for (const entry of entries) {
		const item = createHtmlEl(doc, 'div', 'zbf-a1-pal-item');
		item.setAttribute('data-palette-id', entry.id);
		item.setAttribute('data-selected', String(entry.id === selectedID));
		item.addEventListener('click', () => callbacks.onSelect(entry.id));

		const top = createHtmlEl(doc, 'div', 'zbf-a1-pal-top');
		top.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-pal-name', entry.title));
		if (entry.saved) {
			const savedRef = entry.saved;
			const ops = createHtmlEl(doc, 'div', 'zbf-a1-pal-ops');
			const renBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			renBtn.type = 'button'; renBtn.className = 'zbf-a1-icon-btn';
			renBtn.title = tLocale('重命名', 'Rename', doc);
			renBtn.appendChild(createStudioIcon(doc, 'edit', 12));
			renBtn.addEventListener('click', (ev) => {
				ev.stopPropagation();
				const next = win.prompt?.(tLocale('输入新的色卡名称：', 'Enter new palette name:', doc), entry.title);
				if (next && next.trim()) callbacks.onRename(savedRef.id, next);
			});
			const delBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			delBtn.type = 'button'; delBtn.className = 'zbf-a1-icon-btn zbf-a1-icon-del';
			delBtn.title = tLocale('删除', 'Delete', doc);
			delBtn.appendChild(createStudioIcon(doc, 'close', 12));
			delBtn.addEventListener('click', (ev) => { ev.stopPropagation(); callbacks.onDelete(savedRef.id); });
			ops.append(renBtn, delBtn);
			top.appendChild(ops);
		} else {
			top.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-pal-sub', `${entry.swatches.length}`));
		}
		item.appendChild(top);
		if (entry.paperTitle) item.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-pal-sub', condensePaperTitle(entry.paperTitle, 34)));

		const miniBar = createHtmlEl(doc, 'div', 'zbf-a1-mini-bar');
		for (const sw of entry.swatches) {
			const seg = createHtmlEl(doc, 'span', 'zbf-a1-mini-seg');
			seg.style.flex = String(Math.max(10, Math.round(sw.ratio * 100) || 20));
			seg.style.setProperty('background-color', simulateColorVision(sw.r, sw.g, sw.b, vision).hex, 'important');
			miniBar.appendChild(seg);
		}
		item.appendChild(miniBar);
		container.appendChild(item);
	}
}

export function buildSaveAsMenu(
	doc: Document,
	actions: {
		getSwatches(): readonly PaletteColorSwatch[];
		onSaveRefined(): void;
		onCopyImage(): void;
		onCopy(text: string, feedback: string): void;
	},
): { wrap: HTMLElement; dispose: () => void } {
	const wrap = createHtmlEl(doc, 'div', 'zbf-a1-menu-wrap');
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-a1-btn zbf-a1-btn-primary zbf-a1-save-as-btn';
	btn.append(createStudioIcon(doc, 'export', 12), createHtmlEl(doc, 'span', '', tLocale('另存与导出 ▾', 'Export / Save ▾', doc)));
	const menu = createHtmlEl(doc, 'div', 'zbf-a1-menu');
	menu.hidden = true;
	const closeMenu = () => { menu.hidden = true; };

	const addItem = (label: string, onClick: () => void, exportLang: string) => {
		const mi = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		mi.type = 'button'; mi.className = 'zbf-a1-menu-item'; mi.textContent = label;
		mi.setAttribute('data-export-lang', exportLang);
		mi.addEventListener('click', (ev) => { ev.stopPropagation(); closeMenu(); onClick(); });
		menu.appendChild(mi);
	};

	const copyCode = (lang: CodeSnippetLang, label: string) => {
		const swatches = actions.getSwatches();
		if (swatches.length) actions.onCopy(buildScientificCodeSnippet(swatches, lang), tLocale(`已复制 ${label} 代码`, `Copied ${label}`, doc));
	};

	addItem(tLocale('另存为新收藏色卡', 'Save as New Palette', doc), () => actions.onSaveRefined(), 'save');
	addItem(tLocale('复制高清 PNG 色卡图', 'Copy High-DPI PNG Card', doc), () => actions.onCopyImage(), 'png');
	addItem(tLocale('复制矢量 SVG 色卡', 'Copy Vector SVG Card', doc), () => {
		const swatches = actions.getSwatches();
		if (swatches.length) actions.onCopy(formatSvgPalette(swatches), tLocale('已复制 SVG 色卡', 'Copied SVG card', doc));
	}, 'svg');
	menu.appendChild(createHtmlEl(doc, 'div', 'zbf-a1-menu-sep'));
	addItem('Python / Matplotlib', () => copyCode('py', 'Python'), 'py');
	addItem('Seaborn Palette', () => copyCode('sns', 'Seaborn'), 'sns');
	addItem('R / ggplot2', () => copyCode('r', 'R'), 'r');
	addItem('MATLAB colororder', () => copyCode('mat', 'MATLAB'), 'mat');
	addItem('LaTeX xcolor', () => copyCode('tex', 'LaTeX'), 'tex');

	btn.addEventListener('click', (ev) => { ev.stopPropagation(); menu.hidden = !menu.hidden; });
	const onDocClick = () => closeMenu();
	doc.addEventListener?.('click', onDocClick);
	wrap.append(btn, menu);
	return { wrap, dispose: () => doc.removeEventListener?.('click', onDocClick) };
}
