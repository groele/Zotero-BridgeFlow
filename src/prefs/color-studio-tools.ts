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
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空科研配色收藏库与插图主色缓存吗？（不影响原 PDF 与其他模块数据，此操作不可撤销）',
			'Clear all saved color palettes and figure color caches? (Original PDFs and other modules are untouched; this cannot be undone.)',
			doc,
		))) {
			return;
		}
		const ok = await getApp()?.colorStudio?.clearAllPalettes?.();
		if (!ok) {
			setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Could not clear palette store');
			return;
		}
		setStatusFeedback(doc, 'zbf-prefs-status-palettes-cleared', '✓ Cleared saved color palettes and figure color cache');
	});
}
