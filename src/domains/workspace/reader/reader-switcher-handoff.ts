import { getHostTabs } from '../../../services/host/host-queries.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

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
