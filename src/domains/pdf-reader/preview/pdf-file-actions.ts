import { isItemTrashedOrDeleted } from '../../../services/item-resolution.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { createFilePane } from './pdf-folder-view.ts';
import { openPdfInReader } from './pdf-renderer.ts';

type Pane = ReturnType<typeof createFilePane> & {
	selectedAttachment: any;
	selection: number;
	controller: AbortController;
};

export type CopyKind = 'file' | 'path' | 'name';

export function feedback(st: Pane, key?: string): void {
	st.status.textContent = '';
	if (key) st.status.setAttribute('data-l10n-id', 'zbf-pdf-folder-' + key);
	else st.status.removeAttribute('data-l10n-id');
}

export function setExpanded(st: Pane, open: boolean): void {
	st.extra.hidden = !open;
	st.more.setAttribute('aria-expanded', String(open));
}

export function bindFileActions(st: Pane, win: Window, copy: (kind: CopyKind) => void): void {
	const opts = { signal: st.controller.signal };
	st.more.addEventListener('click', () => setExpanded(st, Boolean(st.extra.hidden)), opts);
	st.wrap.addEventListener('keydown', (ev) => {
		if (ev.key !== 'Escape' || st.extra.hidden) return;
		ev.preventDefault();
		ev.stopPropagation();
		setExpanded(st, false);
		st.more.focus();
	}, opts);
	st.copy.addEventListener('click', () => copy('file'), opts);
	st.path.addEventListener('click', () => copy('path'), opts);
	st.name.addEventListener('click', () => copy('name'), opts);
	st.read.addEventListener('click', async () => {
		const att = st.selectedAttachment;
		if (st.read.disabled || isItemTrashedOrDeleted(att)) return;
		const revision = st.selection;
		st.read.disabled = true;
		feedback(st);
		const ok = await openPdfInReader(att, win).catch(() => false);
		if (revision !== st.selection || opts.signal.aborted) return;
		st.read.disabled = false;
		if (!ok) feedback(st, 'read-failed');
	}, opts);
}

export async function copyAttachment(
	st: Pane, clipboard: UnifiedClipboardService, enabled: () => boolean, kind: CopyKind,
): Promise<void> {
	const att = st.selectedAttachment;
	if (!att || st.copy.disabled || !enabled()) return;
	const revision = st.selection;
	const current = () => revision === st.selection && !st.controller.signal.aborted;
	const buttons = [st.copy, st.name, st.path].filter(Boolean);
	for (const button of buttons) button.disabled = true;
	feedback(st);
	try {
		if (isItemTrashedOrDeleted(att)) { feedback(st, 'missing'); return; }
		if (kind === 'name' && att.attachmentFilename) {
			feedback(st, clipboard.writePayload('', att.attachmentFilename, true) ? 'name-copied' : 'failed');
			return;
		}
		const path = await (att.getFilePathAsync?.() ?? att.getFilePath?.());
		if (!current() || !enabled()) return;
		const exists = path && (typeof att.fileExists !== 'function' || await att.fileExists());
		if (!current() || !enabled()) return;
		if (!exists || isItemTrashedOrDeleted(att)) { feedback(st, 'missing'); return; }
		if (kind === 'file') {
			feedback(st, clipboard.copyFileToClipboard(path) ? 'copied' : 'failed');
		} else {
			const value = kind === 'path' ? path : String(path).split(/[\\/]/).pop();
			const ok = value && clipboard.writePayload('', value, true);
			feedback(st, ok ? kind + '-copied' : 'failed');
		}
	} catch {
		if (current() && enabled()) feedback(st, 'failed');
	} finally {
		if (current()) for (const button of buttons) button.disabled = false;
	}
}
