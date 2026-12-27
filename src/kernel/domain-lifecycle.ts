import type { BridgeModule, DomainId, DomainModule } from './types.ts';

type Slot = { domain: DomainModule; attached: Set<Window>; state: 'off' | 'starting' | 'ready' | 'failed' };
type Failure = (where: string, error: unknown) => void;

/** The single owner of domain, bridge and window lifetimes. A domain becomes visible
 * to its consumers only after start() resolves and its switch is still enabled. */
export class DomainLifecycle {
	private readonly slots = new Map<DomainId, Slot>();
	private readonly bridges = new Map<string, BridgeModule>();
	private readonly activeBridges = new Set<BridgeModule>();
	private readonly windows = new Set<Window>();
	private readonly enabled: (domain: DomainModule) => boolean;
	private readonly report: Failure;
	private running?: Promise<void>;
	private requested = false;
	private closed = false;

	constructor(enabled: (domain: DomainModule) => boolean, report: Failure) {
		this.enabled = enabled;
		this.report = report;
	}

	register(domain: DomainModule) {
		if (this.closed) return;
		const slot = this.slots.get(domain.id);
		if (slot?.domain === domain) return;
		if (slot) throw new Error('Duplicate domain: ' + domain.id);
		this.slots.set(domain.id, { domain, attached: new Set(), state: 'off' });
	}

	connect(bridge: BridgeModule) {
		if (this.closed) return;
		const existing = this.bridges.get(bridge.id);
		if (existing === bridge) return;
		if (existing) throw new Error('Duplicate bridge: ' + bridge.id);
		this.bridges.set(bridge.id, bridge);
	}

	preferences() { return Array.from(this.slots.values(), s => s.domain.enabledPref); }
	active(id: string) {
		const bridge = this.bridges.get(id);
		return !!bridge && this.activeBridges.has(bridge);
	}

	// Requests in one turn share work and completion. A request during a suspended
	// start marks a following pass, even if it concerns a slot already processed.
	sync(): Promise<void> {
		if (this.closed) return Promise.resolve();
		this.requested = true;
		this.running ??= Promise.resolve().then(async () => {
			try {
				while (this.requested && !this.closed) {
					this.requested = false;
					await this.reconcile();
				}
			} catch (error) {
				this.report('syncDomainStates', error);
			} finally {
				this.running = undefined;
			}
		});
		return this.running;
	}

	private ready(bridge: BridgeModule) {
		return !this.closed && (bridge.requires ?? []).every(id => this.slots.get(id)?.state === 'ready');
	}

	private stopBridge(bridge: BridgeModule) {
		this.activeBridges.delete(bridge);
		try { bridge.stop(); } catch (err) { this.report('bridge:stop:' + bridge.id, err); }
	}

	private stop(slot: Slot) {
		const { domain } = slot;
		slot.state = 'failed';
		for (const win of [...slot.attached]) this.detach(slot, win);
		try {
			domain.stop();
			slot.state = 'off';
		} catch (err) { this.report('domain:stop:' + domain.id, err); }
	}

	private async reconcile() {
		const wanted = new Set<Slot>();
		const stop = new Set<Slot>();
		for (const slot of this.slots.values()) {
			if (this.closed) return;
			const { domain } = slot;
			try {
				const active = domain.isActive();
				if (this.enabled(domain)) wanted.add(slot);
				if (slot.state === 'failed' || (slot.state === 'ready' && !active) || (active && !wanted.has(slot))) {
					stop.add(slot);
				}
			} catch (err) {
				this.report('domain:state:' + domain.id, err);
				if (slot.state !== 'off') stop.add(slot);
			}
		}
		// First detach all dependent bridges. A domain's stop() may emit events
		// and destroy the ports that a still-live bridge would otherwise consume.
		for (const bridge of [...this.activeBridges].reverse()) {
			if (bridge.requires?.some(id => {
				const slot = this.slots.get(id);
				return !slot || !wanted.has(slot) || stop.has(slot);
			})) this.stopBridge(bridge);
		}
		for (const slot of [...stop].reverse()) {
			if (this.closed) return;
			this.stop(slot);
		}
		for (const slot of wanted) {
			if (this.closed) return;
			if (slot.state !== 'off') continue;
			const { domain } = slot;
			try {
				if (!this.enabled(domain)) continue;
				slot.state = 'starting';
				if (!domain.isActive()) await domain.start();
				if (this.closed || !this.enabled(domain) || !domain.isActive()) {
					if (slot.state === 'starting' || domain.isActive()) this.stop(slot);
					continue;
				}
				slot.state = 'ready';
				for (const win of this.windows) this.attach(slot, win);
			} catch (err) {
				this.report('domain:start:' + domain.id, err);
				this.stop(slot);
			}
		}
		if (this.requested || this.closed) return;
		for (const bridge of this.bridges.values()) {
			if (this.activeBridges.has(bridge) || !this.ready(bridge)) continue;
			try {
				bridge.start();
				if (this.closed) this.stopBridge(bridge);
				else this.activeBridges.add(bridge);
			} catch (err) {
				this.report('bridge:' + bridge.id, err);
				this.stopBridge(bridge);
			}
		}
	}

	private attach(slot: Slot, win: Window) {
		if (this.closed || slot.state !== 'ready' || !this.windows.has(win) || slot.attached.has(win)) return;
		try {
			if (win.closed) return;
			slot.attached.add(win);
			slot.domain.onMainWindowLoad?.(win);
		} catch (err) {
			this.report('windowLoad:' + slot.domain.id, err);
			this.detach(slot, win);
		}
	}

	private detach(slot: Slot, win: Window) {
		if (!slot.attached.delete(win)) return;
		try { slot.domain.onMainWindowUnload?.(win); }
		catch (err) { this.report('windowUnload:' + slot.domain.id, err); }
	}

	open(win: Window) {
		if (this.closed || !win || this.windows.has(win)) return;
		try { if (win.closed) return; }
		catch (err) { this.report('window:unavailable', err); return; }
		this.windows.add(win);
		for (const slot of this.slots.values()) this.attach(slot, win);
	}

	close(win: Window) {
		if (!this.windows.delete(win)) return;
		for (const slot of this.slots.values()) this.detach(slot, win);
	}

	dispose() {
		if (this.closed) return;
		this.closed = true;
		this.requested = false;
		for (const bridge of [...this.activeBridges].reverse()) this.stopBridge(bridge);
		for (const win of [...this.windows]) this.close(win);
		for (const slot of [...this.slots.values()].reverse()) {
			if (slot.state !== 'off') this.stop(slot);
		}
		this.bridges.clear();
		this.slots.clear();
	}
}
