import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';

interface HostItems {
	get(id: number): unknown;
	getAsync(ids: number[]): Promise<unknown>;
}

/** Only hydrate the current manuscript. A slow result must not redraw another document. */
export class CitedItemLoader {
	private task?: { ids: readonly number[]; host: HostItems };
	private readonly prefs: PluginKernel['prefs'];
	private readonly refresh: () => void;

	constructor(prefs: PluginKernel['prefs'], refresh: () => void) {
		this.prefs = prefs;
		this.refresh = refresh;
	}

	cancel() { this.task = undefined; }

	private enabled() {
		return this.prefs.get('inspector.wordCite.showMetadataReminders')
			&& this.prefs.get('inspector.wordCite.reminderScope') !== 'selectionOnly';
	}

	load(ids?: readonly number[]) {
		const host = (globalThis as { Zotero?: { Items?: HostItems } }).Zotero?.Items;
		if (!ids?.length || !this.enabled() || !host?.get || !host?.getAsync) return this.cancel();
		if (this.task?.ids === ids && this.task.host === host) return;
		const task = this.task = { ids, host };
		const valid = () => this.task === task && this.enabled();
		const run = async () => {
			let loaded = false;
			const seen = new Set<number>();
			for (let i = 0; i < ids.length && valid(); i += 500) {
				const missing: number[] = [];
				for (const id of ids.slice(i, i + 500)) {
					if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) continue;
					seen.add(id);
					try { if (!host.get(id)) missing.push(id); }
					catch { missing.push(id); }
				}
				for (let j = 0; j < missing.length && valid(); j += 100) {
					try { await host.getAsync(missing.slice(j, j + 100)); loaded = true; }
					catch { /* A failed batch remains unverified. Subsequent batches can still load. */ }
				}
				if (i + 500 < ids.length && valid()) await new Promise<void>(resolve => setTimeout(resolve, 0));
			}
			if (loaded && valid()) this.refresh();
		};
		void run().catch(() => {}).finally(() => { if (this.task === task) this.cancel(); });
	}
}
