import type { Disposable } from '../kernel/types.ts';

export interface ItemPaneSectionSpec {
	readonly paneID: string;
	readonly pluginID: string;
	readonly header: { l10nID: string; icon: string };
	readonly sidenav: { l10nID: string; icon: string; orderable?: boolean };
	readonly onInit?: (props: any) => void;
	readonly onDestroy?: (props: { body: HTMLElement }) => void;
	readonly onItemChange?: (props: any) => boolean | void;
	readonly onRender?: (props: any) => void;
	readonly onAsyncRender?: (props: any) => Promise<void>;
	readonly onToggle?: (props: any) => void;
}

interface ItemPaneManager {
	registerSection(spec: ItemPaneSectionSpec): string | false;
	unregisterSection?(sectionID: string): void;
}

interface Registration {
	readonly manager: ItemPaneManager;
	readonly sectionID: string;
	leases: number;
}

/** One registration per pane, with an independent, single-use release for each consumer. */
export class ItemPaneRegistryService {
	private readonly registered = new Map<string, Registration>();

	register(spec: ItemPaneSectionSpec): { sectionID: string | false; dispose: Disposable } {
		const { paneID } = spec;
		let entry = this.registered.get(paneID);
		if (!entry) {
			const manager = (globalThis as { Zotero?: { ItemPaneManager?: ItemPaneManager } }).Zotero?.ItemPaneManager;
			const id = manager?.registerSection?.(spec);
			if (!manager || !id) return { sectionID: false, dispose: () => {} };
			entry = { manager, sectionID: String(id), leases: 0 };
			this.registered.set(paneID, entry);
		}
		const registration = entry;
		registration.leases++;
		let released = false;
		return {
			sectionID: registration.sectionID,
			dispose: () => {
				if (released) return;
				released = true;
				if (this.registered.get(paneID) !== registration) return;
				if (--registration.leases === 0) this.unregister(paneID);
			},
		};
	}

	unregister(paneID: string): void {
		const entry = this.registered.get(paneID);
		if (!entry) return;
		this.registered.delete(paneID);
		try { entry.manager.unregisterSection?.(entry.sectionID); } catch { /* manager is shutting down */ }
	}

	isRegistered(paneID: string): boolean {
		return this.registered.has(paneID);
	}

	listRegistered(): readonly string[] {
		return [...this.registered.keys()];
	}

	unregisterAll(): void {
		for (const paneID of [...this.registered.keys()].reverse()) this.unregister(paneID);
	}
}
