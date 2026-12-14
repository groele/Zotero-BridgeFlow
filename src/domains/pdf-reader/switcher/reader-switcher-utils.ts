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
