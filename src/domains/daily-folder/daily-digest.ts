import { fileMembers, retryFiling } from './filing.ts';
import { decodeRemarkFromExtra } from '../../services/brief-note-codec.ts';
import { getItemStatus } from '../../services/item-status-rating.ts';
import { formatReadingProgress } from '../../services/reading-stats.ts';
import type { SharedReadingNotesFacade } from '../../services/shared-reading-notes.ts';
import {
	ensureDailyCollectionOnly,
	dailyPathGuard,
	formatIsoDateKey,
	getDailyCollectionItems,
	isDailyLibraryWritable,
	resolveDailyLibraryID,
	type DailyCollectionOptions,
} from './collection-tree.ts';

function parseItemAddedDate(raw: unknown): Date | null {
	if (!raw) return null;
	const s = String(raw).trim();
	if (!s) return null;
	const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
	if (dateOnly) {
		return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
	}
	const normalized = s.includes(' ') && !s.includes('T') ? `${s.replace(' ', 'T')}Z` : s;
	const d = new Date(normalized);
	return Number.isNaN(d.getTime()) ? null : d;
}

export async function backfillDailyCollectionsByDateAdded(
	win: Window,
	days: number,
	options: DailyCollectionOptions,
): Promise<{ failed: number[]; scanned: number; filed: number; collectionsCreated: number }> {
	const z = (win as any).Zotero;
	if (!z?.Items?.getAll) return { failed: [], scanned: 0, filed: 0, collectionsCreated: 0 };
	const libraryID = resolveDailyLibraryID(win);
	if (!isDailyLibraryWritable(win, libraryID)) return { failed: [], scanned: 0, filed: 0, collectionsCreated: 0 };
	const allItems: any[] = (await z.Items.getAll(libraryID, true, false, false)) || [];
	const cutoff = Date.now() - Math.max(1, days) * 86400000;
	const byDay = new Map<string, { date: Date; items: any[] }>();

	let scanned = 0;
	for (const item of allItems) {
		if (!item) continue;
		const isRegular = typeof item.isRegularItem === 'function' ? item.isRegularItem() : !item.parentItemID;
		if (!isRegular) continue;
		const addedDate = parseItemAddedDate(item.dateAdded);
		if (!addedDate || addedDate.getTime() < cutoff) continue;
		scanned++;
		const key = formatIsoDateKey(addedDate);
		let bucket = byDay.get(key);
		if (!bucket) {
			bucket = { date: addedDate, items: [] };
			byDay.set(key, bucket);
		}
		bucket.items.push(item);
	}

	const failed: number[] = [];
	let filed = 0;
	let collectionsCreated = 0;
	for (const { date, items } of byDay.values()) {
		const ensured = await ensureDailyCollectionOnly(win, date, options, libraryID).catch(() => null);
		if (!ensured) { failed.push(...items.map(i => i.id)); continue; }
		collectionsCreated += ensured.createdCount;
		const result = await fileMembers(items, ensured.target.id, libraryID,
			dailyPathGuard(win, libraryID, ensured.path), z.DB);
		filed += result.added;
		failed.push(...result.failed);
	}
	if (retryFiling(win, failed)) {
		const pending = new Set(failed);
		failed.length = 0;
		for (const { date, items } of byDay.values()) {
			const retry = items.filter(i => pending.has(i.id));
			if (!retry.length) continue;
			const path = await ensureDailyCollectionOnly(win, date, options, libraryID).catch(() => null);
			if (!path) { failed.push(...retry.map(i => i.id)); continue; }
			collectionsCreated += path.createdCount;
			const result = await fileMembers(retry, path.target.id, libraryID,
				dailyPathGuard(win, libraryID, path.path), z.DB);
			filed += result.added;
			failed.push(...result.failed);
		}
		if (failed.length) win.alert(failed.join(', '));
	}
	return { scanned, filed, collectionsCreated, failed };
}

export type DailyDigestReadingNotes = Pick<SharedReadingNotesFacade, 'getRemark' | 'getReadingProgress'>;

export async function buildDailyReadingDigestMarkdown(
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
	readingNotes?: DailyDigestReadingNotes,
): Promise<{ markdown: string; count: number }> {
	const items = await getDailyCollectionItems(win, date, options);
	const dateKey = formatIsoDateKey(date);
	if (!items.length) {
		return { markdown: `## 📅 ${dateKey}\n\n_(No items in this daily collection)_`, count: 0 };
	}
	const lines: string[] = [`## 📅 ${dateKey} (${items.length})`, ''];
	for (let i = 0; i < items.length; i++) {
		const it = items[i];
		const itemID = Number(it?.id || 0);
		const title = String(it.getField?.('title') || 'Untitled').replace(/\s+/g, ' ').trim();
		const creator = String(it.firstCreator || '');
		const year = String(it.getField?.('year') || it.getField?.('date') || '').slice(0, 4);
		const meta = [creator, year].filter(Boolean).join(', ');
		lines.push(`${i + 1}. **${title}**${meta ? ` (${meta})` : ''}`);
		const status = getItemStatus(it)?.label || '';
		const progText = formatReadingProgress(itemID > 0 ? readingNotes?.getReadingProgress?.(itemID) : undefined).text;
		const statusSummary = [status, progText].filter(Boolean).join(' · ');
		if (statusSummary) lines.push(`   - Status: ${statusSummary}`);
		const facadeRemark = itemID > 0 ? String(readingNotes?.getRemark?.(itemID) || '').trim() : '';
		const brief = facadeRemark || String(decodeRemarkFromExtra(it.getField?.('extra')) || '').trim();
		if (brief) lines.push(`   - Note: ${brief.replace(/\s+/g, ' ')}`);
	}
	return { markdown: lines.join('\n'), count: items.length };
}
