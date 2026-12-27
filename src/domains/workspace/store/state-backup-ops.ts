import {
	pickBriefNotesState, pickReadingNotesState, pickReadingProgressState, pickWorkspaceLayoutState,
	readBackup, readBriefNotesBackup, readReadingProgressBackup, readWorkspace,
} from './workspace-schema.ts';
import {
	captureWorkspaceLayout, groupOfStateKey, mergeImportedWorkspaceState,
} from './workspace-session-ops.ts';
import { mergePageSeconds } from '../../../services/reading-stats.ts';
import { MAX_MANUAL_SESSIONS, type TabReadingProgress, type WorkspaceState } from '../types.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { WorkspaceStateStore } from './state-store.ts';

export const createEmptyWorkspaceState = (): WorkspaceState => ({
	version: 2, groups: [], collapsed: [], pinnedKeys: [], sleepingKeys: [],
	remarks: {}, remarkModes: {}, lastViewedAt: {}, readingProgress: {},
	virtualMembers: {}, sessions: [], rollingSessions: [],
});

export type WorkspacePersistenceStatus = 'ok' | 'read-only' | 'disk-error';

function withCurrentNotes(layout: WorkspaceState, current: WorkspaceState): WorkspaceState {
	const { briefNoteEntries } = current;
	return { ...layout, ...pickReadingNotesState(current), ...(briefNoteEntries ? { briefNoteEntries } : {}) };
}

/** One verified replacement. A queued autosave must not put the pre-clear snapshot back. */
export async function clearStoredLayout(store: WorkspaceStateStore, prefs: UnifiedPrefService): Promise<boolean> {
	if (store.readOnlyGuard || store.legacyMigrationPending) return false;
	const previous = pickWorkspaceLayoutState(store.state);
	const empty = createEmptyWorkspaceState();
	const serialized = JSON.stringify(empty);
	const oldPref = prefs.get('workspace.document');
	try {
		prefs.set('workspace.document', serialized);
		store.diskCache.dispose();
		const cleared = withCurrentNotes(createEmptyWorkspaceState(), store.state);
		store.state = cleared;
		const saved = await store.diskCache.flushNow(empty, undefined, true).catch(() => false);
		if (!saved) {
			// Preserve edits made by other windows during IO, including independent notes and reading.
			if (store.state === cleared && JSON.stringify(pickWorkspaceLayoutState(cleared)) === serialized) {
				store.state = withCurrentNotes(previous, cleared);
				if (prefs.get('workspace.document') === serialized) prefs.set('workspace.document', oldPref);
			}
			throw new Error(store.diskCache.lastError || 'Workspace clear not verified');
		}
		store.persistenceStatus = 'ok';
		store.lastError = '';
		return true;
	} catch (error) {
		store.persistenceStatus = 'disk-error';
		store.lastError = error instanceof Error ? error.message : String(error);
		return false;
	}
}

export function loadWorkspaceFromRaw(
	raw: string | undefined,
	currentState: WorkspaceState,
	mergeReading: (target: WorkspaceState, incoming: ReturnType<typeof pickReadingProgressState>) => void,
	mergeNotes: (target: WorkspaceState, incoming: ReturnType<typeof pickBriefNotesState>) => void,
): { state: WorkspaceState; readOnlyGuard: boolean; persistenceStatus: WorkspacePersistenceStatus; lastError: string } {
	const prevProgress = pickReadingProgressState(currentState);
	const prevNotes = pickBriefNotesState(currentState);
	const ok = { readOnlyGuard: false, persistenceStatus: 'ok' as const, lastError: '' };
	if (!raw) {
		const preservedEntries = currentState.briefNoteEntries ? { briefNoteEntries: { ...currentState.briefNoteEntries } } : {};
		return { state: { ...createEmptyWorkspaceState(), ...prevProgress, remarks: prevNotes.remarks, remarkModes: prevNotes.remarkModes, ...preservedEntries }, ...ok };
	}
	try {
		const next = readWorkspace(raw);
		mergeReading(next, prevProgress);
		mergeNotes(next, prevNotes);
		return { state: next, ...ok };
	} catch (error) {
		const lastError = error instanceof Error ? error.message : String(error);
		return { state: currentState, readOnlyGuard: true, persistenceStatus: 'read-only', lastError };
	}
}

