import {
	escapeHtml,
	formatHandoutByteSize,
	sanitizeHandoutText,
	type HandoutFigureEntry,
} from './figure-gallery-handout-model.ts';

export interface BuildFigureHandoutHtmlOptions {
	readonly entries: readonly HandoutFigureEntry[];
	readonly title?: string;
	readonly subtitle?: string;
	readonly locale?: 'zh-CN' | 'en-US';
	readonly generatedAt?: Date | number;
	readonly includePersonalNotes?: boolean;
	readonly totalEmbeddedBytes?: number;
	readonly maxTotalBytes?: number;
}

const HANDOUT_CSS = `
:root{color-scheme:light;--bg:#f5f7fb;--card:#ffffff;--ink:#0f172a;--muted:#475569;--border:#dbe2ec;--accent:#1d4ed8;--warn-bg:#fffbeb;--warn-border:#f59e0b;--warn-ink:#92400e;--miss-bg:#fef2f2;--miss-border:#ef4444;--miss-ink:#991b1b}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI",sans-serif;font-size:14px;line-height:1.55}
.zbf-ho-wrap{max-width:960px;margin:0 auto;padding:24px 20px 40px}
.zbf-ho-header{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:18px 22px;margin-bottom:20px}
.zbf-ho-title{margin:0 0 6px;font-size:21px;font-weight:700;line-height:1.3}
.zbf-ho-subtitle{margin:0 0 10px;font-size:13.5px;color:var(--muted)}
.zbf-ho-stats{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12.5px;color:var(--muted)}
.zbf-ho-pill{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;border:1px solid var(--border);background:#f8fafc;font-weight:600}
.zbf-ho-pill-warn{background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn-ink)}
.zbf-ho-pill-miss{background:var(--miss-bg);border-color:var(--miss-border);color:var(--miss-ink)}
.zbf-ho-section{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:18px 22px;margin-bottom:20px;break-inside:avoid;page-break-inside:avoid}
.zbf-ho-sec-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:14px;border-bottom:1px solid var(--border)}
.zbf-ho-sec-title-group{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.zbf-ho-idx{display:inline-flex;align-items:center;justify-content:center;padding:2px 8px;border-radius:6px;background:#eff6ff;color:var(--accent);font-size:12px;font-weight:700;font-variant-numeric:tabular-nums}
.zbf-ho-fig{margin:0;font-size:17px;font-weight:700;line-height:1.3;overflow-wrap:anywhere}
.zbf-ho-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:#334155;font-size:11.5px;font-weight:600}
.zbf-ho-badge-sub{background:#f3e8ff;color:#6d28d9}
.zbf-ho-page{font-size:12.5px;font-weight:600;color:var(--muted);white-space:nowrap}
.zbf-ho-media{display:flex;align-items:center;justify-content:center;background:#ffffff;border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:14px;min-height:140px}
.zbf-ho-img{display:block;max-width:100%;max-height:66vh;width:auto;height:auto;object-fit:contain}
.zbf-ho-missing{width:100%;padding:22px 16px;border-radius:8px;border:1.5px dashed var(--miss-border);background:var(--miss-bg);color:var(--miss-ink);text-align:center}
.zbf-ho-missing[data-image-state="budget-exceeded"]{border-color:var(--warn-border);background:var(--warn-bg);color:var(--warn-ink)}
.zbf-ho-missing-title{margin:0 0 4px;font-size:14px;font-weight:700}
.zbf-ho-missing-desc{margin:0;font-size:12.5px}
.zbf-ho-meta{display:grid;gap:6px;font-size:13px}
.zbf-ho-row{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.zbf-ho-label{font-weight:700;color:var(--muted);min-width:56px;flex-shrink:0}
.zbf-ho-val{min-width:0;overflow-wrap:anywhere}
.zbf-ho-doi{color:var(--accent);text-decoration:underline;word-break:break-all}
.zbf-ho-caption,.zbf-ho-note{margin:10px 0 0;padding:10px 12px;border-radius:8px;background:#f8fafc;border:1px solid var(--border);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.zbf-ho-note{background:#fffbeb;border-color:#fde68a}
.zbf-ho-block-label{display:block;font-size:11.5px;font-weight:700;color:var(--muted);margin-bottom:4px}
@page{size:A4;margin:14mm}
@media print{
html,body{background:#ffffff;font-size:12px}
.zbf-ho-wrap{max-width:none;padding:0}
.zbf-ho-header{border-radius:0;border:none;border-bottom:1.5px solid #cbd5e1;padding:0 0 10px;margin-bottom:14px}
.zbf-ho-section{border-radius:6px;padding:12px 14px;margin:0 0 12px;break-inside:avoid;page-break-inside:avoid;break-after:page;page-break-after:always}
.zbf-ho-section:last-of-type{break-after:auto;page-break-after:auto;margin-bottom:0}
.zbf-ho-media{min-height:80px;padding:6px;margin-bottom:10px}
.zbf-ho-img{max-height:175mm}
.zbf-ho-doi{color:#1d4ed8}
}
`;

