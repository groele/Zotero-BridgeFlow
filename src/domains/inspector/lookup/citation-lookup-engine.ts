import { monotonicNow as nowMs, yieldToHost } from '../../../services/cooperative-scheduling.ts';
import type { CitationHistoryRecord, CitationHistoryStore } from '../../../services/citation-history-store.ts';
import { isRegularValidItem, safeGetItemField } from '../../../services/item-resolution.ts';
import {
	extractIdentifier, parseCompactCitation, queryPhysicalCandidates, verifyAndFilterCandidates, type ParsedCitation,
} from './citation-lookup-parser.ts';

export interface LookupCandidate {
	readonly itemID: number;
	readonly title: string;
	readonly score: number;
	readonly source: 'history-exact' | 'history-fuzzy' | 'doi' | 'physical-exact' | 'library-weighted';
	readonly item?: any;
}

export interface RichLookupOutcome {
	readonly parsed: ParsedCitation | null;
	readonly historyMatched: boolean;
	readonly candidates: readonly LookupCandidate[];
}

const YEAR_REGEX = /\b(1[89]\d{2}|20\d{2})\b/;
const LOCAL_ITEMS_CACHE_TTL_MS = 15_000;
const SEARCH_PREFILTER_LIMIT = 1000;
const STOPWORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'vol', 'pp', 'doi', 'arxiv', 'http', 'https', 'org']);

export function extractSearchKeywords(query: string, parsed: ParsedCitation | null = null): string[] {
	const words = String(query || '')
		.toLowerCase()
		.replace(/https?:\/\/\S+/g, ' ')
		.split(/[^\p{L}\p{N}]+/u)
		.filter((w) => {
			if (!w || /^\d+$/.test(w)) return false;
			if (STOPWORDS.has(w)) return false;
			return /[\u4e00-\u9fff]/.test(w) ? w.length >= 2 : w.length >= 4;
		});
	const ranked: string[] = [];
	const seen = new Set<string>();
	const push = (w: string) => {
		const clean = w.trim();
		if (clean && !seen.has(clean)) {
			seen.add(clean);
			ranked.push(clean);
		}
	};
	if (parsed?.journalText) {
		for (const token of parsed.journalText.toLowerCase().split(/\s+/)) {
			if (token.length >= 4 && !STOPWORDS.has(token)) push(token);
		}
	}
	words.sort((a, b) => b.length - a.length);
	for (const w of words) {
		push(w);
		if (ranked.length >= 4) break;
	}
	return ranked.slice(0, 4);
}

function containsStandaloneToken(haystackLower: string, tokenLower: string): boolean {
	if (!tokenLower) return false;
	let pos = haystackLower.indexOf(tokenLower);
	while (pos !== -1) {
		const before = pos === 0 ? '' : haystackLower[pos - 1];
		const after = pos + tokenLower.length >= haystackLower.length ? '' : haystackLower[pos + tokenLower.length];
		if ((!/[a-z0-9]/.test(before)) && (!/[a-z0-9]/.test(after))) return true;
		pos = haystackLower.indexOf(tokenLower, pos + 1);
	}
	return false;
}

export function extractDoi(input: string): string {
	return extractIdentifier(String(input || '')).doi || '';
}

export function extractYear(input: string): string {
	const match = String(input || '').match(YEAR_REGEX);
	return match ? match[0] : '';
}

export class CitationLookupEngine {
	private readonly history: CitationHistoryStore;
	private readonly localItemsCache = new Map<number, { expires: number; result: Promise<any[]> }>();

	constructor(history: CitationHistoryStore) {
		this.history = history;
	}

	clearCache(): void {
		this.localItemsCache.clear();
	}

