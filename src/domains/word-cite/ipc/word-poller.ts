import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { OrphanCitationInfo } from '../../../kernel/types.ts';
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
	private unpatchExec: (() => void) | null = null;
	private unpatchGetSession: (() => void) | null = null;
	private unpatchUpdateDoc: (() => void) | null = null;
	private unpatchWriteDelayed: (() => void) | null = null;
	private running = false;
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
		if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
		if (this.viewRefreshTimer !== null) { clearTimeout(this.viewRefreshTimer); this.viewRefreshTimer = null; }
		this.unpatchExec?.();
		this.unpatchExec = null;
		this.unpatchGetSession?.();
		this.unpatchGetSession = null;
		this.unpatchUpdateDoc?.();
		this.unpatchUpdateDoc = null;
		this.unpatchWriteDelayed?.();
		this.unpatchWriteDelayed = null;
		this.execDepth = 0;
		this.pendingCmdDocHint = '';
		this.emptyStreakBySession.clear();
		this.docPathBySession.clear();
		this.lastWinProbeAt.clear();
	}

	notifyCommittedSession(session?: any): Promise<boolean> {
		const epoch = this.stopEpoch;
		const previous = this.committedTail ?? this.activePoll;
		const task = Promise.resolve(previous).catch(() => false).then(() => {
			return this.stopEpoch === epoch ? this.runPoll(true, session, true) : false;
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

	private async runPoll(allowDuringExec: boolean, committedSession?: any, immediateRefresh = false): Promise<boolean> {
		if (!allowDuringExec && this.execDepth > 0) return false;
		const integration = (globalThis as any).Zotero?.Integration;
		if (!allowDuringExec && integration?.currentDoc) return false;
		const sessionsMap = integration?.sessions;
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
		const rawSessions: Array<{
			sessionID: string;
			documentPath: string;
			citations: Array<{ itemID: number; ordinal: number; shortText: string; occurrences?: number }>;
			orphans?: readonly OrphanCitationInfo[];
			delayCitationUpdates?: boolean;
		}> = [];

		for (const [rawID, session] of entries) {
			if (!session) continue;
			const agent = String(session.agent || 'WinWord');
			if (!/(WinWord|MacWord|Word)/i.test(agent)) continue;
			const sessionID = String(rawID);
			activeIDs.add(sessionID);

			let ready = await this.ensureConsistentSnapshot(session);
			if (this.stopEpoch !== epoch || (!allowDuringExec && (this.execDepth > 0 || integration?.currentDoc))) return false;
			const prevTracked = this.tracker.getSession(sessionID);
			let extracted: ReturnType<typeof extractSessionCitationsWithOrphans> = { citations: [], orphans: [] };
			if (ready) {
				try {
					extracted = extractSessionCitationsWithOrphans(session);
				} catch (err) {
					ready = false;
					this.kernel.logger.error('word-cite:extract-session', err);
				}
			}
			const { citations: parsed, orphans } = extracted;
			const empty = parsed.length === 0 && orphans.length === 0;
			const streak = (this.emptyStreakBySession.get(sessionID) ?? 0) + 1;
			if (ready && empty) this.emptyStreakBySession.set(sessionID, streak);
			else this.emptyStreakBySession.delete(sessionID);
			if (!ready || (empty && streak < 2 && prevTracked)) {
				if (prevTracked) rawSessions.push({
					sessionID, documentPath: prevTracked.documentPath,
					citations: [...prevTracked.itemCitations].map(([itemID, info]) => ({ itemID, ...info })),
					orphans: prevTracked.orphans,
					delayCitationUpdates: prevTracked.delayCitationUpdates,
				});
				continue;
			}
			const docPath = this.resolveSessionDocumentPath(sessionID, session, entries.length);
			const delayCitationUpdates = Boolean(session?.data?.prefs?.delayCitationUpdates);
			rawSessions.push({ sessionID, documentPath: docPath, citations: parsed, orphans, delayCitationUpdates });
		}

		if (!sessionsMap) {
			for (const tracked of this.tracker.getAllSessions()) {
				if (!activeIDs.has(tracked.sessionID)) rawSessions.push({
					sessionID: tracked.sessionID, documentPath: tracked.documentPath,
					citations: [...tracked.itemCitations].map(([itemID, info]) => ({ itemID, ...info })),
					orphans: tracked.orphans,
					delayCitationUpdates: tracked.delayCitationUpdates,
				});
			}
		} else {
			for (const key of this.emptyStreakBySession.keys()) if (!activeIDs.has(key)) this.emptyStreakBySession.delete(key);
			for (const key of this.docPathBySession.keys()) if (!activeIDs.has(key)) this.docPathBySession.delete(key);
			for (const key of this.lastWinProbeAt.keys()) if (!activeIDs.has(key)) this.lastWinProbeAt.delete(key);
		}

		if (this.stopEpoch !== epoch || (!allowDuringExec && (this.execDepth > 0 || integration?.currentDoc))) return false;
		const changed = this.tracker.syncSessions(rawSessions);
		if (changed) {
			this.idleRounds = 0;
			if (this.running) {
				if (immediateRefresh) this.refreshItemsViewNow();
				else this.scheduleItemsViewRefresh();
			}
		}
		else { this.idleRounds = Math.min(20, this.idleRounds + 1); }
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
		if (this.execDepth > 0 || (globalThis as { Zotero?: { Integration?: { currentDoc?: unknown } } }).Zotero?.Integration?.currentDoc) {
			return false;
		}
		let guard: ReturnType<typeof setTimeout> | undefined;
		try {
			this.updating.add(session);
			const updatePromise = Promise.resolve().then(() => session.updateFromDocument(0))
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

	refreshItemsViewNow(): void {
		if (this.viewRefreshTimer !== null) {
			clearTimeout(this.viewRefreshTimer);
			this.viewRefreshTimer = null;
		}
		if (!this.kernel.prefs?.get?.('wordCite.column.enable')) return;
		refreshAllMainItemsViews();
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
							if (this.running && this.execDepth === 0) {
								void this.notifyCommittedSession(integration.currentSession || undefined).catch((err) => this.kernel.logger.error('word-cite:poll', err));
							}
						}
					}
				},
			);
		}

		const sessionProto = integration.Session?.prototype as Record<string, unknown> | undefined;
		const hookEpoch = this.stopEpoch;
		const poller = this;
		const hookSessionWrite = (method: 'updateDocument' | 'writeDelayedCitation'): (() => void) | null => {
			if (!sessionProto || typeof sessionProto[method] !== 'function') return null;
			return this.kernel.runtime.patch(
				sessionProto,
				method,
				'Zotero.Integration.Session',
				(orig) => async function (this: unknown, ...args: unknown[]) {
					const res = await Promise.resolve(Reflect.apply(orig, this, args));
					if (poller.running && poller.stopEpoch === hookEpoch) {
						void poller.notifyCommittedSession(this).catch((err) => poller.kernel.logger.error('word-cite:poll', err));
					}
					return res;
				},
			);
		};
		if (!this.unpatchUpdateDoc) this.unpatchUpdateDoc = hookSessionWrite('updateDocument');
		if (!this.unpatchWriteDelayed) this.unpatchWriteDelayed = hookSessionWrite('writeDelayedCitation');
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
