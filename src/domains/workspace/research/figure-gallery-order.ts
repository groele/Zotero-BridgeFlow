import { toPlainTitleText } from './figure-gallery-title.ts';
import type { Paper, Sources } from './sources.ts';

export interface PaperSortableFigure {
	readonly id: string;
	readonly item: string;
	readonly attachment: string;
	readonly annotation: string;
	readonly figure: string;
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly page: number;
	readonly collectedAt: number;
}

export interface ParsedFigureSortKey {
	readonly tier: number;
	readonly numbers: readonly number[];
	readonly suffix: string;
	readonly plainLabel: string;
}

const LIB_KEY_REF_RE = /^\d+:.+$/;
const EN_FIG_RE = /^(?:(extended\s+data|supplementary|supplemental|supporting|si|appendix)\s+)?(fig(?:ure)?\.?|table|tab\.?|scheme|chart|plate)\s*(?:(s)\s*[-–.]?\s*)?(\d+(?:\.\d+)*)(?:\s*\(\s*([a-z](?:\s*[-–]\s*[a-z])?)\s*\)|([a-z](?:\s*[-–]\s*[a-z])?)(?=$|[\s:：.,;)\-—]))?/i;
const ZH_FIG_RE = /^(附图|附表|图|表)\s*(?:(s)\s*[-–.]?\s*)?(\d+(?:\.\d+)*)(?:\s*[（(]\s*([a-z](?:\s*[-–]\s*[a-z])?)\s*[）)]|([a-z](?:\s*[-–]\s*[a-z])?)(?=$|[\s:：.,;)\-—]))?/i;
const SHORT_SI_RE = /^s\s*[-–.]?\s*(\d+(?:\.\d+)*)(?:\s*\(\s*([a-z](?:\s*[-–]\s*[a-z])?)\s*\)|([a-z](?:\s*[-–]\s*[a-z])?)(?=$|[\s:：.,;)\-—]))?$/i;

function isValidLibKeyRef(ref: string): boolean {
	return LIB_KEY_REF_RE.test(ref);
}

function resolveCanonicalItem(ref: string, api?: Sources): Paper | undefined {
	if (!api || !ref) return undefined;
	let current = api.find(ref);
	if (!current || current.deleted) return undefined;
	let hops = 0;
	while (current.parentItemID && hops < 3) {
		const parent = api.byId(current.parentItemID);
		if (!parent || parent.deleted || parent.id === current.id) break;
		current = parent;
		hops++;
	}
	return current;
}

/**
 * Resolves a stable library-scoped paper group key so main text and SI attachments
 * under the same parent item stay together while same-title papers across libraries never merge.
 */
export function resolvePaperGroupKey(entry: PaperSortableFigure, api?: Sources): string {
	const itemRef = String(entry.item || '').trim();
	const attRef = String(entry.attachment || '').trim();
	const annRef = String(entry.annotation || '').trim();

	for (const candidate of [itemRef, attRef, annRef]) {
		if (!candidate) continue;
		const root = resolveCanonicalItem(candidate, api);
		if (root && root.libraryID && root.key) {
			const prefix = root.isPDFAttachment?.() ? 'att' : 'paper';
			return `${prefix}:${root.libraryID}:${root.key}`;
		}
	}

	if (isValidLibKeyRef(itemRef)) return `paper:${itemRef}`;
	if (isValidLibKeyRef(attRef)) return `att:${attRef}`;
	if (isValidLibKeyRef(annRef)) return `ann:${annRef}`;
	return `singleton:${entry.id}`;
}

function parseNumberSegments(raw: string): number[] {
	return raw.split('.').map((part) => Number.parseInt(part, 10)).filter((n) => Number.isFinite(n));
}

function normalizeSuffix(a?: string, b?: string): string {
	return String(a || b || '').replace(/\s+/g, '').toLowerCase();
}

export function parseNaturalFigureKey(
	figure: string,
	kind: 'figure' | 'table' | 'annotation',
): ParsedFigureSortKey {
	const plainLabel = toPlainTitleText(figure).normalize('NFKC').replace(/\s+/g, ' ').trim();
	if (!plainLabel) {
		return { tier: 8, numbers: [], suffix: '', plainLabel };
	}

	const enMatch = EN_FIG_RE.exec(plainLabel);
	if (enMatch) {
		const prefix = (enMatch[1] || '').toLowerCase();
		const kindToken = enMatch[2].toLowerCase();
		const hasS = Boolean(enMatch[3]);
		const isExt = prefix.startsWith('extended');
		const isSupp = hasS || (Boolean(prefix) && !isExt);
		const isTable = kindToken.startsWith('tab');
		const isScheme = kindToken === 'scheme' || kindToken === 'chart' || kindToken === 'plate';
		let tier = 0;
		if (isExt) tier = isTable ? 4 : 3;
		else if (isSupp) tier = isTable ? 7 : (isScheme ? 6 : 5);
		else tier = isTable ? 2 : (isScheme ? 1 : 0);
		return {
			tier,
			numbers: parseNumberSegments(enMatch[4]),
			suffix: normalizeSuffix(enMatch[5], enMatch[6]),
			plainLabel,
		};
	}

	const zhMatch = ZH_FIG_RE.exec(plainLabel);
	if (zhMatch) {
		const head = zhMatch[1];
		const hasS = Boolean(zhMatch[2]);
		const isTable = head === '表' || head === '附表';
		const isSupp = hasS || head === '附图' || head === '附表';
		const tier = isSupp ? (isTable ? 7 : 5) : (isTable ? 2 : 0);
		return {
			tier,
			numbers: parseNumberSegments(zhMatch[3]),
			suffix: normalizeSuffix(zhMatch[4], zhMatch[5]),
			plainLabel,
		};
	}

	const siMatch = SHORT_SI_RE.exec(plainLabel);
	if (siMatch) {
		return {
			tier: kind === 'table' ? 7 : 5,
			numbers: parseNumberSegments(siMatch[1]),
			suffix: normalizeSuffix(siMatch[2], siMatch[3]),
			plainLabel,
		};
	}

	return { tier: 8, numbers: [], suffix: '', plainLabel };
}

