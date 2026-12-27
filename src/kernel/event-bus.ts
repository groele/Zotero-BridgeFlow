import type { BridgeFlowEventMap, BridgeFlowEventName, Disposable } from './types.ts';
import { Subscriptions } from './subscriptions.ts';

type Listener<K extends BridgeFlowEventName> = (payload: BridgeFlowEventMap[K]) => void | Promise<void>;

export class TypedEventBus {
	private readonly subscriptions: Subscriptions<BridgeFlowEventName, unknown>;

	constructor(onError?: (event: string, error: unknown) => void) {
		this.subscriptions = new Subscriptions<BridgeFlowEventName, unknown>(onError);
	}

	on<K extends BridgeFlowEventName>(event: K, listener: Listener<K>): Disposable {
		// Both registration and emission use the same key-to-payload mapping.
		return this.subscriptions.add(event, listener as (payload: unknown) => unknown);
	}

	emit<K extends BridgeFlowEventName>(event: K, payload: BridgeFlowEventMap[K]): void {
		this.subscriptions.emit(event, payload);
	}

	listenerCount(event?: BridgeFlowEventName): number { return this.subscriptions.count(event); }
	clear(): void { this.subscriptions.clear(); }
}
