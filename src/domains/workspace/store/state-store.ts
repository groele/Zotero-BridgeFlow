import { FigureBookmarksStore } from './figure-bookmarks.ts';
import { ResearchStore } from './research-data.ts';
import { normalizeBriefNoteText } from '../../../services/brief-note-codec.ts';
import { pickReadingProgressState, pickWorkspaceLayoutState } from './workspace-schema.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import { tLocale } from '../../../kernel/locale.ts';
import { WorkspaceDiskCache } from './workspace-disk-cache.ts';
import { ReadingProgressDiskCache } from './reading-progress-cache.ts';
import { BriefNotesDiskCache } from './brief-notes-cache.ts';
import {
	applySessionLayoutToState, getNormalizedItemRemark, groupOfStateKey,
	hydrateWorkspaceDiskCaches, saveVirtualMembersToState,
	saveWorkspaceSessionRecord, setNormalizedItemRemark, syncGroupBackupsInState,
} from './workspace-session-ops.ts';
import {
	clearStoredLayout, createEmptyWorkspaceState, deleteSessionInState, formatBriefNotesBackupJson, formatReadingProgressBackupJson,
	formatWorkspaceBackupJson, loadWorkspaceFromRaw, parseBriefNotesBackup, parseMergedWorkspaceBackup,
	type WorkspacePersistenceStatus,
	parseReadingBackup, promoteRollingSessionInState, renameSessionInState,
	updateReadingProgressInState, updateSessionInState,
} from './state-backup-ops.ts';
import {
	assignKeyRelativeInState, assignToGroupInState, createGroupInState,
	removeGroupInState, renameGroupInState, setCollapsedInState,
	setGroupColorInState, setPinnedInState, setSleepingInState,
} from './state-group-ops.ts';
import {
	MAX_REMARK_LENGTH,
	type RemarkDisplayMode, type TabGroup, type TabReadingProgress, type VirtualMemberMeta, type WorkspaceSession, type WorkspaceState,
} from '../types.ts';

type StoreChange = 'layout' | 'notes' | 'session' | 'reading' | 'notes-local-clear' | 'import';

export class WorkspaceStateStore {
	public state: WorkspaceState = createEmptyWorkspaceState();
	public readonly research: ResearchStore;
	public readonly figureBookmarks: FigureBookmarksStore;
	public readonly diskCache: WorkspaceDiskCache;
	public readonly readingCache: ReadingProgressDiskCache;
	public readonly notesCache: BriefNotesDiskCache;
	public readOnlyGuard = false;
	public persistenceStatus: WorkspacePersistenceStatus = 'ok';
	public lastError = '';
	legacyMigrationPending = false;
	private readonly prefs: UnifiedPrefService;
	private readonly listeners = new Set<(change: StoreChange) => void>();

	constructor(
		prefs: UnifiedPrefService,
		shared?: { readonly figureBookmarks?: FigureBookmarksStore; readonly research?: ResearchStore },
	) {
		this.prefs = prefs;
		const customDir = prefs.get('inspector.lookup.cacheDirectory');
		this.research = shared?.research ?? new ResearchStore(customDir);
		this.figureBookmarks = shared?.figureBookmarks ?? new FigureBookmarksStore(customDir);
		this.diskCache = new WorkspaceDiskCache(customDir);
		this.readingCache = new ReadingProgressDiskCache(customDir);
		this.notesCache = new BriefNotesDiskCache(customDir);
		this.load();
	}

	load(): void {
		const res = loadWorkspaceFromRaw(
			this.prefs.get('workspace.document'),
			this.state,
			(target, incoming) => this.readingCache.mergeDurableState(target, incoming),
			(target, incoming) => this.notesCache.mergeDurableState(target, incoming),
		);
		this.state = res.state;
		this.readOnlyGuard = res.readOnlyGuard;
		this.persistenceStatus = res.persistenceStatus;
		this.lastError = res.lastError;
	}

	async initDiskCache(): Promise<boolean> { const [ok] = await Promise.all([hydrateWorkspaceDiskCaches(this), this.research.ensureLoaded(), this.figureBookmarks.ensureLoaded()]); return ok; }

