export interface NativePointer { isNull(): boolean }
export interface NativeNumber { value: number; address(): unknown }
export interface NativeBuffer { length: number; readString(): string }
export interface ScalarFactory { (value?: number): NativeNumber; ptr: unknown }
export interface BufferFactory { ptr: unknown; array(length: number): () => NativeBuffer }
export interface Point { address(): unknown }
export interface PointFactory { (): Point; ptr: unknown }
export interface NativeLibrary { declare(name: string, ...types: unknown[]): unknown; close(): void }
export interface NativeCtypes {
	uintptr_t: unknown; intptr_t: unknown;
	cast(pointer: NativePointer, type: unknown): { value: { toString(): string } };
	StructType: new (name: string, fields: unknown[]) => PointFactory;
	long: unknown; int32_t: unknown; voidptr_t: { ptr: unknown }; uint32_t: ScalarFactory;
	jschar: BufferFactory; winapi_abi: unknown; open(name: string): NativeLibrary;
}
export interface NativeWin32Api {
	ctypes: NativeCtypes; POINT: PointFactory; user32: NativeLibrary; kernel32: NativeLibrary;
	getCursorPos(point: unknown): number; windowFromPoint(point: Point): NativePointer;
	getWindowThreadProcessId(window: NativePointer, process: unknown): number;
	openProcess(flags: number, inherit: boolean, id: number): NativePointer;
	queryFullProcessImageName(process: NativePointer, flags: number, buffer: NativeBuffer, size: unknown): number;
	closeHandle(process: NativePointer): number; getAncestor(window: NativePointer, flags: number): NativePointer;
	getForegroundWindow(): NativePointer;
	getCurrentProcessId(): number;
	getCurrentThreadId?(): number;
	attachThreadInput?(idAttach: number, idAttachTo: number, fAttach: number): number;
	setForegroundWindow(window: NativePointer): number;
	setWindowPos?(window: NativePointer, after: unknown, x: number, y: number, cx: number, cy: number, flags: number): number;
	bringWindowToTop?(window: NativePointer): number;
	showWindow?(window: NativePointer, cmdShow: number): number;
	hwndTopmost?: unknown;
	hwndNoTopmost?: unknown;
	findWindowEx(parent: null, previous: NativePointer | null, name: string | null, title: null): NativePointer;
	isWindowVisible(window: NativePointer): number;
	getClassName(window: NativePointer, buffer: NativeBuffer, size: number): number;
	getWindowText(window: NativePointer, buffer: NativeBuffer, size: number): number;
	pathBuffer: NativeBuffer; titleBuffer: NativeBuffer;
}

/**
 * Polls for newly visible top-level windows belonging to the current Zotero process
 * (such as `integrationDocPrefs.xhtml`, which renders asynchronously >300ms after `openWindow`)
 * and elevates them above the foreground Word window via `HWND_TOPMOST` + `AttachThreadInput`.
 */
export function startProcessDialogRaiser(
	api: NativeWin32Api,
	windowKey: (hwnd: NativePointer) => string,
): () => void {
	const selfPid = api.getCurrentProcessId();
	const baseline = new Set<string>();
	const raised = new Map<string, number>();

	const elevate = (hwnd: NativePointer) => {
		const top = api.hwndTopmost ?? -1;
		api.showWindow?.(hwnd, 5);
		api.setWindowPos?.(hwnd, top, 0, 0, 0, 0, 0x0003);
		let attachedFrom = 0;
		const fg = api.getForegroundWindow();
		const selfTid = api.getCurrentThreadId?.() ?? 0;
		if (fg && !fg.isNull() && selfTid && api.attachThreadInput) {
			const fgPid = api.ctypes.uint32_t();
			const fgTid = api.getWindowThreadProcessId(fg, fgPid.address());
			if (fgTid && fgTid !== selfTid) {
				if (api.attachThreadInput(fgTid, selfTid, 1)) attachedFrom = fgTid;
			}
		}
		try {
			api.bringWindowToTop?.(hwnd);
			api.setForegroundWindow(hwnd);
			api.setWindowPos?.(hwnd, top, 0, 0, 0, 0, 0x0043);
			// Drop TOPMOST once in front, so later Zotero windows (Manage Styles) are not hidden behind it.
			if (api.hwndNoTopmost) api.setWindowPos?.(hwnd, api.hwndNoTopmost, 0, 0, 0, 0, 0x0013);
		} finally {
			if (attachedFrom) api.attachThreadInput?.(attachedFrom, selfTid, 0);
		}
	};

	const scan = (initOnly: boolean) => {
		const pid = api.ctypes.uint32_t();
		let cur: NativePointer | null = null;
		for (let i = 0; i < 256; i++) {
			cur = api.findWindowEx(null, cur, null, null);
			if (!cur || cur.isNull()) break;
			if (!api.getWindowThreadProcessId(cur, pid.address()) || pid.value !== selfPid) continue;
			const visible = Boolean(api.isWindowVisible(cur));
			const key = windowKey(cur);
			if (initOnly) { if (visible) baseline.add(key); continue; }
			if (!visible || baseline.has(key)) continue;
			const count = raised.get(key) ?? 0;
			const fg = api.getForegroundWindow();
			const isFg = Boolean(fg && !fg.isNull() && windowKey(fg) === key);
			if (count >= 6 || (count >= 1 && isFg)) continue;
			raised.set(key, count + 1);
			elevate(cur);
		}
	};

	scan(true);
	const startedAt = Date.now();
	const iv = setInterval(() => {
		if (Date.now() - startedAt > 12_000) { clearInterval(iv); return; }
		try { scan(false); } catch { /* ignore */ }
	}, 25);
	return () => { clearInterval(iv); };
}

