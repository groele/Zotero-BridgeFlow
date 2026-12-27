import { chooseFigure, describeFigure, selectedFigure, showSearchProgress } from './si-selection.ts';
import { tLocale } from '../../kernel/locale.ts';
import { getHostReaders } from '../../services/host/host-queries.ts';
import { openSiPage } from '../../services/host/si-reader.ts';
import { previousLocation, rememberReturn, restorePosition, savePosition, type SiHost, type TabWindow } from './si-return.ts';
import {
	parseFigureReference, matchReferenceToEntries, type IndexedAttachmentFigures, type ParsedFigureReference,
} from '../../services/pdf-figures/figure-si-parser.ts';
import { resolveReaderPdfContext } from './figure-inspector-bookmarks.ts';
import {
	LOCAL_FILE_LIMIT, samePaper, scanFigures, scanLocalPdf, stillLocal, unopenedSiblings,
	type LocalFile,
} from './si-local.ts';

const running = new WeakMap<Window, AbortController>();

function figureChoices(ref: ParsedFigureReference, sources: readonly IndexedAttachmentFigures[], currentID: number) {
	// Keep every matching attachment, including weaker filename-based matches.
	// A better filename alone cannot disambiguate two versions of a paper.
	return sources.flatMap(source => matchReferenceToEntries(ref, [source], currentID).candidates)
		.sort((a, b) => a.tier - b.tier || a.pageNumber - b.pageNumber);
}

