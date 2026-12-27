// Zotero's bootstrap sandbox may lack DOM globals even when its windows have them.
// Prefer the owning realm for DOM listeners. Before any window exists, only local
// work queues use this signal, so an in-process cancellation token is sufficient.
export function makeAbortController(win?: { AbortController?: typeof AbortController } | null): AbortController {
	const host = globalThis as typeof globalThis & {
		Zotero?: { getMainWindow?(): { AbortController?: typeof AbortController } | null };
	};
	const Ctor = win?.AbortController ?? host.AbortController ?? host.Zotero?.getMainWindow?.()?.AbortController;
	if (typeof Ctor === 'function') return new Ctor();
	const listeners = new Set<() => void>();
	const signal: any = {
		aborted: false,
		addEventListener(_type: string, fn: () => void) {
			if (signal.aborted) fn();
			else listeners.add(fn);
		},
		removeEventListener(_type: string, fn: () => void) {
			listeners.delete(fn);
		},
	};
	return {
		signal,
		abort() {
			if (signal.aborted) return;
			signal.aborted = true;
			for (const fn of [...listeners]) {
				listeners.delete(fn);
				try { fn(); } catch { /* ignore */ }
			}
		},
	} as AbortController;
}