export function openWin32Api(): NativeWin32Api {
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
		return {
			ctypes, POINT, user32, kernel32,
			getCursorPos: user32.declare('GetCursorPos', ctypes.winapi_abi, ctypes.int32_t, POINT.ptr),
			windowFromPoint: user32.declare('WindowFromPoint', ctypes.winapi_abi, ctypes.voidptr_t, POINT),
			getWindowThreadProcessId: user32.declare('GetWindowThreadProcessId', ctypes.winapi_abi, ctypes.uint32_t, ctypes.voidptr_t, ctypes.uint32_t.ptr),
			openProcess: kernel32.declare('OpenProcess', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.uint32_t, ctypes.int32_t, ctypes.uint32_t),
			queryFullProcessImageName: kernel32.declare('QueryFullProcessImageNameW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.uint32_t, wchar.ptr, ctypes.uint32_t.ptr),
			closeHandle: kernel32.declare('CloseHandle', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
			getAncestor: user32.declare('GetAncestor', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.uint32_t),
			getCurrentProcessId: kernel32.declare('GetCurrentProcessId', ctypes.winapi_abi, ctypes.uint32_t),
			getCurrentThreadId: kernel32.declare('GetCurrentThreadId', ctypes.winapi_abi, ctypes.uint32_t),
			attachThreadInput: user32.declare('AttachThreadInput', ctypes.winapi_abi, ctypes.int32_t, ctypes.uint32_t, ctypes.uint32_t, ctypes.int32_t),
			setForegroundWindow: user32.declare('SetForegroundWindow', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
			setWindowPos: user32.declare('SetWindowPos', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.int32_t, ctypes.uint32_t),
			bringWindowToTop: user32.declare('BringWindowToTop', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
			showWindow: user32.declare('ShowWindow', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, ctypes.int32_t),
			hwndTopmost: (ctypes.voidptr_t as unknown as (v: number) => unknown)(-1),
			hwndNoTopmost: (ctypes.voidptr_t as unknown as (v: number) => unknown)(-2),
			getForegroundWindow: user32.declare('GetForegroundWindow', ctypes.winapi_abi, ctypes.voidptr_t),
			findWindowEx: user32.declare('FindWindowExW', ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.voidptr_t, wchar.ptr, ctypes.voidptr_t),
			isWindowVisible: user32.declare('IsWindowVisible', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t),
			getClassName: user32.declare('GetClassNameW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, wchar.ptr, ctypes.int32_t),
			getWindowText: user32.declare('GetWindowTextW', ctypes.winapi_abi, ctypes.int32_t, ctypes.voidptr_t, wchar.ptr, ctypes.int32_t),
			pathBuffer: wchar.array(32768)(),
			titleBuffer: wchar.array(1024)(),
		} as unknown as NativeWin32Api;
	} catch (err) {
		try { kernel32?.close(); } catch { /* ignore */ }
		try { user32?.close(); } catch { /* ignore */ }
		throw err;
	}
}
