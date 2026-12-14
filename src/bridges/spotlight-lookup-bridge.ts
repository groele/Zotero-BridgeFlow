import { tLocale } from '../kernel/locale.ts';
import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import type { BridgeModule, Disposable } from '../kernel/types.ts';

/** A lookup belongs to Workspace + Inspector, independently of Word sessions. */
export class SpotlightLookupBridge implements BridgeModule {
	readonly id = 'spotlight-lookup-bridge';
	readonly requires = ['workspace', 'inspector'] as const;
	private dispose?: Disposable;
	private readonly kernel: PluginKernel;

	constructor(kernel: PluginKernel) { this.kernel = kernel; }

	start(): void {
		this.dispose ??= this.kernel.ports.get('workspace')?.registerSpotlightProvider({
			id: 'inspector-spotlight-lookup', priority: 10,
			query: (term, win, mode) => {
				const query = term.trim();
				if (mode === 'commands' || query.length < 2 || /^[>@#]/.test(query)
					|| !this.kernel.prefs.get('fusion.spotlightCrossDomain')
					|| !this.kernel.prefs.get('inspector.lookup.enable')
					|| !this.kernel.ports.get('inspector')?.openLookup) return [];
				const doc = win?.document;
				return [{
					id: 'cmd:spotlight-lookup-query', category: 'command',
					title: tLocale('> 在右侧引文反查面板中查找：', '> Lookup in Citation Panel: ', doc) + query,
					subtitle: tLocale('在引文反查面板中检索当前查询词', 'Search the citation panel for this query', doc),
					badge: tLocale('反查', 'Lookup', doc),
					action: () => { this.kernel.ports.get('inspector')?.openLookup?.(query, win); },
				}];
			},
		});
	}

	stop(): void { this.dispose?.(); this.dispose = undefined; }
}
