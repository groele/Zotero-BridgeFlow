const PANE_POSITION_ANCHORS = {
	'zotero-item-pane-header': null,
	'zotero-editpane-item-box': 'info',
	'zotero-editpane-abstract': 'abstract',
	'zotero-editpane-attachments': 'attachments',
	'zotero-editpane-notes': 'notes',
	'zotero-editpane-related': null,
} as const;

export type PanePositionValue = keyof typeof PANE_POSITION_ANCHORS;

const PANE_POSITIONS = Object.keys(PANE_POSITION_ANCHORS) as PanePositionValue[];

export interface PositionOwner extends Element {
	getPanes(): HTMLElement[];
	skipRender?: boolean;
	_disableScrollHandler?: boolean;
	sidenav?: {
		container: PositionOwner;
		querySelectorAll(selector: string): NodeListOf<HTMLElement>;
		changePaneOrder(id: string, index: number, options: { persist: boolean; render: boolean }): Promise<void>;
	};
	changePaneOrder?(id: string, index: number, options: { render: boolean }): Promise<void>;
}

interface TargetSpec {
	key: string;
	sectionID: string;
	getPosition: () => PanePositionValue;
	anchorAfterSectionID?: string;
}

export function normalizePanePosition(raw: unknown, fallback: PanePositionValue = 'zotero-item-pane-header'): PanePositionValue {
	return typeof raw === 'string' && Object.hasOwn(PANE_POSITION_ANCHORS, raw)
		? raw as PanePositionValue
		: fallback;
}

interface PaneState {
	readonly owner: PositionOwner;
	readonly lifetime: AbortController;
	observer?: MutationObserver;
	parent?: ParentNode;
	timer?: ReturnType<typeof setTimeout>;
	pending: boolean;
	running: boolean;
	dirty: boolean;
	scrollRetries: number;
	applied?: string;
}

function connected(owner: PositionOwner): boolean {
	try { return owner.isConnected !== false && !owner.ownerDocument?.defaultView?.closed; }
	catch { return false; }
}

function paused(owner: PositionOwner): boolean {
	return !!(owner.skipRender || owner.querySelector?.('[data-ztf-pdf-full-section]'));
}

/** A single queue and lifetime per item-details owner. Different windows never share in-flight work. */
export class ItemPanePositionCoordinator {
	private readonly targets = new Map<string, TargetSpec>();
	private readonly states = new Map<PositionOwner, PaneState>();
	private readonly unloaded = new WeakSet<PositionOwner>();
	private revision = 0;
	private disposed = false;

	setTarget(
		key: string,
		spec: { sectionID: string; getPosition: () => PanePositionValue; anchorAfterSectionID?: string } | null,
	): void {
		if (this.disposed) return;
		if (!spec) this.targets.delete(key);
		else this.targets.set(key, { key, ...spec });
		this.revision++;
		if (!this.targets.size) {
			for (const state of this.states.values()) this.release(state);
		}
	}

	private stateFor(owner: PositionOwner): PaneState {
		const existing = this.states.get(owner);
		if (existing) return existing;
		for (const previous of this.states.values()) if (!connected(previous.owner)) this.release(previous);
		const win = owner.ownerDocument?.defaultView;
		const lifetime = new (win?.AbortController ?? AbortController)();
		const state: PaneState = { owner, lifetime, pending: false, running: false, dirty: false, scrollRetries: 0 };
		win?.addEventListener?.('unload', () => {
			this.unloaded.add(owner);
			this.release(state);
		}, { once: true, signal: lifetime.signal });
		this.states.set(owner, state);
		return state;
	}

	private release(state: PaneState): void {
		if (this.states.get(state.owner) !== state) return;
		this.states.delete(state.owner);
		if (state.timer !== undefined) clearTimeout(state.timer);
		try { state.lifetime.abort(); } catch { /* window already closed */ }
		try { state.observer?.disconnect(); } catch { /* detached observer */ }
	}

	private current(state: PaneState): boolean {
		if (this.states.get(state.owner) !== state) return false;
		if (connected(state.owner)) return true;
		this.release(state);
		return false;
	}

	observeAndQueue(body: HTMLElement | null): void {
		if (this.disposed || !body) return;
		try {
			const owner = body.closest?.('item-details') as PositionOwner | null;
			if (!owner?.getPanes || this.unloaded.has(owner) || !connected(owner)) {
				for (const state of this.states.values()) if (!connected(state.owner)) this.release(state);
				return;
			}
			const state = this.stateFor(owner);
			if (state.pending) return;
			const Observer = owner.ownerDocument?.defaultView?.MutationObserver;
			if (Observer && (!state.observer || state.parent?.isConnected === false)) {
				state.observer?.disconnect();
				state.observer = undefined;
				const parent = owner.getPanes().find(p => p.contains?.(body))?.parentNode;
				if (parent) {
					const observer = new Observer(() => {
						// A move can trigger its own childList observer. The active pass checks
						// the actual pane list after every move, including concurrent insertions.
						if (this.current(state) && !state.running) this.queue(owner);
					});
					observer.observe(parent, { childList: true });
					state.observer = observer;
					state.parent = parent;
				}
			}
			state.pending = true;
			void Promise.resolve().then(() => {
				state.pending = false;
				if (this.current(state)) this.queue(owner);
			});
		} catch { /* stale host element; another window can still render */ }
	}

	private plan() {
		const specs = Array.from(this.targets.values(), spec => ({ ...spec, position: spec.getPosition() }));
		return { specs, key: this.revision + ':' + specs.map(spec => spec.position).join(',') };
	}

	queueAll(): void {
		for (const state of this.states.values()) {
			if (!this.current(state)) continue;
			state.applied = undefined;
			this.queue(state.owner);
		}
	}

