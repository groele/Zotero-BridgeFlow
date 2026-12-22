import { tLocale } from '../../kernel/locale.ts';
import type { FigureBookmarksStore } from '../../services/figure-bookmarks-store.ts';
import {
	isSubfigureRecord,
	resolveHostLibraryIdentity,
	type FigureBackupIssue,
	type FigureBackupPreflightResult,
} from '../../services/figure-backup-service.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';

interface HostFilePickerInstance {
	readonly modeGetFolder?: number;
	readonly returnOK?: number;
	file?: string;
	init(win: Window, title: string, mode: number): void;
	show(): Promise<number>;
}

interface HostChromeUtils {
	importESModule?(url: string): { FilePicker: new () => HostFilePickerInstance };
}

export function createHtml<K extends keyof HTMLElementTagNameMap>(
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

export async function pickDirectoryWithHostPicker(win: Window, title: string): Promise<string | null> {
	const cu = (win as unknown as { ChromeUtils?: HostChromeUtils }).ChromeUtils
		?? (globalThis as unknown as { ChromeUtils?: HostChromeUtils }).ChromeUtils;
	if (!cu?.importESModule) return null;
	try {
		const mod = cu.importESModule('chrome://zotero/content/modules/filePicker.mjs');
		const picker = new mod.FilePicker();
		picker.init(win, title, picker.modeGetFolder ?? 2);
		const rv = await picker.show();
		if (rv === (picker.returnOK ?? 0) && picker.file) {
			return String(picker.file);
		}
	} catch { /* ignore */ }
	return null;
}

export function formatBackupIssue(issue: FigureBackupIssue, doc: Document): string {
	const suffix = issue.path ? ` (${issue.path})` : '';
	switch (issue.code) {
		case 'path_traversal':
			return tLocale(`拒绝路径越界：非法路径${suffix}`, `Rejected path traversal: unsafe path${suffix}`, doc);
		case 'sha256_mismatch':
			return tLocale(`SHA-256 校验失败：文件已损坏或被篡改${suffix}`, `SHA-256 mismatch: file corrupted or tampered${suffix}`, doc);
		case 'size_mismatch':
			return tLocale(`文件大小与清单不一致${suffix}`, `File byte size differs from manifest${suffix}`, doc);
		case 'cross_library':
			return tLocale(`拒绝跨文库恢复：${issue.message}`, `Cross-library restore rejected: ${issue.message}`, doc);
		case 'missing_manifest':
			return tLocale('未找到 manifest.json 备份清单', 'Backup manifest.json not found', doc);
		case 'invalid_manifest':
			return tLocale(`备份清单无效或已损坏：${issue.message}`, `Invalid or corrupted manifest: ${issue.message}`, doc);
		case 'missing_file':
		case 'missing_image_entry':
		case 'missing_data_entry':
			return tLocale(`备份文件缺失${suffix}`, `Missing backup file${suffix}`, doc);
		case 'invalid_data':
			return tLocale(`收藏元数据已损坏：${issue.message}`, `Corrupted figure metadata: ${issue.message}`, doc);
		case 'count_mismatch':
			return tLocale('清单统计数量与数据内容不一致', 'Manifest counts do not match dataset', doc);
		case 'file_too_large':
			return tLocale(`文件超过允许体积上限${suffix}`, `File exceeds allowed size limit${suffix}`, doc);
		default:
			return `${issue.message}${suffix}`;
	}
}

export function renderLocalBackupSummary(
	summaryBar: HTMLElement,
	doc: Document,
	win: Window,
	store: FigureBookmarksStore,
): void {
	const items = store.list();
	const subfigures = items.filter(isSubfigureRecord).length;
	const originals = items.length - subfigures;
	const albums = store.listAlbums().length;
	const images = new Set(items.map((it) => it.imageFile).filter(Boolean)).size;
	const lib = resolveHostLibraryIdentity({ win });
	summaryBar.replaceChildren(
		createHtml(doc, 'span', 'zbf-img-bk-pill', tLocale(`原图 ${originals}`, `Originals ${originals}`, doc)),
		createHtml(doc, 'span', 'zbf-img-bk-pill', tLocale(`子图 ${subfigures}`, `Subfigures ${subfigures}`, doc)),
		createHtml(doc, 'span', 'zbf-img-bk-pill', tLocale(`专辑 ${albums}`, `Albums ${albums}`, doc)),
		createHtml(doc, 'span', 'zbf-img-bk-pill', tLocale(`图像文件 ${images}`, `Images ${images}`, doc)),
		...(lib.libraryID !== null
			? [createHtml(doc, 'span', 'zbf-img-bk-pill', tLocale(`当前文库 #${lib.libraryID}`, `Library #${lib.libraryID}`, doc))]
			: []),
	);
}

export function renderPreflightReport(
	reportBox: HTMLElement,
	doc: Document,
	pf: FigureBackupPreflightResult,
): void {
	reportBox.hidden = false;
	const badge = createHtml(
		doc,
		'span',
		'zbf-img-bk-badge',
		pf.canRestore
			? tLocale('预检通过 · 同库可安全合并', 'Preflight Passed · Ready to Merge', doc)
			: pf.crossLibraryRejected
				? tLocale('预检拒绝 · 跨文库不兼容', 'Rejected · Cross-Library Blocked', doc)
				: tLocale('预检失败 · 已拦截恢复', 'Preflight Failed · Restore Blocked', doc),
	);
	badge.setAttribute('data-role', 'preflight-badge');
	badge.setAttribute('data-state', pf.canRestore ? 'pass' : 'fail');

	const list = createHtml(doc, 'ul', 'zbf-img-bk-list');
	list.setAttribute('data-role', 'preflight-details');
	if (pf.manifest) {
		const c = pf.manifest.counts;
		list.append(
			createHtml(doc, 'li', '', tLocale(
				`备份包内容：原图 ${c.originals}、子图 ${c.subfigures}、专辑 ${c.albums}、SHA-256 已验文件 ${pf.verifiedFiles}/${pf.totalFiles}`,
				`Bundle contents: ${c.originals} originals, ${c.subfigures} subfigures, ${c.albums} albums, ${pf.verifiedFiles}/${pf.totalFiles} SHA-256 verified`,
				doc,
			)),
		);
	}
	if (pf.preview) {
		const p = pf.preview;
		list.append(
			createHtml(doc, 'li', '', tLocale(
				`预计合并：新增原图 ${p.originalsAdded}、新增子图 ${p.subfiguresAdded}、新增专辑 ${p.albumsAdded}、重复跳过 ${p.bookmarksSkipped}、新写入图片 ${p.imagesToWrite}`,
				`Merge preview: +${p.originalsAdded} originals, +${p.subfiguresAdded} subfigures, +${p.albumsAdded} albums, ${p.bookmarksSkipped} duplicates skipped, ${p.imagesToWrite} images to write`,
				doc,
			)),
		);
	}
	for (const issue of pf.issues) {
		const li = createHtml(doc, 'li', '', formatBackupIssue(issue, doc));
		li.setAttribute('data-issue-code', issue.code);
		list.append(li);
	}
	reportBox.replaceChildren(badge, list);
}
