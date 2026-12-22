import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import { yieldToHost } from './cooperative-scheduling.ts';
import {
	extractRecordLibraryIDs,
	resolveHostLibraryIdentity,
} from './figure-backup-schema.ts';
import type { FigureBookmarkRecord } from './figure-bookmarks-schema.ts';
import type { FigureBookmarksStore } from './figure-bookmarks-store.ts';
import {
	getHealthIoChecker,
	inspectSingleFigureRecord,
	lookupHealthHostItem,
	resolveHealthHostZotero,
	type HealthHostWindowLike,
} from './figure-health-checks.ts';
import type {
	FigureHealthLocateResult,
	FigureHealthRecordReport,
	FigureHealthReport,
	FigureHealthScanOptions,
} from './figure-health-types.ts';
import { openAttachmentReaderTab } from './host/host-queries.ts';

export * from './figure-health-types.ts';

const DEFAULT_BATCH_SIZE = 24;

export async function scanFigureCollectionHealth(
	store: FigureBookmarksStore,
	options: FigureHealthScanOptions = {},
): Promise<FigureHealthReport> {
	const nowFn = options.now ?? (() => Date.now());
	const startedAt = nowFn();
	if (!store.isLoaded()) await store.ensureLoaded();

	const snapshotItems = [...store.value.items].sort((a, b) => b.createdAt - a.createdAt);
	const snapshotAlbums = store.value.albums ? [...store.value.albums] : [];
	const validAlbumIds = new Set(snapshotAlbums.map((alb) => alb.id));
	const bookmarkIds = new Set(snapshotItems.map((it) => it.id));

	const identity = resolveHostLibraryIdentity({
		libraryID: options.libraryID,
		libraryKey: options.libraryKey,
		win: options.win,
	});
	const currentLibID = identity.libraryID;
	const inScope: FigureBookmarkRecord[] = [];
	let skippedOtherLibrary = 0;

	for (const rec of snapshotItems) {
		if (currentLibID !== null) {
			const recLibs = extractRecordLibraryIDs(rec);
			if (recLibs.length > 0 && !recLibs.includes(currentLibID)) {
				skippedOtherLibrary += 1;
				continue;
			}
		}
		inScope.push(rec);
	}

	const batchSize = Math.max(1, Math.min(200, Math.floor(options.batchSize ?? DEFAULT_BATCH_SIZE)));
	const zotero = resolveHealthHostZotero(options.win);
	const io = getHealthIoChecker();
	const yieldBatch = options.yieldBatch ?? yieldToHost;
	const records: FigureHealthRecordReport[] = [];

	let ok = 0;
	let missing = 0;
	let unverifiable = 0;
	let originals = 0;
	let subfigures = 0;
	let optionalCacheCount = 0;
	let unbookmarkedParentCount = 0;
	let missingIssueCount = 0;
	let unverifiableIssueCount = 0;
	let danglingAlbumLinks = 0;
	let cancelled = Boolean(options.signal?.aborted);
	let batchIndex = 0;

	for (let offset = 0; offset < inScope.length; offset += batchSize) {
		if (options.signal?.aborted) {
			cancelled = true;
			break;
		}
		batchIndex += 1;
		const end = Math.min(inScope.length, offset + batchSize);
		for (let i = offset; i < end; i += 1) {
			if (options.signal?.aborted) {
				cancelled = true;
				break;
			}
			const rep = await inspectSingleFigureRecord({
				record: inScope[i],
				store,
				zotero,
				io,
				validAlbumIds,
				bookmarkIds,
				signal: options.signal,
			});
			if (options.signal?.aborted) {
				cancelled = true;
				break;
			}
			records.push(rep);
			if (rep.isSubfigure) subfigures += 1;
			else originals += 1;
			if (rep.status === 'ok') ok += 1;
			else if (rep.status === 'missing') missing += 1;
			else unverifiable += 1;
			if (rep.optionalCacheAbsent) optionalCacheCount += 1;
			if (rep.parentUnbookmarked) unbookmarkedParentCount += 1;
			danglingAlbumLinks += rep.missingAlbumIds.length;
			for (const issue of rep.issues) {
				if (issue.severity === 'missing') missingIssueCount += 1;
				else unverifiableIssueCount += 1;
			}
		}
		options.onProgress?.({ scanned: records.length, total: inScope.length, ok, missing, unverifiable, batchIndex });
		if (cancelled || options.signal?.aborted) {
			cancelled = true;
			break;
		}
		if (end < inScope.length) {
			await yieldBatch();
			if (options.signal?.aborted) {
				cancelled = true;
				break;
			}
		}
	}

	const issues = records.filter((r) => r.status !== 'ok');
	return {
		format: 'zotero-bridgeflow-figure-health',
		schemaVersion: 1,
		scannedAt: new Date(nowFn()).toISOString(),
		libraryID: currentLibID,
		libraryKey: identity.libraryKey,
		summary: {
			totalInStore: snapshotItems.length,
			totalInScope: inScope.length,
			scanned: records.length,
			originals,
			subfigures,
			skippedOtherLibrary,
			ok,
			missing,
			unverifiable,
			optionalCacheCount,
			unbookmarkedParentCount,
			issueCount: missingIssueCount + unverifiableIssueCount,
			missingIssueCount,
			unverifiableIssueCount,
			albumsTotal: snapshotAlbums.length,
			danglingAlbumLinks,
			cancelled,
			durationMs: Math.max(0, nowFn() - startedAt),
		},
		records,
		issues,
	};
}