	queue(owner: PositionOwner | null): void {
		if (this.disposed || !owner || !this.targets.size || this.unloaded.has(owner)) return;
		if (!connected(owner)) {
			const state = this.states.get(owner);
			if (state) this.release(state);
			return;
		}
		try {
			if (!owner.getPanes) return;
			const state = this.stateFor(owner);
			if (state.timer !== undefined) return;
			if (state.running) { state.dirty = true; return; }
			if (paused(owner)) return;
			if (state.applied && state.applied === this.plan().key + JSON.stringify(this.getPaneIDs(owner))) return;
			state.scrollRetries = 0;
			this.schedule(state, 20);
		} catch { /* window or preference unavailable during transition */ }
	}

	private schedule(state: PaneState, delay: number): void {
		state.timer = setTimeout(() => {
			if (!this.current(state)) return;
			state.timer = undefined;
			state.running = true;
			void this.applyAll(state.owner).catch(() => {
				// A revoked host object or failed move must not poison the next render.
				state.applied = undefined;
			}).finally(() => {
				if (!this.current(state)) return;
				state.running = false;
				if (state.dirty) {
					state.dirty = false;
					this.queue(state.owner);
				}
			});
		}, delay);
	}

	dispose(): void {
		this.disposed = true;
		for (const state of this.states.values()) this.release(state);
		this.targets.clear();
	}

	private async applyAll(owner: PositionOwner): Promise<void> {
		if (this.disposed || !this.targets.size || this.unloaded.has(owner) || !connected(owner) || paused(owner)) return;
		const state = this.stateFor(owner);
		if (owner._disableScrollHandler) {
			// Smooth scrolling is transient. Avoid accumulating timers or polling a stuck owner forever.
			if (state.scrollRetries++ < 8 && state.timer === undefined) this.schedule(state, 120);
			return;
		}
		const paneIDs = this.getPaneIDs(owner);
		const plan = this.plan();
		const targets = plan.specs.filter(spec => paneIDs.includes(spec.sectionID));
		if (!targets.length) return;
		const managed = new Set(targets.map(spec => spec.sectionID));
		const desired = paneIDs.filter(id => !managed.has(id));
		const native = [...desired];
		const groups = new Map(PANE_POSITIONS.map(position => [position, [] as string[]]));
		for (const spec of targets.filter(spec => !spec.anchorAfterSectionID)) {
			groups.get(spec.position)!.push(spec.sectionID);
		}
		for (const spec of targets.filter(spec => spec.anchorAfterSectionID)) {
			const group = groups.get(spec.position)!;
			const anchor = group.indexOf(spec.anchorAfterSectionID!);
			group.splice(anchor < 0 ? group.length : anchor + 1, 0, spec.sectionID);
		}

		for (const position of PANE_POSITIONS) {
			const group = groups.get(position)!;
			if (!group.length) continue;
			const anchor = PANE_POSITION_ANCHORS[position];
			const anchorMissing = anchor !== null && !native.includes(anchor);
			const nativeIndex = anchor ? native.indexOf(anchor) : -1;
			const nextNative = anchorMissing ? undefined : native[nativeIndex + 1];
			const index = position === 'zotero-editpane-related' || nextNative === undefined
				? desired.length
				: desired.indexOf(nextNative);
			desired.splice(index, 0, ...group);
		}

		// Work backward so the next pane in the desired order is already placed.
		let current = paneIDs;
		for (let index = desired.length - 1; index >= 0; index--) {
			const id = desired[index];
			if (!managed.has(id)) continue;
			const next = desired[index + 1];
			const currentIndex = current.indexOf(id);
			const targetIndex = next === undefined ? current.length : current.indexOf(next);
			if (currentIndex < 0 || targetIndex < 0 || currentIndex + 1 === targetIndex) continue;
			await this.reorderPane(owner, id, next, targetIndex);
			if (!this.current(state) || paused(owner)) return;
			if (owner._disableScrollHandler || plan.key !== this.plan().key) {
				state.dirty = true;
				return;
			}
			current = this.getPaneIDs(owner);
			let nativeIndex = 0;
			const nativeChanged = current.some(pane => !managed.has(pane) && pane !== native[nativeIndex++]);
			if (current.length !== paneIDs.length || nativeChanged || nativeIndex !== native.length) {
				state.dirty = true;
				return;
			}
		}
		// Only cache a layout we observed. A no-op or a concurrent DOM change is not success.
		state.applied = current.length === desired.length && desired.every((id, i) => current[i] === id)
			? plan.key + JSON.stringify(current) : undefined;
	}

	private getPaneIDs(owner: PositionOwner): string[] {
		return owner.getPanes().flatMap(pane => pane.dataset.pane ? [pane.dataset.pane] : []);
	}

	private async reorderPane(owner: PositionOwner, sectionID: string, targetPaneID: string | undefined, fallbackIdx: number): Promise<void> {
		const sidenav = owner.sidenav;
		if (sidenav?.container === owner && sidenav.changePaneOrder) {
			const wrappers = Array.from(sidenav.querySelectorAll?.('.inherit-flex > .pin-wrapper') || []) as HTMLElement[];
			const sidenavTargetIdx = targetPaneID
				? wrappers.findIndex((w) => (w.querySelector('.btn[data-pane]') as HTMLElement | null)?.dataset.pane === targetPaneID)
				: wrappers.length;
			await sidenav.changePaneOrder(
				sectionID,
				wrappers.length && sidenavTargetIdx >= 0 ? sidenavTargetIdx : fallbackIdx,
				{ persist: false, render: false },
			);
		} else if (owner.changePaneOrder) {
			await owner.changePaneOrder(sectionID, fallbackIdx, { render: false });
		}
	}
}
