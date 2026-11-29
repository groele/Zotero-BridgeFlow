import type { Win32BridgeService } from '../../../services/win32-bridge.ts';
import { extractDocumentBaseName } from './session-tracker.ts';

export function extractDirectDocCandidate(session: any, docObj?: any): string {
	const doc = docObj ?? session?._doc ?? session?.doc;
	const desc = typeof doc === 'object' && doc !== null ? doc : undefined;
	const candidates = [
		typeof doc === 'string' ? doc : null,
		desc?.docId, desc?.documentPath, desc?.documentName, desc?.fullName,
		desc?.filePath, desc?.path, desc?.url, desc?.uri, desc?.filename, desc?.title, desc?.name,
		session?.docId, session?.documentPath, session?.documentName,
		session?.filePath, session?.path, session?.title, session?.name,
	];
	for (const c of candidates) {
		if (typeof c === 'string' && c.trim() && c.trim() !== '__doc__' && !/\.app\/?$/i.test(c.trim())) {
			return c.trim();
		}
	}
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
	if (direct) {
		state.docPathBySession.set(sessionID, direct);
		return direct;
	}
	const cached = state.docPathBySession.get(sessionID);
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