	save(immediateDisk = false, change: StoreChange = 'layout'): void {
		if (!this.readOnlyGuard) {
			const layout = this.legacyMigrationPending ? this.state : pickWorkspaceLayoutState(this.state);
			const serialized = JSON.stringify(layout);
			try {
				this.prefs.set('workspace.document', serialized);
				this.persistenceStatus = 'ok';
				this.lastError = '';
			} catch (error) {
				this.persistenceStatus = 'disk-error';
				this.lastError = error instanceof Error ? error.message : String(error);
			}
			if (!this.legacyMigrationPending) this.diskCache.scheduleSave(layout, immediateDisk, serialized);
		}
		this.emitChange(change);
	}

	flushLayoutToDisk(): Promise<boolean> {
		if (this.readOnlyGuard || this.legacyMigrationPending) return Promise.resolve(false);
		return this.diskCache.flushNow(pickWorkspaceLayoutState(this.state));
	}

	saveReadingProgress(immediateDisk = false): void { this.readingCache.scheduleSave(this.state, immediateDisk); this.emitChange('reading'); }
	saveBriefNotes(immediateDisk = false): void { this.notesCache.scheduleSave(this.state, immediateDisk); this.emitChange('notes'); }
	private emitChange(change: StoreChange = 'layout'): void { for (const fn of this.listeners) { try { fn(change); } catch { /* ignore */ } } }
	onChange(listener: (change: StoreChange) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }

	async clearWorkspaceLayout(): Promise<boolean> {
		const saved = await clearStoredLayout(this, this.prefs);
		if (saved) this.emitChange('layout');
		return saved;
	}
	async clearReadingProgress(): Promise<boolean> {
		if (this.legacyMigrationPending) return false;
		const previous = pickReadingProgressState(this.state);
		const empty = { lastViewedAt: {}, readingProgress: {} };
		this.readingCache.dispose();
		Object.assign(this.state, empty);
		const saved = await this.readingCache.flushNow({ lastViewedAt: {}, readingProgress: {} }, true).catch(() => false);
		if (!saved && this.state.readingProgress === empty.readingProgress) this.readingCache.mergeDurableState(this.state, previous);
		if (saved) this.emitChange('reading');
		return saved;
	}
	clearBriefNotes(): Promise<boolean> {
		if (this.legacyMigrationPending) return Promise.resolve(false);
		this.state.remarks = {};
		this.state.remarkModes = {};
		delete this.state.briefNoteEntries;
		const saved = this.notesCache.flushNow(this.state, true);
		this.emitChange('notes-local-clear');
		return Promise.all([saved,this.research.clearRevisions()]).then(results=>results.every(Boolean));
	}

	private saveWithGroupBackups(groupIds: readonly (string | null | undefined)[]): void {
		syncGroupBackupsInState(this.state, groupIds, this.prefs.get('workspace.enableSessions'));
		this.save();
	}

	createGroup(name: string, color?: string): TabGroup {
		const group = createGroupInState(this.state, name, color);
		this.saveWithGroupBackups([group.id]);
		return group;
	}

	assignKeyRelative(key: string, groupId: string | null, anchorKey: string, after: boolean): void {
		const prevGroupId = groupOfStateKey(this.state, key);
		assignKeyRelativeInState(this.state, key, groupId, anchorKey, after);
		this.saveWithGroupBackups([prevGroupId, groupId]);
	}

	deleteSession(sessionId: string): boolean { if (!deleteSessionInState(this.state, sessionId)) return false; this.save(); return true; }
	renameGroup(groupId: string, name: string): boolean { if (!renameGroupInState(this.state, groupId, name)) return false; this.saveWithGroupBackups([groupId]); return true; }
	setGroupColor(groupId: string, color: string): boolean { if (!setGroupColorInState(this.state, groupId, color)) return false; this.saveWithGroupBackups([groupId]); return true; }

