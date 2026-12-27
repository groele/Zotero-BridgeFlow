import type { Disposable } from './types.ts';

type Callback<T> = (value: T) => unknown;
type Binding<T> = { fn: Callback<T>; owners: number };

/** Synchronous delivery with isolated async failures. No listener added during a
 * dispatch receives that event. Disposing or clearing takes effect immediately. */
export class Subscriptions<K, T> {
	private readonly groups = new Map<K, Map<Callback<T>, Binding<T>>>();
	private readonly report?: (key: K, error: unknown) => void;

	constructor(report?: (key: K, error: unknown) => void) { this.report = report; }

	add(key: K, fn: Callback<T>): Disposable {
		let group = this.groups.get(key);
		if (!group) this.groups.set(key, group = new Map());
		let binding = group.get(fn);
		if (!binding) group.set(fn, binding = { fn, owners: 0 });
		binding.owners++;
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			if (--binding.owners || this.groups.get(key) !== group || group.get(fn) !== binding) return;
			group.delete(fn);
			if (!group.size) this.groups.delete(key);
		};
	}

	private error(key: K, error: unknown) {
		try { this.report?.(key, error); } catch { /* diagnostics cannot interrupt the remaining listeners */ }
	}

	emit(key: K, payload: T) {
		const group = this.groups.get(key);
		if (!group) return;
		for (const binding of [...group.values()]) {
			if (!binding.owners || this.groups.get(key) !== group) continue;
			try {
				const result = binding.fn(payload);
				if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
					void Promise.resolve(result).catch(err => this.error(key, err));
				}
			} catch (error) { this.error(key, error); }
		}
	}

	count(key?: K) {
		if (key !== undefined) return this.groups.get(key)?.size ?? 0;
		let total = 0;
		for (const group of this.groups.values()) total += group.size;
		return total;
	}

	clear() { this.groups.clear(); }
}
