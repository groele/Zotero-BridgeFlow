import type { Disposable } from './types.ts';

/** Ordered Set gives constant-time early release and one linear LIFO drain. */
export class DisposableStack {
	private readonly items = new Set<Disposable>();
	private disposed = false;
	private draining = false;

	add(disposer: Disposable | null | undefined): Disposable {
		if (!disposer) return () => {};
		if (this.disposed) {
			try { disposer(); } catch { /* late release */ }
			return () => {};
		}
		let release: Disposable | undefined = disposer;
		const wrapped = () => {
			if (!release) return;
			const fn = release;
			release = undefined;
			this.items.delete(wrapped);
			fn();
		};
		this.items.add(wrapped);
		return wrapped;
	}

	get size() { return this.items.size; }

	disposeAll(onError?: (error: unknown) => void): void {
		if (this.disposed) return;
		this.disposed = this.draining = true;
		try {
			for (const release of [...this.items].reverse()) {
				try { release(); }
				catch (error) {
					try { onError?.(error); } catch { /* keep draining */ }
				}
			}
		} finally { this.draining = false; }
	}

	reset(): void {
		if (this.draining) return;
		this.disposeAll();
		this.disposed = false;
	}
}
