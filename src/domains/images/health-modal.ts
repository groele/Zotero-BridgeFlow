import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { FigureBookmarksStore } from '../../services/figure-bookmarks-store.ts';
import {
	buildFigureHealthExportFilename,
	formatFigureHealthIssuesMarkdown,
	formatFigureHealthReportJson,
} from '../../services/figure-health-export.ts';
import {
	locateFigureHealthSource,
	scanFigureCollectionHealth,
} from '../../services/figure-health-service.ts';
import type {
	FigureHealthLocateResult,
	FigureHealthRecordReport,
	FigureHealthReport,
	FigureHealthScanOptions,
} from '../../services/figure-health-types.ts';
import {
	createHealthHtml,
	downloadHealthTextFile,
	renderHealthFilterBar,
	renderHealthList,
	renderHealthSummary,
	type HealthFilterMode,
} from './health-modal-render.ts';
import { ensureHealthModalStyles } from './health-modal-styles.ts';

export const FIGURE_HEALTH_MODAL_ID = 'zbf-img-health-modal';

export interface OpenFigureHealthModalOptions {
	readonly win: Window;
	readonly store: FigureBookmarksStore;
	readonly kernel?: PluginKernel;
	readonly scanOptions?: Omit<FigureHealthScanOptions, 'win' | 'signal' | 'onProgress'>;
	readonly locateSource?: (record: FigureHealthRecordReport) => Promise<FigureHealthLocateResult>;
	readonly onExport?: (payload: {
		readonly format: 'json' | 'md';
		readonly filename: string;
		readonly content: string;
	}) => boolean | Promise<boolean>;
}

const activeByWindow = new WeakMap<Window, () => void>();
const activeClosers = new Set<() => void>();

export function closeFigureHealthModal(win: Window | null | undefined): void {
	if (!win) return;
	const close = activeByWindow.get(win);
	if (close) close();
}

export function closeAllFigureHealthModals(): void {
	for (const close of [...activeClosers]) {
		try { close(); } catch { /* ignore */ }
	}
	activeClosers.clear();
}

