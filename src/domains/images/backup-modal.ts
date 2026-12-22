import { tLocale } from '../../kernel/locale.ts';
import type { FigureBookmarksStore } from '../../services/figure-bookmarks-store.ts';
import {
	buildBackupFolderName,
	exportFigureAssetBackup,
	inspectFigureAssetBackup,
	joinHostPath,
	restoreFigureAssetBackup,
	type FigureBackupPreflightResult,
} from '../../services/figure-backup-service.ts';
import {
	createHtml,
	pickDirectoryWithHostPicker,
	renderLocalBackupSummary,
	renderPreflightReport,
} from './backup-modal-render.ts';
import { ensureBackupModalStyles } from './backup-modal-styles.ts';

export const FIGURE_ASSET_BACKUP_MODAL_ID = 'zbf-img-backup-modal';

export interface OpenFigureAssetBackupModalOptions {
	readonly win: Window;
	readonly store: FigureBookmarksStore;
	readonly pluginVersion?: string;
	readonly pickFolder?: (title: string) => Promise<string | null>;
}

const activeByWindow = new WeakMap<Window, () => void>();
const activeClosers = new Set<() => void>();

export function closeFigureAssetBackupModal(win: Window | null | undefined): void {
	if (!win) return;
	const close = activeByWindow.get(win);
	if (close) close();
}

export function closeAllFigureAssetBackupModals(): void {
	for (const close of [...activeClosers]) {
		try { close(); } catch { /* ignore */ }
	}
	activeClosers.clear();
}

