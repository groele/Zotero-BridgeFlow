import type { Win32BridgeService } from '../../../services/win32-bridge.ts';
import { extractDocumentBaseName } from './session-tracker.ts';

export function extractDirectDocCandidate(session: any, docObj?: any): string {
	const doc = docObj ?? session?._doc ?? session?.doc;
	const desc = typeof doc === 'object' && doc !== null ? doc : undefined;
	const candidates = [
		desc?.documentPath, desc?.fullName, desc?.filePath, desc?.path, desc?.url, desc?.uri,
		session?.documentPath, session?.filePath, session?.path, session?.fullName,
		desc?.documentName, desc?.filename, session?.documentName,
		desc?.title, desc?.name, session?.title, session?.name,
	];
	const valid = (c: unknown): c is string => typeof c === 'string' && Boolean(c.trim()) &&
		c.trim() !== '__doc__' && c.trim() !== session?.sessionID && !/\.app\/?$/i.test(c.trim());
	// Some Word adapters expose a document token instead of a path in docId.
	const paths = [doc, desc?.docId, session?.docId].filter(valid)
		.filter(c => /[\\/]|\.doc[xm]?$|\.dot[xm]?$|\.rtf$|\.odt$/i.test(c.trim()));
	for (const c of [...candidates, ...paths]) if (valid(c)) return c.trim();
	return '';
}

export function resolveSessionDocumentPath(
	sessionID: string,
	session: any,
	totalSessions: number,
	state: {
		idleRounds: number;
		docPathBySession: Map<string, string>;
		lastWinProbeAt: Map<string, number>;
		win32?: Win32BridgeService;
	},
): string {
	const direct = extractDirectDocCandidate(session);
	if (direct && direct !== sessionID) {
		state.docPathBySession.set(sessionID, direct);
		return direct;
	}
	const prior = state.docPathBySession.get(sessionID);
	const cached = prior === sessionID ? undefined : prior;
	if (cached && !cached.startsWith('window-title:')) return cached;
	const now = Date.now();
	if (cached && cached.startsWith('window-title:') && state.idleRounds > 0 && now - (state.lastWinProbeAt.get(sessionID) ?? 0) < 15_000) {
		return cached;
	}

	if (state.win32 && totalSessions === 1) {
		state.lastWinProbeAt.set(sessionID, now);
		const probed = state.win32.probeWordWindowTitles();
		const fg = probed.foregroundTitle ? extractDocumentBaseName(`window-title:${probed.foregroundTitle}`) : '';
		if (fg && fg !== 'Untitled Word Document' && (totalSessions === 1 || !cached)) {
			const winId = `window-title:${fg}`;
			state.docPathBySession.set(sessionID, winId);
			return winId;
		}
		if (totalSessions === 1 && probed.visibleTitles.length === 1) {
			const vis = extractDocumentBaseName(`window-title:${probed.visibleTitles[0]}`);
			if (vis && vis !== 'Untitled Word Document') {
				const winId = `window-title:${vis}`;
				state.docPathBySession.set(sessionID, winId);
				return winId;
			}
		}
	}
	return cached || sessionID;
}

export function refreshAllMainItemsViews(): void {
	const wins: Window[] = (globalThis as any).Zotero?.getMainWindows?.() || [];
	for (const win of wins) {
		try {
			const iv = (win as any).ZoteroPane?.itemsView;
			if (!iv) continue;
			if (typeof iv.invalidateRowCache === 'function' && typeof iv.tree?.invalidate === 'function') {
				iv.invalidateRowCache(true);
				iv.tree.invalidate();
			} else if (typeof iv.refreshAndMaintainSelection === 'function') {
				void Promise.resolve(iv.refreshAndMaintainSelection()).catch(() => {});
			} else {
				iv.refresh?.();
			}
		} catch { /* ignore */ }
	}
}
