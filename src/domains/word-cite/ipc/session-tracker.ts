import { tLocale } from '../../../kernel/locale.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import { projectSession, trackSession } from './session-record.ts';
import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import type { Win32BridgeService } from '../../../services/win32-bridge.ts';

import type { WordSessionRecord, RawWordSession } from './session-types.ts';
export type { WordSessionRecord } from './session-types.ts';

export function extractDocumentBaseName(rawPath: string): string {
	let cleaned = String(rawPath || '').replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
	if (!cleaned || cleaned === '__doc__') return 'Untitled Word Document';
	cleaned = cleaned.replace(/^(["'])(.*)\1$/, '$2').trim();
	if (cleaned.startsWith('window-title:')) {
		cleaned = cleaned.slice('window-title:'.length).trim();
	}
	const wordSuffixRe = /\s+[-–—]\s+(?:Microsoft\s+)?Word(?:\s*\([^)]*\))?$/i;
	if (wordSuffixRe.test(cleaned)) {
		cleaned = cleaned.replace(wordSuffixRe, '').trim();
	}
	const isURL = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned);
	if (isURL && /(?:\/|^)(?:Doc|WopiFrame2?|redir)\.aspx(?:\?|$)/i.test(cleaned)) {
		const fileParam = cleaned.match(/[?&](?:file|filename|name)=([^&#]+)/i);
		if (fileParam?.[1]) {
			try {
				const decoded = decodeURIComponent(fileParam[1].replace(/\+/g, '%20')).trim();
				if (decoded && !/[\\/]/.test(decoded)) cleaned = decoded;
			} catch { /* fall through */ }
		}
	}
	const withoutQuery = isURL ? cleaned.replace(/[?#].*$/, '') : cleaned;
	const parts = withoutQuery.split(/[\\/]/).filter(Boolean);
	let candidate = parts[parts.length - 1] || cleaned;
	if (isURL || /%[0-9A-Fa-f]{2}/.test(candidate)) {
		try {
			candidate = decodeURIComponent(candidate).replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
		} catch { /* keep raw */ }
	}
	const capped = candidate.length > 512 ? candidate.slice(0, 512) : candidate;
	const extMatch = capped.match(/^(.+?\.(?:docx|docm|doc|dotx|dotm|rtf|odt))(?:\s*\[[^\]]*\])*(?:\s+[-–—]\s+.*)?$/i);
	if (extMatch) {
		candidate = extMatch[1].trim();
	} else {
		const statusRe = /(?:\s*\[(?:兼容模式|Compatibility Mode|只读|Read-Only|受保护的视图|Protected View|自动保存|AutoSave)[^\]]*\]|\s+[-–—]\s+(?:已保存.*|正在保存.*|上次保存.*|只读|兼容模式|受保护的视图|未保存|Saved.*|Saving.*|Last saved.*|Read-Only|Compatibility Mode|Protected View|Unsaved))\s*$/i;
		let prev = '';
		while (candidate && candidate !== prev) {
			prev = candidate;
			candidate = candidate.replace(statusRe, '').trim();
		}
	}
	return (candidate || 'Untitled Word Document').slice(0, 200);
}

function extractParentQualifier(rawPath: string, depth = 1): string {
	const trimmed = String(rawPath || '').trim();
	if (!trimmed || trimmed.startsWith('window-title:')) return '';
	const clean = trimmed.replace(/[?#].*$/, '');
	const parts = clean.split(/[\\/]+/).filter(Boolean);
	const parents = parts.slice(0, -1).filter((p) => !/^[A-Za-z]:$/.test(p) && !/^[a-z]+:$/i.test(p));
	return parents.length ? parents.slice(-depth).join('/') : '';
}

export function disambiguateDocumentNames(sessions: readonly { sessionID: string; path: string }[]): Map<string, string> {
	const groups = new Map<string, typeof sessions[number][]>();
	for (const session of sessions) {
		const base = !session.path || session.path === session.sessionID || session.path === '__doc__'
			? tLocale('Word 文档（名称待识别）', 'Word document (name pending)')
			: extractDocumentBaseName(session.path);
		const group = groups.get(base);
		if (group) group.push(session);
		else groups.set(base, [session]);
	}
	const result = new Map<string, string>();
	for (const [base, peers] of groups) {
		for (const session of peers) result.set(session.sessionID, base);
		if (peers.length < 2) continue;
		const unresolved = new Set(peers);
		for (const depth of [1, 2, 3]) {
			const names = peers.map(peer => extractParentQualifier(peer.path, depth));
			const counts = new Map<string, number>();
			for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
			peers.forEach((peer, i) => {
				if (!unresolved.has(peer)) return;
				if (names[i]) result.set(peer.sessionID, `${base} (${names[i]})`);
				if (!names[i] || counts.get(names[i]) === 1) unresolved.delete(peer);
			});
			if (!unresolved.size) break;
		}
	}
	const labels = new Map<string, string[]>();
	for (const [id, name] of result) {
		const ids = labels.get(name) ?? [];
		ids.push(id);
		labels.set(name, ids);
	}
	for (const [name, ids] of labels) {
		if (ids.length > 1) ids.sort().forEach((id, i) => result.set(id, `${name} · ${i + 1}`));
	}
	return result;
}

/**
 * Tracks active Microsoft Word Zotero.Integration sessions, performs P1-B unique
 * foreground title matching, and broadcasts immutable snapshots on meaningful changes.
 */
export class WordSessionTracker {
	private sessions = new Map<string, WordSessionRecord>();
	private activeSessionID: string | null = null;
	private publishedActiveID: string | null | undefined;
	private firstCitationByItem: Map<number, { ordinal: number; shortText: string }> | null = null;

	private readonly bus: TypedEventBus;
	private readonly win32: Win32BridgeService;

	constructor(bus: TypedEventBus, win32: Win32BridgeService) {
		this.bus = bus;
		this.win32 = win32;
	}

	getActiveSession(): WordSessionRecord | null {
		if (!this.activeSessionID) return null;
		return this.sessions.get(this.activeSessionID) ?? null;
	}

	getSession(id: string): WordSessionRecord | undefined {
		return this.sessions.get(id);
	}

	getAllSessions(): readonly WordSessionRecord[] {
		return [...this.sessions.values()];
	}

	getUnionCitedItemIDs(): Set<number> {
		return new Set(this.fallbackCitations().keys());
	}

	private fallbackCitations() {
		if (!this.firstCitationByItem) {
			const index = new Map<number, { ordinal: number; shortText: string }>();
			for (const session of this.sessions.values()) {
				for (const [id, citation] of session.itemCitations) {
					if (!index.has(id)) index.set(id, citation);
				}
			}
			this.firstCitationByItem = index;
		}
		return this.firstCitationByItem;
	}

	private formatCitationHit(hit?: { ordinal: number; shortText: string }): string {
		if (!hit) return '';
		const prefix = `[${hit.ordinal}]`;
		if (!hit.shortText || hit.shortText === prefix) return prefix;
		return hit.shortText.startsWith(`${prefix} `) ? hit.shortText : `${prefix} ${hit.shortText}`.trim();
	}

	getCitationDisplayForItem(itemID: number, preferredSessionID?: string | null): string {
		if (preferredSessionID === '*') {
			let text = '';
			for (const session of this.sessions.values()) {
				const hit = session.itemCitations.get(itemID);
				if (hit) text += (text ? ' · ' : '') + session.displayName + ' ' + this.formatCitationHit(hit);
			}
			return text;
		}
		const session = preferredSessionID ? this.sessions.get(preferredSessionID) : this.getActiveSession();
		return this.formatCitationHit(session?.itemCitations.get(itemID));
	}

	/** Compare full records before publishing. A failed read cannot partially clear the previous sessions. */
	syncSessions(rawSessions: readonly (RawWordSession | WordSessionRecord)[], committedID?: string): boolean {
		const names = disambiguateDocumentNames(rawSessions.map(s => ({ sessionID: s.sessionID, path: s.documentPath })));
		const next = new Map<string, WordSessionRecord>();
		for (const raw of rawSessions) {
			const label = names.get(raw.sessionID) || extractDocumentBaseName(raw.documentPath);
			// Retaining a healthy prior version needs no O(n) hit-array reconstruction.
			if ('itemCitations' in raw) {
				next.set(raw.sessionID, raw.displayName === label ? raw : { ...raw, displayName: label });
			} else next.set(raw.sessionID, trackSession(raw, label, this.sessions.get(raw.sessionID)));
		}

		// Document order is significant for the switcher and the all-documents column.
		const previous = this.sessions.values();
		let changed = next.size !== this.sessions.size;
		for (const session of next.values()) {
			if (session !== previous.next().value) { changed = true; break; }
		}
		if (changed) {
			this.sessions = next;
			this.firstCitationByItem = null;
		}
		if (!this.activeSessionID || !this.sessions.has(this.activeSessionID)) {
			this.activeSessionID = rawSessions[0]?.sessionID ?? null;
		}
		if (committedID && this.sessions.has(committedID)) this.activeSessionID = committedID;
		else this.syncForegroundActiveSession();

		if (!changed && this.activeSessionID === this.publishedActiveID) return false;
		this.recordActiveChange();
		return true;
	}

	/**
	 * P1-B Foreground Word Session Sync:
	 * Only switches activeSessionID when the foreground Word title uniquely matches a single session.
	 */
	syncForegroundActiveSession(overrideTitle?: string): boolean {
		if (this.sessions.size <= 1) return false;
		const rawFg = (overrideTitle ?? this.win32.probeForegroundWordTitle()).trim();
		if (!rawFg) return false;
		const docExtRe = /\.(?:docx|docm|doc|dotx|dotm|rtf|odt)$/i;
		const fgBase = extractDocumentBaseName(`window-title:${rawFg}`).toLowerCase();
		const fgStem = fgBase.replace(docExtRe, '');
		const exactMatches: string[] = [];
		for (const ses of this.sessions.values()) {
			const base = extractDocumentBaseName(ses.documentPath).toLowerCase();
			const stem = base.replace(docExtRe, '');
			if (!base) continue;
			if (fgBase === base || fgBase === stem || (fgStem && fgStem === stem)) {
				exactMatches.push(ses.sessionID);
			}
		}
		const matches = exactMatches;
		if (matches.length !== 1) return false;
		if (this.activeSessionID === matches[0]) return false;
		this.activeSessionID = matches[0];
		return true;
	}

	setActiveSession(sessionID: string): boolean {
		if (!sessionID || !this.sessions.has(sessionID)) return false;
		if (this.activeSessionID === sessionID) return false;
		this.activeSessionID = sessionID;
		this.recordActiveChange();
		return true;
	}

	private recordActiveChange(): void {
		this.publishedActiveID = this.activeSessionID;
		this.emitSnapshot();
	}

	emitCurrentSnapshot(): void {
		this.emitSnapshot();
	}

	clear(): void {
		this.sessions.clear();
		this.firstCitationByItem = null;
		this.activeSessionID = null;
		this.publishedActiveID = undefined;
		this.emitSnapshot();
	}

	buildSnapshot(): CitationSnapshotPayload {
		const active = this.getActiveSession();
		const projection = active && projectSession(active);
		const summary = projection?.summary;
		return {
			activeSessionID: summary?.sessionID ?? null,
			activeDocumentName: summary?.documentName ?? '',
			byItemID: summary?.byItemID ?? new Map(),
			citedItemIDs: projection?.ids ?? [],
			totalCitedCount: summary?.totalCitedCount ?? 0,
			sessions: this.getAllSessions().map(session => projectSession(session).summary),
			orphans: summary?.orphans ?? [],
			delayCitationUpdates: summary?.delayCitationUpdates,
		};
	}

	private emitSnapshot(): void {
		this.bus.emit('citation:snapshot-updated', this.buildSnapshot());
	}
}
