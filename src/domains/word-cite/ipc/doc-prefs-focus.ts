import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Win32BridgeService } from '../../../services/win32-bridge.ts';

/**
 * Zotero opens integrationDocPrefs.xhtml from Integration.getSession(), which runs
 * before Interface[command]. These patches must exist before execCommand starts.
 */
export function installDocPrefsFocus(
	kernel: PluginKernel,
	win32: Win32BridgeService,
	options: { verifyDrop: boolean; isCurrent: () => boolean; onLost: (cancelled: boolean) => void },
): () => void {
	const host = (globalThis as { Zotero?: any }).Zotero;
	const integration = host?.Integration;
	const disposers: Array<() => void> = [];
	const watchers = new Set<() => void>();
	if (typeof integration?.displayDialog === 'function') {
		disposers.push(kernel.runtime.patch(integration as Record<string, unknown>, 'displayDialog', 'Word doc prefs dialog',
			(orig) => async function (this: unknown, ...args: unknown[]) {
				const [url, dialogOpts] = args;
				if (!options.isCurrent() || !/\/integrationDocPrefs\.xhtml(?:[?#]|$)/i.test(String(url))) {
					return Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, args);
				}
				const baseOpts = typeof dialogOpts === 'string' ? dialogOpts : '';
				const nextOpts = /\balwaysRaised\b/i.test(baseOpts) ? baseOpts : (baseOpts ? `${baseOpts},alwaysRaised` : 'alwaysRaised');
				const stopRaise = win32.watchAndRaiseProcessDialog();
				const startedAt = Date.now();
				const stop = () => {
					if (!watchers.delete(stop)) return;
					clearInterval(pollDom);
					stopRaise();
				};
				// Stop both DOM and native focus polling before a child dialog can be raised.
				const pollDom = setInterval(() => {
					try {
						const cw = integration.currentWindow as (Window & { closed?: boolean }) | false;
						if (!options.isCurrent() || Date.now() - startedAt > 4000 || (cw && !cw.closed && cw.document?.hasFocus?.())) {
							stop();
							return;
						}
						if (cw && !cw.closed) cw.focus?.();
					} catch { /* ignore */ }
				}, 40);
				watchers.add(stop);
				try {
					args[1] = nextOpts;
					return await Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, args);
				} finally {
					stop();
				}
			},
		));
	}
	const proto = integration?.Session?.prototype;
	if (options.verifyDrop && typeof proto?.setDocPrefs === 'function') {
		disposers.push(kernel.runtime.patch(proto as Record<string, unknown>, 'setDocPrefs', 'Word doc prefs focus',
			(orig) => async function (this: unknown, ...args: unknown[]) {
				const res = await Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, args);
				if (!(await win32.reactivateDroppedWordTarget(options.isCurrent))) {
					options.onLost(!options.isCurrent());
					const Cancel = host.Exception?.UserCancelled ?? Error;
					throw new Cancel('Word focus lost after document preferences');
				}
				return res;
			},
		));
	}
	return () => {
		for (const stop of watchers) stop();
		for (const d of disposers.splice(0).reverse()) d();
	};
}
