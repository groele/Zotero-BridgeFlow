export type DropTargetResult = 'word-confirmed' | 'non-word' | 'outside-editor' | 'unknown';

export function normalizeWordTitleForMatch(rawTitle: string): string {
	const cleaned = String(rawTitle || '')
		.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\uFEFF]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!cleaned) return '';
	const wordSuffixRe = /\s+[-–—]\s+(?:Microsoft\s+)?Word(?:\s*\([^)]*\))?$/i;
	if (!wordSuffixRe.test(cleaned)) return cleaned;
	let body = cleaned.replace(wordSuffixRe, '').trim();
	const extMatch = body.match(/^(.+?\.(?:docx|docm|doc|dotx|dotm|rtf|odt))(?:\s*\[[^\]]*\])*(?:\s+[-–—]\s+.*)?$/i);
	if (extMatch) return extMatch[1].trim();
	const statusRe = /(?:\s*\[(?:兼容模式|Compatibility Mode|只读|Read-Only|受保护的视图|Protected View|自动保存|AutoSave)[^\]]*\]|\s+[-–—]\s+(?:已保存.*|正在保存.*|上次保存.*|只读|兼容模式|受保护的视图|未保存|Saved.*|Saving.*|Last saved.*|Read-Only|Compatibility Mode|Protected View|Unsaved))\s*$/i;
	let prev = '';
	while (body && body !== prev) {
		prev = body;
		body = body.replace(statusRe, '').trim();
	}
	return body || cleaned;
}

// Safe fallback for platforms where native window probing is unavailable.
export type DropFailure = 'unknown' | 'focus' | 'changed' | 'duplicate' | 'processes' | 'expired';

export class Win32BridgeService {
	dropFailure: DropFailure = 'unknown';

	protected rejectDrop(reason: DropFailure): false {
		this.dropFailure = reason;
		return false;
	}

	async prepareDropCommand(_current: () => boolean): Promise<boolean> {
		return this.beginDropCommand();
	}

	async reactivateDroppedWordTarget(_current: () => boolean): Promise<boolean> {
		if (this.lastDroppedWordWindow) this.lastDroppedWordWindow.at = Date.now();
		return this.verifyDroppedWordTarget();
	}

	watchAndRaiseProcessDialog(): () => void {
		return () => {};
	}

	protected lastDroppedWordWindow: { title: string; at: number } | null = null;

	supportsNativeWin32(): boolean { return false; }
	probeForegroundWordTitle(): string { return ''; }
	probeWordWindowTitles(): { foregroundTitle: string; visibleTitles: string[] } {
		return { foregroundTitle: '', visibleTitles: [] };
	}
	probeCursorWordDropTarget(): { status: DropTargetResult; windowTitle: string } {
		return { status: 'unknown', windowTitle: '' };
	}
	dispose(): void { this.clearLastDroppedWordTarget(); }

	clearLastDroppedWordTarget(): void {
		this.lastDroppedWordWindow = null;
	}

	setLastDroppedWordTargetForTest(title: string, at = Date.now()): void {
		this.lastDroppedWordWindow = title ? { title, at } : null;
	}

	beginDropCommand(): boolean { return this.verifyDroppedWordTarget(); }

	protected targetLifetimeMs(): number { return 15_000; }

	verifyDroppedWordTarget(overrideActiveTitle?: string): boolean {
		const recorded = this.lastDroppedWordWindow;
		if (!recorded?.title || Date.now() < recorded.at || Date.now() - recorded.at > this.targetLifetimeMs()) return this.rejectDrop('expired');
		const expected = normalizeWordTitleForMatch(recorded.title).toLowerCase();
		if (!expected) return false;
		if (overrideActiveTitle !== undefined) return normalizeWordTitleForMatch(overrideActiveTitle).toLowerCase() === expected;
		this.dropFailure = 'unknown';
		const { foregroundTitle, visibleTitles } = this.probeWordWindowTitles();
		if (!visibleTitles.length) return false;
		const count = visibleTitles.filter(title => normalizeWordTitleForMatch(title).toLowerCase() === expected).length;
		if (count !== 1) return this.rejectDrop(count ? 'duplicate' : 'changed');
		if (!foregroundTitle) return this.rejectDrop('focus');
		return normalizeWordTitleForMatch(foregroundTitle).toLowerCase() === expected || this.rejectDrop('changed');
	}
}
