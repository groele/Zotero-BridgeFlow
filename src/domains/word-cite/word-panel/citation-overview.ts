import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { isRegularValidItem, safeGetItemField } from '../../../services/item-resolution.ts';
import { resolveZoteroItemType } from './word-cite-reminder-rules.ts';

export type Metric = 'papers' | 'mentions';
export type Dimension = 'journal' | 'year';
export type Selection = Partial<Record<Dimension, string>>;
export interface CitationRow {
	id: number;
	ordinal: number;
	title: string;
	journal: string;
	name: string;
	year: string;
	mentions: number;
	available: boolean;
}

export interface Bucket {
	key: string;
	label: string;
	count: number;
}

const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const journalID = (name: string) => 'journal:' + normalize(name).toLowerCase();

export function publicationYear(value: string): string {
	const matches = normalize(value).match(/(?<!\d)[1-9]\d{3}(?!\d)/g) ?? [];
	return new Set(matches).size === 1 ? matches[0] ?? '' : '';
}

// Only read the selected Word session. Broken links have no local ID and stay outside the denominator.
export function citationRows(snapshot: CitationSnapshotPayload, lookup: (id: number) => unknown, zh: boolean): CitationRow[] {
	if (!snapshot.activeSessionID) return [];
	const rows: CitationRow[] = [];
	const aliases = new Map<string, Map<string, string>>();
	const fullTitles = new Set<string>();
	const abbreviated: CitationRow[] = [];
	for (const [id, badge] of snapshot.byItemID) {
		let item: unknown;
		try { item = lookup(id); if (!isRegularValidItem(item)) item = null; } catch { item = null; }
		const field = (key: string) => normalize(safeGetItemField(item, key));
		const type = resolveZoteroItemType(item);
		const full = field('publicationTitle'), short = field('journalAbbreviation');
		const isJournal = type === 'journalArticle' || (!type && Boolean(full || short));
		const journal = !item ? 'unavailable' : !isJournal ? 'other' : full || short ? journalID(full || short) : 'missing';
		const name = !item ? (zh ? '条目不可用' : 'Unavailable item')
			: !isJournal ? (zh ? '非期刊文献' : 'Non-journal items')
				: full || short || (zh ? '期刊未填' : 'Missing journal');
		const row: CitationRow = {
			id, ordinal: badge.ordinal, title: field('title') || badge.shortText || (zh ? '无题名' : 'Untitled'),
			journal, name, year: publicationYear(field('year')) || publicationYear(field('date')),
			mentions: Number.isSafeInteger(badge.occurrences) && Number(badge.occurrences) > 0 ? Number(badge.occurrences) : 1,
			available: Boolean(item),
		};
		rows.push(row);
		if (isJournal && full) fullTitles.add(journal);
		if (!isJournal || !short) continue;
		if (!full) { abbreviated.push(row); continue; }
		const key = journalID(short);
		if (!aliases.has(key)) aliases.set(key, new Map());
		aliases.get(key)!.set(journal, full);
	}
	// Resolve a short-only entry only when this manuscript supplies an unambiguous mapping.
	for (const row of abbreviated) {
		const matches = aliases.get(row.journal);
		if (!matches) continue;
		if (matches.size === 1 && (!fullTitles.has(row.journal) || matches.has(row.journal))) {
			[row.journal, row.name] = Array.from(matches)[0];
		} else {
			row.journal = 'abbreviation:' + row.journal;
			row.name += zh ? '（缩写待确认）' : ' (ambiguous abbreviation)';
		}
	}
	return rows.sort((a, b) => a.ordinal - b.ordinal || a.id - b.id);
}

export function matches(row: CitationRow, selected: Selection): boolean {
	return (selected.journal === undefined || selected.journal === row.journal)
		&& (selected.year === undefined || selected.year === row.year);
}

export function weight(row: CitationRow, metric: Metric): number {
	return metric === 'papers' ? 1 : row.mentions;
}

export function distribution(rows: readonly CitationRow[], dimension: Dimension, metric: Metric, zh: boolean): Bucket[] {
	const buckets = new Map<string, Bucket>();
	for (const row of rows) {
		const key = row[dimension];
		const label = dimension === 'journal' ? row.name : row.year || (zh ? '未知' : 'N/A');
		const entry = buckets.get(key) ?? { key, label, count: 0 };
		entry.count += weight(row, metric);
		buckets.set(key, entry);
	}
	return Array.from(buckets.values()).sort((a, b) => dimension === 'year'
		? Number(a.key || Infinity) - Number(b.key || Infinity)
		: b.count - a.count || a.label.localeCompare(b.label));
}

// Keep adjacent publication years equally spaced, including gaps. Sparse historical data stays compact.
export function yearAxis(rows: readonly CitationRow[], buckets: Bucket[]): { continuous: boolean; groups: Bucket[] } {
	const years = rows.map(row => Number(row.year)).filter(year => year > 0);
	const first = years.reduce((a, b) => Math.min(a, b), Infinity);
	const last = years.reduce((a, b) => Math.max(a, b), 0);
	if (!years.length || last - first > 50) return { continuous: false, groups: buckets };
	const index = new Map(buckets.map(entry => [entry.key, entry]));
	const groups: Bucket[] = [];
	for (let n = first; n <= last; n++) {
		const key = String(n);
		groups.push(index.get(key) ?? { key, label: key, count: 0 });
	}
	const unknown = index.get('');
	if (unknown) groups.push(unknown);
	return { continuous: true, groups };
}

function safeCell(value: string): string {
	const s = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
	return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// A tidy (non-dense) cross-tab export, including both denominators for spreadsheet pivots.
export function citationTable(rows: readonly CitationRow[], zh: boolean): string {
	const grouped = new Map<string, CitationRow[]>();
	for (const row of rows) {
		if (!grouped.has(row.journal)) grouped.set(row.journal, []);
		grouped.get(row.journal)!.push(row);
	}
	const lines = [zh ? '期刊或类别\t发表年份\t文献篇数\t文内引用次数' : 'Journal or category\tYear\tReferences\tMentions'];
	for (const journal of distribution(rows, 'journal', 'papers', zh)) {
		const group = grouped.get(journal.key)!;
		const counts = new Map(distribution(group, 'year', 'mentions', zh).map(e => [e.key, e.count]));
		for (const year of distribution(group, 'year', 'papers', zh)) {
			lines.push([safeCell(journal.label), year.label, year.count, counts.get(year.key)].join('\t'));
		}
	}
	return lines.join('\n');
}

export async function loadCitationRows(snapshot: CitationSnapshotPayload, zh: boolean, signal: AbortSignal, strict = false): Promise<CitationRow[]> {
	const items = (globalThis as any).Zotero?.Items;
	if (strict && !items?.get) throw new Error('Zotero items unavailable');
	const cached = (id: number) => { try { return items?.get?.(id); } catch { return undefined; } };
	const missing = [...snapshot.byItemID.keys()].filter(id => !cached(id));
	const fetched = new Map<number, unknown>();
	for (let i = 0; i < missing.length && !signal.aborted && items?.getAsync; i += 100) {
		try {
			const batch = await items.getAsync(missing.slice(i, i + 100));
			for (const item of Array.isArray(batch) ? batch : [batch]) if (item?.id) fetched.set(item.id, item);
		} catch (error) {
			if (strict) throw error;
			// Keep unresolved records visible during background synchronization.
		}
	}
	return signal.aborted ? [] : citationRows(snapshot, id => fetched.get(id) ?? cached(id), zh);
}