	async resolveRich(
		rawQuery: string,
		options: { libraryID?: number; useHistory?: boolean; libraryItems?: readonly any[]; signal?: AbortSignal } = {},
	): Promise<RichLookupOutcome> {
		const query = String(rawQuery || '').trim();
		const empty: RichLookupOutcome = { parsed: null, historyMatched: false, candidates: [] };
		const { signal } = options;
		if (!query || signal?.aborted) return empty;
		const parsed = parseCompactCitation(query);
		const inScope = (libraryID?: number) => options.libraryID == null || options.libraryID === libraryID;

		if (options.useHistory !== false) {
			const exact = this.history.lookupExact(query, options.libraryID);
			if (exact && inScope(exact.libraryID)) {
				const liveItem = await this.resolveLiveItem(exact, options.libraryItems);
				if (signal?.aborted) return empty;
				if (liveItem && (!(parsed?.doi || parsed?.arxiv) || verifyAndFilterCandidates([liveItem], parsed).length)) {
					return {
						parsed: null,
						historyMatched: true,
						candidates: [{ itemID: exact.itemID, title: liveItem ? String(liveItem.getField?.('title') || exact.title) : exact.title, score: 100, source: 'history-exact', item: liveItem }],
					};
				}
			}

			const fuzzy = parsed?.doi || parsed?.arxiv ? [] : await this.history.searchFuzzyAsync(query, 5, options.libraryID, signal);
			if (signal?.aborted) return empty;
			if (fuzzy.length) {
				const liveHits: LookupCandidate[] = [];
				const seenFuzzy = new Set<number>();
				for (const rec of fuzzy) {
					if (seenFuzzy.has(rec.itemID)) continue;
					const liveItem = await this.resolveLiveItem(rec, options.libraryItems);
					if (signal?.aborted) return empty;
					if (liveItem) {
						seenFuzzy.add(rec.itemID);
						liveHits.push({
							itemID: rec.itemID,
							title: String(liveItem.getField?.('title') || rec.title),
							score: 90,
							source: 'history-fuzzy',
							item: liveItem,
						});
					}
				}
				if (liveHits.length) {
					return { parsed: null, historyMatched: true, candidates: liveHits };
				}
			}
		}

		if (parsed && !options.libraryItems) {
			const verified = await queryPhysicalCandidates(parsed, options.libraryID, signal);
			if (signal?.aborted) return empty;
			if (verified.length) {
				return {
					parsed,
					historyMatched: false,
					candidates: verified.map((it) => ({
						itemID: Number(it.id || 0),
						title: String(it.getField?.('title') || ''),
						score: 99,
						source: 'physical-exact',
						item: it,
					})),
				};
			}
		}

		if (parsed?.arxiv && !parsed.doi && !options.libraryItems) {
			return { parsed, historyMatched: false, candidates: [] };
		}
		const weighted = await this.weightedSearch(query, parsed, options.libraryItems, options.libraryID, signal);
		return { parsed, historyMatched: false, candidates: weighted };
	}

	async lookup(rawQuery: string, libraryItems?: readonly any[]): Promise<LookupCandidate[]> {
		const outcome = await this.resolveRich(rawQuery, { useHistory: true, libraryItems });
		return [...outcome.candidates];
	}

	private async resolveLiveItem({ itemID, itemKey, libraryID }: CitationHistoryRecord, libraryItems?: readonly any[]): Promise<any | null> {
		const hostItems = (globalThis as any).Zotero?.Items;
		const item = libraryItems ? libraryItems.find(it => it?.id === itemID) : typeof hostItems?.getAsync === 'function'
			? await hostItems.getAsync(itemID).catch(() => null)
			: hostItems?.get?.(itemID);
		if (!isRegularValidItem(item)) return null;
		if (item.libraryID != null && item.libraryID !== libraryID) return null;
		if (item.key && itemKey && item.key !== itemKey) return null;
		return item;
	}

	private async prefilterCandidatesViaSearch(
		query: string,
		parsed: ParsedCitation | null,
		libraryID?: number,
		signal?: AbortSignal,
	): Promise<any[] | null> {
		const zotero = (globalThis as { Zotero?: { Search?: new (opts: { libraryID?: number }) => { addCondition(a: string, b: string, c?: string): void; search(): Promise<number[]> }; Items?: { getAsync?: (ids: number[]) => Promise<unknown[]> }; Libraries?: { userLibraryID?: number } } }).Zotero;
		if (typeof zotero?.Search !== 'function' || typeof zotero?.Items?.getAsync !== 'function') return null;
		const targetLibID = libraryID ?? zotero?.Libraries?.userLibraryID ?? 1;
		const targetDoi = parsed?.doi;
		const targetYear = extractYear(query);
		const keywords = extractSearchKeywords(query, parsed);
		if (!targetDoi && !targetYear && !keywords.length) return null;

		try {
			const search = new zotero.Search({ libraryID: targetLibID });
			if (targetDoi) {
				search.addCondition('DOI', 'contains', targetDoi);
			} else if (targetYear) {
				search.addCondition('quicksearch-titleCreatorYear', 'contains', targetYear);
			} else {
				search.addCondition('joinMode', 'any');
				for (const kw of keywords.slice(0, 2)) {
					search.addCondition('quicksearch-titleCreatorYear', 'contains', kw);
				}
			}
			const rawIDs = await search.search();
			if (signal?.aborted) return [];
			if (!Array.isArray(rawIDs)) return null;
			if (rawIDs.length === 0) return targetDoi ? [] : null;
			const items = [];
			for (let start = 0; start < rawIDs.length; start += SEARCH_PREFILTER_LIMIT) {
				if (signal?.aborted) return [];
				const part = await zotero.Items.getAsync(rawIDs.slice(start, start + SEARCH_PREFILTER_LIMIT));
				if (Array.isArray(part)) items.push(...part);
			}
			if (signal?.aborted) return [];
			return Array.isArray(items) && items.length ? items : null;
		} catch {
			return null;
		}
	}

