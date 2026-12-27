import { ManuscriptScan, workingCard, groupReminders, emptyGroup, type ManuscriptReview, type Candidate } from './manuscript-review.ts';
import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import {
	formatCreatorYear,
	normalizeToRegularItem,
	safeGetItemField,
} from '../../../services/item-resolution.ts';
import { buildReminderItemKeys } from '../../../services/metadata-reminders-cache.ts';
import {
	DEFAULT_REMINDER_RULE_CONFIG,
	formatReminderItemType,
	inspectItemMetadataFields,
	resolveZoteroItemType,
	type ReminderCheckScope,
	type ReminderFieldBadge,
	type ReminderRuleConfig,
} from './word-cite-reminder-rules.ts';

export {
	DEFAULT_REMINDER_RULE_CONFIG,
	formatReminderItemType,
	inspectItemMetadataFields,
	resolveZoteroItemType,
	type ReminderCheckScope,
	type ReminderFieldBadge,
	type ReminderRuleConfig,
};

export interface ReminderItemRecord {
	readonly itemID: number;
	readonly cacheKey: string;
	readonly item?: any;
	readonly itemType: string;
	readonly itemTypeLabel: string;
	readonly title: string;
	readonly creatorYear: string;
	readonly sourceKind: 'word' | 'selection';
	readonly ordinal?: number;
	readonly sourceLabel: string;
	readonly fields: readonly ReminderFieldBadge[];
	readonly ignored: boolean;
	readonly ignoreKeys: string[];
}

export interface ReminderSectionViewModel {
	readonly visible: boolean;
	readonly expanded: boolean;
	readonly filter: 'active' | 'ignored';
	readonly checkedCount: number;
	readonly activeCount: number;
	readonly ignoredCount: number;
	readonly activeSig: string;
	readonly working?: boolean;
	readonly session?: string;
	readonly headerBadge: string;
	readonly headerBadgeTone: 'warn' | 'ok' | 'neutral';
	readonly headerTitle: string;
	readonly headerActionHint: string;
	readonly activeTabLabel: string;
	readonly ignoredTabLabel: string;
	readonly scopeHint: string;
	readonly emptyText: string;
	readonly rows: readonly ReminderItemRecord[];
}

const REMINDER_FIELDS_CACHE_LIMIT = 2000;
const reminderFieldsCache = new Map<number, { signature: string; fields: readonly ReminderFieldBadge[] | null }>();

// Snapshot identity separates windows/documents. Missing items must be retried after hydration.
type CitationMap = CitationSnapshotPayload['byItemID'];
interface ReviewCache { review?: ManuscriptReview; resolved?: ReadonlySet<number> }
let reviews = new WeakMap<CitationMap, ReviewCache>();

function cacheFor(map: CitationMap): ReviewCache {
	let cache = reviews.get(map);
	if (!cache) reviews.set(map, cache = {});
	return cache;
}

export function clearReminderFieldsCache(ids?: readonly number[], active?: CitationMap): boolean {
	// Item notifications include unrelated library imports. Preserve only the
	// unaffected active manuscript. A previously visited one must recheck on return.
	const cache = active && ids?.length ? reviews.get(active) : undefined;
	reviews = new WeakMap();
	const affected = !ids?.length || ids.some(id => active?.has(id) || cache?.review?.ids.has(id) || cache?.resolved?.has(id));
	if (cache && active && !affected) reviews.set(active, cache);
	if (!ids?.length) reminderFieldsCache.clear();
	else for (const id of ids) reminderFieldsCache.delete(id);
	return affected;
}

function getInspectFieldsMemoized(
	item: any,
	zh: boolean,
	rules: ReminderRuleConfig,
	rulesSig: string,
): readonly ReminderFieldBadge[] | null {
	const id = Number(item?.id || 0);
	const signature = JSON.stringify([item?.version, item?.dateModified, rulesSig]);
	const hit = reminderFieldsCache.get(id);
	if (hit?.signature === signature) return hit.fields;
	const fields = inspectItemMetadataFields(item, zh, rules, { identifyIssues: true });
	if (id > 0 && (item.version != null || item.dateModified)) {
		if (!hit && reminderFieldsCache.size >= REMINDER_FIELDS_CACHE_LIMIT) {
			const oldest = reminderFieldsCache.keys().next().value;
			if (oldest !== undefined) reminderFieldsCache.delete(oldest);
		}
		reminderFieldsCache.set(id, { signature, fields });
	}
	return fields;
}