function formatDateIso(input?: Date | number): string {
	const d = input instanceof Date ? input : new Date(input ?? Date.now());
	if (Number.isNaN(d.getTime())) return '';
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function kindLabel(kind: HandoutFigureEntry['kind'], isZh: boolean): string {
	if (kind === 'table') return isZh ? '表格' : 'Table';
	if (kind === 'annotation') return isZh ? '批注' : 'Annotation';
	return isZh ? '插图' : 'Figure';
}

function renderMediaBlock(entry: HandoutFigureEntry, isZh: boolean): string {
	if (entry.imageState === 'embedded' && entry.imageDataUrl.startsWith('data:image/')) {
		const alt = escapeHtml(
			[entry.figure, entry.source.title].filter(Boolean).join(' — ') || (isZh ? '科研图表' : 'Research figure'),
		);
		const dims = entry.width > 0 && entry.height > 0
			? ` width="${Math.round(entry.width)}" height="${Math.round(entry.height)}"`
			: '';
		return `<div class="zbf-ho-media" data-image-state="embedded"><img class="zbf-ho-img" src="${escapeHtml(entry.imageDataUrl)}" alt="${alt}"${dims}></div>`;
	}
	if (entry.imageState === 'budget-exceeded') {
		const title = isZh ? '已省略内嵌图片（超出图册内存上限）' : 'Image omitted (handout memory limit reached)';
		const desc = isZh
			? '为避免导出内存溢出，已省略该图内嵌数据，完整保留来源、图号、页码与 DOI 信息。'
			: 'Image data was omitted to stay within memory limits; source, figure label, page, and DOI are preserved.';
		return `<div class="zbf-ho-media" data-image-state="budget-exceeded"><div class="zbf-ho-missing" data-image-state="budget-exceeded"><p class="zbf-ho-missing-title">${escapeHtml(title)}</p><p class="zbf-ho-missing-desc">${escapeHtml(desc)}</p></div></div>`;
	}
	const title = isZh ? '图片缺失' : 'Image unavailable';
	const desc = isZh
		? '未找到该图表的本地缓存图片或原图无法读取，请返回 Zotero 图表素材库核对原 PDF 后重新采集。'
		: 'Cached image is missing or unreadable. Return to the Zotero Figure Library to check the source PDF.';
	return `<div class="zbf-ho-media" data-image-state="missing"><div class="zbf-ho-missing" data-image-state="missing"><p class="zbf-ho-missing-title">${escapeHtml(title)}</p><p class="zbf-ho-missing-desc">${escapeHtml(desc)}</p></div></div>`;
}

function renderSection(entry: HandoutFigureEntry, isZh: boolean, includePersonalNotes: boolean): string {
	const indexBadge = `${String(entry.index).padStart(2, '0')} / ${String(entry.total).padStart(2, '0')}`;
	const figLabel = entry.figure || (isZh ? '未命名图表' : 'Untitled figure');
	const badges: string[] = [
		`<span class="zbf-ho-badge">${escapeHtml(kindLabel(entry.kind, isZh))}</span>`,
	];
	if (entry.isSubfigure) {
		const subText = entry.parentFigure
			? (isZh ? `子图 · 源自 ${entry.parentFigure}` : `Subfigure of ${entry.parentFigure}`)
			: (isZh ? '子图' : 'Subfigure');
		badges.push(`<span class="zbf-ho-badge zbf-ho-badge-sub">${escapeHtml(subText)}</span>`);
	}
	if (entry.category) {
		badges.push(`<span class="zbf-ho-badge">${escapeHtml(entry.category)}</span>`);
	}

	const pageHtml = entry.pageText
		? `<span class="zbf-ho-page">${escapeHtml(entry.pageText)}</span>`
		: `<span class="zbf-ho-page">${escapeHtml(isZh ? '页码未标注' : 'Page N/A')}</span>`;

	const sourceRows: string[] = [];
	const paperTitle = entry.source.title || (isZh ? '来源文献未关联' : 'Unlinked source');
	sourceRows.push(
		`<div class="zbf-ho-row"><span class="zbf-ho-label">${escapeHtml(isZh ? '来源' : 'Source')}</span><span class="zbf-ho-val">${escapeHtml(paperTitle)}</span></div>`,
	);
	const authorYear = [entry.source.authors, entry.source.year ? `(${entry.source.year})` : ''].filter(Boolean).join(' ');
	const citationParts = [authorYear, entry.source.venue].filter(Boolean);
	if (citationParts.length) {
		sourceRows.push(
			`<div class="zbf-ho-row"><span class="zbf-ho-label">${escapeHtml(isZh ? '文献信息' : 'Citation')}</span><span class="zbf-ho-val">${escapeHtml(citationParts.join(' · '))}</span></div>`,
		);
	}
	if (entry.source.doi && entry.source.doiUrl) {
		sourceRows.push(
			`<div class="zbf-ho-row"><span class="zbf-ho-label">DOI</span><span class="zbf-ho-val"><a class="zbf-ho-doi" href="${escapeHtml(entry.source.doiUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.source.doi)}</a></span></div>`,
		);
	}

	const captionHtml = entry.caption
		? `<div class="zbf-ho-caption"><span class="zbf-ho-block-label">${escapeHtml(isZh ? '图注' : 'Caption')}</span>${escapeHtml(entry.caption)}</div>`
		: '';
	const noteHtml = includePersonalNotes && entry.personalNote
		? `<div class="zbf-ho-note"><span class="zbf-ho-block-label">${escapeHtml(isZh ? '个人备注' : 'Personal note')}</span>${escapeHtml(entry.personalNote)}</div>`
		: '';

	return [
		`<section class="zbf-ho-section" data-figure-index="${entry.index}" data-subfigure="${entry.isSubfigure ? 'true' : 'false'}" data-image-state="${entry.imageState}">`,
		`<div class="zbf-ho-sec-head"><div class="zbf-ho-sec-title-group"><span class="zbf-ho-idx">${escapeHtml(indexBadge)}</span><h2 class="zbf-ho-fig">${escapeHtml(figLabel)}</h2>${badges.join('')}</div>${pageHtml}</div>`,
		renderMediaBlock(entry, isZh),
		`<div class="zbf-ho-meta">${sourceRows.join('')}</div>`,
		captionHtml,
		noteHtml,
		'</section>',
	].join('');
}

export function buildFigureHandoutHtml(opts: BuildFigureHandoutHtmlOptions): string {
	const isZh = opts.locale === 'zh-CN';
	const includePersonalNotes = Boolean(opts.includePersonalNotes);
	const defaultTitle = isZh ? '科研组会图册' : 'Lab Meeting Figure Handout';
	const docTitle = sanitizeHandoutText(opts.title || '') || defaultTitle;
	const subtitle = sanitizeHandoutText(opts.subtitle || '');
	const dateText = formatDateIso(opts.generatedAt);

	const total = opts.entries.length;
	const missingCount = opts.entries.filter((e) => e.imageState === 'missing').length;
	const budgetOmittedCount = opts.entries.filter((e) => e.imageState === 'budget-exceeded').length;
	const embeddedCount = total - missingCount - budgetOmittedCount;
	const totalBytes = opts.totalEmbeddedBytes ?? opts.entries.reduce((sum, e) => sum + Math.max(0, e.imageBytes || 0), 0);

	const pills: string[] = [
		`<span class="zbf-ho-pill">${escapeHtml(isZh ? `共 ${total} 张图表` : `${total} figures`)}</span>`,
		`<span class="zbf-ho-pill">${escapeHtml(isZh ? `已内嵌 ${embeddedCount} 张` : `${embeddedCount} embedded`)}</span>`,
	];
	if (dateText) {
		pills.push(`<span class="zbf-ho-pill">${escapeHtml(isZh ? `导出日期 ${dateText}` : `Exported ${dateText}`)}</span>`);
	}
	if (totalBytes > 0) {
		pills.push(`<span class="zbf-ho-pill">${escapeHtml(formatHandoutByteSize(totalBytes))}</span>`);
	}
	if (missingCount > 0) {
		pills.push(`<span class="zbf-ho-pill zbf-ho-pill-miss">${escapeHtml(isZh ? `缺图 ${missingCount} 张` : `${missingCount} missing`)}</span>`);
	}
	if (budgetOmittedCount > 0) {
		pills.push(`<span class="zbf-ho-pill zbf-ho-pill-warn">${escapeHtml(isZh ? `因内存上限省略 ${budgetOmittedCount} 张` : `${budgetOmittedCount} omitted (memory cap)`)}</span>`);
	}
	const printHint = isZh ? '离线自包含 · 打印时自动每图一页' : 'Offline self-contained · Prints one figure per page';
	pills.push(`<span class="zbf-ho-pill">${escapeHtml(printHint)}</span>`);

	const sectionsHtml = opts.entries.map((entry) => renderSection(entry, isZh, includePersonalNotes)).join('\n');

	return [
		'<!DOCTYPE html>',
		`<html lang="${isZh ? 'zh-CN' : 'en'}">`,
		'<head>',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\';">',
		`<title>${escapeHtml(docTitle)}</title>`,
		`<style>${HANDOUT_CSS}</style>`,
		'</head>',
		'<body>',
		'<div class="zbf-ho-wrap">',
		'<header class="zbf-ho-header">',
		`<h1 class="zbf-ho-title">${escapeHtml(docTitle)}</h1>`,
		subtitle ? `<p class="zbf-ho-subtitle">${escapeHtml(subtitle)}</p>` : '',
		`<div class="zbf-ho-stats">${pills.join('')}</div>`,
		'</header>',
		`<main class="zbf-ho-main">${sectionsHtml}</main>`,
		'</div>',
		'</body>',
		'</html>',
	].filter(Boolean).join('\n');
}