	private async weightedSearch(query: string, parsed: ParsedCitation | null, libraryItems?: readonly any[], libraryID?: number, signal?: AbortSignal): Promise<LookupCandidate[]> {
		const host = globalThis as { Zotero?: { Search?: unknown } };
		const hasHostSearch = !libraryItems && typeof host.Zotero?.Search === 'function';
		const candidates = libraryItems
			?? (hasHostSearch ? await this.prefilterCandidatesViaSearch(query, parsed, libraryID, signal) : null)
			?? await this.fetchLocalLibraryItems(libraryID);
		if (signal?.aborted) return [];
		const targetDoi = parsed?.doi;
		const targetYear = extractYear(query);
		const lowerQuery = query.toLowerCase();
		const results: LookupCandidate[] = [];
		const retain = (candidate: LookupCandidate) => {
			if (results.length === 8 && results[7].score >= candidate.score) return;
			const index = results.findIndex(previous => previous.score < candidate.score);
			if (index < 0) results.push(candidate);
			else results.splice(index, 0, candidate);
			if (results.length > 8) results.pop();
		};
		const seen = new Set<number>();
		let deadline = nowMs() + 6;

		for (const item of candidates) {
			if (signal?.aborted) return [];
			if (nowMs() >= deadline) {
				await yieldToHost();
				if (signal?.aborted) return [];
				deadline = nowMs() + 6;
			}
			if (!isRegularValidItem(item) || (libraryID != null && item.libraryID != null && item.libraryID !== libraryID)) continue;
			const id = Number(item.id || 0);
			if (!id || seen.has(id)) continue;

			const title = safeGetItemField(item, 'title') || String(item.title || '');
			seen.add(id);
			if (parsed?.arxiv && !targetDoi) {
				if (verifyAndFilterCandidates([item], parsed).length) results.push({ itemID: id, title, score: 99, source: 'physical-exact', item });
				continue;
			}
			if (targetDoi) {
				const doi = extractDoi(safeGetItemField(item, 'DOI') || String(item.DOI || ''));
				if (doi === targetDoi) {
					results.push({ itemID: id, title, score: 98, source: 'doi', item });
				}
				continue;
			}

			let score = 0;
			const year = extractYear(safeGetItemField(item, 'year') || safeGetItemField(item, 'date'));
			if (targetYear && year === targetYear) score += 25;
			const journal = (safeGetItemField(item, 'publicationTitle') || safeGetItemField(item, 'journalAbbreviation')).toLowerCase();
			if (journal && journal.length >= 3 && lowerQuery.includes(journal)) score += 30;
			const pages = safeGetItemField(item, 'pages').replace(/[\u2013\u2014]/g, '-');
			const firstPage = pages.split('-')[0]?.trim().toLowerCase();
			if (firstPage && firstPage.length >= 2 && containsStandaloneToken(lowerQuery, firstPage)) score += 25;
			const creator = String(item.firstCreator || '').toLowerCase().split(',')[0]?.trim();
			if (creator && creator.length >= 2 && lowerQuery.includes(creator)) score += 20;
			if (title && title.length >= 8 && lowerQuery.includes(title.toLowerCase().slice(0, 24))) score += 45;

			if (score >= 45 && (results.length < 8 || Math.min(95, score) > results[7].score)) {
				retain({ itemID: id, title, score: Math.min(95, score), source: 'library-weighted', item });
			}
		}
		return results;
	}

	private async fetchLocalLibraryItems(libraryID?: number): Promise<any[]> {
		const hostItems = (globalThis as any).Zotero?.Items;
		const targetLibID = libraryID ?? (globalThis as any).Zotero?.Libraries?.userLibraryID ?? 1;
		const cached = this.localItemsCache.get(targetLibID);
		if (cached && nowMs() < cached.expires) return cached.result;
		if (typeof hostItems?.getAll !== 'function') return [];

		// Cache the pending read too. A detached entry cannot repopulate an invalidated cache.
		const entry = { expires: Infinity, result: Promise.resolve<any[]>([]) };
		entry.result = Promise.resolve().then(() => hostItems.getAll(targetLibID, true, false)).then((items) => {
			if (!Array.isArray(items)) throw new TypeError('Expected library items');
			entry.expires = nowMs() + LOCAL_ITEMS_CACHE_TTL_MS;
			return items;
		}).catch(() => {
			if (this.localItemsCache.get(targetLibID) === entry) this.localItemsCache.delete(targetLibID);
			return [];
		});
		this.localItemsCache.delete(targetLibID);
		if (this.localItemsCache.size >= 4) {
			const oldest = this.localItemsCache.keys().next().value;
			if (oldest !== undefined) this.localItemsCache.delete(oldest);
		}
		this.localItemsCache.set(targetLibID, entry);
		return entry.result;
	}
}
