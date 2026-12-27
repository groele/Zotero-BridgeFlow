import type { ResearchStore } from './research-data.ts';
import { DurableCacheFile, type StagedCacheClear } from '../../../services/durable-cache-file.ts';
import { cacheDirectory, cacheFile } from '../../../services/cache-directory.ts';
import { mergePortableBriefNotes } from './brief-note-entries.ts';
import {
	pickBriefNotesState,
	readBriefNotesBackup,
	readReadingNotesBackup,
	type BriefNotesState,
} from './workspace-schema.ts';
import type { WorkspaceState } from '../types.ts';

const AUTO_BACKUP_MIN_INTERVAL_MS = 60_000;

function serialize(state: BriefNotesState): string {
	return `${JSON.stringify({
		format: 'zotero-bridgeflow-brief-notes', version: 1, state,
	}, null, 2)}\n`;
}

/**
 * Dedicated durable local cache for user-authored Brief Notes ("简记"):
 * - Writes `<ZoteroDataDir>/bridgeflow-cache/reading/brief-notes.json` + `.bak.json`.
 * - Strictly isolated from 15s reading-progress telemetry and ephemeral workspace
 *   groups/snapshots so manual notes are never overwritten by automatic ticks or clears.
 * - Seamlessly migrates legacy `reading-notes.json` (`v0.4.1`) on startup.
 */
export class BriefNotesDiskCache {
	private flushTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly file: DurableCacheFile;
	private readonly root: string;
	private clearing?: Promise<boolean>;

	constructor(privateDirectory = '') { this.root = privateDirectory; this.file = new DurableCacheFile('reading', 'brief-notes', privateDirectory); }
	get lastError(): string { return this.file.lastError; }
	get loadedFromLegacy(): boolean { return this.file.needsMigration; }
	getDirectoryPath(): string { return this.file.directory; }
	getFilePath(): string { return this.file.path; }
	getBackupFilePath(): string { return this.file.backup; }

	scheduleSave(
		state: Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>,
		immediate = false,
	): void {
		const ioUtils = (globalThis as any).IOUtils;
		if (!ioUtils?.writeUTF8) return;
		if (this.flushTimer !== null) {
			clearTimeout(this.flushTimer);
			this.flushTimer = null;
		}
		if (immediate) {
			void this.flushNow(state);
			return;
		}
		this.flushTimer = setTimeout(() => {
			this.flushTimer = null;
			// Throttle .bak.json rotation during rapid typing so a clean 60s baseline survives edits.
			void this.flushWithInterval(state, AUTO_BACKUP_MIN_INTERVAL_MS);
		}, 240);
	}

	flushNow(
		state: BriefNotesState | Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>,
		replaceBackup = false,
	): Promise<boolean> {
		return this.flushWithInterval(state, 0, replaceBackup);
	}

	private flushWithInterval(
		state: BriefNotesState | Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>,
		backupInterval: number,
		replaceBackup = false,
	): Promise<boolean> {
		this.dispose();
		// An edit or shutdown flush during a clear must see the final state.
		if (this.clearing) return this.clearing.then(() => this.flushWithInterval(state, backupInterval, replaceBackup));
		const normalized: BriefNotesState = 'entries' in state && !('briefNoteEntries' in state)
			? { remarks: state.remarks || {}, remarkModes: state.remarkModes || {}, ...(state.entries ? { entries: state.entries } : {}) }
			: pickBriefNotesState(state as Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>);
		return this.file.write(() => serialize(normalized), backupInterval, replaceBackup);
	}

	// Do not drop live notes or signal a clear until both files have been verified.
	// Keep the original values in memory to distinguish edits made while IO is pending.
	clear(current: () => WorkspaceState, research: ResearchStore): Promise<boolean> {
		if (this.clearing) return this.clearing;
		this.clearing = this.clearFiles(current, research).finally(() => { this.clearing = undefined; });
		return this.clearing;
	}

	private async clearFiles(current: () => WorkspaceState, research: ResearchStore): Promise<boolean> {
		const initial = current();
		const remarks = { ...initial.remarks }, modes = { ...initial.remarkModes };
		const entries = { ...initial.briefNoteEntries };
		const empty = serialize({ remarks: {}, remarkModes: {} });
		let replacement: StagedCacheClear | undefined;
		const ok = await research.clearRevisions(async () => {
			replacement = await this.file.stageClear(() => empty);
			return replacement.saved;
		}).catch(() => false);
		const live = current();
		if (!ok) {
			await replacement?.restore(() => serialize(pickBriefNotesState(current())));
			return false;
		}
		for (const [id, value] of Object.entries(modes)) {
			if (live.remarkModes[id] === value && live.remarks[id] === remarks[id]) delete live.remarkModes[id];
		}
		for (const [id, value] of Object.entries(remarks)) {
			if (live.remarks[id] === value) delete live.remarks[id];
		}
		if (live.briefNoteEntries) {
			for (const [id, value] of Object.entries(entries)) {
				if (live.briefNoteEntries[id] === value) delete live.briefNoteEntries[id];
			}
			if (!Object.keys(live.briefNoteEntries).length) delete live.briefNoteEntries;
		}
		return true;
	}

	loadFromDisk(): Promise<BriefNotesState | null> {
		const legacy = [...new Set([cacheDirectory(this.root), cacheDirectory()])].flatMap(root =>
			['reading-notes.json', 'reading-notes.bak.json'].map(name => cacheFile(root, name)));
		return this.file.load((text, path) => legacy.includes(path)
			? pickBriefNotesState(readReadingNotesBackup(text))
			: readBriefNotesBackup(text), legacy);
	}

	mergeDurableState(
		current: Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>,
		disk: BriefNotesState,
		options?: { overwriteNewer?: boolean; candidateItems?: readonly any[] },
	): boolean {
		return mergePortableBriefNotes(current, disk, options);
	}

	async flushPending(state: BriefNotesState | Pick<WorkspaceState, 'remarks' | 'remarkModes' | 'briefNoteEntries'>): Promise<void> {
		if (this.clearing) await this.clearing;
		if (this.flushTimer !== null || this.lastError) await this.flushNow(state);
	}

	dispose(): void {
		if (this.flushTimer !== null) {
			clearTimeout(this.flushTimer);
			this.flushTimer = null;
		}
	}
}
