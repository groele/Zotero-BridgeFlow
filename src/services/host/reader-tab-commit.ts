export async function syncContextPaneForTab(
	owner: Window,
	zotero: any,
	tabID: string,
	itemID: number,
	tabType: string,
): Promise<void> {
	const contextPane = (owner as any).ZoteroContextPane?.context;
	if (!contextPane?._getItemContext) return;
	const itemDetails = contextPane._getItemContext(tabID);
	if (!itemDetails) return;
	const item = zotero?.Items?.get?.(itemID);
	const nextTargetID = item?.isNote?.() ? itemID : Number(item?.parentID || item?.parentItemID || itemID);
	const prevTargetID = Number(itemDetails?.item?.id || itemDetails?.parentID || 0);
	if (nextTargetID > 0 && prevTargetID !== nextTargetID) {
		try {
			contextPane._removeItemContext?.(tabID);
			await contextPane._addItemContext?.(tabID, itemID, tabType);
		} catch { /* ignore */ }
	}
}

export async function openReaderWithFallback(
	reader: any,
	tabs: any,
	sourceTab: any,
	prevOnClose: unknown,
	tabID: string,
	itemID: number,
	location?: { pageIndex: number },
): Promise<any> {
	try {
		return await reader.open(itemID, location, {
			tabID,
			openInWindow: false,
			openInBackground: true,
			preventJumpback: true,
			allowDuplicate: true,
		});
	} catch (inPlaceError) {
		if (typeof tabs.close !== 'function') throw inPlaceError;
		sourceTab.onClose = prevOnClose;
		return await reader.open(itemID, location, {
			openInWindow: false,
			openInBackground: true,
			preventJumpback: true,
			allowDuplicate: true,
		});
	}
}

export async function finalizeTabSwapCommit(
	owner: Window,
	zotero: any,
	tabs: any,
	sourceTab: any,
	activeReader: any,
	tabID: string,
	itemID: number,
	location?: { pageIndex: number },
	onCommit?: () => void,
): Promise<void> {
	sourceTab.type = 'reader';
	sourceTab.data = { ...(sourceTab.data || {}), itemID };
	delete sourceTab.data.icon;
	delete sourceTab.data.secondViewState;
	delete sourceTab.audioStatus;
	onCommit?.();

	if (location) {
		try { void activeReader.navigate?.(location); } catch { /* ignore */ }
	}
	if (!tabs.selectedID || tabs.selectedID === tabID) {
		zotero?.Notifier?.trigger?.('select', 'tab', [tabID], { [tabID]: { type: sourceTab.type } }, true);
		try { activeReader._updateLayout?.(); } catch { /* ignore */ }
		(owner as any).ZoteroContextPane?.update?.();
		try { void activeReader.focus?.(); } catch { /* ignore */ }
	} else {
		try { activeReader._updateDocShellActivity?.(); } catch { /* ignore */ }
	}
	zotero?.Session?.debounceSave?.();

	await Promise.all([
		typeof tabs.rename === 'function' ? Promise.resolve(tabs.rename(tabID)) : Promise.resolve(tabs._update?.()),
		syncContextPaneForTab(owner, zotero, tabID, itemID, sourceTab.type),
	]);
}
