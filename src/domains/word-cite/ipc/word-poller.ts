import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { RawWordSession } from './session-types.ts';
import type { Win32BridgeService } from '../../../services/win32-bridge.ts';
import { extractSessionCitationsWithOrphans } from '../orphan/orphan-extraction.ts';
import type { WordSessionTracker } from './session-tracker.ts';
import {
	extractDirectDocCandidate, refreshAllMainItemsViews, resolveSessionDocumentPath,
} from './word-poller-helpers.ts';

/**
 * Polls Zotero.Integration.sessions with idle backoff and hooks getSession/execCommand:
 * - Numeric-sorted citationsByIndex appearance order & per-item true document ordinal (1, 2, 3...).
 * - Torn-snapshot retry and two-read empty snapshot confirmation before pruning citations.
 */
export class WordIntegrationPoller {
	private timer: number | null = null;
	private viewRefreshTimer: number | null = null;
	private postExecTimer: number | null = null;
	private unpatchExec: (() => void) | null = null;
	private unpatchGetSession: (() => void) | null = null;
	private running = false;
	private commitRevision = 0;
	private stopEpoch = 0;
	private activePoll: Promise<boolean> | null = null;
	private committedTail: Promise<boolean> | null = null;
	private execDepth = 0;
	private idleRounds = 0;
	private readonly emptyStreakBySession = new Map<string, number>();
	private readonly docPathBySession = new Map<string, string>();
	private readonly lastWinProbeAt = new Map<string, number>();
	private readonly updating = new WeakSet<object>();
	private readonly orphanOnlySyncedCount = new WeakMap<object, number>();
	private pendingCmdDocHint = '';

	private readonly kernel: PluginKernel;
	private readonly tracker: WordSessionTracker;
	private readonly win32?: Win32BridgeService;

	constructor(kernel: PluginKernel, tracker: WordSessionTracker, win32?: Win32BridgeService) {
		this.kernel = kernel;
		this.tracker = tracker;
		this.win32 = win32;
	}

	start(): void {
		if (this.running) return;
		this.running = true;
		this.idleRounds = 0;
		this.emptyStreakBySession.clear();
		this.installHooks();
		void this.pollOnce().catch((err) => this.kernel.logger.error('word-cite:poll', err));
		this.scheduleNext();
	}

	stop(): void {
		this.running = false;
		this.stopEpoch++;
		this.activePoll = null;
		this.committedTail = null;
		if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
		if (this.viewRefreshTimer !== null) { clearTimeout(this.viewRefreshTimer); this.viewRefreshTimer = null; }
		if (this.postExecTimer !== null) { clearTimeout(this.postExecTimer); this.postExecTimer = null; }
		this.unpatchExec?.();
		this.unpatchExec = null;
		this.unpatchGetSession?.();
		this.unpatchGetSession = null;
		this.execDepth = 0;
		this.pendingCmdDocHint = '';
		this.emptyStreakBySession.clear();
		this.docPathBySession.clear();
		this.lastWinProbeAt.clear();
	}

	notifyCommittedSession(session?: any): Promise<boolean> {
		// A confirmed insert supplies its own snapshot. Keep the timer for external commands.
		if (session && this.postExecTimer !== null && !this.execDepth) {
			clearTimeout(this.postExecTimer);
			this.postExecTimer = null;
		}
		const epoch = this.stopEpoch;
		// A verified write already carries its Word session. Do not wait on unrelated COM reads.
		let direct = false;
		try {
			direct = !!(this.running && session?.sessionID && session.citationsByIndex
				&& Object.keys(session.citationsByIndex).length && !this.updating.has(session)
				&& (typeof session.updateFromDocument !== 'function' || Object.keys(session.citationsByItemID ?? {}).length));
		} catch (error) {
			this.kernel.logger.error('word-cite:commit-snapshot', error);
			session = undefined;
		}
		if (direct) {
			this.commitRevision++;
			return this.runPoll(true, session, true);
		}
		const revision = this.commitRevision;
		const previous = this.committedTail ?? this.activePoll;
		const task = Promise.resolve(previous).catch(() => false).then(() => {
			return this.stopEpoch === epoch && revision === this.commitRevision ? this.runPoll(true, session) : false;
		});
		this.committedTail = task;
		const release = () => { if (this.committedTail === task) this.committedTail = null; };
		void task.then(release, release);
		return task;
	}

	pollOnce(allowDuringExec = false, committedSession?: any): Promise<boolean> {
		if (allowDuringExec) return this.notifyCommittedSession(committedSession);
		if (this.activePoll || this.committedTail) return Promise.resolve(false);
		const task = this.runPoll(false);
		this.activePoll = task;
		const release = () => { if (this.activePoll === task) this.activePoll = null; };
		void task.then(release, release);
		return task;
	}

