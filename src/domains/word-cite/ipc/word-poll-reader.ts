// Read host sessions in two phases. Repair torn indices first, then extract
// synchronously from one still-current registry. Never publish a mixed batch.
export interface PollSession {
	sessionID?: string;
	agent?: string;
	data?: { prefs?: { delayCitationUpdates?: boolean } };
	citationsByIndex?: Record<string, unknown> | unknown[];
	citationsByItemID?: object;
	updateFromDocument?(mode: number): unknown;
}

type Registry = Map<string, PollSession> | Record<string, PollSession>;
type Entries = Array<[string, PollSession]>;

function entriesOf(registry?: Registry): Entries {
	if (!registry) return [];
	// Session maps can be supplied by another Gecko compartment.
	if (registry instanceof Map || Object.prototype.toString.call(registry) === '[object Map]') {
		return Array.from((registry as Map<string, PollSession>).entries(), ([id, session]) => [String(id), session]);
	}
	if (typeof registry !== 'object' || Array.isArray(registry)) throw Error('Invalid Word session registry');
	return Object.entries(registry);
}

export function pollFrame(registry?: Registry, committed?: PollSession, requireRegistered = false) {
	const original = entriesOf(registry);
	const merged = new Map(original);
	// Only an immediate, verified snapshot can bypass the live registry. A
	// queued native session may have been closed or replaced while awaiting IO.
	if (requireRegistered && committed && merged.get(String(committed.sessionID)) !== committed) committed = undefined;
	if (committed) merged.set(String(committed.sessionID || 'word-active'), committed);
	return {
		committedID: committed?.sessionID,
		entries: [...merged.entries()],
		current(live?: Registry): boolean {
			if (!registry || !live) return registry === live;
			const now = entriesOf(live);
			return now.length === original.length && now.every(([id, value], i) =>
				id === original[i][0] && value === original[i][1]);
		},
	};
}

export function isWordSession(session: PollSession) {
	return /(WinWord|MacWord|Word)/i.test(String(session.agent || 'WinWord'));
}

function hasIndex(session: PollSession) {
	const index = session.citationsByIndex;
	return !!index && typeof index === 'object' && (Array.isArray(index) || Object.prototype.toString.call(index) === '[object Object]');
}

// A missing index, a malformed field or a stale reverse index is not an empty
// Word document. Only explicit, fully empty indices can count towards pruning.
export function confirmedEmpty(session: PollSession): boolean {
	const reverse = session.citationsByItemID;
	return hasIndex(session) && !Object.keys(session.citationsByIndex!).length
		&& Object.prototype.toString.call(reverse) === '[object Object]' && !Object.keys(reverse!).length
		&& !session.data?.prefs?.delayCitationUpdates;
}

export class WordPollReader {
	private readonly updating = new WeakSet<PollSession>();
	private orphanOnly = new WeakMap<PollSession, number>();

	reset() { this.orphanOnly = new WeakMap(); }

	canCommit(session: PollSession) {
		return !!(session.sessionID && hasIndex(session) && Object.keys(session.citationsByIndex!).length
			&& !this.updating.has(session)
			&& (typeof session.updateFromDocument !== 'function' || Object.keys(session.citationsByItemID ?? {}).length));
	}

	async prepare(entries: Entries, signal: AbortSignal, invalid: () => boolean, report: (error: unknown) => void) {
		const deadline = Date.now() + 4000;
		const unread = new Set<string>();
		for (const [id, session] of entries) {
			if (signal.aborted || invalid()) break;
			try {
				if (!session) { unread.add(id); continue; }
				if (!isWordSession(session)) continue;
				const ready = this.ready(session, deadline, signal, invalid);
				if (!(typeof ready === 'boolean' ? ready : await ready)) unread.add(id);
			} catch (error) {
				unread.add(id);
				if (!signal.aborted) report(error);
			}
		}
		return unread;
	}

	private ready(session: PollSession, deadline: number, signal: AbortSignal, invalid: () => boolean): boolean | Promise<boolean> {
		if (this.updating.has(session)) return false;
		// Zotero's writeDelayedCitation deliberately updates only the reverse
		// index. Polling must not force a document refresh in deferred mode.
		if (session.data?.prefs?.delayCitationUpdates) return hasIndex(session);
		if (typeof session.updateFromDocument !== 'function') return hasIndex(session);
		const reverse = session.citationsByItemID;
		if (hasIndex(session) && reverse && typeof reverse === 'object') {
			const count = Object.keys(session.citationsByIndex!).length;
			const indexed = Object.keys(reverse).length;
			if (Boolean(count) === Boolean(indexed)) {
				this.orphanOnly.delete(session);
				return true;
			}
			if (count > 0 && this.orphanOnly.get(session) === count) return true;
		}
		// One shared deadline bounds an entire scan, even with many stuck adapters.
		const remaining = deadline - Date.now();
		if (remaining <= 0) return false;
		return this.repair(session, remaining, signal, invalid);
	}

	private async repair(session: PollSession, remaining: number, signal: AbortSignal, invalid: () => boolean) {
		this.updating.add(session);
		// Uninterruptible host calls stay marked in flight until they actually
		// finish. Cancellation releases our guard immediately, not the host lock.
		const update = Promise.resolve().then(() => {
			if (signal.aborted || invalid()) return false;
			return Promise.resolve(session.updateFromDocument!(0)).then(() => true);
		}).catch(() => false).finally(() => this.updating.delete(session));
		let timer: ReturnType<typeof setTimeout> | undefined;
		let cancel: () => void = () => {};
		try {
			const success = await Promise.race([update, new Promise<boolean>(resolve => {
				cancel = () => resolve(false);
				timer = setTimeout(cancel, remaining);
				signal.addEventListener('abort', cancel, { once: true });
			})]);
			if (!success || signal.aborted || invalid() || !hasIndex(session)) return false;
			const count = Object.keys(session.citationsByIndex!).length;
			if (count && !Object.keys(session.citationsByItemID ?? {}).length) this.orphanOnly.set(session, count);
			return true;
		} finally {
			if (timer !== undefined) clearTimeout(timer);
			signal.removeEventListener('abort', cancel);
		}
	}
}
