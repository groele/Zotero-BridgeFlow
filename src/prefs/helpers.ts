import { tLocale } from '../kernel/locale.ts';
import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { initAnnotationColorEditor, syncAnnotationColorInputs } from './color-editor.ts';
import { bindBriefNoteMaintenanceTools } from './brief-note-tools.ts';
import { bindColorStudioPreferenceTools } from './color-studio-tools.ts';
import { setRawStatusFeedback, setStatusFeedback, setSubtreeDisabled, syncMenulistLabels, updatePreferenceDependencies } from './dependencies.ts';

export { setStatusFeedback, setSubtreeDisabled, syncMenulistLabels, updatePreferenceDependencies };

export function syncWorkspacePersistStatus(doc: Document, store?: {
	persistenceStatus?: string;
	lastError?: string;
} | null): void {
	const el = doc.getElementById('zbf-workspace-persist-status');
	if (!el) return;
	const live = store ?? (globalThis as any).Zotero?.zoterobridgeflow?.workspace?.store;
	const error = String(live?.lastError || '');
	el.setAttribute('data-l10n-args', JSON.stringify({ error }));
	if (live?.persistenceStatus === 'read-only') el.setAttribute('data-l10n-id', 'zbf-persist-status-readonly');
	else if (live?.persistenceStatus === 'disk-error') el.setAttribute('data-l10n-id', 'zbf-persist-status-disk-error');
	else el.setAttribute('data-l10n-id', 'zbf-persist-status-ok');
}

export function bindActionBtn(el: Element | null, handler: () => unknown): void {
	if (!el) return;
	let lastAt = 0;
	const run = () => {
		const now = Date.now();
		if (now - lastAt < 120) return;
		lastAt = now;
		try {
			void Promise.resolve(handler()).catch((e) => (globalThis as { Zotero?: { logError?: (x: unknown) => void } }).Zotero?.logError?.(e));
		} catch (e) { (globalThis as { Zotero?: { logError?: (x: unknown) => void } }).Zotero?.logError?.(e); }
	};
	el.addEventListener('command', run);
	el.addEventListener('click', run);
}