export function buildMetadataRemindersModel(options: {
	zh: boolean;
	snap: CitationSnapshotPayload | null;
	selectedItems: readonly any[];
	isIgnored: (item: any) => boolean;
	ignoreRevision?: number;
	byIssue?: boolean;
	retire?: (prefix: string, remaining: string[], protectedCodes: string[]) => void;
	expanded: boolean;
	filter: 'active' | 'ignored';
	rules: ReminderRuleConfig;
	defer?: { scan: ManuscriptScan; notify: () => void };
}): ReminderSectionViewModel {
	const { zh, snap, selectedItems, isIgnored, expanded, filter, rules } = options;
	const deferred = options.defer && rules.enabled && rules.scope !== 'selectionOnly' && snap?.activeSessionID
		&& snap.byItemID.size >= 250 && typeof (globalThis as any).Zotero?.Items?.get === 'function';
	if (!deferred) options.defer?.scan.cancel();
	if (!rules.enabled) {
		return {
			visible: false, expanded: false, filter, checkedCount: 0, activeCount: 0, ignoredCount: 0, activeSig: '',
			headerBadge: '0', headerBadgeTone: 'neutral', headerTitle: '', headerActionHint: '',
			activeTabLabel: '', ignoredTabLabel: '', scopeHint: '', emptyText: '', rows: [],
		};
	}

	const hostItems = (globalThis as any).Zotero?.Items;
	const rulesSig = `${zh ? 1 : 0}:${rules.checkCreatorsYear ? 1 : 0}:${rules.checkVenue ? 1 : 0}:${rules.checkPagination ? 1 : 0}:${rules.showSuggested ? 1 : 0}:${rules.strictOnlineFirst ? 1 : 0}`;
	const inspect = (candidates: Candidate[]) => {
		const allRecords: ReminderItemRecord[] = [];
		for (const cand of candidates) {
			const fields = getInspectFieldsMemoized(cand.item, zh, rules, rulesSig);
			const itemID = Number(cand.item.id);
			const { primary } = buildReminderItemKeys(cand.item);
			const cacheKey = primary || `item:${itemID}`;
			const rawType = resolveZoteroItemType(cand.item);
			const prefix = 'issue:' + cacheKey + ':' + rawType + ':';
			const keys = (fields ?? []).flatMap(f => f.issue ? [prefix + f.issue] : []);
			if (options.retire && rules.checkCreatorsYear && rules.checkVenue && rules.checkPagination) {
				const keep = rules.strictOnlineFirst ? [] : ['pages', 'pagination'];
				options.retire(prefix, keys, keep);
			}
			if (!fields) continue;
			const title = safeGetItemField(cand.item, 'title').trim() || (zh ? `未命名条目 #${itemID}` : `Untitled #${itemID}`);
			const sourceLabel = cand.sourceKind === 'word'
				? (zh ? '当前文档' : 'Active doc')
				: (zh ? '当前选择' : 'Selected');
			const base = { itemID, cacheKey, item: cand.item, itemType: rawType, itemTypeLabel: formatReminderItemType(rawType, zh),
				title, creatorYear: formatCreatorYear(cand.item), sourceKind: cand.sourceKind, sourceLabel, ordinal: cand.ordinal };
			if (isIgnored(cand.item)) {
				allRecords.push({ ...base, fields, ignored: true, ignoreKeys: [cacheKey] });
				continue;
			}
			const muted = keys.filter(key => isIgnored(key));
			if (muted.length) allRecords.push({ ...base, ignored: true, ignoreKeys: muted,
				fields: fields.filter(f => f.issue && muted.includes(prefix + f.issue)) });
			const active = keys.filter(key => !muted.includes(key));
			if (active.length) allRecords.push({ ...base, ignored: false, ignoreKeys: options.byIssue === false ? [cacheKey] : active,
				fields: fields.filter(f => !f.issue || active.includes(prefix + f.issue)) });
		}
		return allRecords;
	};

	const includeWord = rules.scope !== 'selectionOnly';
	const selection: Candidate[] = [];
	const seen = new Set<number>();
	let unread = 0;
	let review: ManuscriptReview | undefined;
	const signature = rulesSig + ':' + rules.scope + ':' + (options.byIssue !== false) + ':' + options.ignoreRevision;
	if (deferred && options.defer && snap) {
		const cache = cacheFor(snap.byItemID);
		const task = options.defer.scan.get(snap, hostItems, signature, cache, inspect, options.defer.notify);
		cache.resolved = task.review.ids;
		if (!task.done) return workingCard(zh, task.checked, snap.byItemID.size, filter, expanded);
		review = task.review;
		unread = task.unread;
	} else if (includeWord && snap?.activeSessionID && snap.byItemID.size && typeof hostItems?.get === 'function') {
		const cache = cacheFor(snap.byItemID);
		review = cache.review;
		if (!review || review.session !== snap.activeSessionID || review.host !== hostItems) {
			review = { session: snap.activeSessionID, host: hostItems, ids: new Set(), candidates: [], signature: '', groups: emptyGroup };
			for (const badge of [...snap.byItemID.values()].sort((a, b) => a.ordinal - b.ordinal)) {
				let item;
				try { item = normalizeToRegularItem(hostItems.get(badge.itemID)); } catch { /* not loaded */ }
				const id = Number(item?.id || 0);
				if (!id) { unread++; continue; }
				if (review.ids.has(id)) continue;
				review.ids.add(id);
				review.candidates.push({ item, sourceKind: 'word', ordinal: badge.ordinal });
			}
			if (!unread) cache.review = review;
		}
		if (options.ignoreRevision === undefined || review.signature !== signature) {
			review.groups = groupReminders(inspect(review.candidates));
			review.signature = signature;
		}
	}
	if (rules.scope !== 'wordOnly') {
		for (const sel of selectedItems) {
			const item = normalizeToRegularItem(sel);
			const id = Number(item?.id || 0);
			if (!id || seen.has(id) || review?.ids.has(id)) continue;
			seen.add(id);
			const badge = snap?.activeSessionID ? snap.byItemID.get(id) : undefined;
			selection.push({ item, sourceKind: badge && includeWord ? 'word' : 'selection', ordinal: badge?.ordinal });
		}
	}
	// Only the selection changes during normal library browsing. Reuse the document's
	// issue lists and sorted signature instead of walking every citation on each click.
	const manuscript = review?.groups ?? emptyGroup;
	const selected = selection.length ? groupReminders(inspect(selection)) : emptyGroup;
	const activeCount = manuscript.active.length + selected.active.length;
	const ignoredCount = manuscript.ignored.length + selected.ignored.length;
	const checkedCount = (review?.ids.size ?? 0) + selection.length;
	const effectiveFilter = filter === 'ignored' ? 'ignored' : 'active';
	const extra = selected[effectiveFilter];
	const rows = extra.length ? manuscript[effectiveFilter].concat(extra) : manuscript[effectiveFilter];
	const activeSig = selected.signature ? manuscript.signature + '|' + selected.signature : manuscript.signature;
	const hasWordSession = Boolean(snap?.activeSessionID);
	const inDoc = (review?.ids.size ?? 0) + selection.filter(c => c.sourceKind === 'word').length;
	const docIssues = manuscript.docIssues + selected.docIssues;
	const selectedIssues = activeCount - docIssues;
	const uncertain = hasWordSession && includeWord && (snap?.isSyncing || snap?.delayCitationUpdates || unread
		|| snap?.orphans?.length || (snap?.byItemID.size && typeof hostItems?.get !== 'function'));

	let headerBadge = '!';
	let headerBadgeTone: 'warn' | 'ok' | 'neutral' = 'neutral';
	let headerTitle: string;
	if (activeCount > 0) {
		headerBadge = '!';
		headerBadgeTone = 'warn';
		headerTitle = docIssues && selectedIssues
			? (zh ? `稿件 ${docIssues} 篇 · 另选 ${selectedIssues} 篇待补全` : `Incomplete · ${docIssues} cited, ${selectedIssues} selected`)
			: docIssues
				? (zh ? `当前稿件 · ${docIssues} 篇待补全` : `Manuscript · ${docIssues} incomplete`)
				: (zh ? `${selectedIssues} 篇所选文献信息待补全` : `${selectedIssues} selected item(s) incomplete`);
	} else if (uncertain) {
		headerBadge = '…';
		headerTitle = snap?.isSyncing || snap?.delayCitationUpdates ? (zh ? '稿件待刷新' : 'Document refresh pending')
			: (zh ? '部分引文待核实' : 'Some citations unverified');
	} else if (ignoredCount > 0) {
		headerBadge = String(ignoredCount);
		headerTitle = zh ? `文献信息提醒 · 已忽略 ${ignoredCount} 篇` : `Metadata reminders · ${ignoredCount} ignored`;
	} else if (checkedCount > 0) {
		headerBadge = '✓';
		headerBadgeTone = 'ok';
		headerTitle = hasWordSession && includeWord && inDoc > 0
			? (zh ? `当前稿件 · ${inDoc} 篇通过检查` : `Manuscript · ${inDoc} passed`)
			: (zh ? '当前所选文献著录完整' : 'Selected item metadata complete');
	} else {
		headerBadge = '0';
		headerTitle = zh ? '引用文献信息提醒' : 'Citation metadata reminders';
	}

	const scopeDescZh = rules.scope === 'wordOnly' ? '当前 Word 引用文献' : rules.scope === 'selectionOnly' ? '当前所选条目' : '当前文档引用与所选条目';
	const scopeDescEn = rules.scope === 'wordOnly' ? 'active Word citations' : rules.scope === 'selectionOnly' ? 'selected items' : 'cited & selected items';

	return {
		visible: true,
		session: snap?.activeSessionID ?? undefined,
		expanded,
		filter: effectiveFilter,
		checkedCount,
		activeCount,
		ignoredCount,
		activeSig,
		headerBadge,
		headerBadgeTone,
		headerTitle,
		headerActionHint: !expanded && activeCount > 0 ? (zh ? '查看' : 'View') : '',
		activeTabLabel: zh ? `待处理 ${activeCount}` : `Active ${activeCount}`,
		ignoredTabLabel: zh ? `已忽略 ${ignoredCount}` : `Ignored ${ignoredCount}`,
		scopeHint: zh
			? `范围：${scopeDescZh}；点击条目定位并在「信息」页补全`
			: `Scope: ${scopeDescEn}; click item to locate and complete in Info`,
		emptyText: uncertain && !activeCount && effectiveFilter === 'active' ? headerTitle : effectiveFilter === 'ignored'
			? (zh ? '暂无已忽略的条目提醒。' : 'No ignored reminders.')
			: ignoredCount > 0
				? (zh ? '没有待处理提醒，可在「已忽略」中恢复。' : 'No active reminders. Switch to Ignored to restore.')
				: checkedCount > 0
					? (zh ? `✓ 已检查 ${checkedCount} 篇文献，核心著录字段均完整。` : `✓ All ${checkedCount} checked item(s) have complete metadata.`)
					: (zh ? '连接 Word 文档或选择文献后将自动检查著录完整性。' : 'Connect a Word document or select an item to check metadata.'),
		rows,
	};
}

export class ReminderUiState {
	readonly scan = new ManuscriptScan();
	public expanded = false;
	public filter: 'active' | 'ignored' = 'active';
	public lastUndoKey: string | null = null;
	private autoOpenedSig = '';

	reset(): void {
		this.scan.cancel();
		this.expanded = false;
		this.filter = 'active';
		this.lastUndoKey = null;
		this.autoOpenedSig = '';
	}

	syncAutoExpand(autoExpand: boolean, activeSig: string): void {
		if (!activeSig) {
			this.autoOpenedSig = '';
			return;
		}
		if (autoExpand && this.autoOpenedSig !== activeSig) {
			this.autoOpenedSig = activeSig;
			this.expanded = true;
		}
	}
}
