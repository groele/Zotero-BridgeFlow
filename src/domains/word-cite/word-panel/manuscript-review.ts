import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { normalizeToRegularItem } from '../../../services/item-resolution.ts';
import type { ReminderItemRecord, ReminderSectionViewModel } from './word-cite-reminders-model.ts';

export type Candidate = { item: any; sourceKind: 'word' | 'selection'; ordinal?: number };
export interface ManuscriptReview {
	session: string;
	host: object;
	ids: Set<number>;
	candidates: Candidate[];
	signature: string;
	groups: ReturnType<typeof groupReminders>;
}
export function groupReminders(records: readonly ReminderItemRecord[]) {
	const active: ReminderItemRecord[] = [], ignored: ReminderItemRecord[] = [];
	const keys: string[] = [];
	let docIssues = 0;
	for (const rec of records) {
		if (rec.ignored) { ignored.push(rec); continue; }
		active.push(rec);
		if (rec.sourceKind === 'word') docIssues++;
		keys.push(...rec.ignoreKeys);
	}
	return { active, ignored, docIssues, signature: keys.sort().join('|') };
}
export const emptyGroup = groupReminders([]);

interface Task {
	map: CitationSnapshotPayload['byItemID'];
	snapshotEpoch: object;
	review: ManuscriptReview;
	checked: number;
	unread: number;
	done: boolean;
}

/** A scan may span multiple frames. Never expose partial counts as a clean result. */
export class ManuscriptScan {
	private task?: Task;
	private timer?: ReturnType<typeof setTimeout>;

	cancel() {
		if (this.timer !== undefined) clearTimeout(this.timer);
		this.timer = undefined;
		this.task = undefined;
	}

	get(snap: CitationSnapshotPayload, host: { get(id: number): unknown }, signature: string, snapshotEpoch: object,
		inspect: (batch: Candidate[]) => ReminderItemRecord[], notify: () => void): Task {
		const old = this.task;
		if (old && old.map === snap.byItemID && old.snapshotEpoch === snapshotEpoch && old.review.host === host
			&& old.review.session === snap.activeSessionID && old.review.signature === signature) return old;
		this.cancel();
		const review: ManuscriptReview = {
			session: snap.activeSessionID!, host, ids: new Set(), candidates: [], signature, groups: emptyGroup,
		};
		const task: Task = { map: snap.byItemID, snapshotEpoch, review, checked: 0, unread: 0, done: false };
		this.task = task;
		const records: ReminderItemRecord[] = [];
		const badges = [...snap.byItemID.values()].sort((a, b) => a.ordinal - b.ordinal);
		let updated = Date.now();
		const step = () => {
			if (this.task !== task) return;
			this.timer = undefined;
			const start = Date.now();
			do {
				const batch: Candidate[] = [];
				for (const badge of badges.slice(task.checked, task.checked + 24)) {
					task.checked++;
					let item;
					try { item = normalizeToRegularItem(host.get(badge.itemID)); } catch { /* unloaded */ }
					const id = Number(item?.id || 0);
					if (!id) { task.unread++; continue; }
					if (review.ids.has(id)) continue;
					review.ids.add(id);
					batch.push({ item, sourceKind: 'word', ordinal: badge.ordinal });
				}
				try { records.push(...inspect(batch)); }
				catch { task.unread += batch.length; }
			} while (task.checked < badges.length && Date.now() - start < 5 && task.checked % 120 !== 0);
			if (this.task !== task) return;
			if (task.checked >= badges.length) {
				review.groups = groupReminders(records);
				task.done = true;
				notify();
			} else {
				this.timer = setTimeout(step, 0);
				if (Date.now() - updated > 150) { updated = Date.now(); notify(); }
			}
		};
		this.timer = setTimeout(step, 0);
		return task;
	}
}

export function workingCard(zh: boolean, checked: number, total: number, filter: 'active' | 'ignored', expanded: boolean): ReminderSectionViewModel {
	const headerTitle = (zh ? '正在检查引用文献 ' : 'Checking references ') + checked + ' / ' + total;
	return {
		visible: true, expanded, filter, checkedCount: checked, activeCount: 0, ignoredCount: 0,
		activeSig: '', working: true, headerBadge: '…', headerBadgeTone: 'neutral', headerTitle, headerActionHint: '',
		activeTabLabel: zh ? '待处理' : 'Active', ignoredTabLabel: zh ? '已忽略' : 'Ignored',
		scopeHint: headerTitle, emptyText: headerTitle, rows: [],
	};
}
