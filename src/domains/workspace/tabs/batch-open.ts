import { backgroundPool } from '../../../services/task-pool.ts';
import { tLocale } from '../../../kernel/locale.ts';

export async function openBatch(win: Window, ids: readonly number[], open: (id: number) => Promise<boolean>): Promise<void> {
	const controller = new (win as Window & typeof globalThis).AbortController();
	const cancel = () => controller.abort();
	win.addEventListener?.('unload', cancel, { once: true });
	const queue = [...new Set(ids)];
	const failures: number[] = [];
	let cursor = 0;
	async function worker() {
		while (cursor < queue.length && !controller.signal.aborted) {
			const id = queue[cursor++];
			if (!await backgroundPool.submit(() => open(id), 10, controller.signal).catch(() => false)) failures.push(id);
		}
	}
	try {
		await Promise.all([worker(), worker()]);
		if (failures.length && !controller.signal.aborted && !win.closed) win.alert?.(tLocale('未打开的条目 ID ', 'Could not open IDs ', win.document) + failures.join(', '));
	} finally { win.removeEventListener?.('unload', cancel); }
}
