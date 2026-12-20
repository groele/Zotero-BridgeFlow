import { normalizeWordTitleForMatch, Win32BridgeService, type DropTargetResult } from './win32-bridge.ts';
import { openWin32Api, startProcessDialogRaiser, type NativePointer, type NativeWin32Api } from './native-win32-api.ts';

/**
 * Shared Win32 ctypes bridge with deterministic handle disposal on shutdown.
 * Powers both drag-to-Word target confirmation and P1-B foreground Word title sync.
 */
export class NativeWordWindows extends Win32BridgeService {
	private cached: NativeWin32Api | null = null;
	private retryAfter = 0;
	private dropWindow: string | null = null;
	private dropProcess = 0;
	private commandStarted = false;
	private dropHandle: NativePointer | null = null;

	override clearLastDroppedWordTarget(): void {
		super.clearLastDroppedWordTarget();
		this.dropWindow = null;
		this.dropHandle = null;
		this.dropProcess = 0;
		this.commandStarted = false;
	}

	private windowKey(api: NativeWin32Api, hwnd: NativePointer): string {
		// Preserve the full pointer value on 64-bit hosts.
		return api.ctypes.cast(hwnd, api.ctypes.uintptr_t).value.toString();
	}

	protected override targetLifetimeMs(): number {
		// Cold Word initialization may exceed 15 s. Only an already confirmed request gets more time.
		return this.commandStarted ? 60_000 : super.targetLifetimeMs();
	}

	// OLE can dispatch dragend while the source still owns foreground focus.
	// Only the original editor may be activated, and only before opening Word (or right after a Zotero doc-prefs dialog).
	override async prepareDropCommand(current: () => boolean): Promise<boolean> {
		return this.activateDropTarget(current, false);
	}

	override async reactivateDroppedWordTarget(current: () => boolean): Promise<boolean> {
		return this.activateDropTarget(current, true);
	}

	override watchAndRaiseProcessDialog(): () => void {
		if (!this.supportsNativeWin32()) return () => {};
		try {
			const api = this.getApi();
			return startProcessDialogRaiser(api, (hwnd) => this.windowKey(api, hwnd));
		} catch { return () => {}; }
	}

	private async activateDropTarget(current: () => boolean, reactivate: boolean): Promise<boolean> {
		const target = this.dropHandle;
		const recorded = this.lastDroppedWordWindow;
		if (!target || !recorded || (reactivate ? !this.commandStarted : this.commandStarted)) return false;
		if (reactivate) recorded.at = Date.now();
		let requested = false;
		try {
			const api = this.getApi();
			for (const delay of (reactivate ? [25, 40, 70, 120, 200] : [0, 25, 50, 100, 200])) {
				if (delay) await new Promise<void>(resolve => setTimeout(resolve, delay));
				if (!current() || this.dropHandle !== target || (reactivate ? !this.commandStarted : this.commandStarted)) return false;
				if (reactivate) recorded.at = Date.now();
				if (reactivate ? this.verifyDroppedWordTarget() : this.beginDropCommand()) return true;
				if (this.dropFailure !== 'focus') return false;
				const fg = api.getForegroundWindow();
				const root = fg && !fg.isNull() ? api.getAncestor(fg, 2) : null;
				const fgRoot = root && !root.isNull() ? root : (fg && !fg.isNull() ? fg : null);
				if (fgRoot && this.windowKey(api, fgRoot) === this.dropWindow) continue;
				const pid = api.ctypes.uint32_t();
				// No foreground window (common right after a dialog closes) is safe to recover from.
				if (fgRoot && (!api.getWindowThreadProcessId(fgRoot, pid.address()) || pid.value !== api.getCurrentProcessId())) {
					return this.rejectDrop('focus');
				}
				if (!reactivate && (requested || !delay)) continue;
				if (!api.getWindowThreadProcessId(target, pid.address()) || pid.value !== this.dropProcess
					|| !api.isWindowVisible(target)
					|| !this.isWinWordWindow(api, target)
					|| normalizeWordTitleForMatch(this.readWindowTitle(api, target)).toLowerCase()
						!== normalizeWordTitleForMatch(recorded.title).toLowerCase()) {
					return this.rejectDrop('changed');
				}
				requested = true;
				api.setForegroundWindow(target);
			}
			return this.rejectDrop('focus');
		} catch { return this.rejectDrop('unknown'); }
	}

