import { getHostTabs } from '../../../services/host/host-queries.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

export function expandAffectedAttachmentIDs(ids: ReadonlySet<number>): Set<number> {
	const affected = new Set(ids);
	for (const id of [...affected]) {
		try {
			const item = (globalThis as any).Zotero?.Items?.get?.(id);
			if (item?.parentItemID && (item.isAttachment?.() ?? Boolean(item.attachmentContentType))) {
				affected.add(item.parentItemID);
			}
		} catch { /* A deleted item can still match its previous reader slot. */ }
	}
	return affected;
}

export function warmAttachmentItemReadOnly(warmedAttachmentIDs: Set<number>, itemID: number): void {
	if (!itemID || warmedAttachmentIDs.has(itemID)) return;
	warmedAttachmentIDs.add(itemID);
	if (warmedAttachmentIDs.size > 200) {
		const oldest = warmedAttachmentIDs.values().next().value;
		if (oldest !== undefined) warmedAttachmentIDs.delete(oldest);
	}
	const zotero = (globalThis as any).Zotero;
	const item = zotero?.Items?.get?.(itemID);
	if (!item) return;
	try {
		const lib = zotero?.Libraries?.get?.(item.libraryID);
		void lib?.waitForDataLoad?.('item')?.catch?.(() => {});
		void item.fileExists?.()?.catch?.(() => {});
		item.getAnnotations?.();
	} catch { /* best-effort read-only warmup */ }
}

export function createAttachmentStoreHandoff(
	store: WorkspaceStateStore,
	owner: Window | null | undefined,
	currentAttID: number,
	targetAttID: number,
	parentID: number,
): () => void {
	const currentKey = `item:${currentAttID}`;
	const targetKey = `item:${targetAttID}`;
	const currentGroupId = store.groupOfKey(currentKey);
	const groupId = currentGroupId || (parentID > 0 ? store.groupOfKey(`item:${parentID}`) : '');
	const wasPinned = store.isPinned(currentKey);
	let handoffDone = false;
	return () => {
		if (handoffDone) return;
		handoffDone = true;
		const currentStillOpen = getHostTabs(owner).some((t) => Number(t?.data?.itemID || 0) === currentAttID);
		store.setSleeping(targetKey, false);
		store.removeVirtualMember(targetKey);
		if (groupId && !store.groupOfKey(targetKey)) {
			if (currentGroupId === groupId && !currentStillOpen) {
				store.assignKeyRelative(targetKey, groupId, currentKey, true);
				store.assignToGroup(currentKey, null);
				store.removeVirtualMember(currentKey);
			} else {
				store.assignToGroup(targetKey, groupId);
			}
		}
		if (wasPinned && !currentStillOpen) {
			store.setPinned(targetKey, true);
			store.setPinned(currentKey, false);
		}
	};
}