	restoreSessionLayout(session: WorkspaceSession, merge = false, openKeys: string[] = []): void {
		if (!merge && (openKeys.length || this.state.groups.length || this.state.pinnedKeys.length)) {
			const time = new Date().toLocaleTimeString();
			this.saveSession(tLocale(`恢复前备份 · ${time}`, `Pre-restore Backup · ${time}`), { kind: 'pre-replace', rolling: true, openKeys });
		}
		const hasNotes = applySessionLayoutToState(this.state, session, merge);
		this.save();
		if (hasNotes) this.saveBriefNotes();
	}

	collapseOtherGroups(activeGroupId: string): void {
		this.state.collapsed = this.state.groups.filter((g) => g.id !== activeGroupId).map((g) => g.id);
		this.save();
	}

	setRemarkMode(key: string, mode: RemarkDisplayMode | ''): void {
		if (mode) this.state.remarkModes[key] = mode;
		else delete this.state.remarkModes[key];
		this.saveBriefNotes();
	}

	groupOfKey(key: string): string { return groupOfStateKey(this.state, key); }

	setCollapsed(groupId: string, collapsed: boolean): void { setCollapsedInState(this.state, groupId, collapsed); this.save(); }
	updateSession(sessionId: string, openKeys?: string[]): boolean { if (!updateSessionInState(this.state, sessionId, openKeys)) return false; this.save(); return true; }

	renameSession(sessionId: string, name: string): boolean {
		if (!renameSessionInState(this.state, sessionId, name)) return false;
		this.save();
		return true;
	}

	promoteRollingSession(sessionId: string): boolean {
		if (!promoteRollingSessionInState(this.state, sessionId)) return false;
		this.save();
		return true;
	}

	removeGroup(groupId: string): boolean {
		if (!removeGroupInState(this.state, groupId)) return false;
		this.save();
		return true;
	}

	assignToGroup(key: string, groupId: string | null, skipBackupSync = false): void {
		this.assignToGroupBatch([key], groupId, skipBackupSync);
	}

	assignToGroupBatch(keys: readonly string[], groupId: string | null, skipBackupSync = false): number {
		let count = 0;
		const affected = new Set<string | null>([groupId]);
		for (const key of keys) {
			if (!key) continue;
			const prev = groupOfStateKey(this.state, key);
			if (prev) affected.add(prev);
			assignToGroupInState(this.state, key, groupId);
			count++;
		}
		if (count > 0) {
			if (skipBackupSync) this.save();
			else this.saveWithGroupBackups([...affected]);
		}
		return count;
	}

	setPinned(key: string, pinned: boolean): void {
		setPinnedInState(this.state, key, pinned);
		this.save();
	}

	isPinned(key: string): boolean { return this.state.pinnedKeys.includes(key); }

	setSleeping(key: string, sleeping: boolean): void {
		this.setSleepingBatch([key], sleeping);
	}

	setSleepingBatch(keys: readonly string[], sleeping: boolean): number {
		let count = 0;
		for (const key of keys) {
			if (!key || (sleeping && this.isPinned(key))) continue;
			setSleepingInState(this.state, key, sleeping);
			count++;
		}
		if (count > 0) this.save();
		return count;
	}

	isSleeping(key: string): boolean { return this.state.sleepingKeys.includes(key); }

	getReadingProgress(itemID: number): TabReadingProgress | undefined {
		return this.state.readingProgress[`item:${itemID}`];
	}

	persistBriefNotes(): Promise<boolean> {
		return this.notesCache.flushNow(this.state);
	}

	getRemarksSnapshot(): Readonly<Record<string, string>> {
		return this.state.remarks;
	}

	resolveRemarkTargetItemID(key: string): number {
		const vm = this.state.virtualMembers[key];
		const match = /^item:(\d+)$/.exec(key);
		return Number(vm?.parentItemID || vm?.itemID || (match ? match[1] : 0));
	}

	getItemRemark(itemID: number): string { return getNormalizedItemRemark(this.state, itemID); }

