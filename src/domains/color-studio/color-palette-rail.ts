import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore, SavedColorPalette } from '../../services/color-palette-store.ts';
import { buildScientificCodeSnippet, parseHexColor, type CodeSnippetLang } from './color-palette-charts.ts';
import { createSwatchFromRgb, formatSvgPalette, type PaletteColorSwatch } from './color-palette-extract.ts';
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

export interface PaletteEntrySource extends PaletteSourceTarget {
	readonly sourceKey: string;
	readonly figureLabel: string;
}

export interface PaletteListEntry {
	readonly id: string;
	readonly title: string;
	readonly paperTitle: string;
	readonly swatches: readonly PaletteColorSwatch[];
	readonly saved?: SavedColorPalette;
	readonly source?: PaletteEntrySource;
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
		item.tabIndex = 0;
		item.addEventListener('keydown', (ev) => {
			if (ev.target !== item || (ev.key !== 'Enter' && ev.key !== ' ')) return;
			ev.preventDefault(); callbacks.onSelect(entry.id);
			container.querySelector<HTMLElement>('[data-selected="true"]')?.focus();
		});

		const top = createHtmlEl(doc, 'div', 'zbf-a1-pal-top');
		const isGenericFull = /^(全文主色|Paper Summary)(\s*·\s*P\.\d+)?/i.test(entry.title);
		const primaryLabel = isGenericFull && entry.paperTitle ? entry.paperTitle : entry.title;
		const secondaryLabel = isGenericFull && entry.paperTitle ? entry.title : entry.paperTitle;
		const name = createHtmlEl(doc, 'span', 'zbf-a1-pal-name', primaryLabel);
		name.title = primaryLabel;
		top.appendChild(name);
		const meta = createHtmlEl(doc, 'div', 'zbf-a1-pal-meta');
		if (secondaryLabel) {
			const sub = createHtmlEl(doc, 'span', 'zbf-a1-pal-sub', secondaryLabel);
			sub.title = secondaryLabel;
			meta.appendChild(sub);
		}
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
			delBtn.addEventListener('click', (ev) => { ev.stopPropagation();
				if (win.confirm?.(tLocale('删除这组收藏色卡？', 'Delete this saved palette?', doc))) callbacks.onDelete(savedRef.id); });
			ops.append(renBtn, delBtn);
			(secondaryLabel ? meta : top).appendChild(ops);
		} else {
			top.appendChild(createHtmlEl(doc, 'span', 'zbf-a1-pal-sub', `${entry.swatches.length}`));
		}
		item.appendChild(top);
		if (secondaryLabel) item.appendChild(meta);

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
		onCopyImage(includeSource: boolean): void;
		onCopy(text: string, feedback: string): void;
	},
): { wrap: HTMLElement; button: HTMLButtonElement; dispose: () => void } {
	const wrap = createHtmlEl(doc, 'div', 'zbf-a1-menu-wrap');
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-a1-btn zbf-a1-save-as-btn';
	btn.append(createStudioIcon(doc, 'export', 12), createHtmlEl(doc, 'span', '', tLocale('导出 ▾', 'Export ▾', doc)));
	const menu = createHtmlEl(doc, 'div', 'zbf-a1-menu');
	menu.hidden = true;
	btn.setAttribute('aria-expanded', 'false');
	const closeMenu = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
	wrap.addEventListener('keydown', (ev) => {
		if (ev.key === 'Escape' && !menu.hidden) { ev.stopPropagation(); closeMenu(); btn.focus(); }
	});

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

	addItem(tLocale('复制 PNG 色卡（无来源）', 'Copy PNG without source', doc), () => actions.onCopyImage(false), 'png');
	addItem(tLocale('复制 PNG 色卡（含名称和题名）', 'Copy PNG with name and paper title', doc), () => actions.onCopyImage(true), 'png-source');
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
	addItem('CSS Variables (:root)', () => copyCode('css', 'CSS'), 'css');
	addItem('Origin / GIMP (.gpl)', () => copyCode('origin', 'GPL'), 'origin');

	btn.addEventListener('click', (ev) => { ev.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
	const onDocClick = () => closeMenu();
	doc.addEventListener?.('click', onDocClick);
	wrap.append(btn, menu);
	return { wrap, button: btn, dispose: () => doc.removeEventListener?.('click', onDocClick) };
}

export function buildNewPaletteButton(
	doc: Document,
	win: Window,
	store: ColorPaletteStore,
	onCreated: (id: string, name: string) => void,
	onError: (msg: string) => void,
): HTMLButtonElement {
	const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	btn.type = 'button';
	btn.className = 'zbf-a1-btn zbf-a1-btn-ghost zbf-a1-new-pal-btn';
	btn.title = tLocale('粘贴任意 HEX 色号快速新建色卡', 'Create palette from HEX codes', doc);
	btn.append(createStudioIcon(doc, 'plus', 12), createHtmlEl(doc, 'span', '', tLocale('新建', 'New', doc)));
	btn.addEventListener('click', () => {
		const raw = win.prompt?.(
			tLocale('输入或粘贴一组 HEX 色号（空格或逗号分隔，至少 2 个）：', 'Paste HEX color codes (#RRGGBB, at least 2):', doc),
			'#1C489F, #2E8555, #D97724, #7C5295, #009E73',
		);
		if (!raw) return;
		const matches = [...raw.matchAll(/#?[0-9a-f]{6}\b/gi)]
			.map((m) => parseHexColor(m[0]))
			.filter((x): x is { r: number; g: number; b: number } => Boolean(x))
			.slice(0, 8);
		if (matches.length < 2) { onError(tLocale('请提供至少 2 个有效 HEX', 'Need >=2 valid HEX codes', doc)); return; }
		const r = Number((1 / matches.length).toFixed(3));
		const swatches = matches.map((c) => createSwatchFromRgb(c.r, c.g, c.b, r, 100));
		const name = tLocale(`自定义色卡 #${store.listSaved().length + 1}`, `Custom Palette #${store.listSaved().length + 1}`, doc);
		void store.savePalette({
			sourceKey: `custom:${Date.now().toString(36)}`, name, paperTitle: '', figureLabel: '',
			pageNumber: 0, itemID: 0, attachmentID: 0, swatches,
		}).then((rec) => { if (rec) onCreated(rec.id, name); else onError(tLocale('保存失败，请检查磁盘或收藏数量', 'Check storage or library capacity', doc)); });
	});
	return btn;
}
