import { tLocale } from '../../kernel/locale.ts';
import { formatFigureHealthIssue } from '../../services/figure-health-export.ts';
import type {
	FigureHealthRecordReport,
	FigureHealthReport,
} from '../../services/figure-health-types.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

export type HealthFilterMode = 'issues' | 'missing' | 'unverifiable' | 'ok';

export function createHealthHtml<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className?: string,
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function makePill(doc: Document, text: string, tone?: string, role?: string): HTMLElement {
	const pill = createHealthHtml(doc, 'span', 'zbf-img-hc-pill', text);
	if (tone) pill.setAttribute('data-tone', tone);
	if (role) pill.setAttribute('data-stat', role);
	return pill;
}

export function renderHealthSummary(summaryBar: HTMLElement, doc: Document, report: FigureHealthReport): void {
	const s = report.summary;
	const pills: HTMLElement[] = [
		makePill(
			doc,
			report.libraryID !== null
				? tLocale(`当前文库 #${report.libraryID}`, `Library #${report.libraryID}`, doc)
				: tLocale('当前文库未限定', 'Library Unspecified', doc),
			'info',
			'library',
		),
		makePill(
			doc,
			tLocale(
				`已扫描 ${s.scanned}/${s.totalInScope}（原图 ${s.originals} · 子图 ${s.subfigures}）`,
				`Scanned ${s.scanned}/${s.totalInScope} (${s.originals} originals · ${s.subfigures} subfigures)`,
				doc,
			),
			undefined,
			'scanned',
		),
		makePill(doc, tLocale(`正常 ${s.ok}`, `Normal ${s.ok}`, doc), 'ok', 'ok'),
		makePill(doc, tLocale(`缺失 ${s.missing}`, `Missing ${s.missing}`, doc), 'missing', 'missing'),
		makePill(doc, tLocale(`不可核验 ${s.unverifiable}`, `Unverifiable ${s.unverifiable}`, doc), 'unverifiable', 'unverifiable'),
	];
	if (s.skippedOtherLibrary > 0) {
		pills.push(makePill(
			doc,
			tLocale(`已跳过其他文库 ${s.skippedOtherLibrary}`, `Other libraries skipped ${s.skippedOtherLibrary}`, doc),
			'info',
			'skipped-other-library',
		));
	}
	if (s.optionalCacheCount > 0) {
		pills.push(makePill(
			doc,
			tLocale(`可选缓存未生成 ${s.optionalCacheCount}（正常）`, `Optional cache absent ${s.optionalCacheCount} (normal)`, doc),
			'info',
			'optional-cache',
		));
	}
	if (s.unbookmarkedParentCount > 0) {
		pills.push(makePill(
			doc,
			tLocale(`父图已取消收藏 ${s.unbookmarkedParentCount}（独立可用）`, `Parent unbookmarked ${s.unbookmarkedParentCount} (standalone)`, doc),
			'info',
			'unbookmarked-parent',
		));
	}
	summaryBar.replaceChildren(...pills);
}

export function renderHealthFilterBar(opts: {
	readonly filterBar: HTMLElement;
	readonly doc: Document;
	readonly report: FigureHealthReport;
	readonly activeFilter: HealthFilterMode;
	readonly onSelect: (mode: HealthFilterMode) => void;
}): void {
	const { filterBar, doc, report, activeFilter, onSelect } = opts;
	const s = report.summary;
	const specs: Array<{ mode: HealthFilterMode; label: string }> = [
		{ mode: 'issues', label: tLocale(`全部问题 (${s.missing + s.unverifiable})`, `All Issues (${s.missing + s.unverifiable})`, doc) },
		{ mode: 'missing', label: tLocale(`缺失 (${s.missing})`, `Missing (${s.missing})`, doc) },
		{ mode: 'unverifiable', label: tLocale(`不可核验 (${s.unverifiable})`, `Unverifiable (${s.unverifiable})`, doc) },
		{ mode: 'ok', label: tLocale(`正常 (${s.ok})`, `Normal (${s.ok})`, doc) },
	];
	const buttons: HTMLButtonElement[] = [];
	for (const spec of specs) {
		const btn = createHealthHtml(doc, 'button', 'zbf-img-hc-filter', spec.label);
		btn.type = 'button';
		btn.setAttribute('data-filter', spec.mode);
		btn.setAttribute('aria-pressed', String(spec.mode === activeFilter));
		btn.addEventListener('click', () => onSelect(spec.mode));
		buttons.push(btn);
	}
	filterBar.replaceChildren(...buttons);
}

function statusLabel(status: FigureHealthRecordReport['status'], doc: Document): string {
	if (status === 'missing') return tLocale('缺失', 'Missing', doc);
	if (status === 'unverifiable') return tLocale('不可核验', 'Unverifiable', doc);
	return tLocale('正常', 'Normal', doc);
}

export function filterHealthRecords(
	report: FigureHealthReport,
	mode: HealthFilterMode,
): readonly FigureHealthRecordReport[] {
	if (mode === 'issues') return report.issues;
	if (mode === 'missing') return report.records.filter((r) => r.status === 'missing');
	if (mode === 'unverifiable') return report.records.filter((r) => r.status === 'unverifiable');
	return report.records.filter((r) => r.status === 'ok');
}