	override beginDropCommand(): boolean {
		if (this.commandStarted || !this.verifyDroppedWordTarget()) return false;
		this.commandStarted = true;
		return true;
	}

	override verifyDroppedWordTarget(): boolean {
		if (!this.dropWindow || !this.lastDroppedWordWindow) return false;
		try {
			if (!super.verifyDroppedWordTarget()) return false;
			const api = this.getApi();
			const fg = api.getForegroundWindow();
			if (!fg || fg.isNull()) return false;
			const root = api.getAncestor(fg, 2);
			const active = root && !root.isNull() ? root : fg;
			const pid = api.ctypes.uint32_t();
			return this.windowKey(api, active) === this.dropWindow
				&& Boolean(api.getWindowThreadProcessId(active, pid.address())) && pid.value === this.dropProcess
				|| this.rejectDrop('changed');
		} catch { return false; }
	}

	private isEditor(api: NativeWin32Api, hwnd: NativePointer): boolean {
		// Reject the ribbon, status bar, navigation pane and floating dialogs.
		let current = hwnd;
		for (let i = 0; i < 8 && current && !current.isNull(); i++) {
			if (!api.getClassName(current, api.titleBuffer, api.titleBuffer.length)) return false;
			const name = api.titleBuffer.readString();
			if (name === '_WwG') return true;
			if (name === 'OpusApp') break;
			current = api.getAncestor(current, 1);
		}
		return false;
	}

	override supportsNativeWin32(): boolean {
		const host = (globalThis as any).Zotero;
		if (!host) return true;
		if (host.isMac || host.isLinux) return false;
		if (typeof host.isWin === 'boolean') return host.isWin;
		const proc = (globalThis as any).process;
		return !proc?.platform || proc.platform === 'win32';
	}

	override probeForegroundWordTitle(): string {
		if (!this.supportsNativeWin32()) return '';
		try {
			const api = this.getApi();
			return this.readForegroundWordTitle(api);
		} catch {
			return '';
		}
	}

	override probeWordWindowTitles(): { foregroundTitle: string; visibleTitles: string[] } {
		if (!this.supportsNativeWin32()) return { foregroundTitle: '', visibleTitles: [] };
		try {
			const api = this.getApi();
			// Share successful process checks only within this synchronous snapshot.
			const verified = new Set<number>();
			const foregroundTitle = this.readForegroundWordTitle(api, verified);
			const visibleTitles: string[] = [];
			let foundTarget = false;
			let current: NativePointer | null = null;
			for (let i = 0; i < 256; i++) {
				current = api.findWindowEx(null, current, 'OpusApp', null);
				if (!current || current.isNull()) {
					// The active-document adapter cannot choose between separate Word processes.
					if (this.dropWindow && (!foundTarget || verified.size !== 1 || !verified.has(this.dropProcess))) {
						this.dropFailure = verified.size > 1 ? 'processes' : 'changed';
						return { foregroundTitle, visibleTitles: [] };
					}
					return { foregroundTitle, visibleTitles };
				}
				if (!api.isWindowVisible(current)) continue;
				if (!this.isWinWordWindow(api, current, verified)) return { foregroundTitle, visibleTitles: [] };
				const title = this.readWindowTitle(api, current);
				if (!title) return { foregroundTitle, visibleTitles: [] };
				if (this.dropWindow && this.windowKey(api, current) === this.dropWindow) foundTarget = true;
				visibleTitles.push(title);
			}
			// An incomplete list cannot prove that a title is unique.
			return { foregroundTitle, visibleTitles: [] };
		} catch {
			return { foregroundTitle: '', visibleTitles: [] };
		}
	}

