import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import { isItemWritable } from '../../../services/item-resolution.ts';

/**
 * Ownership-tracked automatic citation tag manager.
 * Guarantees:
 * 1. Never touches read-only group library items or trashed items (Fail-Closed).
 * 2. Only removes tags that were added by BridgeFlow; manual user tags are untouched.
 * 3. Uses multi-document union semantics so closing 1 Word doc keeps tags cited in another.
 */
const MANAGED_TAG_IDS_PREF = 'extensions.zotero.bridgeflow.wordCite.managedTagItemIDs';
const defaultResolveItem = (id: number): any => (globalThis as any).Zotero?.Items?.get?.(id);

export class CitationTagGovernance {
	private managed = new Map<number, string>();
	private activeTagText: string;
	private syncQueue: Promise<{ added: number; removed: number }> = Promise.resolve({ added: 0, removed: 0 });

	private readonly prefs: UnifiedPrefService;

	constructor(prefs: UnifiedPrefService) {
		this.prefs = prefs;
		this.activeTagText = this.sanitizeTagText(prefs.get('wordCite.citationTags.text'));
		this.loadPersistedIDs();
	}

	private loadPersistedIDs(): void {
		try {
			const raw = String((globalThis as any).Zotero?.Prefs?.get?.(MANAGED_TAG_IDS_PREF, true) || '');
			if (!raw) return;
			const parsed = JSON.parse(raw);
			const ids = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ids) ? parsed.ids : []);
			if (parsed && !Array.isArray(parsed) && typeof parsed.tag === 'string' && parsed.tag.trim()) {
				this.activeTagText = this.sanitizeTagText(parsed.tag);
			}
			for (const id of ids) {
				const n = Number(id);
				if (Number.isSafeInteger(n) && n > 0) this.managed.set(n, this.activeTagText);
			}
			// Unwritable items can still carry an older tag across a rename.
			for (const pair of Array.isArray(parsed?.pending) ? parsed.pending : []) {
				if (!Array.isArray(pair)) continue;
				const [id, tag] = pair;
				if (Number.isSafeInteger(id) && id > 0 && typeof tag === 'string' && tag.trim()) {
					this.managed.set(id, this.sanitizeTagText(tag));
				}
			}
		} catch { /* ignore */ }
	}

	private savePersistedIDs(): void {
		try {
			const ids: number[] = [];
			const pending: [number, string][] = [];
			for (const [id, tag] of this.managed) {
				if (tag === this.activeTagText) ids.push(id);
				else pending.push([id, tag]);
			}
			const payload = JSON.stringify({ tag: this.activeTagText, ids, pending });
			(globalThis as any).Zotero?.Prefs?.set?.(MANAGED_TAG_IDS_PREF, payload, true);
		} catch { /* ignore */ }
	}

	async whenIdle(): Promise<void> {
		await this.syncQueue;
	}

	get managedCount(): number {
		return this.managed.size;
	}

	sanitizeTagText(raw: string): string {
		const clean = String(raw || '').replace(/[\r\n\x00-\x1f]/g, '').trim().slice(0, 200);
		return clean || '/Citations';
	}

	stripAllManagedTags(resolveItem: (id: number) => any = defaultResolveItem): Promise<{ added: number; removed: number }> {
		const run = this.syncQueue.then(() => this.performSync(new Set(), resolveItem, true));
		this.syncQueue = run.catch(() => ({ added: 0, removed: 0 }));
		return run;
	}

	syncCitedItems(
		citedUnion: ReadonlySet<number>,
		resolveItem: (id: number) => any = defaultResolveItem,
	): Promise<{ added: number; removed: number }> {
		const snapshotUnion = new Set(citedUnion);
		const run = this.syncQueue.then(() => this.performSync(snapshotUnion, resolveItem, false));
		this.syncQueue = run.catch(() => ({ added: 0, removed: 0 }));
		return run;
	}

	private async resolveWithAsyncFallback(id: number, resolveItem: (id: number) => any): Promise<any> {
		const syncHit = resolveItem(id);
		if (syncHit && typeof syncHit.then === 'function') return syncHit;
		if (syncHit) return syncHit;
		if (resolveItem === defaultResolveItem) {
			return (await (globalThis as any).Zotero?.Items?.getAsync?.(id).catch(() => null)) ?? null;
		}
		return null;
	}

	private async performSync(
		citedUnion: ReadonlySet<number>,
		resolveItem: (id: number) => any,
		forceDisable = false,
	): Promise<{ added: number; removed: number }> {
		const enabled = !forceDisable && this.prefs.get('wordCite.citationTags.enable');
		const nextTag = this.sanitizeTagText(this.prefs.get('wordCite.citationTags.text'));
		const userLibID = Number((globalThis as any).Zotero?.Libraries?.userLibraryID || 0);
		const db = (globalThis as any).Zotero?.DB;
		const batch = typeof db?.executeTransaction === 'function';
		const staged = new Map(this.managed);
		const ids = new Set(staged.keys());
		if (enabled) for (const id of citedUnion) ids.add(id);
		const undo: Array<() => void> = [];
		let added = 0, removed = 0;
		const apply = async () => {
			for (const id of ids) {
				const item = await this.resolveWithAsyncFallback(id, resolveItem);
				if (!isItemWritable(item) || (userLibID > 0 && item.libraryID != null && item.libraryID !== userLibID)) continue;
				const previous = staged.get(id);
				const wanted = enabled && citedUnion.has(id);
				if (typeof item.hasTag !== 'function') continue;
				const drop = previous && (!wanted || previous !== nextTag) && item.hasTag(previous);
				const add = wanted && !item.hasTag(nextTag);
				if (drop || add) {
					// Never borrow ownership of a tag that was already present before this write.
					if (drop && previous) {
						undo.push(() => { if (!item.hasTag(previous)) item.addTag(previous); });
						item.removeTag(previous);
					}
					if (add) {
						undo.push(() => { if (item.hasTag(nextTag)) item.removeTag(nextTag); });
						item.addTag(nextTag);
					}
					const options = { skipDateModifiedUpdate: true };
					if (batch) await item.save(options);
					else await item.saveTx(options);
					if (!batch) undo.length = 0;
					if (drop) removed++;
					if (add) added++;
				}
				if (wanted && (add || previous === nextTag)) staged.set(id, nextTag);
				else staged.delete(id);
			}
		};
		const publish = () => {
			this.managed = staged;
			this.activeTagText = nextTag;
			this.savePersistedIDs();
		};
		try {
			if (batch && ids.size) await db.executeTransaction(apply);
			else await apply();
		} catch (error) {
			// A database rollback need not undo mutations on already loaded item objects.
			for (const restore of undo.reverse()) {
				try { restore(); } catch { /* keep the original failure */ }
			}
			if (!batch) publish();
			throw error;
		}
		publish();
		return { added, removed };
	}
}