export function renderHealthList(opts: {
	readonly listEl: HTMLElement;
	readonly doc: Document;
	readonly report: FigureHealthReport;
	readonly mode: HealthFilterMode;
	readonly onLocate: (rec: FigureHealthRecordReport) => void;
}): void {
	const { listEl, doc, report, mode, onLocate } = opts;
	const rows = filterHealthRecords(report, mode);
	if (!rows.length) {
		const emptyMsg = mode === 'issues'
			? tLocale('当前文库未发现缺失或不可核验项。', 'No missing or unverifiable items found in the current library.', doc)
			: tLocale('当前筛选下无记录。', 'No records match this filter.', doc);
		listEl.replaceChildren(createHealthHtml(doc, 'div', 'zbf-img-hc-empty', emptyMsg));
		return;
	}

	const cards: HTMLElement[] = [];
	for (const rec of rows) {
		const card = createHealthHtml(doc, 'article', 'zbf-img-hc-row');
		card.setAttribute('data-bookmark-id', rec.bookmarkId);
		card.setAttribute('data-status', rec.status);

		const head = createHealthHtml(doc, 'div', 'zbf-img-hc-row-head');
		const meta = createHealthHtml(doc, 'div', 'zbf-img-hc-row-meta');
		const badge = createHealthHtml(doc, 'span', 'zbf-img-hc-badge', statusLabel(rec.status, doc));
		badge.setAttribute('data-status', rec.status);
		const kind = createHealthHtml(
			doc,
			'span',
			'zbf-img-hc-kind',
			rec.isSubfigure ? tLocale('子图', 'Subfigure', doc) : tLocale('原图', 'Original', doc),
		);
		const pageText = rec.pageLabel || (rec.page > 0 ? `P.${rec.page}` : '');
		const titleText = [rec.figure || rec.bookmarkId, rec.title, pageText].filter(Boolean).join(' · ');
		const titleSpan = createHealthHtml(doc, 'span', '', titleText);
		meta.append(badge, kind, titleSpan);

		const locateBtn = createHealthHtml(doc, 'button', 'zbf-img-hc-btn', tLocale('定位来源', 'Locate Source', doc));
		locateBtn.type = 'button';
		locateBtn.setAttribute('data-action', 'locate-source');
		locateBtn.setAttribute('data-bookmark-id', rec.bookmarkId);
		locateBtn.addEventListener('click', () => onLocate(rec));

		head.append(meta, locateBtn);
		card.append(head);

		const ul = createHealthHtml(doc, 'ul', 'zbf-img-hc-issues');
		for (const issue of rec.issues) {
			const li = createHealthHtml(doc, 'li', '', formatFigureHealthIssue(issue, doc));
			li.setAttribute('data-issue-code', issue.code);
			li.setAttribute('data-severity', issue.severity);
			ul.append(li);
		}
		if (rec.optionalCacheAbsent) {
			ul.append(createHealthHtml(
				doc,
				'li',
				'',
				tLocale('提示：可选本地缓存未生成，浏览时可按需从来源渲染（正常）。', 'Note: Optional local cache not generated; renders on demand from source (normal).', doc),
			));
		}
		if (rec.parentUnbookmarked) {
			ul.append(createHealthHtml(
				doc,
				'li',
				'',
				tLocale('提示：原父图已取消收藏，该子图保留独立裁剪图可正常使用。', 'Note: Original parent figure was unbookmarked; subfigure remains usable independently.', doc),
			));
		}
		if (ul.children.length > 0) card.append(ul);
		cards.push(card);
	}
	listEl.replaceChildren(...cards);
}

export function downloadHealthTextFile(
	win: Window,
	doc: Document,
	content: string,
	filename: string,
	mime: string,
): boolean {
	const trigger = (href: string): boolean => {
		try {
			const link = createHealthHtml(doc, 'a');
			link.href = href;
			link.download = filename;
			link.setAttribute('href', href);
			link.setAttribute('download', filename);
			(doc.body ?? doc.documentElement)?.appendChild?.(link);
			try { link.click(); } finally { link.remove(); }
			return true;
		} catch {
			return false;
		}
	};
	const host = win as unknown as { Blob?: typeof Blob; URL?: typeof URL; setTimeout?: typeof setTimeout };
	const BlobCtor = host.Blob ?? globalThis.Blob;
	const urlApi = host.URL ?? globalThis.URL;
	if (typeof BlobCtor === 'function' && typeof urlApi?.createObjectURL === 'function') {
		let objUrl = '';
		try {
			objUrl = urlApi.createObjectURL(new BlobCtor([content], { type: mime }));
			if (trigger(objUrl)) {
				const schedule = host.setTimeout?.bind(win) ?? globalThis.setTimeout;
				if (typeof schedule === 'function') schedule(() => { try { urlApi.revokeObjectURL?.(objUrl); } catch { /* ignore */ } }, 1500);
				return true;
			}
			urlApi.revokeObjectURL?.(objUrl);
		} catch {
			if (objUrl) try { urlApi.revokeObjectURL?.(objUrl); } catch { /* ignore */ }
		}
	}
	return trigger(`data:${mime},${encodeURIComponent(content)}`);
}