export function bindPreferenceActions(
	doc: Document,
	targetWin: Window | null,
	prefs: UnifiedPrefService,
	syncAll: () => void,
): void {
	const getApp = () => (globalThis as any).Zotero?.zoterobridgeflow;
	const getMainWin = () => (globalThis as any).Zotero?.getMainWindow?.() || targetWin;

	const showWriteError = (reason?: string) => {
		const status = doc.getElementById('zbf-prefs-status');
		status?.setAttribute('data-l10n-args', JSON.stringify({ reason: reason || '' }));
		setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Save failed. Retry the operation. ' + (reason || ''));
	};
	bindActionBtn(doc.getElementById('zbf-clear-cache'), async () => {
		const services = getApp()?.services;
		const result = await services?.confirmClearCitationHistory(targetWin);
		if (result === 'cancelled') return;
		if (result !== 'cleared') { showWriteError(services?.history?.lastError); return; }
		setStatusFeedback(doc, 'zbf-prefs-status-cache-cleared', 'Cleared citation history and lookup caches');
	});

	const clearIgnoredReminders = async () => {
		const app = getApp();
		const cache = app?.services?.reminders;
		if (!await cache?.clearAll()) { showWriteError(cache?.lastError); return; }
		app?.inspector?.wordCiteSection?.refreshAll?.();
		setStatusFeedback(doc, 'zbf-prefs-status-reminders-restored', 'Restored all ignored metadata reminders');
	};
	bindActionBtn(doc.getElementById('zbf-btn-restore-reminders'), clearIgnoredReminders);
	bindActionBtn(doc.getElementById('zbf-clear-ignored-reminders'), clearIgnoredReminders);

	bindActionBtn(doc.getElementById('zbf-clear-workspace-state'), () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空所有工作区分组、固定状态与已保存会话快照吗？（不影响阅读时长、简记与星级评价，此操作不可撤销）',
			'Clear all workspace groups, pinned states, and saved session snapshots? (Reading progress, brief notes, and ratings are preserved; this cannot be undone.)',
			doc,
		))) {
			return;
		}
		const app = getApp();
		const store = app?.workspace?.store;
		if (store?.clearWorkspaceLayout) {
			const cleared = store.clearWorkspaceLayout();
			syncWorkspacePersistStatus(doc, store);
			if (!cleared) {
				if (store.persistenceStatus === 'disk-error') {
					setStatusFeedback(doc, 'zbf-prefs-status-ws-disk-error', store.lastError || 'Workspace layout could not be saved');
				} else {
					setStatusFeedback(doc, 'zbf-prefs-status-ws-readonly', 'Workspace layout stayed read-only; an empty layout was not saved');
				}
				return;
			}
		} else {
			try { prefs.set('workspace.document', ''); }
			catch (error) {
				setStatusFeedback(doc, 'zbf-prefs-status-ws-disk-error', error instanceof Error ? error.message : 'Workspace layout could not be saved');
				return;
			}
		}
		app?.workspace?.refreshAllWindows?.();
		setStatusFeedback(doc, 'zbf-prefs-status-ws-cleared', '✓ Cleared workspace groups & sessions');
		if (store) syncWorkspacePersistStatus(doc, store);
	});

	const exportJsonBackup = async (title: string, defaultName: string, json: string | undefined, statusId: string, okText: string) => {
		if (!json) return;
		try {
			const cu = (targetWin as any)?.ChromeUtils || (globalThis as any).ChromeUtils;
			if (cu?.importESModule && targetWin) {
				const mod = cu.importESModule('chrome://zotero/content/modules/filePicker.mjs');
				const picker = new mod.FilePicker();
				picker.init(targetWin, title, picker.modeSave ?? 1);
				picker.appendFilter(tLocale('JSON 文件', 'JSON Files', doc), '*.json');
				picker.defaultString = defaultName;
				const rv = await picker.show();
				if ((rv === picker.returnOK || rv === picker.returnReplace) && picker.file) {
					await (globalThis as any).Zotero?.File?.putContentsAsync?.(picker.file, json);
					setStatusFeedback(doc, statusId, okText);
				}
			}
		} catch { /* ignore */ }
	};

	bindActionBtn(doc.getElementById('zbf-btn-export-workspace'), () => {
		void exportJsonBackup(
			tLocale('导出工作区布局备份 (JSON)', 'Export Workspace Layout Backup (JSON)', doc),
			`BridgeFlow-Workspace-${new Date().toISOString().slice(0, 10)}.json`,
			getApp()?.workspace?.store?.exportJson?.(),
			'zbf-prefs-status-ws-exported',
			'✓ Exported workspace layout JSON backup',
		);
	});

	bindActionBtn(doc.getElementById('zbf-btn-export-reading'), () => {
		void exportJsonBackup(
			tLocale('导出阅读时长与热力图备份 (JSON)', 'Export Reading Progress & Heatmap Backup (JSON)', doc),
			`BridgeFlow-ReadingProgress-${new Date().toISOString().slice(0, 10)}.json`,
			getApp()?.workspace?.store?.exportReadingJson?.(),
			'zbf-prefs-status-reading-exported',
			'✓ Exported reading progress & heatmap JSON backup',
		);
	});

	bindActionBtn(doc.getElementById('zbf-clear-reading-notes'), () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空所有文献的累计阅读时长与热力图记录吗？（不影响工作区分组与条目简记 Note，此操作不可撤销）',
			'Clear all reading duration and heatmap records? (Workspace groups and brief notes are preserved; this cannot be undone.)',
			doc,
		))) {
			return;
		}
		const app = getApp();
		app?.workspace?.store?.clearReadingProgress?.();
		app?.workspace?.refreshAllWindows?.();
		app?.visualNotes?.refreshLibraryViews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-reading-cleared', '✓ Cleared reading progress & heatmap cache');
	});

	bindBriefNoteMaintenanceTools({ doc, targetWin, bindActionBtn, getApp, syncAll });
	bindColorStudioPreferenceTools({ doc, targetWin, bindActionBtn, getApp, getMainWin, exportJsonBackup });
	bindActionBtn(doc.getElementById('zbf-btn-export-brief-notes'), () => {
		void exportJsonBackup(
			tLocale('导出条目简记 (Note) 备份 (JSON)', 'Export Brief Notes Backup (JSON)', doc),
			`BridgeFlow-BriefNotes-${new Date().toISOString().slice(0, 10)}.json`,
			getApp()?.workspace?.store?.exportBriefNotesJson?.(),
			'zbf-prefs-status-notes-exported',
			'✓ Exported brief notes JSON backup',
		);
	});

	bindActionBtn(doc.getElementById('zbf-clear-brief-notes'), async () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空本地独立缓存 brief-notes.json 中的条目简记吗？（不影响工作区、阅读时长及已同步到 Zotero Extra 的内容）',
			'Clear all local brief notes in brief-notes.json? (Workspace, reading progress, and Zotero Extra remarks are untouched.)',
			doc,
		))) {
			return;
		}
		const app = getApp();
		const saved = await app?.workspace?.store?.clearBriefNotes?.();
		if (!saved) {
			setStatusFeedback(doc, 'zbf-prefs-status-notes-clear-failed', 'The local brief notes cache could not be fully cleared.');
			return;
		}
		app?.workspace?.refreshAllWindows?.();
		app?.visualNotes?.refreshLibraryViews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-notes-cleared', '✓ Cleared local brief notes cache file');
	});

	bindActionBtn(doc.getElementById('zbf-btn-export-ratings'), () => {
		void exportJsonBackup(
			tLocale('导出文献星级评价备份 (JSON)', 'Export Star Ratings Backup (JSON)', doc),
			`BridgeFlow-ItemRatings-${new Date().toISOString().slice(0, 10)}.json`,
			getApp()?.services?.ratings?.exportJson?.(),
			'zbf-prefs-status-ratings-exported',
			'✓ Exported item ratings JSON backup',
		);
	});

	bindActionBtn(doc.getElementById('zbf-clear-ratings-cache'), async () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空本地独立缓存 item-ratings.json 中的文献星级评价吗？（不影响工作区、简记及 Zotero 原生字段）',
			'Clear all local star ratings in item-ratings.json? (Workspace, brief notes, and Zotero fields are untouched.)',
			doc,
		))) {
			return;
		}
		const app = getApp();
		const cache = app?.services?.ratings;
		if (!await cache?.clearAll()) { showWriteError(cache?.lastError); return; }
		app?.visualNotes?.refreshLibraryViews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-ratings-cleared', '✓ Cleared local item ratings cache file');
	});

	bindActionBtn(doc.getElementById('zbf-clear-covers-cache'), () => {
		if (targetWin?.confirm && !targetWin.confirm(tLocale(
			'确定要清空画廊 PDF 首页封面缩略图缓存（covers/）吗？下次打开画廊时会自动重新生成，不影响原 PDF 文件。',
			'Clear Gallery PDF cover thumbnail cache (covers/)? Thumbnails regenerate automatically on next open without affecting PDFs.',
			doc,
		))) {
			return;
		}
		void (getApp()?.services?.clearPdfCoverCache?.() ?? Promise.resolve(false)).then((cleared: boolean) => {
			if (!cleared) {
				setStatusFeedback(doc, 'zbf-prefs-status-covers-clear-failed', 'PDF cover cache could not be fully cleared.');
				return;
			}
			getApp()?.visualNotes?.galleryBoard?.refreshWindows?.();
			setStatusFeedback(doc, 'zbf-prefs-status-covers-cleared', '✓ Cleared Gallery PDF cover thumbnail cache');
		});
	});

	bindActionBtn(doc.getElementById('zbf-reset-defaults'), () => {
		prefs.resetAllDefaults();
		syncAll();
		targetWin?.setTimeout?.(() => syncMenulistLabels(doc), 0);
		setStatusFeedback(doc, 'zbf-prefs-status-reset', '✓ Restored all default settings');
	});

	bindActionBtn(doc.getElementById('zbf-btn-ws-save-session'), () => {
		const app = getApp();
		const mw = getMainWin();
		const openKeys = app?.workspace?.tabs?.openKeys?.(mw) || [];
		app?.workspace?.store?.saveSession?.(`Snapshot ${new Date().toLocaleTimeString()}`, { openKeys });
		app?.workspace?.refreshAllWindows?.();
		setStatusFeedback(doc, 'zbf-prefs-status-ws-snapshot', '✓ Saved current workspace snapshot');
	});

	bindActionBtn(doc.getElementById('zbf-btn-ws-reset-width'), () => {
		prefs.set('workspace.verticalSidebarWidth', 276);
		prefs.set('workspace.verticalSidebarCollapsed', false);
		syncAll();
		getApp()?.workspace?.refreshAllWindows?.();
		setStatusFeedback(doc, 'zbf-prefs-status-saved', '✓ Settings saved and applied');
	});

	bindActionBtn(doc.getElementById('zbf-btn-csl-refresh'), () => {
		void getApp()?.inspector?.refreshAllPreviews?.();
		setStatusFeedback(doc, 'zbf-prefs-status-csl-refreshed', '✓ Refreshed sidebar CSL preview & panels');
	});

	initAnnotationColorEditor(doc, prefs, () => setStatusFeedback(doc, 'zbf-prefs-status-saved', '✓ Settings saved and applied'));

	bindActionBtn(doc.getElementById('zbf-btn-reset-ann-colors'), () => {
		prefs.set('inspector.annotations.colorLabels', '');
		prefs.set('inspector.annotations.enabledColors', '');
		syncAnnotationColorInputs(doc, '', '');
		syncAll();
		setStatusFeedback(doc, 'zbf-prefs-status-saved', '✓ Settings saved and applied');
	});

	bindActionBtn(doc.getElementById('zbf-btn-open-matrix'), () => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		if (app.visualNotes?.openCurrentMatrix) app.visualNotes.openCurrentMatrix(mw);
		else app.workspace?.tabs?.openGroupAnnotationMatrix?.(mw);
	});

	bindActionBtn(doc.getElementById('zbf-btn-open-collection-hub'), () => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		app.visualNotes?.openCollectionHub?.(mw);
	});

	bindActionBtn(doc.getElementById('zbf-btn-open-gallery'), () => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		app.visualNotes?.galleryBoard?.toggleWindowGallery?.(mw);
	});

	bindActionBtn(doc.getElementById('zbf-btn-pdf-reset-zoom'), () => {
		prefs.set('inspector.pdfPreview.defaultZoom', 100);
		prefs.set('inspector.pdfPreview.mode', 'section');
		syncAll();
		setStatusFeedback(doc, 'zbf-prefs-status-pdf-reset', '✓ Restored PDF default zoom and height');
	});

	bindActionBtn(doc.getElementById('zbf-btn-default-cachedir'), () => {
		prefs.set('inspector.lookup.cacheDirectory', '');
		syncAll();
		setStatusFeedback(doc, 'zbf-prefs-status-saved', '✓ Settings saved and applied');
	});

	bindActionBtn(doc.getElementById('zbf-btn-browse-cachedir'), async () => {
		try {
			const cu = (targetWin as any)?.ChromeUtils || (globalThis as any).ChromeUtils;
			if (cu?.importESModule && targetWin) {
				const mod = cu.importESModule('chrome://zotero/content/modules/filePicker.mjs');
				const picker = new mod.FilePicker();
				picker.init(targetWin, tLocale('选择 BridgeFlow 缓存目录', 'BridgeFlow Cache Directory', doc), picker.modeGetFolder);
				if (await picker.show() === picker.returnOK && picker.file) {
					prefs.set('inspector.lookup.cacheDirectory', String(picker.file));
					syncAll();
					setStatusFeedback(doc, 'zbf-prefs-status-saved', '✓ Settings saved and applied');
				}
			}
		} catch { /* ignore */ }
	});

	bindActionBtn(doc.getElementById('zbf-btn-word-resync'), () => {
		void getApp()?.wordCite?.resyncNow?.();
		setStatusFeedback(doc, 'zbf-prefs-status-word-resynced', '✓ Triggered Word citation status sync');
	});

	bindActionBtn(doc.getElementById('zbf-btn-word-refresh'), () => {
		getApp()?.kernel?.bus?.emit('word:refresh-request', { win: getMainWin() || undefined });
		setStatusFeedback(doc, 'zbf-prefs-status-word-refreshed', '✓ Sent refresh command to active Word document');
	});

	bindActionBtn(doc.getElementById('zbf-btn-word-purge-cols'), () => {
		void getApp()?.wordCite?.collections?.purgeStaleCollections?.();
		setStatusFeedback(doc, 'zbf-prefs-status-word-purged', '✓ Purged stale Word temporary collections');
	});

	bindActionBtn(doc.getElementById('zbf-btn-word-clear-tags'), () => {
		void getApp()?.wordCite?.tagGovernance?.syncCitedItems?.(new Set());
		setStatusFeedback(doc, 'zbf-prefs-status-word-tags-cleared', '✓ Cleared all managed citation tags');
	});

	for (const days of [7, 30, 90] as const) {
		bindActionBtn(doc.getElementById(`zbf-btn-df-backfill-${days}`), async () => {
			const res = await getApp()?.dailyFolder?.backfillRecentDays?.(days, getMainWin());
			const msg = tLocale(
				`✓ 近 ${days} 天回溯完成：扫描 ${res?.scanned ?? 0} 篇，归档 ${res?.filed ?? 0} 篇`,
				`✓ Backfilled ${days}d: scanned ${res?.scanned ?? 0}, filed ${res?.filed ?? 0}`,
				doc,
			);
			setRawStatusFeedback(doc, res?.failed?.length ? tLocale('归档失败 ID：', 'Failed IDs: ', doc) + res.failed.join(', ') : msg);
		});
	}
}