	override probeCursorWordDropTarget(): { status: DropTargetResult; windowTitle: string } {
		this.clearLastDroppedWordTarget();
		this.dropFailure = 'unknown';
		if (!this.supportsNativeWin32()) return { status: 'unknown', windowTitle: '' };
		try {
			const api = this.getApi();
			const pt = api.POINT();
			if (!api.getCursorPos(pt.address())) return { status: 'unknown', windowTitle: '' };
			const hwnd = api.windowFromPoint(pt);
			if (!hwnd || hwnd.isNull()) return { status: 'unknown', windowTitle: '' };
			const root = api.getAncestor(hwnd, 2);
			const target = root && !root.isNull() ? root : hwnd;
			const verified = new Set<number>();
			if (!this.isWinWordWindow(api, target, verified)) {
				return { status: 'non-word', windowTitle: '' };
			}
			if (!this.isEditor(api, hwnd)) return { status: 'outside-editor', windowTitle: '' };
			const title = this.readWindowTitle(api, target);
			if (!title) return { status: 'unknown', windowTitle: '' };
			this.dropProcess = [...verified][0];
			this.dropHandle = target;
			this.dropWindow = this.windowKey(api, target);
			this.lastDroppedWordWindow = { title, at: Date.now() };
			return { status: 'word-confirmed', windowTitle: title };
		} catch {
			return { status: 'unknown', windowTitle: '' };
		}
	}

	override dispose(): void {
		super.dispose();
		this.retryAfter = 0;
		if (!this.cached) return;
		const { user32, kernel32 } = this.cached;
		this.cached = null;
		try { kernel32?.close(); } catch { /* ignore */ }
		try { user32?.close(); } catch { /* ignore */ }
	}

	private getApi(): NativeWin32Api {
		if (this.cached) return this.cached;
		if (Date.now() < this.retryAfter) throw new Error('Native Word window service temporarily unavailable');
		try {
			this.cached = openWin32Api();
			return this.cached;
		} catch (error) {
			this.retryAfter = Date.now() + 2000;
			throw error;
		}
	}

	private readWindowTitle(api: NativeWin32Api, hwnd: NativePointer | null): string {
		if (!hwnd || hwnd.isNull()) return '';
		const len = api.getWindowText(hwnd, api.titleBuffer, api.titleBuffer.length);
		return len > 0 && len < api.titleBuffer.length - 1 ? api.titleBuffer.readString() : '';
	}

	private isWinWordWindow(api: NativeWin32Api, hwnd: NativePointer | null, verified?: Set<number>): boolean {
		if (!hwnd || hwnd.isNull()) return false;
		let handle: NativePointer | undefined;
		try {
			const pid = api.ctypes.uint32_t();
			if (!api.getWindowThreadProcessId(hwnd, pid.address()) || !pid.value) return false;
			if (verified?.has(pid.value)) return true;
			handle = api.openProcess(0x1000, false, pid.value);
			if (handle.isNull()) return false;
			const len = api.ctypes.uint32_t(api.pathBuffer.length);
			if (!api.queryFullProcessImageName(handle, 0, api.pathBuffer, len.address())) return false;
			const word = api.pathBuffer.readString().split(/[\\/]/).pop()?.toLowerCase() === 'winword.exe';
			if (word) verified?.add(pid.value);
			return word;
		} catch {
			return false;
		} finally {
			if (handle && !handle.isNull()) {
				try { api.closeHandle(handle); } catch { /* ignore */ }
			}
		}
	}

	private readForegroundWordTitle(api: NativeWin32Api, verified?: Set<number>): string {
		const fg = api.getForegroundWindow();
		if (!fg || fg.isNull()) return '';
		const root = api.getAncestor(fg, 2);
		const target = root && !root.isNull() ? root : fg;
		return this.isWinWordWindow(api, target, verified) ? this.readWindowTitle(api, target) : '';
	}
}
