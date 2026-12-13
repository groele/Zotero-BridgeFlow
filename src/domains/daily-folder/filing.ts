import { tLocale } from '../../kernel/locale.ts';

interface Member {
	id: number;
	libraryID?: number;
	inCollection(id: number): boolean;
	addToCollection(id: number): void;
	removeFromCollection?(id: number): void;
	saveTx(): Promise<unknown>;
}

export async function fileMembers(items: readonly Member[], target: number, library: number) {
	let added = 0;
	const failed: number[] = [];
	for (const item of items) {
		let changed = false;
		try {
			if (item.libraryID && item.libraryID !== library) throw new Error('Library mismatch');
			if (item.inCollection(target)) continue;
			item.addToCollection(target);
			changed = true;
			await item.saveTx();
			added++;
		} catch {
			if (changed) {
				try { item.removeFromCollection?.(target); } catch { /* report below */ }
			}
			failed.push(item.id);
		}
	}
	return { added, failed };
}

export function retryFiling(win: Window, ids: number[]): boolean {
	if (!ids.length || !win.confirm) return false;
	const detail = ids.join(', ');
	return win.confirm(tLocale(`归档失败 ${ids.length} 项（ID）：${detail}。重试失败项？`,
		`Failed to file ${ids.length} item(s): ${detail}. Retry these items?`, win.document));
}
