import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore } from '../../services/color-palette-store.ts';
import { formatPaletteList, type ColorCodeFormat, type PaletteColorSwatch } from './color-palette-extract.ts';
import { createStudioIcon } from './color-palette-icons.ts';
import { copyPaletteCardAsImage } from './color-palette-image.ts';
import { buildSaveAsMenu, type PaletteListEntry } from './color-palette-rail.ts';
import { createHtmlEl } from './color-palette-view.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

interface StudioActions {
	store: ColorPaletteStore;
	current: () => PaletteListEntry | null;
	colors: () => PaletteColorSwatch[];
	format: () => ColorCodeFormat;
	setFormat: (format: ColorCodeFormat) => void;
	vision: () => import('./color-palette-science.ts').VisionSimulationMode;
	copy: (text: string, feedback: string) => void;
	status: (message: string) => void;
	saved: (source: string, id: string, colors: readonly PaletteColorSwatch[]) => void;
}

export function createPaletteActions(win: Window, actions: StudioActions) {
	const doc = win.document;
	const output = createHtmlEl(doc, 'div', 'zbf-a1-output');
	const copyGroup = createHtmlEl(doc, 'div', 'zbf-a1-copy-group');
	const copy = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	copy.type = 'button';
	copy.className = 'zbf-a1-btn zbf-a1-copy-list';
	copy.append(createStudioIcon(doc, 'copy', 13), createHtmlEl(doc, 'span', '', tLocale('复制色号', 'Copy colors', doc)));
	copy.title = tLocale('按当前顺序复制整组精修色号，不含视觉模拟', 'Copy all edited colors in display order without vision simulation', doc);
	copy.addEventListener('click', () => {
		const colors = actions.colors();
		if (!colors.length) return;
		actions.copy(formatPaletteList(colors, actions.format()), tLocale(`已复制 ${colors.length} 个色号`, `Copied ${colors.length} colors`, doc));
	});
	const format = doc.createElementNS(HTML_NS, 'select') as HTMLSelectElement;
	format.className = 'zbf-a1-format';
	format.setAttribute('aria-label', tLocale('色号格式', 'Color notation', doc));
	for (const code of ['hex', 'rgb', 'hsl'] as const) {
		const option = doc.createElementNS(HTML_NS, 'option') as HTMLOptionElement;
		option.value = code; option.textContent = code.toUpperCase();
		format.appendChild(option);
	}
	format.value = actions.format();
	format.addEventListener('change', () => actions.setFormat(format.value as ColorCodeFormat));
	copyGroup.append(copy, format);

	const save = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
	save.className = 'zbf-a1-btn zbf-a1-btn-primary zbf-a1-save-copy';
	save.type = 'button';
	save.textContent = tLocale('另存副本', 'Save copy', doc);
	save.title = tLocale('将精修配色另存到收藏，保留原色卡', 'Save a new favorite and keep the original', doc);
	let saving = false;
	const saveCopy = async () => {
		const source = actions.current();
		const swatches = actions.colors();
		if (!source || !swatches.length || saving) return;
		saving = save.disabled = true;
		const isTransientSeed = Boolean(!source.saved && source.source);
		const name = isTransientSeed ? source.title : (source.title + ' · ' + tLocale('精修', 'Refined', doc));
		const s = source.saved;
		const meta = source.source;
		try {
			const record = await actions.store.savePalette({
				sourceKey: isTransientSeed && meta?.sourceKey
					? meta.sourceKey
					: ('refined:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2)),
				name, paperTitle: s?.paperTitle ?? source.paperTitle, swatches,
				figureLabel: s?.figureLabel ?? meta?.figureLabel ?? '',
				pageNumber: s?.pageNumber ?? meta?.pageNumber ?? 0,
				itemID: s?.itemID ?? meta?.itemID ?? 0,
				attachmentID: s?.attachmentID ?? meta?.attachmentID ?? 0,
			});
			if (!record) throw new Error('Empty palette');
			actions.saved(source.id, record.id, swatches);
			actions.status(isTransientSeed
				? tLocale(`已收藏 ${name}`, `Saved ${name}`, doc)
				: tLocale(`已另存为 ${name}`, `Saved as ${name}`, doc));
		} catch {
			actions.status(tLocale('另存失败，已保留当前编辑', 'Could not save. Edits retained.', doc));
		} finally {
			saving = false; save.disabled = !actions.current();
		}
	};
	save.addEventListener('click', () => { void saveCopy(); });
	const exportMenu = buildSaveAsMenu(doc, {
		getSwatches: actions.colors,
		onCopy: actions.copy,
		onCopyImage: (includeSource) => {
			const source = actions.current();
			if (!source) return;
			void copyPaletteCardAsImage(win, doc, {
				title: includeSource ? source.title : tLocale('科研配色', 'Scientific Palette', doc),
				paperTitle: includeSource ? source.paperTitle : undefined,
				swatches: actions.colors(), vision: actions.vision(),
			}).then((result) => {
				if (result === 'copied') actions.status(tLocale('已复制高清色卡图', 'Copied PNG card', doc));
				else if (result === 'downloaded') actions.status(tLocale('已导出 PNG 色卡', 'Saved PNG card', doc));
				else actions.status(tLocale('当前环境不支持导出图片', 'Image export unavailable', doc));
			}).catch(() => actions.status(tLocale('图片导出失败', 'Image export failed', doc)));
		},
	});
	output.append(copyGroup, exportMenu.wrap, save);
	return {
		output, dispose: exportMenu.dispose,
		update() {
			const cur = actions.current();
			const empty = !cur;
			const isSeed = Boolean(cur && !cur.saved && cur.source);
			save.textContent = isSeed ? tLocale('收藏色卡', 'Save palette', doc) : tLocale('另存副本', 'Save copy', doc);
			save.title = isSeed
				? tLocale('保存该图提取配色至收藏库，关联原文来源以便复用', 'Save extracted palette with source link for reuse', doc)
				: tLocale('将精修配色另存到收藏，保留原色卡', 'Save a new favorite and keep the original', doc);
			copy.disabled = empty; save.disabled = empty || saving;
			exportMenu.button.disabled = empty;
		},
	};
}

export function createSegmentBuilder(doc: Document, render: () => void) {
	return <T extends string>(specs: ReadonlyArray<{ value: T; label: string }>, getVal: () => T, setVal: (v: T) => void, full = false, label?: string) => {
		const seg = createHtmlEl(doc, 'div', full ? 'zbf-a1-seg zbf-a1-seg-full' : 'zbf-a1-seg');
		if (label) {
			seg.setAttribute('role', 'group');
			seg.setAttribute('aria-label', label);
		}
		for (const s of specs) {
			const b = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			b.type = 'button'; b.className = 'zbf-a1-seg-btn'; b.textContent = s.label;
			b.setAttribute('data-value', s.value); b.setAttribute('aria-pressed', String(getVal() === s.value));
			b.addEventListener('click', () => {
				if (getVal() === s.value) return;
				setVal(s.value);
				seg.querySelectorAll('.zbf-a1-seg-btn').forEach((n) => n.setAttribute('aria-pressed', String(n === b)));
				render();
			});
			seg.appendChild(b);
		}
		return seg;
	};
}
