import { tLocale } from '../kernel/locale.ts';
import { setStatusFeedback } from './dependencies.ts';

export interface ColorStudioPrefToolsContext {
	readonly doc: Document;
	readonly targetWin: Window | null;
	readonly bindActionBtn: (el: Element | null, handler: () => unknown) => void;
	readonly getApp: () => any;
	readonly getMainWin: () => Window | null;
	readonly exportJsonBackup: (title: string, defaultName: string, json: string | undefined, statusId: string, okText: string) => Promise<void>;
}

export function bindColorStudioPreferenceTools(ctx: ColorStudioPrefToolsContext): void {
	const { doc, targetWin, bindActionBtn, getApp, getMainWin, exportJsonBackup } = ctx;

	bindActionBtn(doc.getElementById('zbf-btn-open-palette-studio'), () => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		app.colorStudio?.openPaletteLibrary?.(mw);
	});

	const exportPalettes = async () => {
		const json = await getApp()?.colorStudio?.exportSavedPalettesJson?.();
		if (!json) return setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Could not read saved palettes');
		await exportJsonBackup(
			tLocale('导出科研配色收藏库备份 (JSON)', 'Export Palette Library Backup (JSON)', doc),
			`BridgeFlow-Palettes-${new Date().toISOString().slice(0, 10)}.json`,
			json,
			'zbf-prefs-status-palettes-exported',
			'✓ Exported saved color palettes JSON backup',
		);
	};
	bindActionBtn(doc.getElementById('zbf-btn-export-palettes'), exportPalettes);
	bindActionBtn(doc.getElementById('zbf-btn-maint-export-palettes'), exportPalettes);

	bindActionBtn(doc.getElementById('zbf-clear-palettes-cache'), async () => {
		const ok = await getApp()?.colorStudio?.clearFigureCache?.();
		if (!ok) return setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Could not clear figure cache');
		setStatusFeedback(doc, 'zbf-prefs-status-figure-cache-cleared', 'Cleared figure cache');
	});

	bindActionBtn(doc.getElementById('zbf-clear-saved-palettes'), async () => {
		if (!targetWin?.confirm?.(tLocale(
			'删除全部配色收藏和本地恢复副本？请先导出完整备份。此操作不可撤销。',
			'Delete all saved palettes and their recovery copy? Export a full backup first. This cannot be undone.', doc,
		))) return;
		const ok = await getApp()?.colorStudio?.clearSavedPalettes?.();
		if (!ok) return setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Could not delete saved palettes');
		setStatusFeedback(doc, 'zbf-prefs-status-palettes-cleared', 'Deleted saved palettes');
	});
}