function compareNaturalString(a: string, b: string): number {
	const tokensA = a.toLowerCase().match(/\d+|\D+/g) ?? [];
	const tokensB = b.toLowerCase().match(/\d+|\D+/g) ?? [];
	const len = Math.min(tokensA.length, tokensB.length);
	for (let i = 0; i < len; i++) {
		const ta = tokensA[i];
		const tb = tokensB[i];
		if (ta === tb) continue;
		const numA = /^\d+$/.test(ta) ? Number.parseInt(ta, 10) : NaN;
		const numB = /^\d+$/.test(tb) ? Number.parseInt(tb, 10) : NaN;
		if (Number.isFinite(numA) && Number.isFinite(numB)) {
			if (numA !== numB) return numA - numB;
			if (ta.length !== tb.length) return ta.length - tb.length;
			continue;
		}
		return ta < tb ? -1 : 1;
	}
	return tokensA.length - tokensB.length;
}

interface IndexedFigure<T extends PaperSortableFigure> {
	readonly item: T;
	readonly sourceOrder: number;
	readonly sortKey: ParsedFigureSortKey;
}

function compareWithinPaper<T extends PaperSortableFigure>(a: IndexedFigure<T>, b: IndexedFigure<T>): number {
	if (a.sortKey.tier !== b.sortKey.tier) return a.sortKey.tier - b.sortKey.tier;
	const maxNums = Math.max(a.sortKey.numbers.length, b.sortKey.numbers.length);
	for (let i = 0; i < maxNums; i++) {
		const na = a.sortKey.numbers[i];
		const nb = b.sortKey.numbers[i];
		if (na === undefined) return -1;
		if (nb === undefined) return 1;
		if (na !== nb) return na - nb;
	}
	if (a.sortKey.suffix !== b.sortKey.suffix) {
		return a.sortKey.suffix < b.sortKey.suffix ? -1 : 1;
	}
	const pageA = a.item.page > 0 ? a.item.page : Number.MAX_SAFE_INTEGER;
	const pageB = b.item.page > 0 ? b.item.page : Number.MAX_SAFE_INTEGER;
	if (pageA !== pageB) return pageA - pageB;
	const naturalCmp = compareNaturalString(a.sortKey.plainLabel, b.sortKey.plainLabel);
	if (naturalCmp !== 0) return naturalCmp;
	if (a.sourceOrder !== b.sourceOrder) return a.sourceOrder - b.sourceOrder;
	return a.item.id < b.item.id ? -1 : (a.item.id > b.item.id ? 1 : 0);
}

/**
 * Groups figures by stable (libraryID, parentItem) key, orders paper groups by most
 * recently collected descending, and orders figures within each paper naturally by
 * figure number and page number.
 */
export function sortVisualFiguresByPaper<T extends PaperSortableFigure>(
	items: readonly T[],
	api?: Sources,
): T[] {
	if (items.length <= 1) return [...items];

	const groups = new Map<string, {
		latestCollectedAt: number;
		bestSourceOrder: number;
		entries: Array<IndexedFigure<T>>;
	}>();

	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const key = resolvePaperGroupKey(item, api);
		const collectedAt = Number.isFinite(item.collectedAt) ? item.collectedAt : 0;
		const indexed: IndexedFigure<T> = {
			item,
			sourceOrder: i,
			sortKey: parseNaturalFigureKey(item.figure, item.kind),
		};
		const existing = groups.get(key);
		if (existing) {
			if (collectedAt > existing.latestCollectedAt) existing.latestCollectedAt = collectedAt;
			if (i < existing.bestSourceOrder) existing.bestSourceOrder = i;
			existing.entries.push(indexed);
		} else {
			groups.set(key, {
				latestCollectedAt: collectedAt,
				bestSourceOrder: i,
				entries: [indexed],
			});
		}
	}

	const orderedGroups = [...groups.values()].sort((ga, gb) => {
		if (gb.latestCollectedAt !== ga.latestCollectedAt) {
			return gb.latestCollectedAt - ga.latestCollectedAt;
		}
		return ga.bestSourceOrder - gb.bestSourceOrder;
	});

	const result: T[] = [];
	for (const group of orderedGroups) {
		group.entries.sort(compareWithinPaper);
		for (const entry of group.entries) result.push(entry.item);
	}
	return result;
}
