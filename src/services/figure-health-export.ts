import { tLocale } from '../kernel/locale.ts';
import type {
	FigureHealthIssue,
	FigureHealthRecordReport,
	FigureHealthReport,
} from './figure-health-types.ts';

export function formatFigureHealthIssue(issue: FigureHealthIssue, doc?: Document | null): string {
	const detail = issue.detail ? ` (${issue.detail})` : '';
	switch (issue.code) {
		case 'missing_source_item_ref':
			return tLocale(`缺少来源条目引用${detail}`, `Missing source item reference${detail}`, doc);
		case 'missing_source_item':
			return tLocale(`来源文献条目已删除或不存在${detail}`, `Source paper item deleted or not found${detail}`, doc);
		case 'source_item_unverifiable':
			return tLocale(`无法核验来源文献条目${detail}`, `Unable to verify source paper item${detail}`, doc);
		case 'missing_attachment_ref':
			return tLocale(`缺少来源附件引用${detail}`, `Missing source attachment reference${detail}`, doc);
		case 'missing_attachment':
			return tLocale(`来源 PDF 附件已删除或不存在${detail}`, `Source PDF attachment deleted or not found${detail}`, doc);
		case 'attachment_unverifiable':
			return tLocale(`无法核验来源 PDF 附件${detail}`, `Unable to verify source PDF attachment${detail}`, doc);
		case 'attachment_parent_mismatch':
			return tLocale(`来源附件与所属文献条目不匹配${detail}`, `Source attachment parent differs from source item${detail}`, doc);
		case 'missing_attachment_file':
			return tLocale(`附件本地文件缺失或未下载${detail}`, `Local attachment file missing or not downloaded${detail}`, doc);
		case 'attachment_file_unverifiable':
			return tLocale(`无法核验附件本地文件状态${detail}`, `Unable to verify local attachment file${detail}`, doc);
		case 'missing_annotation':
			return tLocale(`关联区域批注已删除或不存在${detail}`, `Referenced area annotation deleted or not found${detail}`, doc);
		case 'annotation_unverifiable':
			return tLocale(`无法核验关联区域批注${detail}`, `Unable to verify referenced area annotation${detail}`, doc);
		case 'annotation_parent_mismatch':
			return tLocale(`关联批注不属于当前来源附件${detail}`, `Annotation does not belong to referenced attachment${detail}`, doc);
		case 'missing_subfigure_image':
			return tLocale(`子图裁剪图像文件缺失${detail}`, `Subfigure cropped image file missing${detail}`, doc);
		case 'missing_cache_file':
			return tLocale(`已记录的缓存图像文件缺失${detail}`, `Recorded cached image file missing on disk${detail}`, doc);
		case 'empty_cache_file':
			return tLocale(`缓存图像文件为空（0 字节）${detail}`, `Cached image file is empty (0 bytes)${detail}`, doc);
		case 'invalid_cache_filename':
			return tLocale(`缓存图像文件名非法${detail}`, `Invalid cached image filename${detail}`, doc);
		case 'cache_unverifiable':
			return tLocale(`无法核验本地缓存图像文件${detail}`, `Unable to verify cached image file${detail}`, doc);
		case 'missing_album_link':
			return tLocale(`关联专辑不存在${detail}`, `Referenced album not found${detail}`, doc);
		case 'invalid_parent_self_ref':
			return tLocale(`子图父级引用指向自身${detail}`, `Subfigure parent reference points to itself${detail}`, doc);
		case 'cross_library_ref':
			return tLocale(`记录内引用跨越多个文库${detail}`, `Record references span multiple libraries${detail}`, doc);
	}
}

export function buildFigureHealthExportFilename(ext: 'json' | 'md', now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
	const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
	return `bridgeflow-figure-health-${date}-${time}.${ext}`;
}

export function formatFigureHealthReportJson(report: FigureHealthReport): string {
	const payload = {
		format: report.format,
		schemaVersion: report.schemaVersion,
		scannedAt: report.scannedAt,
		libraryID: report.libraryID,
		libraryKey: report.libraryKey,
		summary: report.summary,
		issues: report.issues.map((rec) => ({
			bookmarkId: rec.bookmarkId,
			sourceKey: rec.sourceKey,
			figure: rec.figure,
			title: rec.title,
			type: rec.isSubfigure ? 'subfigure' : 'original',
			status: rec.status,
			item: rec.item,
			attachment: rec.attachment,
			annotation: rec.annotation,
			page: rec.page,
			imageFile: rec.imageFile,
			albumIds: rec.albumIds,
			missingAlbumIds: rec.missingAlbumIds,
			checks: rec.checks,
			issues: rec.issues,
		})),
	};
	return JSON.stringify(payload, null, 2);
}