	setItemRemark(itemID: number, remark: string, silent = false): void {
		const previous = this.getItemRemark(itemID);
		if (!setNormalizedItemRemark(this.state, itemID, remark, MAX_REMARK_LENGTH)) return;
		if (this.prefs.get('workspace.noteHistory')) this.research.remember(itemID, previous);
		if (!silent) this.saveBriefNotes();
	}

	notifyNotesChanged(): void { this.saveBriefNotes(); }

	setRemark(key: string, remark: string): void {
		const match = /^item:(\d+)$/.exec(key);
		if (match) { this.setItemRemark(Number(match[1]), remark); return; }
		const clean = normalizeBriefNoteText(remark, MAX_REMARK_LENGTH);
		if (clean) this.state.remarks[key] = clean;
		else delete this.state.remarks[key];
		this.saveBriefNotes();
	}

	touchViewed(key: string, now = Date.now()): void { this.state.lastViewedAt[key] = now; }

	updateReadingProgress(key: string, deltaSeconds: number, lastPage?: number, totalPages?: number): TabReadingProgress {
		return updateReadingProgressInState(this.state, key, deltaSeconds, lastPage, totalPages);
	}

	saveVirtualMember(meta: VirtualMemberMeta): void {
		if (saveVirtualMembersToState(this.state, [meta])) this.save();
	}

	saveVirtualMembersBatch(metas: readonly VirtualMemberMeta[]): void {
		if (metas.length && saveVirtualMembersToState(this.state, metas)) this.save();
	}

	removeVirtualMember(key: string): void {
		if (!(key in this.state.virtualMembers)) return;
		delete this.state.virtualMembers[key];
		this.save();
	}

	saveSession(name: string, options: { groupId?: string; openKeys?: string[]; isTemplate?: boolean; rolling?: boolean; kind?: WorkspaceSession['kind'] } = {}): WorkspaceSession {
		const session = saveWorkspaceSessionRecord(this.state, name, options);
		this.save(true, 'session');
		return session;
	}

	exportJson(): string { return formatWorkspaceBackupJson(this.state); }
	exportReadingJson(): string { return formatReadingProgressBackupJson(this.state); }
	exportBriefNotesJson(): string { return formatBriefNotesBackupJson(this.state); }

	importJson(jsonText: string): boolean {
		const merged = parseMergedWorkspaceBackup(this.state, jsonText);
		if (!merged) return false;
		this.state = merged.state;
		this.readOnlyGuard = false;
		this.save(true, 'import');
		if (this.persistenceStatus === 'disk-error') return false;
		if (merged.hasReading) void this.readingCache.flushNow(this.state);
		if (merged.hasNotes) void this.notesCache.flushNow(this.state);
		return true;
	}

	importAnyJson(jsonText: string): 'workspace' | 'reading' | 'notes' | null {
		return this.importJson(jsonText) ? 'workspace' : this.importReadingJson(jsonText) ? 'reading' : this.importBriefNotesJson(jsonText) ? 'notes' : null;
	}

	importReadingJson(jsonText: string): boolean {
		const parsed = parseReadingBackup(jsonText);
		if (!parsed) return false;
		this.readingCache.mergeDurableState(this.state, parsed);
		this.saveReadingProgress(true);
		return true;
	}

	importBriefNotesJson(jsonText: string, candidateItems?: readonly any[]): boolean {
		const parsed = parseBriefNotesBackup(jsonText);
		if (!parsed) return false;
		this.notesCache.mergeDurableState(this.state, parsed, { overwriteNewer: true, candidateItems });
		this.saveBriefNotes(true);
		return true;
	}

	getAllRemarkItemEntries(): Array<{ itemID: number; remark: string }> {
		const out = new Map<number, string>();
		for (const [k, rem] of Object.entries(this.state.remarks)) {
			const id = this.resolveRemarkTargetItemID(k);
			if (id > 0 && rem) out.set(id, rem);
		}
		for (const entry of Object.values(this.state.briefNoteEntries || {})) {
			if (entry.itemID && entry.itemID > 0 && entry.text) out.set(entry.itemID, entry.text);
		}
		return [...out.entries()].map(([itemID, remark]) => ({ itemID, remark }));
	}
}
