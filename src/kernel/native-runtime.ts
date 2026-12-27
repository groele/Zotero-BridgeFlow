import type { Disposable } from './types.ts';

type HostFunction = (this: unknown, ...args: unknown[]) => unknown;
type PatchOwner = Record<string, unknown>;

interface PatchEntry {
	owner: PatchOwner;
	key: string;
	original: HostFunction;
	descriptor?: PropertyDescriptor;
	delegate?: HostFunction;
	wrapper: HostFunction;
}

/** Restores the exact descriptor, including an inherited method with no own slot.
 * Inactive wrappers still held by external code simply forward to the host. */
export class NativeRuntime {
	private readonly patches = new Set<PatchEntry>();
	private readonly patchByWrapper = new WeakMap<HostFunction, PatchEntry>();
	private readonly report?: (error: unknown) => void;

	constructor(report?: (error: unknown) => void) { this.report = report; }

	private release(entry: PatchEntry) {
		if (!this.patches.delete(entry)) return;
		entry.delegate = undefined;
		const { owner, key } = entry;
		try {
			// Do not replace another extension's wrapper or touch a replacement getter.
			if (Object.getOwnPropertyDescriptor(owner, key)?.value !== entry.wrapper) return;
			let base = entry;
			while (true) {
				const previous = this.patchByWrapper.get(base.original);
				if (!previous || previous.delegate || previous.owner !== owner || previous.key !== key) break;
				base = previous;
			}
			if (base.descriptor) Object.defineProperty(owner, key, base.descriptor);
			else if (!Reflect.deleteProperty(owner, key)) throw new Error('Host method became non-configurable: ' + key);
		} catch (error) {
			// The host can freeze its method after installation. The stale wrapper is
			// already inert. Continue restoring unrelated host objects.
			try { this.report?.(error); } catch { /* keep unwinding */ }
		}
	}

	patch(owner: PatchOwner, key: string, _ownerName: string, createWrapper: (original: HostFunction) => HostFunction): Disposable {
		const original = owner?.[key] as HostFunction;
		if (typeof original !== 'function') throw new TypeError('Cannot wrap ' + key);
		const descriptor = Object.getOwnPropertyDescriptor(owner, key);
		const delegate = createWrapper(original);
		if (typeof delegate !== 'function') throw new TypeError('Invalid wrapper for ' + key);
		const entry: PatchEntry = { owner, key, original, descriptor, delegate, wrapper: original };
		entry.wrapper = function (this: unknown, ...args: unknown[]) {
			return Reflect.apply(entry.delegate ?? entry.original, this, args);
		};
		Object.defineProperty(owner, key, {
			value: entry.wrapper,
			writable: descriptor?.writable ?? true,
			configurable: descriptor?.configurable ?? true,
			enumerable: descriptor?.enumerable ?? false,
		});
		this.patches.add(entry);
		this.patchByWrapper.set(entry.wrapper, entry);
		return () => this.release(entry);
	}

	unregisterAll(): void {
		for (const entry of [...this.patches].reverse()) this.release(entry);
	}

	get pendingPatchCount(): number { return this.patches.size; }
}