export function updateReadingProgressInState(
	state: WorkspaceState,
	key: string,
	deltaSeconds: number,
	lastPage?: number,
	totalPages?: number,
): TabReadingProgress {
	const prev = state.readingProgress[key] ?? { readSeconds: 0 };
	const pageSeconds = mergePageSeconds(prev.pageSeconds, lastPage, deltaSeconds);
	return (state.readingProgress[key] = {
		readSeconds: Math.max(0, (prev.readSeconds || 0) + Math.max(0, deltaSeconds)),
		...(lastPage && lastPage > 0 ? { lastPage } : prev.lastPage ? { lastPage: prev.lastPage } : {}),
		...(totalPages && totalPages > 0 ? { totalPages } : prev.totalPages ? { totalPages: prev.totalPages } : {}),
		...(pageSeconds ? { pageSeconds } : {}),
	});
}

export function deleteSessionInState(state: WorkspaceState, sessionId: string): boolean {
	const before = state.sessions.length + state.rollingSessions.length;
	state.sessions = state.sessions.filter((s) => s.id !== sessionId);
	state.rollingSessions = state.rollingSessions.filter((s) => s.id !== sessionId);
	return state.sessions.length + state.rollingSessions.length !== before;
}

export function updateSessionInState(state: WorkspaceState, sessionId: string, openKeys?: string[]): boolean {
	const ses = state.sessions.find((s) => s.id === sessionId);
	if (!ses) return false;
	ses.createdAt = Date.now();
	const inScope = (key: string) => !ses.scopedGroupId || groupOfStateKey(state, key) === ses.scopedGroupId;
	if (openKeys) ses.openKeys = ses.isTemplate ? [] : [...new Set(openKeys)].filter(inScope);
	Object.assign(ses, captureWorkspaceLayout(state, ses.scopedGroupId, ses.isTemplate));
	return true;
}

export function renameSessionInState(state: WorkspaceState, sessionId: string, name: string): boolean {
	const trimmed = name.trim();
	const ses = state.sessions.find((s) => s.id === sessionId);
	if (!ses || !trimmed) return false;
	ses.name = trimmed;
	return true;
}

export function promoteRollingSessionInState(state: WorkspaceState, sessionId: string): boolean {
	const idx = state.rollingSessions.findIndex((s) => s.id === sessionId);
	if (idx < 0) return false;
	const [item] = state.rollingSessions.splice(idx, 1);
	state.sessions.unshift({ ...item, kind: 'manual' });
	state.sessions = state.sessions.slice(0, MAX_MANUAL_SESSIONS);
	return true;
}

export function formatWorkspaceBackupJson(state: WorkspaceState): string {
	return JSON.stringify({ format: 'zotero-bridgeflow-workspace', version: 2, state }, null, 2);
}

export function formatReadingProgressBackupJson(state: WorkspaceState): string {
	return JSON.stringify({ format: 'zotero-bridgeflow-reading-progress', version: 1, state: pickReadingProgressState(state) }, null, 2);
}

export function formatBriefNotesBackupJson(state: WorkspaceState): string {
	return JSON.stringify({ format: 'zotero-bridgeflow-brief-notes', version: 1, state: pickBriefNotesState(state) }, null, 2);
}

export function parseMergedWorkspaceBackup(
	currentState: WorkspaceState,
	jsonText: string,
): { state: WorkspaceState; hasReading: boolean; hasNotes: boolean } | null {
	try {
		return mergeImportedWorkspaceState(currentState, readBackup(jsonText));
	} catch {
		return null;
	}
}

export function parseReadingBackup(jsonText: string): ReturnType<typeof readReadingProgressBackup> | null {
	try {
		return readReadingProgressBackup(jsonText);
	} catch {
		return null;
	}
}

export function parseBriefNotesBackup(jsonText: string): ReturnType<typeof readBriefNotesBackup> | null {
	try {
		return readBriefNotesBackup(jsonText);
	} catch {
		return null;
	}
}