	private async runPoll(allowDuringExec: boolean, committedSession?: any, direct = false): Promise<boolean> {
		if (!allowDuringExec && this.execDepth > 0) return false;
		const integration = (globalThis as any).Zotero?.Integration;
		if (!allowDuringExec && integration?.currentDoc) return false;
		const revision = this.commitRevision;
		const registry = integration?.sessions;
		const sessionsMap = direct ? undefined : registry;
		const existing = direct ? this.tracker.getAllSessions() : [];
		const positions = new Map(existing.map((s, i) => [s.sessionID, i]));
		const knownCount = direct ? Math.max(positions.size + Number(!positions.has(String(committedSession.sessionID))),
			registry instanceof Map ? registry.size : Object.keys(registry ?? {}).length) : 0;
		if (!sessionsMap && !committedSession) {
			this.idleRounds = Math.min(20, this.idleRounds + 1);
			return false;
		}

		const epoch = this.stopEpoch;
		const merged = new Map<string, any>();
		if (sessionsMap) {
			const rawEntries: Array<[string, any]> = sessionsMap instanceof Map
				? [...sessionsMap.entries()]
				: Object.entries(sessionsMap);
			for (const [sid, s] of rawEntries) merged.set(String(sid), s);
		}
		if (committedSession && typeof committedSession === 'object') {
			const sid = String(committedSession.sessionID || 'word-active');
			merged.set(sid, committedSession);
		}
		const entries = [...merged.entries()];
		const activeIDs = new Set<string>();
		const rawSessions: RawWordSession[] = [];
		const stale = () => revision !== this.commitRevision || this.stopEpoch !== epoch
			|| (!allowDuringExec && (this.execDepth > 0 || integration?.currentDoc));
		const retain = (sessionID: string) => {
			const previous = this.tracker.getSession(sessionID);
			if (previous) rawSessions.push({
				sessionID, documentPath: previous.documentPath,
				citations: [...previous.itemCitations].map(([itemID, info]) => ({ itemID, ...info })),
				orphans: previous.orphans, delayCitationUpdates: previous.delayCitationUpdates,
			});
		};

		for (const [sessionID, session] of entries) {
			if (!session) continue;
			try {
				if (!/(WinWord|MacWord|Word)/i.test(String(session.agent || 'WinWord'))) continue;
				activeIDs.add(sessionID);
				const ready = direct || await this.ensureConsistentSnapshot(session);
				if (stale()) return false;
				if (!ready) {
					this.emptyStreakBySession.delete(sessionID);
					retain(sessionID);
					continue;
				}
				const { citations, orphans } = extractSessionCitationsWithOrphans(session);
				if (!citations.length && !orphans.length) {
					const streak = (this.emptyStreakBySession.get(sessionID) ?? 0) + 1;
					this.emptyStreakBySession.set(sessionID, streak);
					if (streak < 2 && this.tracker.getSession(sessionID)) {
						retain(sessionID);
						continue;
					}
				} else this.emptyStreakBySession.delete(sessionID);
				const documentPath = this.resolveSessionDocumentPath(sessionID, session, knownCount || entries.length);
				const delayCitationUpdates = Boolean(session?.data?.prefs?.delayCitationUpdates);
				rawSessions.push({ sessionID, documentPath, citations, orphans, delayCitationUpdates });
			} catch (error) {
				if (stale()) return false;
				activeIDs.add(sessionID);
				this.emptyStreakBySession.delete(sessionID);
				retain(sessionID);
				this.kernel.logger.error('word-cite:read-session', error);
			}
		}

		if (!sessionsMap) {
			for (const tracked of this.tracker.getAllSessions()) {
				if (!activeIDs.has(tracked.sessionID)) retain(tracked.sessionID);
			}
		} else {
			for (const key of this.emptyStreakBySession.keys()) if (!activeIDs.has(key)) this.emptyStreakBySession.delete(key);
			for (const key of this.docPathBySession.keys()) if (!activeIDs.has(key)) this.docPathBySession.delete(key);
			for (const key of this.lastWinProbeAt.keys()) if (!activeIDs.has(key)) this.lastWinProbeAt.delete(key);
		}

		if (stale()) return false;
		if (direct) rawSessions.sort((a, b) => (positions.get(a.sessionID) ?? positions.size) - (positions.get(b.sessionID) ?? positions.size));
		const changed = this.tracker.syncSessions(rawSessions, committedSession?.sessionID);
		if (changed) {
			this.idleRounds = 0;
			if (this.running && !allowDuringExec) this.scheduleItemsViewRefresh();
		}
		else { this.idleRounds = Math.min(20, this.idleRounds + 1); }
		if (this.running && allowDuringExec && (changed || committedSession)) {
			if (this.viewRefreshTimer !== null) clearTimeout(this.viewRefreshTimer);
			this.viewRefreshTimer = null;
			if (this.kernel.prefs.get('wordCite.column.enable')) refreshAllMainItemsViews();
		}
		return changed;
	}

