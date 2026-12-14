import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore } from '../../services/color-palette-store.ts';
import { createHtmlEl } from './color-palette-view.ts';

export function addPaletteTransferButtons(
	railFoot: HTMLElement, win: Window, store: ColorPaletteStore,
	copy: (text: string, message: string) => void, status: (message: string) => void,
): void {
	const doc = win.document;
	const group = createHtmlEl(doc, 'div', 'zbf-a1-top-controls');
	const button = (label: string, action: () => void) => {
		const b = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button') as HTMLButtonElement;
		b.type = 'button'; b.className = 'zbf-a1-btn zbf-a1-btn-ghost'; b.textContent = label;
		b.addEventListener('click', action);
		group.appendChild(b);
		return b;
	};
	const share = button(tLocale('纯色号 JSON', 'Colors JSON', doc), () => {
		if (!store.listSaved().length) return status(tLocale('暂无收藏', 'No saved palettes', doc));
		copy(store.exportColorsJson(), tLocale('已复制全部收藏色号，不含来源', 'Copied all saved HEX codes without sources', doc));
	});
	share.title = tLocale('仅复制全部收藏的 HEX 色号。完整备份请前往设置。', 'Copy all saved HEX codes only. Full backup is in Settings.', doc);
	button(tLocale('导入', 'Import', doc), async () => {
		const raw = win.prompt?.(tLocale('粘贴纯色号或完整备份 JSON。已有记录将跳过。', 'Paste colors or a full JSON backup. Existing records will be skipped.', doc), '');
		if (!raw) return;
		try {
			const restore = raw.length <= 8 * 1024 * 1024 && /"(attachmentID|itemID)"\s*:\s*[1-9]/.test(raw)
				&& Boolean(win.confirm?.(tLocale('仅当备份来自当前文献库时才恢复来源链接。确定恢复链接？取消则仅导入色卡。', 'Restore source links only for a trusted backup from this library. Cancel to import without links.', doc)));
			const n = await store.importSavedJson(raw, restore);
			status(n < 0 ? tLocale('未导入，请检查磁盘和 300 组收藏上限', 'Import failed. Check storage and the 300-palette limit.', doc)
				: tLocale(`新增 ${n} 组，已跳过重复项`, `Added ${n}, skipped duplicates`, doc));
		} catch { status(tLocale('无法导入，请检查 JSON 格式和大小', 'Check JSON format and size', doc)); }
	});
	railFoot.appendChild(group);
}
