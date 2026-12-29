import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';

export type WordCommandResult = 'completed' | 'busy' | 'cancelled' | 'unavailable';

export function releaseWordPatches(kernel: PluginKernel, disposers: Disposable[]): void {
	for (const dispose of disposers.reverse()) {
		try { dispose(); }
		catch (error) { kernel.logger.error('word-cite:release-patch', error); }
	}
}

const inFlight = new WeakSet<object>();

export function lockWordRead(integration: object): (() => void) | undefined {
	if (inFlight.has(integration)) return;
	inFlight.add(integration);
	let released = false;
	return () => {
		if (released) return;
		released = true;
		inFlight.delete(integration);
	};
}

/** Track the native command separately from execCommand, which handles and swallows errors. */
export async function runWordCommand(
	kernel: PluginKernel,
	command: 'addEditCitation' | 'refresh',
	run: (original: () => unknown, session: any) => Promise<unknown>,
	beforeActiveDocument?: () => void,
	setup?: () => () => void,
	refreshTarget?: { sessionID?: string; isCurrent: () => boolean },
): Promise<WordCommandResult> {
	const host = (globalThis as any).Zotero;
	const integration = host?.Integration;
	const iface = integration?.Interface?.prototype;
	if (host?.isMac !== true && host?.isWin === false) return 'unavailable';
	if (typeof integration?.execCommand !== 'function'
		|| typeof integration.getApplication !== 'function' || typeof iface?.[command] !== 'function') {
		return 'unavailable';
	}
	if (inFlight.has(integration) || integration.currentDoc) return 'busy';

	const isMac = host.isMac === true;
	const agent = isMac ? 'MacWord16' : 'WinWord';
	const docId = isMac ? '/Applications/Microsoft Word.app/' : null;
	const disposers: Disposable[] = [];
	let application: any;
	let document: unknown;
	let claimed = false;
	let result: WordCommandResult = 'unavailable';
	const isCancelled = (error: unknown): boolean => {
		const UserCancelled = host.Exception?.UserCancelled;
		return typeof UserCancelled === 'function' && error instanceof UserCancelled;
	};

	inFlight.add(integration);
	try {
		disposers.push(kernel.runtime.patch(integration, 'getApplication', 'Word command', (original) =>
			function (this: unknown, ...args: unknown[]) {
				const app = Reflect.apply(original, this, args) as any;
				if (!application && args[0] === agent && args[1] === command && args[2] === docId) {
					application = app;
					if (!isMac && typeof app?.getDocument === 'function' && typeof app.getActiveDocument === 'function') {
						// Zotero 10.0.8's adapter passes null to a getDocument implementation
						// that calls .indexOf() before reaching the native active-document fallback.
						disposers.push(kernel.runtime.patch(app, 'getActiveDocument', 'WinWord adapter', () =>
							async () => {
								beforeActiveDocument?.();
								return app.getDocument('');
							},
						));
					}
				}
				return app;
			},
		));
		// execCommand writes document preferences even after an early return or a
		// cancelled command with a session. Reject stale targets before it acquires one.
		if (command === 'refresh' && refreshTarget && typeof integration.getSession === 'function') {
			disposers.push(kernel.runtime.patch(integration, 'getSession', 'Word refresh target', (original) =>
				async function (this: unknown, ...args: unknown[]) {
					if (!application || args[0] !== application || args[3] !== command) {
						return Reflect.apply(original, this, args);
					}
					const { sessionID, isCurrent } = refreshTarget;
					const Cancel = host.Exception?.UserCancelled ?? Error;
					if (!isCurrent()) throw new Cancel('Word refresh cancelled');
					if (sessionID) {
						const doc = args[1] as { getDocumentData(): Promise<string> };
						let stored: string | undefined;
						try { stored = new integration.DocumentData(await doc.getDocumentData()).sessionID; }
						catch { throw new Cancel('Word refresh target unavailable'); }
						if (!isCurrent() || stored !== sessionID) throw new Cancel('Word document changed');
					}
					const pair = await Reflect.apply(original, this, args) as
						[{ sessionID?: string; progressBar?: { hide(fast: boolean): unknown } }, boolean];
					if (!isCurrent() || (sessionID && pair[0]?.sessionID !== sessionID)) {
						await pair[0]?.progressBar?.hide(true);
						throw new Cancel('Word session changed');
					}
					return pair;
				},
			));
		}
		disposers.push(kernel.runtime.patch(iface, command, 'Word command', (original) =>
			async function (this: any, ...args: unknown[]) {
				const invoke = () => Reflect.apply(original, this, args);
				if (!application || this._app !== application) return invoke();
				if (claimed) throw new Error('Word command already handled');
				claimed = true;
				document = this._doc;
				try {
					const value = await run(invoke, this._session);
					result = 'completed';
					return value;
				} catch (error) {
					if (isCancelled(error)) result = 'cancelled';
					throw error;
				}
			},
		));
		if (typeof integration._handleCommandError === 'function') {
			disposers.push(kernel.runtime.patch(integration, '_handleCommandError', 'Word command', (original) =>
				function (this: unknown, ...args: unknown[]) {
					if (document && args[0] === document && result !== 'cancelled') result = 'unavailable';
					return Reflect.apply(original, this, args);
				},
			));
		}
		// Installed only after the busy check so another Zotero command is never affected.
		if (setup) disposers.push(setup());
		await integration.execCommand(agent, command, docId, isMac ? 2 : 1);
		return result;
	} catch (error) {
		if (isCancelled(error)) return 'cancelled';
		kernel.logger.error(`word-cite:${command}`, error);
		return 'unavailable';
	} finally {
		try { releaseWordPatches(kernel, disposers); }
		finally { inFlight.delete(integration); }
	}
}
