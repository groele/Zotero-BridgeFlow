import { tLocale } from '../kernel/locale.ts';
import { setRawStatusFeedback, setStatusFeedback } from './dependencies.ts';

interface BriefNotesAppHandle {
	workspace?: {
		importBriefNotesBackup?: (json: string) => Promise<boolean>;
		harvestAndCleanExtraRemarks?: () => Promise<{ migrated: number; cleanedExtra: number; persisted: boolean }>;
		backfillRemarksToExtra?: () => Promise<{ total: number; synced: number }>;
		refreshAllWindows?: () => void;
	};
	visualNotes?: {
		refreshLibraryViews?: () => void;
	};
}

export function bindBriefNoteMaintenanceTools(opts: {
	readonly doc: Document;
	readonly targetWin: Window | null;
	readonly bindActionBtn: (el: Element | null, handler: () => void) => void;
	readonly getApp: () => BriefNotesAppHandle | undefined;
	readonly syncAll: () => void;
}): void {
	const { doc, targetWin, bindActionBtn, getApp, syncAll } = opts;

	bindActionBtn(doc.getElementById('zbf-btn-import-brief-notes'), async () => {
		try {
			const cu = (targetWin as unknown as { ChromeUtils?: { importESModule?: (u: string) => { FilePicker: new () => any } } })?.ChromeUtils
				|| (globalThis as unknown as { ChromeUtils?: { importESModule?: (u: string) => { FilePicker: new () => any } } }).ChromeUtils;
			if (!cu?.importESModule || !targetWin) return;
			const mod = cu.importESModule('chrome://zotero/content/modules/filePicker.mjs');
			const picker = new mod.FilePicker();
			picker.init(targetWin, tLocale('导入条目简记备份 (JSON)', 'Import Brief Notes Backup (JSON)', doc), picker.modeOpen ?? 0);
			picker.appendFilter(tLocale('JSON 文件', 'JSON Files', doc), '*.json');
			const rv = await picker.show();
			if (rv !== picker.returnOK || !picker.file) return;
			const zotero = (globalThis as unknown as { Zotero?: { File?: { getContentsAsync?: (f: unknown) => Promise<string> } } }).Zotero;
			const raw = await zotero?.File?.getContentsAsync?.(picker.file);
			if (!raw) return;
			const app = getApp();
			const ok = await app?.workspace?.importBriefNotesBackup?.(String(raw));
			if (!ok) {
				setStatusFeedback(doc, 'zbf-prefs-status-notes-import-failed', 'Invalid brief notes backup JSON.');
				return;
			}
			app?.workspace?.refreshAllWindows?.();
			app?.visualNotes?.refreshLibraryViews?.();
			setStatusFeedback(doc, 'zbf-prefs-status-notes-imported', '✓ Imported brief notes backup');
		} catch { /* ignore */ }
	});

	bindActionBtn(doc.getElementById('zbf-btn-clean-extra-notes'), async () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'将所有条目「其他 (Extra)」中的 BridgeFlow-Remark 提取合并至本地独立缓存 brief-notes.json，并清理 Extra 中的该行、关闭自动写回 Extra？',
			'Extract all BridgeFlow-Remark lines from Zotero Extra into local brief-notes.json, remove them from Extra, and disable Extra sync?',
			doc,
		))) {
			return;
		}
		const app = getApp();
		const res = await app?.workspace?.harvestAndCleanExtraRemarks?.();
		if (!res) return;
		if (res.persisted === false) {
			setRawStatusFeedback(doc, tLocale('无法保存提取的简记到本地缓存。', 'Failed to persist extracted brief notes.', doc));
			return;
		}
		syncAll();
		app?.workspace?.refreshAllWindows?.();
		app?.visualNotes?.refreshLibraryViews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-notes-extra-cleaned', `✓ Extracted ${res.migrated}, cleaned ${res.cleanedExtra} Extra fields`);
	});

	bindActionBtn(doc.getElementById('zbf-btn-backfill-extra-notes'), async () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定将本地缓存中的所有简记全量同步写入可编辑条目的「其他 (Extra)」字段，以便随 Zotero 云同步漫游吗？',
			'Sync all local brief notes into writable items\' Zotero Extra fields for cloud roaming?',
			doc,
		))) {
			return;
		}
		const app = getApp();
		const res = await app?.workspace?.backfillRemarksToExtra?.();
		if (!res) return;
		app?.visualNotes?.refreshLibraryViews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-notes-extra-synced', `✓ Synced ${res.synced} brief notes to Extra`);
	});
}
