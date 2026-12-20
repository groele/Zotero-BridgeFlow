import { normalizeWordTitleForMatch, Win32BridgeService, type DropTargetResult } from './win32-bridge.ts';

interface NativePointer { isNull(): boolean }
interface NativeNumber { value: number; address(): unknown }
interface NativeBuffer { length: number; readString(): string }
interface ScalarFactory { (value?: number): NativeNumber; ptr: unknown }
interface BufferFactory { ptr: unknown; array(length: number): () => NativeBuffer }
interface Point { address(): unknown }
interface PointFactory { (): Point; ptr: unknown }
interface NativeLibrary { declare(name: string, ...types: unknown[]): unknown; close(): void }
interface NativeCtypes {
	uintptr_t: unknown; intptr_t: unknown;
	cast(pointer: NativePointer, type: unknown): { value: { toString(): string } };
	StructType: new (name: string, fields: unknown[]) => PointFactory;
	long: unknown; int32_t: unknown; voidptr_t: { ptr: unknown }; uint32_t: ScalarFactory;
	jschar: BufferFactory; winapi_abi: unknown; open(name: string): NativeLibrary;
}
interface NativeWin32Api {
	ctypes: NativeCtypes; POINT: PointFactory; user32: NativeLibrary; kernel32: NativeLibrary;
	getCursorPos(point: unknown): number; windowFromPoint(point: Point): NativePointer;
	getWindowThreadProcessId(window: NativePointer, process: unknown): number;
	openProcess(flags: number, inherit: boolean, id: number): NativePointer;
	queryFullProcessImageName(process: NativePointer, flags: number, buffer: NativeBuffer, size: unknown): number;
	closeHandle(process: NativePointer): number; getAncestor(window: NativePointer, flags: number): NativePointer;
	getForegroundWindow(): NativePointer;
	getCurrentProcessId(): number;
	setForegroundWindow(window: NativePointer): number;
	setWindowPos?(window: NativePointer, after: number, x: number, y: number, cx: number, cy: number, flags: number): number;
	bringWindowToTop?(window: NativePointer): number;
	findWindowEx(parent: null, previous: NativePointer | null, name: string | null, title: null): NativePointer;
	isWindowVisible(window: NativePointer): number;
	getClassName(window: NativePointer, buffer: NativeBuffer, size: number): number;
	getWindowText(window: NativePointer, buffer: NativeBuffer, size: number): number;
	pathBuffer: NativeBuffer; titleBuffer: NativeBuffer;
}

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
			const selfPid = api.getCurrentProcessId();
			const seen = new Set<string>();
			const scan = (raise: boolean) => {
				const pid = api.ctypes.uint32_t();
				let cur: NativePointer | null = null;
				for (let i = 0; i < 256; i++) {
					cur = api.findWindowEx(null, cur, null, null);
					if (!cur || cur.isNull()) break;
					if (!api.isWindowVisible(cur) || !api.getWindowThreadProcessId(cur, pid.address()) || pid.value !== selfPid) continue;
					const key = this.windowKey(api, cur);
					if (!raise) { seen.add(key); continue; }
					if (seen.has(key)) continue;
					seen.add(key);
					api.setWindowPos?.(cur, -1, 0, 0, 0, 0, 0x0043);
					api.bringWindowToTop?.(cur);
					api.setForegroundWindow(cur);
				}
			};
			scan(false);
			const timers = [0, 15, 35, 75, 150, 300].map(ms => setTimeout(() => { try { scan(true); } catch { /* ignore */ } }, ms));
			return () => { for (const t of timers) clearTimeout(t); };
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
				if (!fgRoot || fgRoot.isNull() || this.windowKey(api, fgRoot) === this.dropWindow) continue;
				const pid = api.ctypes.uint32_t();
				if (!api.getWindowThreadProcessId(fg, pid.address()) || pid.value !== api.getCurrentProcessId()) {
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
		try { return this.openApi(); } catch (error) {
			this.retryAfter = Date.now() + 2000;
			throw error;
		}
	}

	private openApi(): NativeWin32Api {
		const ctypes = (globalThis as any).ChromeUtils
			.importESModule('resource://gre/modules/ctypes.sys.mjs')
			.ctypes as NativeCtypes & { char16_t?: BufferFactory };
		const wchar = ctypes.char16_t ?? ctypes.jschar;
		const POINT = new ctypes.StructType('BridgeFlowDropPoint', [
			{ x: ctypes.long }, { y: ctypes.long },
		]);
		let user32: NativeLibrary | undefined;
		let kernel32: NativeLibrary | undefined;
		try {
			user32 = ctypes.open('user32.dll');
			kernel32 = ctypes.open('kernel32.dll');
			this.cached = {
				ctypes, POINT, user32, kernel32,
				getCursorPos: user32.declare('GetCursorPos', ctypes.winapi_abi, ctypes.int32_t, POINT.ptr),
				windowFromPoint: user32.declare('WindowFromPoint', ctypes.winapi_abi, ctypes.voidptr_t, POINT),
				getWindowThreadProcessId: user32.declare('GetWindowThreadProcessId', ctypes.winapi_abi, ctypes.uint32_t, ctypes.voidptr_t, ctypes.uint32_t.ptr),
				openProcess: kernel32.declare('OpenProcess', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.uint32_t, ctypes.int32_t, ctypes.uint32_t),
				queryFullProcessImageName: kernel32.declare('QueryFullProcessImageNameW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t, wchar.ptr, ctypes.uint32_t.ptr),
				closeHandle: kernel32.declare('CloseHandle', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
				getAncestor: user32.declare('GetAncestor', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.uint32_t),
				getCurrentProcessId: kernel32.declare('GetCurrentProcessId', ctypes.winapi_abi, ctypes.uint32_t),
				setForegroundWindow: user32.declare('SetForegroundWindow', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
				setWindowPos: user32.declare('SetWindowPos', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.intptr_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.uint32_t),
				bringWindowToTop: user32.declare('BringWindowToTop', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
				getForegroundWindow: user32.declare('GetForegroundWindow', ctypes.winapi_abi, ctypes.voidptr_t),
				findWindowEx: user32.declare('FindWindowExW', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.voidptr_t, wchar.ptr, ctypes.voidptr_t),
				isWindowVisible: user32.declare('IsWindowVisible', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
				getClassName: user32.declare('GetClassNameW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, wchar.ptr, ctypes.int32_t),
				getWindowText: user32.declare('GetWindowTextW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, wchar.ptr, ctypes.int32_t),
				pathBuffer: wchar.array(32768)(),
				titleBuffer: wchar.array(1024)(),
			} as unknown as NativeWin32Api;
			return this.cached;
		} catch (err) {
			try { kernel32?.close(); } catch { /* ignore */ }
			try { user32?.close(); } catch { /* ignore */ }
			throw err;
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