export function siCommands(
	win: TabWindow, tab: string, enabled: () => boolean,
	smart: () => boolean = () => false, includeLocal: () => boolean = () => false,
	lifetime?: AbortSignal,
) {
	const t = (cn: string, en: string) => tLocale(cn, en, win.document);
	const host = (globalThis as unknown as { Zotero: SiHost }).Zotero;
	const hasReturn = Boolean(previousLocation(host?.Reader?.getByTabID?.(tab), tab));
	const run = async (back: boolean) => {
		if (lifetime?.aborted || !enabled() || win.closed) return;
		running.get(win)?.abort();
		const ctrl = new ((win as Window & typeof globalThis).AbortController ?? globalThis.AbortController)();
		const { signal } = ctrl;
		const reader = host.Reader.getByTabID(tab);
		const ctx = reader && resolveReaderPdfContext(reader);
		const current = ctx?.attachmentID && host.Items.get(ctx.attachmentID);
		if (!enabled() || !reader || !ctx || !current || win.closed) return;
		if (!current.parentItemID) return win.alert(t('请打开有父条目的 PDF', 'Open a PDF with a parent item'));
		const paper = { parentItemID: current.parentItemID, libraryID: current.libraryID };
		const inline = smart();
		let searchingLocal = false;
		const live = () => {
			if (signal.aborted || win.closed || !enabled() || (searchingLocal && !includeLocal()) || (inline && !smart())) return false;
			const selected = win.Zotero_Tabs?.selectedID;
			if ((selected && selected !== tab) || host.Reader.getByTabID(tab) !== reader) return false;
			const active = resolveReaderPdfContext(reader);
			return active.attachmentID === current.id && active.pdfDoc === ctx.pdfDoc && samePaper(host.Items.get(current.id), paper);
		};
		if (!live()) return;
		const cancel = () => ctrl.abort();
		const begin = () => {
			running.set(win, ctrl);
			lifetime?.addEventListener('abort', cancel, { once: true });
			signal.addEventListener('abort', () => lifetime?.removeEventListener('abort', cancel), { once: true });
			win.addEventListener('unload', cancel, { signal });
			win.addEventListener('keydown', e => { if (e.key === 'Escape') ctrl.abort(); }, { signal, capture: true });
		};
		const finish = () => {
			ctrl.abort();
			if (running.get(win) === ctrl) running.delete(win);
		};
		if (back) {
			const prev = previousLocation(reader, tab);
			if (!prev || prev.libraryID !== paper.libraryID || prev.parentItemID !== paper.parentItemID ||
				!samePaper(host.Items.get(prev.id), paper)) {
				return win.alert(t('本篇没有可用的返回记录', 'No valid return point for this paper'));
			}
			begin();
			try {
				const result = await restorePosition(host, win, tab, reader, prev, signal, enabled);
				if (result === 'failed') win.alert(t('无法打开原附件', 'Could not reopen the source PDF'));
				if (result === 'changed') win.alert(t('原附件已变化或不可用，请核对文件后再打开。', 'Could not reopen the source PDF. Check the original file.'));
				if (result === 'page') win.alert(t('已返回原页，无法恢复页内位置。', 'Returned to the source page. The exact position was unavailable.'));
			} finally { finish(); }
			return;
		}
		const selection = ctx.viewWin?.getSelection()?.toString() || '';
		const label = (inline && selectedFigure(selection)) || win.prompt(
			t('输入本篇图表编号，如 Fig. S3', 'Enter a figure or table label, e.g. Fig. S3'), selection.slice(0, 80));
		if (!label || !live()) return;
		const ref = parseFigureReference(label);
		if (!ref) return win.alert(t('请输入 Fig. 2 或 Fig. S2 等编号', 'Enter a label such as Fig. 2 or Fig. S2'));
		begin();
		const watch = win.setInterval(() => { if (!live()) ctrl.abort(); }, 150);
		signal.addEventListener('abort', () => win.clearInterval(watch), { once: true });
		const progress = showSearchProgress(win, ctrl);
		const openedDocs = new Map<number, { reader: object; doc: object }>();
		const sources: IndexedAttachmentFigures[] = [];
		const files = new Map<number, LocalFile>();
		let skipped = 0;
		let limited = false;
		try {
			for (const r of new Set([reader, ...getHostReaders()])) {
				if (!live()) return;
				const c = resolveReaderPdfContext(r);
				if (!c.pdfDoc || openedDocs.has(c.attachmentID)) continue;
				const a = host.Items.get(c.attachmentID);
				if (!samePaper(a, paper)) continue;
				openedDocs.set(a.id, { reader: r, doc: c.pdfDoc });
				limited ||= Number(c.pdfDoc.numPages) > 200;
				try { sources.push(await scanFigures(a, c.pdfDoc, signal)); }
				catch { skipped++; }
			}
			if (!live()) return;
			const opened = sources.length;
			let choices = figureChoices(ref, sources, current.id);
			if (includeLocal() && !choices.some(choice => choice.tier === 1)) {
				const owner = host.Items.get(paper.parentItemID);
				const known = new Set([current.id, ...openedDocs.keys()]);
				const siblings = owner && owner.libraryID === paper.libraryID ? await unopenedSiblings(owner, paper, known) : [];
				if (!live()) return;
				if (siblings.length && includeLocal()) {
					const total = Math.min(LOCAL_FILE_LIMIT, siblings.length);
					if (!win.confirm(t(
						`已打开的 PDF 中没有精确匹配。继续检查同篇其他 ${total} 个 PDF 的本地文件？不会下载附件。`,
						`No exact match in open PDFs. Check ${total} more PDFs of this paper on disk? No downloads.`))) return;
					searchingLocal = true;
					skipped += siblings.length - total;
					for (const [i, a] of siblings.slice(0, total).entries()) {
						if (!live()) return;
						if (!samePaper(host.Items.get(a.id), paper)) { skipped++; continue; }
						progress.update(t('查找图注', 'Looking for captions') + ` · ${i + 1}/${total} · ${a.attachmentFilename || 'PDF'}`);
						const result = await scanLocalPdf(win, a, signal, live).catch(() => null);
						if (!result) { skipped++; continue; }
						limited ||= result.limited;
						sources.push(result.source);
						files.set(a.id, result.file);
					}
					choices = figureChoices(ref, sources, current.id);
				}
			}
			progress.close();
			if (!live()) return;
			if (!choices.length) {
				const detail = t(`已打开 ${opened}，其他本地 ${files.size}，跳过 ${skipped}。`,
					`Open PDFs: ${opened}. Other local PDFs: ${files.size}. Skipped: ${skipped}.`);
				win.alert(t('未找到匹配图注。', 'No matching caption. ') + detail +
					(limited ? t('每份最多检查前 200 页。', ' Checked up to 200 pages per PDF.') : ''));
				return;
			}
			const exact = choices.length === 1 && choices[0].tier === 1 && !limited && !skipped;
			const n = exact ? 1 : inline ? await chooseFigure(win, choices, signal)
				: Number(win.prompt(t('请输入候选序号', 'Enter the number of a match') + '\n' +
					choices.map((x, i) => (i + 1) + ' · ' + describeFigure(x)).join('\n')));
			const pick = choices[n - 1];
			if (!pick || !live()) return;
			const prev = await savePosition(tab, reader, current.id, paper);
			if (!live()) return;
			const file = files.get(pick.attachmentID);
			const open = openedDocs.get(pick.attachmentID);
			const unchanged = file ? await stillLocal(pick.attachmentID, file)
				: open && resolveReaderPdfContext(open.reader).pdfDoc === open.doc;
			if (!live()) return;
			if (!unchanged || !samePaper(host.Items.get(pick.attachmentID), paper)) {
				return win.alert(t('目标附件已变化，请重新查找。', 'The target PDF changed. Search again.'));
			}
			win.clearInterval(watch);
			const allowed = () => enabled() && !win.closed && (!searchingLocal || includeLocal()) && (!inline || smart())
				&& samePaper(host.Items.get(pick.attachmentID), paper);
			const target = await openSiPage(win, tab, pick.attachmentID, pick.pageNumber - 1, signal, allowed);
			if (signal.aborted || !allowed()) return;
			if (target) rememberReturn(target, pick.attachmentID, prev);
			else if (live()) win.alert(t('无法定位目标图表', 'Could not locate the requested figure'));
		} finally { finish(); }
	};
	return [false, true].filter(back => !back || hasReturn).map(back => ({
		id: back ? 'cmd:si-return' : 'cmd:si-find',
		title: '> ' + (back ? t('返回图表跳转前位置', 'Return to source page') : t('正文与 SI 图号跳转', 'Find figure in main text or SI')),
		keywords: 'SI figure table 图表 跳转 补充材料', badge: 'PDF',
		subtitle: back ? t('返回原附件', 'Return to the source PDF') : includeLocal()
			? t('先查已打开的 PDF，可继续查找同篇本地附件', 'Search open PDFs, then optionally check local attachments')
			: t('同篇已打开的 PDF', 'Open PDFs of this paper'),
		action: () => run(back).catch(error => {
			if (enabled() && !win.closed && error?.name !== 'AbortError') win.alert(t('读取图表失败', 'Could not read figures'));
		}),
	}));
}