function formatRecordHeading(rec: FigureHealthRecordReport, doc?: Document | null): string {
	const kindLabel = rec.isSubfigure ? tLocale('子图', 'Subfigure', doc) : tLocale('原图', 'Original', doc);
	const fig = rec.figure || rec.bookmarkId;
	const page = rec.pageLabel || (rec.page > 0 ? `P.${rec.page}` : '');
	const parts = [`[${kindLabel}] ${fig}`, rec.title, page].filter(Boolean);
	return parts.join(' · ');
}

export function formatFigureHealthIssuesMarkdown(report: FigureHealthReport, doc?: Document | null): string {
	const s = report.summary;
	const lines: string[] = [
		`# ${tLocale('科研图像收藏健康检查问题清单', 'Scientific Figure Collection Health Report', doc)}`,
		'',
		`- ${tLocale('扫描时间', 'Scanned At', doc)}: ${report.scannedAt}`,
		`- ${tLocale('当前文库', 'Library', doc)}: ${report.libraryID !== null ? `#${report.libraryID}` : tLocale('未限定', 'Unspecified', doc)}${report.libraryKey ? ` (${report.libraryKey})` : ''}`,
		`- ${tLocale('扫描范围', 'Scope', doc)}: ${s.scanned}/${s.totalInScope} (${tLocale('原图', 'Originals', doc)} ${s.originals}, ${tLocale('子图', 'Subfigures', doc)} ${s.subfigures}${s.skippedOtherLibrary > 0 ? `, ${tLocale('已跳过其他文库', 'Skipped other libraries', doc)} ${s.skippedOtherLibrary}` : ''})`,
		`- ${tLocale('结果统计', 'Summary', doc)}: ${tLocale('正常', 'Normal', doc)} ${s.ok} · ${tLocale('缺失', 'Missing', doc)} ${s.missing} · ${tLocale('不可核验', 'Unverifiable', doc)} ${s.unverifiable}${s.cancelled ? ` · ${tLocale('已取消', 'Cancelled', doc)}` : ''}`,
	];
	if (s.optionalCacheCount > 0 || s.unbookmarkedParentCount > 0) {
		lines.push(`- ${tLocale('正常说明（未计入问题）', 'Normal Notes (Not Issues)', doc)}: ${tLocale('可选缓存未生成', 'Optional cache absent', doc)} ${s.optionalCacheCount} · ${tLocale('已取消收藏父图', 'Unbookmarked parent', doc)} ${s.unbookmarkedParentCount}`);
	}

	const missingRecs = report.issues.filter((r) => r.status === 'missing');
	const unverifiableRecs = report.issues.filter((r) => r.status === 'unverifiable');
	if (!missingRecs.length && !unverifiableRecs.length) {
		lines.push('', tLocale('未发现缺失或不可核验项。', 'No missing or unverifiable items found.', doc));
		return lines.join('\n');
	}

	const appendSection = (heading: string, list: readonly FigureHealthRecordReport[]) => {
		if (!list.length) return;
		lines.push('', `## ${heading} (${list.length})`);
		for (const rec of list) {
			lines.push('', `### ${formatRecordHeading(rec, doc)}`);
			lines.push(`- ID: \`${rec.bookmarkId}\` | ${tLocale('条目', 'Item', doc)}: \`${rec.item || '-'}\` | ${tLocale('附件', 'Attachment', doc)}: \`${rec.attachment || '-'}\``);
			if (rec.imageFile) lines.push(`- ${tLocale('缓存文件', 'Cache File', doc)}: \`${rec.imageFile}\``);
			for (const issue of rec.issues) {
				const tag = issue.severity === 'missing' ? tLocale('缺失', 'Missing', doc) : tLocale('不可核验', 'Unverifiable', doc);
				lines.push(`- [${tag}] ${formatFigureHealthIssue(issue, doc)}`);
			}
		}
	};

	appendSection(tLocale('缺失项', 'Missing Items', doc), missingRecs);
	appendSection(tLocale('不可核验项', 'Unverifiable Items', doc), unverifiableRecs);
	return lines.join('\n');
}
