import { resolveWordCitationIDs } from './word-inserter.ts';

export interface LibraryDrag {
	items: readonly any[];
	ids: readonly number[];
	startedAt: number;
	target: EventTarget | null;
}

// Match the host payload, including its sorted order. File drags must retain their file formats.
export function prepareLibraryDrag(event: DragEvent, selected: readonly any[]): LibraryDrag | null {
	const transfer = event.dataTransfer;
	if (!transfer || !selected.length || event.defaultPrevented || event.isTrusted === false) return null;
	try {
		const types = Array.from(transfer.types ?? []);
		if (types.some(type => type === 'Files' || type.startsWith('application/x-moz-file'))) return null;
		const payload = transfer.getData('zotero/item');
		if (!/^[1-9]\d*(?:,[1-9]\d*)*$/.test(payload)) return null;
		const sourceIDs = payload.split(',').map(Number);
		const byID = new Map(selected.map(item => [item.id, item]));
		if (sourceIDs.length !== selected.length || sourceIDs.length !== byID.size || new Set(sourceIDs).size !== byID.size) return null;
		const items = sourceIDs.map(id => byID.get(id));
		const ids = resolveWordCitationIDs(items);
		if (!ids.length) return null;

		const html = transfer.getData('text/html');
		const text = transfer.getData('text/plain');
		try {
			transfer.clearData('text/html');
			transfer.setData('text/plain', '');
			if (transfer.getData('text/plain') || transfer.getData('text/html')
				|| transfer.getData('zotero/item') !== payload) throw new Error('Drag formats changed');
		} catch {
			// Do not start an insertion if Word might also receive a Quick Copy citation.
			if (types.includes('text/plain')) transfer.setData('text/plain', text);
			else transfer.clearData('text/plain');
			if (types.includes('text/html')) transfer.setData('text/html', html);
			return null;
		}
		return { items, ids, startedAt: Date.now(), target: event.target };
	} catch { return null; }
}

export function isCurrentDrag(event: DragEvent, drag: LibraryDrag): boolean {
	const transfer = event.dataTransfer as (DataTransfer & { mozUserCancelled?: boolean }) | null;
	// With an empty plain-text payload, Windows can report dropEffect=none even for Word.
	if (!transfer || transfer.mozUserCancelled || event.isTrusted === false || event.defaultPrevented) return false;
	if (event.target !== drag.target) return false;
	const age = Date.now() - drag.startedAt;
	if (age < 0 || age > 60_000) return false;
	const live = resolveWordCitationIDs(drag.items);
	return live.length === drag.ids.length && live.every((id, i) => id === drag.ids[i]);
}
