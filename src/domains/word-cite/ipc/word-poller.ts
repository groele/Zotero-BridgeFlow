import { makeAbortController } from '../../../kernel/abort-controller.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { RawWordSession, WordSessionRecord } from './session-types.ts';
import { confirmedEmpty, isWordSession, pollFrame, WordPollReader, type PollSession } from './word-poll-reader.ts';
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
	private readonly reader = new WordPollReader();
	private cycle = makeAbortController();
	private queuedRefresh: Promise<boolean> | null = null;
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
		if (this.cycle.signal.aborted) this.cycle = makeAbortController();
		this.idleRounds = 0;
		this.emptyStreakBySession.clear();
		this.installHooks();
		void this.pollOnce().catch((err) => this.kernel.logger.error('word-cite:poll', err));
		this.scheduleNext();
	}

	stop(): void {
		this.running = false;
		this.stopEpoch++;
		this.cycle.abort();
		this.reader.reset();
		this.queuedRefresh = null;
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

	notifyCommittedSession(raw?: unknown): Promise<boolean> {
		let session = raw && typeof raw === 'object' ? raw as PollSession : undefined;
		if (this.cycle.signal.aborted) return Promise.resolve(false);
		if (!session && this.queuedRefresh) return this.queuedRefresh;
		if (session) this.queuedRefresh = null;
		// A confirmed insert supplies its own snapshot. Keep the timer for external commands.
		if (session && this.postExecTimer !== null && !this.execDepth) {
			clearTimeout(this.postExecTimer);
			this.postExecTimer = null;
		}
		const epoch = this.stopEpoch;
		// A verified write already carries its Word session. Do not wait on unrelated COM reads.
		let direct = false;
		try {
			direct = !!(this.running && session && this.reader.canCommit(session));
		} catch (error) {
			this.kernel.logger.error('word-cite:commit-snapshot', error);
			session = undefined;
		}
		if (direct) {
			this.commitRevision++;
			this.cycle.abort();
			this.cycle = makeAbortController();
			return this.runPoll(true, session, true);
		}
		const revision = this.commitRevision;
		const previous = this.committedTail ?? this.activePoll;
		const task = Promise.resolve(previous).catch(() => false).then(() => {
			// Drop the coalescing slot as soon as the read starts. A later
			// request during IO must get one trailing read of the newest state.
			if (this.queuedRefresh === task) this.queuedRefresh = null;
			return this.stopEpoch === epoch && revision === this.commitRevision ? this.runPoll(true, session) : false;
		});
		this.committedTail = task;
		if (!session) this.queuedRefresh = task;
		const release = () => { if (this.committedTail === task) this.committedTail = null; };
		void task.then(release, release);
		return task;
	}

	pollOnce(allowDuringExec = false, committedSession?: PollSession): Promise<boolean> {
		if (allowDuringExec) return this.notifyCommittedSession(committedSession);
		if (this.cycle.signal.aborted || this.activePoll || this.committedTail) return Promise.resolve(false);
		const task = this.runPoll(false);
		this.activePoll = task;
		const release = () => { if (this.activePoll === task) this.activePoll = null; };
		void task.then(release, release);
		return task;
	}

	private async runPoll(allowDuringExec: boolean, committedSession?: PollSession, direct = false): Promise<boolean> {
		const integration = (globalThis as any).Zotero?.Integration;
		const { signal } = this.cycle;
		const stale = () => signal.aborted || integration !== (globalThis as any).Zotero?.Integration
			|| (!allowDuringExec && (this.execDepth > 0 || !!integration?.currentDoc));
		if (stale()) return false;
		const registry = integration?.sessions;
		if (!registry && (!committedSession || (this.running && !direct))) {
			this.idleRounds = Math.min(20, this.idleRounds + 1);
			return false;
		}
		let frame = pollFrame(direct ? undefined : registry, committedSession, this.running && !direct);
		let unread = new Set<string>();
		if (!direct) {
			for (let attempt = 0; ; attempt++) {
				unread = await this.reader.prepare(frame.entries, signal, stale,
					error => this.kernel.logger.error('word-cite:read-session', error));
				if (stale()) return false;
				const current = integration?.sessions;
				if (frame.current(current)) break;
				// A standalone catch-up may complete after a detached registry.
				// A live poll, in contrast, cannot publish a closed Word session.
				if (!current && !this.running && this.committedTail) break;
				if (attempt || !current) return false;
				frame = pollFrame(current, committedSession, this.running);
			}
		}
		const existing = direct ? this.tracker.getAllSessions() : [];
		const positions = new Map(existing.map((s, i) => [s.sessionID, i]));
		const knownCount = direct ? Math.max(positions.size + Number(!positions.has(String(committedSession?.sessionID))),
			registry instanceof Map ? registry.size : Object.keys(registry ?? {}).length) : frame.entries.length;
		const activeIDs = new Set<string>();
		const rawSessions: (RawWordSession | WordSessionRecord)[] = [];
		const retain = (sessionID: string) => {
			const previous = this.tracker.getSession(sessionID);
			if (previous) rawSessions.push(previous);
		};
		// All asynchronous repairs finished. No await between the registry
		// check and publication: an earlier healthy document may have changed
		// while we waited on a different one.
		for (const [sessionID, session] of frame.entries) {
			try {
				if (unread.has(sessionID)) {
					activeIDs.add(sessionID);
					this.emptyStreakBySession.delete(sessionID);
					retain(sessionID);
					continue;
				}
				if (!isWordSession(session)) continue;
				activeIDs.add(sessionID);
				const { citations, orphans, incomplete } = extractSessionCitationsWithOrphans(session, true);
				if (incomplete || (!citations.length && !orphans.length)) {
					if (incomplete || !confirmedEmpty(session)) {
						this.emptyStreakBySession.delete(sessionID);
						retain(sessionID);
						continue;
					}
					const streak = (this.emptyStreakBySession.get(sessionID) ?? 0) + 1;
					this.emptyStreakBySession.set(sessionID, streak);
					if (streak < 2 && this.tracker.getSession(sessionID)) {
						retain(sessionID);
						continue;
					}
				} else this.emptyStreakBySession.delete(sessionID);
				const documentPath = this.resolveSessionDocumentPath(sessionID, session, knownCount);
				const delayCitationUpdates = Boolean(session.data?.prefs?.delayCitationUpdates);
				rawSessions.push({ sessionID, documentPath, citations, orphans, delayCitationUpdates });
			} catch (error) {
				if (stale()) return false;
				activeIDs.add(sessionID);
				this.emptyStreakBySession.delete(sessionID);
				retain(sessionID);
				this.kernel.logger.error('word-cite:read-session', error);
			}
		}
		if (direct || !integration?.sessions) {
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
		const changed = this.tracker.syncSessions(rawSessions, frame.committedID);
		if (changed) {
			this.idleRounds = 0;
			if (this.running && !allowDuringExec) this.scheduleItemsViewRefresh();
		} else this.idleRounds = Math.min(20, this.idleRounds + 1);
		if (this.running && allowDuringExec && (changed || frame.committedID)) {
			if (this.viewRefreshTimer !== null) clearTimeout(this.viewRefreshTimer);
			this.viewRefreshTimer = null;
			if (this.kernel.prefs.get('wordCite.column.enable')) refreshAllMainItemsViews();
		}
		return changed;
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
		if (this.cycle.signal.aborted || this.viewRefreshTimer !== null || !this.kernel.prefs.get('wordCite.column.enable')) return;
		const delay = this.kernel.prefs.get('wordCite.itemsViewRefreshDebounceMs');
		const epoch = this.stopEpoch;
		this.viewRefreshTimer = setTimeout(() => {
			if (epoch !== this.stopEpoch) return;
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
					if (typeof docId === 'string' && extractDirectDocCandidate({ docId })) {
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
							this.postExecTimer = setTimeout(() => {
								if (!this.running || epoch !== this.stopEpoch) return;
								this.postExecTimer = null;
								void this.pollOnce().catch(err => this.kernel.logger.error('word-cite:poll', err));
							}, 150);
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
			if (!this.running || epoch !== this.stopEpoch) return;
			this.timer = null;
			void this.pollOnce().catch((err) => this.kernel.logger.error('word-cite:poll', err)).finally(() => { if (this.running && this.stopEpoch === epoch) this.scheduleNext(); });
		}, delay);
	}
}