export async function locateFigureHealthSource(
	record: Pick<FigureHealthRecordReport, 'item' | 'attachment' | 'annotation' | 'page' | 'anchor'>,
	opts: { readonly win: Window; readonly kernel?: PluginKernel },
): Promise<FigureHealthLocateResult> {
	const { win, kernel } = opts;
	const zotero = resolveHealthHostZotero(win);
	const attLookup = record.attachment ? lookupHealthHostItem(zotero, record.attachment) : { state: 'missing' as const };
	if (attLookup.state === 'ok' && typeof attLookup.item.id === 'number' && attLookup.item.id > 0) {
		const attId = attLookup.item.id;
		if (record.annotation) {
			const annLookup = lookupHealthHostItem(zotero, record.annotation);
			if (annLookup.state === 'ok' && annLookup.item.key && annLookup.item.parentItemID === attId) {
				const opened = await openAttachmentReaderTab(attId, {
					pageIndex: Math.max(0, record.page - 1),
					annotationID: annLookup.item.key,
				});
				if (opened) return { ok: true, target: 'annotation' };
			}
		}
		const nav = kernel?.ports?.get?.('pdf-reader')?.navigateReaderToFigure;
		if (nav && record.anchor) {
			try {
				if (await nav(attId, record.anchor)) return { ok: true, target: 'figure' };
			} catch { /* fall back to reader open */ }
		}
		const openedAtt = await openAttachmentReaderTab(attId, record.page > 0 ? { pageIndex: record.page - 1 } : undefined);
		if (openedAtt) return { ok: true, target: 'attachment' };
	}

	const itemLookup = record.item ? lookupHealthHostItem(zotero, record.item) : { state: 'missing' as const };
	if (itemLookup.state === 'ok' && typeof itemLookup.item.id === 'number' && itemLookup.item.id > 0) {
		const itemId = itemLookup.item.id;
		const wsPort = kernel?.ports?.get?.('workspace');
		if (wsPort?.focusOrOpenItem) {
			try {
				const res = await wsPort.focusOrOpenItem({ itemID: itemId }, win);
				if (res !== 'not-found') return { ok: true, target: 'item' };
			} catch { /* fall back to ZoteroPane */ }
		}
		const pane = (win as unknown as HealthHostWindowLike).ZoteroPane;
		if (typeof pane?.selectItem === 'function') {
			try {
				await Promise.resolve(pane.selectItem(itemId));
				return { ok: true, target: 'item' };
			} catch { /* fall through */ }
		}
	}
	return { ok: false, target: 'none', reason: 'source_unavailable' };
}