	private async ensureConsistentSnapshot(session: any): Promise<boolean> {
		if (this.updating.has(session)) return false;
		if (typeof session.updateFromDocument !== 'function') return true;
		const byIdx = session.citationsByIndex;
		const byItem = session.citationsByItemID;
		const missingObj = !byIdx || typeof byIdx !== 'object' || !byItem || typeof byItem !== 'object';
		const idxCount = missingObj ? 0 : Object.keys(byIdx).length;
		const itemCount = missingObj ? 0 : Object.keys(byItem).length;
		const mismatch = !missingObj && ((idxCount === 0) !== (itemCount === 0));
		if (!missingObj && !mismatch) {
			this.orphanOnlySyncedCount.delete(session);
			return true;
		}
		if (!missingObj && idxCount > 0 && itemCount === 0 && this.orphanOnlySyncedCount.get(session) === idxCount) {
			return true;
		}
		let guard: ReturnType<typeof setTimeout> | undefined;
		try {
			this.updating.add(session);
			const epoch = this.stopEpoch;
			const updatePromise = Promise.resolve().then(() => {
				if (epoch !== this.stopEpoch) throw new Error('Word polling stopped');
				return session.updateFromDocument(0);
			})
				.then(() => true, () => false).finally(() => this.updating.delete(session));
			const ok = await Promise.race([
				updatePromise,
				new Promise<boolean>((resolve) => { guard = setTimeout(() => resolve(false), 4000); }),
			]);
			if (ok && idxCount > 0 && Object.keys(session.citationsByItemID || {}).length === 0) {
				this.orphanOnlySyncedCount.set(session, Object.keys(session.citationsByIndex || {}).length);
			}
			return ok;
		} finally {
			if (guard !== undefined) clearTimeout(guard);
		}
	}

	private resolveSessionDocumentPath(sessionID: string, session: any, totalSessions: number): string {
		return resolveSessionDocumentPath(sessionID, session, totalSessions, {
			idleRounds: this.idleRounds,
			docPathBySession: this.docPathBySession,
			lastWinProbeAt: this.lastWinProbeAt,
			win32: this.win32,
		});
	}

	private extractSessionCitations(session: any) {
		return extractSessionCitationsWithOrphans(session).citations;
	}

	scheduleItemsViewRefresh(): void {
		if (this.viewRefreshTimer !== null || !this.kernel.prefs.get('wordCite.column.enable')) return;
		const delay = this.kernel.prefs.get('wordCite.itemsViewRefreshDebounceMs');
		this.viewRefreshTimer = setTimeout(() => {
			this.viewRefreshTimer = null;
			if (!this.kernel.prefs.get('wordCite.column.enable')) return;
			refreshAllMainItemsViews();
		}, Math.max(20, delay));
	}

	private installHooks(): void {
		const integration = (globalThis as any).Zotero?.Integration;
		if (!integration) return;

		if (typeof integration.getSession === 'function' && !this.unpatchGetSession) {
			this.unpatchGetSession = this.kernel.runtime.patch(
				integration,
				'getSession',
				'Zotero.Integration',
				(orig) => async (...args: unknown[]) => {
					const [, doc] = args;
					const epoch = this.stopEpoch;
					const res = await Promise.resolve(orig.apply(integration, args));
					const sessionObj = Array.isArray(res) ? res[0] : res;
					const sid = typeof sessionObj?.sessionID === 'string' ? sessionObj.sessionID : '';
					if (sid && this.stopEpoch === epoch) {
						const candidate = extractDirectDocCandidate(sessionObj, doc) || this.pendingCmdDocHint;
						if (candidate) this.docPathBySession.set(sid, candidate);
					}
					return res;
				},
			);
		}

		if (typeof integration.execCommand === 'function' && !this.unpatchExec) {
			this.unpatchExec = this.kernel.runtime.patch(
				integration,
				'execCommand',
				'Zotero.Integration',
				(orig) => async (...args: unknown[]) => {
					const [, , docId] = args;
					if (typeof docId === 'string' && docId.trim() && docId.trim() !== '__doc__' && !/\.app\/?$/i.test(docId.trim())) {
						this.pendingCmdDocHint = docId.trim();
					}
					const epoch = this.stopEpoch;
					this.execDepth++;
					try {
						return await Promise.resolve(orig.apply(integration, args));
					} finally {
						if (this.stopEpoch === epoch) {
							this.execDepth = Math.max(0, this.execDepth - 1);
							this.pendingCmdDocHint = '';
							this.idleRounds = 0;
							if (this.postExecTimer !== null) clearTimeout(this.postExecTimer);
							this.postExecTimer = setTimeout(() => { this.postExecTimer = null; if (this.running) void this.pollOnce().catch((err) => this.kernel.logger.error('word-cite:poll', err)); }, 150) as unknown as number;
						}
					}
				},
			);
		}
	}

	private scheduleNext(): void {
		if (!this.running) return;
		const epoch = this.stopEpoch;
		const hasSessions = this.tracker.getAllSessions().length > 0;
		const delay = !hasSessions && this.idleRounds >= 6
			? 12_000
			: this.idleRounds >= 10 ? 5000 : this.idleRounds >= 4 ? 3000 : 1200;
		this.timer = setTimeout(() => {
			this.timer = null;
			if (!this.running) return;
			void this.pollOnce().catch((err) => this.kernel.logger.error('word-cite:poll', err)).finally(() => { if (this.running && this.stopEpoch === epoch) this.scheduleNext(); });
		}, delay);
	}
}
