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
	if (typeof integration?.displayDialog === 'function') {
		disposers.push(kernel.runtime.patch(integration as Record<string, unknown>, 'displayDialog', 'Word doc prefs dialog',
			(orig) => async function (this: unknown, url: unknown, dialogOpts: unknown, io: unknown, windowType: unknown) {
				const baseOpts = typeof dialogOpts === 'string' ? dialogOpts : '';
				const nextOpts = /\balwaysRaised\b/i.test(baseOpts) ? baseOpts : (baseOpts ? `${baseOpts},alwaysRaised` : 'alwaysRaised');
				const stopRaise = win32.watchAndRaiseProcessDialog();
				const startedAt = Date.now();
				// Only pull focus until the dialog owns it, so child windows such as Manage Styles stay usable.
				const pollDom = setInterval(() => {
					try {
						const cw = integration.currentWindow as (Window & { closed?: boolean }) | false;
						if (Date.now() - startedAt > 4000 || (cw && !cw.closed && cw.document?.hasFocus?.())) {
							clearInterval(pollDom);
							return;
						}
						if (cw && !cw.closed) cw.focus?.();
					} catch { /* ignore */ }
				}, 40);
				try {
					return await Reflect.apply(orig as (...a: unknown[]) => Promise<unknown>, this, [url, nextOpts, io, windowType]);
				} finally {
					clearInterval(pollDom);
					stopRaise();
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
	return () => { for (const d of disposers.reverse()) d(); };
}
