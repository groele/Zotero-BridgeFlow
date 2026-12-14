import { tLocale } from '../../kernel/locale.ts';
import type { ColorPaletteStore, StoredPaletteSwatch } from '../../services/color-palette-store.ts';

export interface PaperPaletteMeta {
	readonly attachmentID: number;
	readonly itemID: number;
	readonly paperTitle: string;
}

export async function toggleFigureSave(
	doc: Document, store: ColorPaletteStore, meta: PaperPaletteMeta, sourceKey: string,
	figureLabel: string, pageNumber: number, swatches: readonly StoredPaletteSwatch[],
): Promise<void> {
	if (!swatches.length) return;
	const existing = store.findBySourceKey(sourceKey);
	const name = pageNumber > 0 ? figureLabel + ' · P.' + pageNumber : figureLabel;
	const ok = existing ? await store.removePalette(existing.id) :
		await store.savePalette({ ...meta, sourceKey, name, figureLabel, pageNumber, swatches });
	if (!ok) doc.defaultView?.alert?.(tLocale('收藏未更新，请检查磁盘和收藏数量上限。', 'Could not update saved palettes. Check storage and library size.', doc));
}
