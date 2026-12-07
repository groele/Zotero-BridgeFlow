import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import {
	formatIsoDateKey,
	getDailyCollectionItems,
	type DailyCollectionOptions,
} from './collection-tree.ts';

export async function openDailyCollectionInWorkspace(
	kernel: PluginKernel,
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
): Promise<{ opened: number; grouped: boolean }> {
	const wsPort = kernel.ports.get('workspace');
	if (!wsPort) return { opened: 0, grouped: false };
	const items = await getDailyCollectionItems(win, date, options);
	if (!items.length) return { opened: 0, grouped: false };

	const ids: number[] = [];
	let opened = 0;
	for (const it of items.slice(0, 12)) {
		const id = Number(it?.id || 0);
		if (id <= 0) continue;
		ids.push(id);
		const res = await wsPort.focusOrOpenItem({ itemID: id }, win);
		if (res === 'opened' || res === 'focused') opened++;
	}
	const dateKey = formatIsoDateKey(date);
	const grouped = Boolean(ids.length >= 2 && wsPort.groupOpenTabsByItemIDs(`📅 ${dateKey}`, ids, win));
	return { opened, grouped };
}

export async function openDailyCollectionInMatrix(
	kernel: PluginKernel,
	win: Window,
	date: Date,
	options: DailyCollectionOptions,
): Promise<number> {
	const vnPort = kernel.ports.get('visual-notes');
	if (!vnPort) return 0;
	const items = await getDailyCollectionItems(win, date, options);
	const ids = items.map((it) => Number(it?.id || 0)).filter((id) => id > 0);
	if (!ids.length) return 0;
	const dateKey = formatIsoDateKey(date);
	vnPort.openMatrix(win, `📅 ${dateKey}`, ids);
	return ids.length;
}
