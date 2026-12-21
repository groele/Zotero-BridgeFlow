import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import type { WordCitationCollectionManager } from './citation-collections.ts';
import type { WordSessionTracker } from '../ipc/session-tracker.ts';

export class CitationColumnController {
	private readonly registeredKeys = new Set<string>();
	private active = false;
	private registering = false;
	private scope = '';
	setScope(id: string): void { this.scope = id; }
	private cachedSessionID: string | null | undefined;
	private cachedSessionAt = 0;

	private readonly kernel: PluginKernel;
	private readonly tracker: WordSessionTracker;
	private readonly collections?: WordCitationCollectionManager;

	constructor(kernel: PluginKernel, tracker: WordSessionTracker, collections?: WordCitationCollectionManager) {
		this.kernel = kernel;
		this.tracker = tracker;
		this.collections = collections;
	}

	private resolvePreferredSessionID(): string | null | undefined {
		const now = Date.now();
		if (now - this.cachedSessionAt > 80) {
			this.cachedSessionAt = now;
			this.cachedSessionID = this.collections?.resolveSelectedCollectionSessionID();
		}
		return this.cachedSessionID;
	}

	register(): void {
		if (this.active) return;
		const manager = (globalThis as any).Zotero?.ItemTreeManager;
		const regFn = manager?.registerColumn || manager?.registerColumns;
		if (typeof regFn !== 'function') return;
		this.active = true;
		if (this.registering) return;

		const descriptor = {
			dataKey: 'bridgeflowCitation',
			label: isChineseLocale() ? '引用' : 'Citation',
			enabledTreeIDs: ['main'],
			zoteroPersist: ['width', 'hidden', 'sortDirection'],
			pluginID: this.kernel.info.id,
			dataProvider: (item: any) => {
				const id = Number(item?.id || 0);
				const parentID = Number(item?.parentItemID || 0);
				if (!id || (parentID > 0 && !this.kernel.prefs.get('wordCite.column.showChildren'))) return '';
				const preferred = this.scope || this.resolvePreferredSessionID();
				const direct = this.tracker.getCitationDisplayForItem(id, preferred);
				if (direct) return direct;
				return parentID > 0 ? this.tracker.getCitationDisplayForItem(parentID, preferred) : '';
			},
		};

		try {
			const res = regFn.call(manager, descriptor);
			const recordKey = (val: unknown) => {
				let added = false;
				for (const k of Array.isArray(val) ? val : [val]) {
					if (typeof k === 'string' && k) { this.registeredKeys.add(k); added = true; }
				}
				if (!added) this.active = false;
				else if (!this.active && this.registeredKeys.size) this.flushUnregister();
			};
			if (res && typeof (res as Promise<unknown>).then === 'function') {
				this.registering = true;
				void Promise.resolve(res).then(value => {
					this.registering = false;
					recordKey(value);
				}, () => { this.registering = false; this.active = false; });
			} else {
				recordKey(res);
			}
		} catch {
			this.active = false;
		}
	}

	unregister(): void {
		this.cachedSessionAt = 0;
		this.cachedSessionID = undefined;
		this.active = false;
		this.flushUnregister();
	}

	private flushUnregister(): void {
		if (!this.registeredKeys.size) return;
		const keys = [...this.registeredKeys];
		this.registeredKeys.clear();
		const manager = (globalThis as any).Zotero?.ItemTreeManager;
		try {
			if (typeof manager?.unregisterColumn === 'function') {
				for (const k of keys) {
					void Promise.resolve(manager.unregisterColumn(k)).catch(() => {});
				}
			} else if (typeof manager?.unregisterColumns === 'function') {
				void Promise.resolve(manager.unregisterColumns(keys)).catch(() => {});
			}
		} catch { /* ignore */ }
	}
}