export function openFigureAssetBackupModal(opts: OpenFigureAssetBackupModalOptions): boolean {
	const { win, store, pluginVersion } = opts;
	const doc = win?.document;
	if (!win || !doc) return false;

	closeFigureAssetBackupModal(win);
	ensureBackupModalStyles(doc);

	const AbortCtor = (win as unknown as { AbortController?: typeof AbortController }).AbortController
		?? globalThis.AbortController;
	const ctrl = new AbortCtor();
	const { signal } = ctrl;

	let busy = false;
	let lastPreflight: FigureBackupPreflightResult | null = null;
	let closed = false;

	const backdrop = createHtml(doc, 'div', 'zbf-img-bk-backdrop');
	backdrop.id = FIGURE_ASSET_BACKUP_MODAL_ID;
	backdrop.setAttribute('role', 'dialog');
	backdrop.setAttribute('aria-modal', 'true');

	const dialog = createHtml(doc, 'div', 'zbf-img-bk-dialog');
	const head = createHtml(doc, 'div', 'zbf-img-bk-head');
	const titleEl = createHtml(doc, 'h2', 'zbf-img-bk-title', tLocale('科研图像独立备份与恢复', 'Figure Assets Backup & Restore', doc));
	const closeBtn = createHtml(doc, 'button', 'zbf-img-bk-close', tLocale('关闭', 'Close', doc));
	closeBtn.type = 'button';
	closeBtn.setAttribute('data-action', 'close-modal');
	head.append(titleEl, closeBtn);

	const summaryBar = createHtml(doc, 'div', 'zbf-img-bk-summary');
	summaryBar.setAttribute('data-role', 'local-summary');

	// Export card
	const exportCard = createHtml(doc, 'section', 'zbf-img-bk-card');
	const exportTitle = createHtml(doc, 'h3', 'zbf-img-bk-card-title', tLocale('导出备份目录包', 'Export Directory Bundle', doc));
	const exportDesc = createHtml(
		doc,
		'p',
		'zbf-img-bk-desc',
		tLocale(
			'导出包含 manifest.json、逐文件 SHA-256 清单、原图、子图、专辑与缓存图像的自包含目录包。',
			'Export a self-contained directory bundle with manifest.json, per-file SHA-256 checksums, originals, subfigures, albums, and images.',
			doc,
		),
	);
	const exportRow = createHtml(doc, 'div', 'zbf-img-bk-row');
	const exportInput = createHtml(doc, 'input', 'zbf-img-bk-input');
	exportInput.type = 'text';
	exportInput.setAttribute('data-role', 'export-dir-input');
	exportInput.placeholder = tLocale('选择或输入导出目录路径…', 'Choose or enter export directory path…', doc);
	const exportBrowseBtn = createHtml(doc, 'button', 'zbf-img-bk-btn', tLocale('选择目录', 'Browse…', doc));
	exportBrowseBtn.type = 'button';
	exportBrowseBtn.setAttribute('data-action', 'browse-export-dir');
	const exportRunBtn = createHtml(doc, 'button', 'zbf-img-bk-btn zbf-img-bk-btn-primary', tLocale('导出备份', 'Export Backup', doc));
	exportRunBtn.type = 'button';
	exportRunBtn.setAttribute('data-action', 'export-backup');
	exportRow.append(exportInput, exportBrowseBtn, exportRunBtn);
	const exportStatus = createHtml(doc, 'div', 'zbf-img-bk-status');
	exportStatus.setAttribute('data-role', 'export-status');
	exportStatus.hidden = true;
	exportCard.append(exportTitle, exportDesc, exportRow, exportStatus);

	// Preflight & restore card
	const restoreCard = createHtml(doc, 'section', 'zbf-img-bk-card');
	const restoreTitle = createHtml(doc, 'h3', 'zbf-img-bk-card-title', tLocale('预检与同库无损恢复', 'Preflight & Same-Library Restore', doc));
	const restoreDesc = createHtml(
		doc,
		'p',
		'zbf-img-bk-desc',
		tLocale(
			'恢复前只读校验 SHA-256、路径安全与文库一致性；拒绝路径越界、损坏与跨文库导入，写入前保存 .bak 并在失败时自动回滚。',
			'Verifies SHA-256 checksums, path safety, and library identity read-only before merging. Rejects traversal, corruption, and cross-library bundles; writes .bak and rolls back on failure.',
			doc,
		),
	);
	const restoreRow = createHtml(doc, 'div', 'zbf-img-bk-row');
	const restoreInput = createHtml(doc, 'input', 'zbf-img-bk-input');
	restoreInput.type = 'text';
	restoreInput.setAttribute('data-role', 'restore-dir-input');
	restoreInput.placeholder = tLocale('选择或输入备份目录包路径…', 'Choose or enter backup bundle directory…', doc);
	const restoreBrowseBtn = createHtml(doc, 'button', 'zbf-img-bk-btn', tLocale('选择目录', 'Browse…', doc));
	restoreBrowseBtn.type = 'button';
	restoreBrowseBtn.setAttribute('data-action', 'browse-restore-dir');
	const preflightBtn = createHtml(doc, 'button', 'zbf-img-bk-btn', tLocale('预检校验', 'Verify & Preflight', doc));
	preflightBtn.type = 'button';
	preflightBtn.setAttribute('data-action', 'preflight-backup');
	const restoreRunBtn = createHtml(doc, 'button', 'zbf-img-bk-btn zbf-img-bk-btn-primary', tLocale('确认无损合并', 'Restore & Merge', doc));
	restoreRunBtn.type = 'button';
	restoreRunBtn.setAttribute('data-action', 'restore-backup');
	restoreRunBtn.disabled = true;
	restoreRow.append(restoreInput, restoreBrowseBtn, preflightBtn, restoreRunBtn);

	const reportBox = createHtml(doc, 'div', 'zbf-img-bk-report');
	reportBox.setAttribute('data-role', 'preflight-report');
	reportBox.hidden = true;

	const restoreStatus = createHtml(doc, 'div', 'zbf-img-bk-status');
	restoreStatus.setAttribute('data-role', 'restore-status');
	restoreStatus.hidden = true;
	restoreCard.append(restoreTitle, restoreDesc, restoreRow, reportBox, restoreStatus);

	dialog.append(head, summaryBar, exportCard, restoreCard);
	backdrop.append(dialog);

	const setBusy = (next: boolean) => {
		busy = next;
		exportBrowseBtn.disabled = next;
		exportRunBtn.disabled = next;
		restoreBrowseBtn.disabled = next;
		preflightBtn.disabled = next;
		restoreRunBtn.disabled = next || !lastPreflight?.canRestore;
	};

	const showStatus = (el: HTMLElement, text: string, tone: 'ok' | 'err' | 'info') => {
		el.textContent = text;
		el.setAttribute('data-tone', tone);
		el.hidden = false;
	};

	const pickFolder = async (title: string): Promise<string | null> => {
		if (opts.pickFolder) return opts.pickFolder(title);
		return pickDirectoryWithHostPicker(win, title);
	};

	const close = () => {
		if (closed) return;
		closed = true;
		ctrl.abort();
		unsubStore();
		activeByWindow.delete(win);
		activeClosers.delete(close);
		backdrop.remove();
	};
	const unsubStore = store.onChange(() => {
		if (!closed) renderLocalBackupSummary(summaryBar, doc, win, store);
	});
	activeByWindow.set(win, close);
	activeClosers.add(close);

	closeBtn.addEventListener('click', close, { signal });
	backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); }, { signal });
	doc.addEventListener('keydown', (ev) => {
		if ((ev as KeyboardEvent).key === 'Escape') {
			ev.preventDefault();
			close();
		}
	}, { signal });

	exportBrowseBtn.addEventListener('click', () => {
		if (busy) return;
		void pickFolder(tLocale('选择备份导出父目录', 'Select Export Parent Directory', doc)).then((dir) => {
			if (!closed && dir) exportInput.value = joinHostPath(dir, buildBackupFolderName());
		});
	}, { signal });

	exportRunBtn.addEventListener('click', () => {
		if (busy) return;
		const dir = exportInput.value.trim();
		if (!dir) {
			showStatus(exportStatus, tLocale('请先选择或输入导出目录。', 'Please choose or enter an export directory first.', doc), 'err');
			return;
		}
		setBusy(true);
		void exportFigureAssetBackup(store, dir, { win, pluginVersion }).then((res) => {
			if (closed) return;
			setBusy(false);
			if (res.ok && res.manifest) {
				const c = res.manifest.counts;
				showStatus(exportStatus, tLocale(
					`导出完成：${res.bundleDir}（原图 ${c.originals}、子图 ${c.subfigures}、专辑 ${c.albums}、SHA-256 文件 ${res.manifest.files.length}）`,
					`Exported: ${res.bundleDir} (${c.originals} originals, ${c.subfigures} subfigures, ${c.albums} albums, ${res.manifest.files.length} SHA-256 entries)`,
					doc,
				), 'ok');
			} else {
				showStatus(exportStatus, tLocale(`导出失败：${res.error || '未知错误'}`, `Export failed: ${res.error || 'Unknown error'}`, doc), 'err');
			}
		});
	}, { signal });

	restoreInput.addEventListener('input', () => {
		lastPreflight = null;
		restoreRunBtn.disabled = true;
		reportBox.hidden = true;
		restoreStatus.hidden = true;
	}, { signal });

	restoreBrowseBtn.addEventListener('click', () => {
		if (busy) return;
		void pickFolder(tLocale('选择科研图像备份目录包', 'Select Figure Backup Directory Bundle', doc)).then((dir) => {
			if (!closed && dir) {
				restoreInput.value = dir;
				lastPreflight = null;
				restoreRunBtn.disabled = true;
				reportBox.hidden = true;
			}
		});
	}, { signal });

	preflightBtn.addEventListener('click', () => {
		if (busy) return;
		const dir = restoreInput.value.trim();
		if (!dir) {
			showStatus(restoreStatus, tLocale('请先选择或输入备份目录包路径。', 'Please choose or enter a backup bundle directory.', doc), 'err');
			return;
		}
		setBusy(true);
		restoreStatus.hidden = true;
		void inspectFigureAssetBackup(store, dir, { win }).then((pf) => {
			if (closed) return;
			lastPreflight = pf;
			renderPreflightReport(reportBox, doc, pf);
			setBusy(false);
		});
	}, { signal });

	restoreRunBtn.addEventListener('click', () => {
		if (busy || !lastPreflight?.canRestore) return;
		const dir = restoreInput.value.trim();
		setBusy(true);
		void restoreFigureAssetBackup(store, dir, { win }).then((res) => {
			if (closed) return;
			lastPreflight = res.preflight;
			renderPreflightReport(reportBox, doc, res.preflight);
			if (res.ok && res.summary) {
				const s = res.summary;
				showStatus(restoreStatus, tLocale(
					`同库无损合并完成：新增原图 ${s.originalsAdded}、新增子图 ${s.subfiguresAdded}、新增专辑 ${s.albumsAdded}、重复跳过 ${s.bookmarksSkipped}，已保存 .bak 快照。`,
					`Merged losslessly: +${s.originalsAdded} originals, +${s.subfiguresAdded} subfigures, +${s.albumsAdded} albums, ${s.bookmarksSkipped} duplicates skipped (.bak snapshot saved).`,
					doc,
				), 'ok');
				lastPreflight = null;
				renderLocalBackupSummary(summaryBar, doc, win, store);
			} else if (res.rolledBack) {
				showStatus(restoreStatus, tLocale(
					`恢复写入失败并已自动回滚至原本地状态：${res.error || 'I/O 错误'}`,
					`Restore write failed and rolled back cleanly to previous state: ${res.error || 'I/O error'}`,
					doc,
				), 'err');
			} else {
				showStatus(restoreStatus, tLocale(`恢复已中止：${res.error || '预检未通过'}`, `Restore aborted: ${res.error || 'Preflight failed'}`, doc), 'err');
			}
			setBusy(false);
		});
	}, { signal });

	renderLocalBackupSummary(summaryBar, doc, win, store);
	(doc.body ?? doc.documentElement)?.appendChild?.(backdrop);
	return true;
}
