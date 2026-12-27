import { tLocale } from '../kernel/locale.ts';
import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { initAnnotationColorEditor, syncAnnotationColorInputs } from './color-editor.ts';
import { bindBriefNoteMaintenanceTools } from './brief-note-tools.ts';
import { bindColorStudioPreferenceTools } from './color-studio-tools.ts';
import { bindImagesActions } from './images-tools.ts';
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

export function bindActionBtn(el: Element | null, handler: () => unknown, options?: AddEventListenerOptions): void {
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
	el.addEventListener('command', run, options);
	el.addEventListener('click', run, options);
}

export function bindPreferenceActions(
	doc: Document,
	targetWin: Window | null,
	prefs: UnifiedPrefService,
	syncAll: () => void,
	options?: AddEventListenerOptions,
): (()=>void) | undefined {
	const getApp = () => (globalThis as any).Zotero?.zoterobridgeflow;
	const getMainWin = () => (globalThis as any).Zotero?.getMainWindow?.() || targetWin;
	const bind = (el: Element | null, fn: () => unknown) => bindActionBtn(el, fn, options);
	const onBtn = (id: string, fn: () => unknown) => bind(doc.getElementById(id), fn);
	const status = (suffix: string, text = '✓') => setStatusFeedback(doc, `zbf-prefs-status-${suffix}`, text);
	const confirmMsg = (zh: string, en: string) => !targetWin?.confirm || targetWin.confirm(tLocale(zh, en, doc));
	const today = () => new Date().toISOString().slice(0, 10);
	const withMainApp = (fn: (mw: Window, app: any) => void) => {
		const mw = getMainWin();
		const app = getApp();
		if (!mw || !app) return;
		mw.focus?.();
		fn(mw, app);
	};

	const layoutError = (reason?: string) => status('ws-disk-error', reason || 'Workspace layout could not be saved');
	const showWriteError = (reason?: string) => {
		const status = doc.getElementById('zbf-prefs-status');
		status?.setAttribute('data-l10n-args', JSON.stringify({ reason: reason || '' }));
		setStatusFeedback(doc, 'zbf-prefs-write-failed', 'Save failed. Retry the operation. ' + (reason || ''));
	};
	onBtn('zbf-clear-cache', async () => {
		const services = getApp()?.services;
		const result = await services?.confirmClearCitationHistory(targetWin);
		if (result === 'cancelled') return;
		if (result !== 'cleared') { showWriteError(services?.history?.lastError); return; }
		status('cache-cleared');
	});

	const clearIgnoredReminders = async () => {
		const app = getApp();
		const cache = app?.services?.reminders;
		if (!await cache?.clearAll()) { showWriteError(cache?.lastError); return; }
		app?.wordCite?.refreshPanel?.();
		status('reminders-restored', 'Restored all ignored metadata reminders');
	};
	onBtn('zbf-btn-restore-reminders', clearIgnoredReminders);
	onBtn('zbf-clear-ignored-reminders', clearIgnoredReminders);

	onBtn('zbf-clear-workspace-state', async () => {
		if (!confirmMsg(
			'确定要清空所有工作区分组、固定状态与已保存会话快照吗？（不影响阅读时长、简记与星级评价，此操作不可撤销）',
			'Clear all workspace groups, pinned states, and saved session snapshots? (Reading progress, brief notes, and ratings are preserved; this cannot be undone.)',
		)) return;
		const app = getApp();
		const store = app?.workspace?.store;
		if (!store?.clearWorkspaceLayout) { layoutError(); return; }
		const cleared = await store.clearWorkspaceLayout();
		if (getApp() !== app || targetWin?.closed) return;
		syncWorkspacePersistStatus(doc, store);
		if (!cleared) {
			if (store.readOnlyGuard || store.legacyMigrationPending) status('ws-readonly', 'Workspace layout stayed read-only; an empty layout was not saved');
			else layoutError(store.lastError);
			return;
		}
		app?.workspace?.refreshAllWindows?.();
		status('ws-cleared');
	});

	const openPicker = () => {
		const cu = (targetWin as any)?.ChromeUtils || (globalThis as any).ChromeUtils;
		if (!cu?.importESModule || !targetWin) return null;
		return new (cu.importESModule('chrome://zotero/content/modules/filePicker.mjs').FilePicker)();
	};

	const exportJsonBackup = async (title: string, defaultName: string, json: string | undefined, statusId: string) => {
		if (!json) return showWriteError();
		try {
			const picker = openPicker();
			if (!picker) return showWriteError();
			picker.init(targetWin, title, picker.modeSave ?? 1);
			picker.appendFilter(tLocale('JSON 文件', 'JSON Files', doc), '*.json');
			picker.defaultString = defaultName;
			const rv = await picker.show();
			if ((rv === picker.returnOK || rv === picker.returnReplace) && picker.file) {
				if (targetWin?.closed) return;
				await getApp().services.writeVerifiedBackup(picker.file, json);
				if (!targetWin?.closed) setStatusFeedback(doc, statusId, '✓');
			}
		} catch { if (!targetWin?.closed) showWriteError(); }
	};

	const jsonExports: ReadonlyArray<[string, string, string, string, () => string | undefined, string]> = [
		['zbf-btn-export-workspace', '导出工作区布局备份 (JSON)', 'Export Workspace Layout Backup (JSON)', 'Workspace', () => getApp()?.workspace?.store?.exportJson?.(), 'ws-exported'],
		['zbf-btn-export-reading', '导出阅读时长与热力图备份 (JSON)', 'Export Reading Progress & Heatmap Backup (JSON)', 'ReadingProgress', () => getApp()?.workspace?.store?.exportReadingJson?.(), 'reading-exported'],
		['zbf-btn-export-brief-notes', '导出条目简记 (Note) 备份 (JSON)', 'Export Brief Notes Backup (JSON)', 'BriefNotes', () => getApp()?.workspace?.store?.exportBriefNotesJson?.(), 'notes-exported'],
		['zbf-btn-export-ratings', '导出文献星级评价备份 (JSON)', 'Export Star Ratings Backup (JSON)', 'ItemRatings', () => getApp()?.services?.ratings?.exportJson?.(), 'ratings-exported'],
	];
	for (const [id, zh, en, prefix, readJson, st] of jsonExports) {
		onBtn(id, () => {
			void exportJsonBackup(tLocale(zh, en, doc), `BridgeFlow-${prefix}-${today()}.json`, readJson(), `zbf-prefs-status-${st}`);
		});
	}

	onBtn('zbf-clear-reading-notes', async () => {
		if (!confirmMsg(
			'确定要清空所有文献的累计阅读时长与热力图记录吗？（不影响工作区分组与条目简记 Note，此操作不可撤销）',
			'Clear all reading duration and heatmap records? (Workspace groups and brief notes are preserved; this cannot be undone.)',
		)) return;
		const app = getApp();
		const store = app?.workspace?.store;
		const cleared = await store?.clearReadingProgress?.();
		if (getApp() !== app || targetWin?.closed) return;
		if (!cleared) { showWriteError(store?.readingCache?.lastError); return; }
		app?.workspace?.refreshAllWindows?.();
		app?.visualNotes?.refreshLibraryViews?.();
		status('reading-cleared');
	});

	bindBriefNoteMaintenanceTools({ doc, targetWin, bindActionBtn: bind, getApp, syncAll });
	bindColorStudioPreferenceTools({ doc, targetWin, bindActionBtn: bind, getApp, getMainWin, exportJsonBackup });
	bindImagesActions({ doc, targetWin, prefs, bindActionBtn: bind, getApp, getMainWin, syncAll });

	onBtn('zbf-clear-brief-notes', async () => {
		if (!confirmMsg(
			'确定要清空本地独立缓存 brief-notes.json 中的条目简记吗？（不影响工作区、阅读时长及已同步到 Zotero Extra 的内容）',
			'Clear all local brief notes in brief-notes.json? (Workspace, reading progress, and Zotero Extra remarks are untouched.)',
		)) return;
		const app = getApp();
		if (!await app?.workspace?.store?.clearBriefNotes?.()) {
			status('notes-clear-failed', 'The local brief notes cache could not be fully cleared.');
			return;
		}
		app?.workspace?.refreshAllWindows?.();
		app?.visualNotes?.refreshLibraryViews?.();
		status('notes-cleared');
	});

	onBtn('zbf-clear-ratings-cache', async () => {
		if (!confirmMsg(
			'确定要清空本地独立缓存 item-ratings.json 中的文献星级评价吗？（不影响工作区、简记及 Zotero 原生字段）',
			'Clear all local star ratings in item-ratings.json? (Workspace, brief notes, and Zotero fields are untouched.)',
		)) return;
		const app = getApp();
		const cache = app?.services?.ratings;
		if (!await cache?.clearAll()) { showWriteError(cache?.lastError); return; }
		app?.visualNotes?.refreshLibraryViews?.();
		status('ratings-cleared');
	});

	onBtn('zbf-clear-covers-cache', () => {
		if (!confirmMsg(
			'清除 PDF、快照和在线封面缓存？保留原件和手选记录。',
			'Clear cached covers? Source files and manual choices are preserved.',
		)) return;
		void (getApp()?.services?.clearPdfCoverCache?.() ?? Promise.resolve(false)).then((cleared: boolean) => {
			if (!cleared) {
				status('covers-clear-failed', 'Cover cache could not be fully cleared.');
				return;
			}
			getApp()?.visualNotes?.galleryBoard?.refreshWindows?.();
			status('covers-cleared');
		});
	});

	onBtn('zbf-reset-defaults', () => {
		prefs.resetAllDefaults();
		syncAll();
		targetWin?.setTimeout?.(() => syncMenulistLabels(doc), 0);
		status('reset');
	});

	onBtn('zbf-btn-ws-save-session', () => {
		const app = getApp();
		const openKeys = app?.workspace?.tabs?.openKeys?.(getMainWin()) || [];
		app?.workspace?.store?.saveSession?.(`Snapshot ${new Date().toLocaleTimeString()}`, { openKeys });
		app?.workspace?.refreshAllWindows?.();
		status('ws-snapshot');
	});

	onBtn('zbf-btn-ws-reset-width', () => {
		prefs.set('workspace.verticalSidebarWidth', 276);
		prefs.set('workspace.verticalSidebarCollapsed', false);
		syncAll();
		getApp()?.workspace?.refreshAllWindows?.();
		status('saved');
	});

	onBtn('zbf-btn-csl-refresh', () => {
		void getApp()?.inspector?.refreshAllPreviews?.();
		status('csl-refreshed');
	});

	initAnnotationColorEditor(doc, prefs, () => status('saved'), options);

	onBtn('zbf-btn-reset-ann-colors', () => {
		prefs.set('inspector.annotations.colorLabels', '');
		prefs.set('inspector.annotations.enabledColors', '');
		syncAnnotationColorInputs(doc, '', '');
		syncAll();
		status('saved');
	});

	onBtn('zbf-btn-open-matrix', () => withMainApp((mw, app) => {
		if (app.visualNotes?.openCurrentMatrix) app.visualNotes.openCurrentMatrix(mw);
		else app.workspace?.tabs?.openGroupAnnotationMatrix?.(mw);
	}));
	onBtn('zbf-btn-open-collection-hub', () => withMainApp((mw, app) => app.visualNotes?.openCollectionHub?.(mw)));
	onBtn('zbf-btn-open-gallery', () => withMainApp((mw, app) => app.visualNotes?.galleryBoard?.toggleWindowGallery?.(mw)));

	onBtn('zbf-btn-pdf-reset-zoom', () => {
		prefs.set('inspector.pdfPreview.defaultZoom', 100);
		prefs.set('inspector.pdfPreview.mode', 'section');
		syncAll();
		status('pdf-reset');
	});

	onBtn('zbf-btn-default-cachedir', () => {
		prefs.set('inspector.lookup.cacheDirectory', '');
		syncAll();
		status('saved');
	});

	onBtn('zbf-btn-browse-cachedir', async () => {
		try {
			const picker = openPicker();
			if (!picker) return;
			picker.init(targetWin, tLocale('选择 BridgeFlow 缓存目录', 'BridgeFlow Cache Directory', doc), picker.modeGetFolder);
			if (await picker.show() === picker.returnOK && picker.file) {
				prefs.set('inspector.lookup.cacheDirectory', String(picker.file));
				syncAll();
				status('saved');
			}
		} catch { /* ignore */ }
	});

	onBtn('zbf-btn-word-resync', () => {
		void getApp()?.wordCite?.resyncNow?.();
		status('word-resynced');
	});
	onBtn('zbf-btn-word-refresh', () => {
		getApp()?.kernel?.bus?.emit('word:refresh-request', { win: getMainWin() || undefined });
		status('word-refreshed');
	});
	onBtn('zbf-btn-word-purge-cols', () => {
		void getApp()?.wordCite?.collections?.purgeStaleCollections?.();
		status('word-purged');
	});
	onBtn('zbf-btn-word-clear-tags', () => {
		void getApp()?.wordCite?.tagGovernance?.syncCitedItems?.(new Set());
		status('word-tags-cleared');
	});

	for (const days of [7, 30, 90] as const) {
		onBtn(`zbf-btn-df-backfill-${days}`, async () => {
			const res = await getApp()?.dailyFolder?.backfillRecentDays?.(days, getMainWin());
			const msg = tLocale(
				`✓ 近 ${days} 天回溯完成：扫描 ${res?.scanned ?? 0} 篇，归档 ${res?.filed ?? 0} 篇`,
				`✓ Backfilled ${days}d: scanned ${res?.scanned ?? 0}, filed ${res?.filed ?? 0}`,
				doc,
			);
			setRawStatusFeedback(doc, res?.failed?.length ? tLocale('归档失败 ID：', 'Failed IDs: ', doc) + res.failed.join(', ') : msg);
		});
	}
	return getApp()?.bindBackupSettings?.(doc);
}