export function openFigureHealthModal(opts: OpenFigureHealthModalOptions): boolean {
	const { win, store, kernel } = opts;
	const doc = win?.document;
	if (!win || !doc) return false;

	closeFigureHealthModal(win);
	ensureHealthModalStyles(doc);

	const AbortCtor = (win as unknown as { AbortController?: typeof AbortController }).AbortController
		?? globalThis.AbortController;
	const modalCtrl = new AbortCtor();
	const { signal: modalSignal } = modalCtrl;

	let scanCtrl: AbortController | null = null;
	let scanRunId = 0;
	let scanning = false;
	let closed = false;
	let lastReport: FigureHealthReport | null = null;
	let activeFilter: HealthFilterMode = 'issues';

	const backdrop = createHealthHtml(doc, 'div', 'zbf-img-hc-backdrop');
	backdrop.id = FIGURE_HEALTH_MODAL_ID;
	backdrop.setAttribute('role', 'dialog');
	backdrop.setAttribute('aria-modal', 'true');

	const dialog = createHealthHtml(doc, 'div', 'zbf-img-hc-dialog');
	const head = createHealthHtml(doc, 'div', 'zbf-img-hc-head');
	const titleEl = createHealthHtml(doc, 'h2', 'zbf-img-hc-title', tLocale('科研图像收藏健康检查', 'Figure Collection Health Check', doc));
	const closeBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn', tLocale('关闭', 'Close', doc));
	closeBtn.type = 'button';
	closeBtn.setAttribute('data-action', 'close-modal');
	head.append(titleEl, closeBtn);

	const noteEl = createHealthHtml(
		doc,
		'p',
		'zbf-img-hc-note',
		tLocale(
			'只读分批扫描当前文库的原图、子图、来源条目、附件、本地缓存与专辑关联；绝不修改原图或收藏。',
			'Read-only batched scan of current library originals, subfigures, source items, attachments, local cache, and album links; never modifies images or bookmarks.',
			doc,
		),
	);

	const toolbar = createHealthHtml(doc, 'div', 'zbf-img-hc-toolbar');
	const progressEl = createHealthHtml(doc, 'div', 'zbf-img-hc-progress', tLocale('准备扫描…', 'Preparing scan…', doc));
	progressEl.setAttribute('data-role', 'health-progress');

	const actions = createHealthHtml(doc, 'div', 'zbf-img-hc-actions');
	const cancelBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn zbf-img-hc-btn-danger', tLocale('取消扫描', 'Cancel Scan', doc));
	cancelBtn.type = 'button';
	cancelBtn.setAttribute('data-action', 'cancel-scan');
	const rescanBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn zbf-img-hc-btn-primary', tLocale('重新扫描', 'Rescan', doc));
	rescanBtn.type = 'button';
	rescanBtn.setAttribute('data-action', 'rescan');
	const exportJsonBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn', tLocale('导出 JSON', 'Export JSON', doc));
	exportJsonBtn.type = 'button';
	exportJsonBtn.setAttribute('data-action', 'export-json');
	const exportMdBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn', tLocale('导出 Markdown', 'Export Markdown', doc));
	exportMdBtn.type = 'button';
	exportMdBtn.setAttribute('data-action', 'export-md');
	actions.append(cancelBtn, rescanBtn, exportJsonBtn, exportMdBtn);
	toolbar.append(progressEl, actions);

	const summaryBar = createHealthHtml(doc, 'div', 'zbf-img-hc-summary');
	summaryBar.setAttribute('data-role', 'health-summary');

	const filterBar = createHealthHtml(doc, 'div', 'zbf-img-hc-filters');
	filterBar.setAttribute('data-role', 'health-filters');

	const statusEl = createHealthHtml(doc, 'div', 'zbf-img-hc-status');
	statusEl.setAttribute('data-role', 'health-status');
	statusEl.hidden = true;

	const listEl = createHealthHtml(doc, 'div', 'zbf-img-hc-list');
	listEl.setAttribute('data-role', 'health-list');

	dialog.append(head, noteEl, toolbar, summaryBar, filterBar, statusEl, listEl);
	backdrop.append(dialog);

	const showStatus = (text: string, tone: 'ok' | 'err' | 'info') => {
		statusEl.textContent = text;
		statusEl.setAttribute('data-tone', tone);
		statusEl.hidden = false;
	};

	const syncButtons = () => {
		cancelBtn.disabled = !scanning;
		cancelBtn.hidden = !scanning;
		rescanBtn.disabled = scanning;
		const canExport = Boolean(!scanning && lastReport);
		exportJsonBtn.disabled = !canExport;
		exportMdBtn.disabled = !canExport;
	};

	const handleLocate = (rec: FigureHealthRecordReport) => {
		const run = opts.locateSource
			? opts.locateSource(rec)
			: locateFigureHealthSource(rec, { win, kernel });
		void run.then((res) => {
			if (closed) return;
			if (res.ok) {
				showStatus(
					tLocale(`已定位来源：${rec.figure || rec.bookmarkId}`, `Located source: ${rec.figure || rec.bookmarkId}`, doc),
					'ok',
				);
			} else {
				showStatus(
					tLocale(`无法定位来源：${rec.figure || rec.bookmarkId}（条目与附件均不可用）`, `Unable to locate source: ${rec.figure || rec.bookmarkId} (item and attachment unavailable)`, doc),
					'err',
				);
			}
		});
	};

	const renderReport = (report: FigureHealthReport) => {
		renderHealthSummary(summaryBar, doc, report);
		renderHealthFilterBar({
			filterBar,
			doc,
			report,
			activeFilter,
			onSelect: (nextMode) => {
				activeFilter = nextMode;
				if (lastReport) renderReport(lastReport);
			},
		});
		renderHealthList({ listEl, doc, report, mode: activeFilter, onLocate: handleLocate });
	};

	const handleExport = (format: 'json' | 'md') => {
		if (!lastReport || scanning) return;
		const filename = buildFigureHealthExportFilename(format);
		const content = format === 'json'
			? formatFigureHealthReportJson(lastReport)
			: formatFigureHealthIssuesMarkdown(lastReport, doc);
		const mime = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
		const invoke = opts.onExport
			? Promise.resolve(opts.onExport({ format, filename, content }))
			: Promise.resolve(downloadHealthTextFile(win, doc, content, filename, mime));
		void invoke.then((ok) => {
			if (closed) return;
			showStatus(
				ok
					? tLocale(`已导出问题清单：${filename}`, `Exported issue report: ${filename}`, doc)
					: tLocale('导出问题清单失败', 'Failed to export issue report', doc),
				ok ? 'ok' : 'err',
			);
		});
	};

	const startScan = () => {
		scanCtrl?.abort();
		const runId = ++scanRunId;
		const ctrl = new AbortCtor();
		scanCtrl = ctrl;
		scanning = true;
		statusEl.hidden = true;
		progressEl.textContent = tLocale('正在分批扫描…', 'Scanning in batches…', doc);
		syncButtons();

		void scanFigureCollectionHealth(store, {
			...(opts.scanOptions ?? {}),
			win,
			signal: ctrl.signal,
			onProgress: (p) => {
				if (closed || runId !== scanRunId) return;
				progressEl.textContent = tLocale(
					`正在扫描 ${p.scanned}/${p.total}（缺失 ${p.missing} · 不可核验 ${p.unverifiable}）…`,
					`Scanning ${p.scanned}/${p.total} (Missing ${p.missing} · Unverifiable ${p.unverifiable})…`,
					doc,
				);
			},
		}).then((report) => {
			if (closed || runId !== scanRunId) return;
			scanning = false;
			if (scanCtrl === ctrl) scanCtrl = null;
			lastReport = report;
			if (report.summary.cancelled) {
				progressEl.textContent = tLocale(
					`已取消扫描（已检查 ${report.summary.scanned}/${report.summary.totalInScope}）`,
					`Scan cancelled (${report.summary.scanned}/${report.summary.totalInScope} checked)`,
					doc,
				);
			} else {
				progressEl.textContent = tLocale(
					`扫描完成（耗时 ${report.summary.durationMs} ms）`,
					`Scan complete (${report.summary.durationMs} ms)`,
					doc,
				);
			}
			renderReport(report);
			syncButtons();
		});
	};

	const close = () => {
		if (closed) return;
		closed = true;
		scanRunId += 1;
		scanCtrl?.abort();
		scanCtrl = null;
		scanning = false;
		modalCtrl.abort();
		activeByWindow.delete(win);
		activeClosers.delete(close);
		backdrop.remove();
	};

	activeByWindow.set(win, close);
	activeClosers.add(close);

	closeBtn.addEventListener('click', close, { signal: modalSignal });
	backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) close(); }, { signal: modalSignal });
	doc.addEventListener('keydown', (ev) => {
		if ((ev as KeyboardEvent).key === 'Escape') {
			ev.preventDefault();
			close();
		}
	}, { signal: modalSignal });

	cancelBtn.addEventListener('click', () => {
		if (!scanning || !scanCtrl) return;
		scanCtrl.abort();
		progressEl.textContent = tLocale('正在取消扫描…', 'Cancelling scan…', doc);
	}, { signal: modalSignal });
	rescanBtn.addEventListener('click', () => { if (!scanning) startScan(); }, { signal: modalSignal });
	exportJsonBtn.addEventListener('click', () => handleExport('json'), { signal: modalSignal });
	exportMdBtn.addEventListener('click', () => handleExport('md'), { signal: modalSignal });

	(doc.body ?? doc.documentElement)?.appendChild?.(backdrop);
	startScan();
	return true;
}
