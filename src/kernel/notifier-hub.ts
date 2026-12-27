import type { TypedEventBus } from './event-bus.ts';
import { Subscriptions } from './subscriptions.ts';
import type { Disposable, NotifierEventPayload } from './types.ts';

type NotifierCallback = (payload: NotifierEventPayload) => void;
interface HostNotifier {
	registerObserver(observer: { notify(event: string, type: string, ids: Array<string | number>,
		extraData?: Record<string, unknown>): void }, types: string[], id: string): string | number;
	unregisterObserver?(id: string | number): void;
}

/** One host registration shared by the domains. An old host callback cannot
 * dispatch into a later generation, even if unregisterObserver failed. */
export class UnifiedNotifierHub {
	private release?: Disposable;
	private epoch = 0;
	private readonly listeners: Subscriptions<string, NotifierEventPayload>;
	private readonly bus: TypedEventBus;

	constructor(bus: TypedEventBus, report?: (type: string, error: unknown) => void) {
		this.bus = bus;
		this.listeners = new Subscriptions(report);
	}

	start(): void {
		if (this.release) return;
		const notifier = (globalThis as { Zotero?: { Notifier?: HostNotifier } }).Zotero?.Notifier;
		if (!notifier?.registerObserver) return;
		const epoch = ++this.epoch;
		const id = notifier.registerObserver({
			notify: (event, type, ids, extraData) => {
				if (this.epoch !== epoch || !Array.isArray(ids)) return;
				this.dispatch({ event, type, ids: [...ids], extraData });
			},
		}, ['item', 'tab', 'collection', 'item-tag'], 'zotero-bridgeflow');
		const release = () => notifier.unregisterObserver?.(id);
		if (this.epoch === epoch) this.release = release;
		else release();
	}

	subscribe(types: readonly string[], callback: NotifierCallback): Disposable {
		const subscriptions = Array.from(new Set(types), type => this.listeners.add(type, callback));
		return () => { for (const off of subscriptions) off(); };
	}

	dispatch(payload: NotifierEventPayload): void {
		const epoch = this.epoch;
		this.listeners.emit(payload.type, payload);
		if (epoch === this.epoch) this.bus.emit('notifier:event', payload);
	}

	stop(): void {
		this.epoch++;
		const release = this.release;
		this.release = undefined;
		this.listeners.clear();
		try { release?.(); } catch { /* detached callbacks are inert */ }
	}
}
