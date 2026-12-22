import { tLocale } from '../../../kernel/locale.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { FigureAlbumRecord } from '../store/figure-bookmarks.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';
import { exportFigureHandout } from './figure-gallery-handout.ts';
import type { VisualFigureItem } from './figure-gallery-model.ts';
import { isHandoutEnabled } from './figure-gallery-view-state.ts';
import type { Sources } from './sources.ts';

export interface GalleryHandoutRunnerState {
	readonly enabled: boolean;
	readonly running: boolean;
	readonly statusText: string;
}

export interface GalleryHandoutRunner {
	readonly getState: () => GalleryHandoutRunnerState;
	readonly start: (includePersonalNotes: boolean) => Promise<void>;
	readonly cancel: (silent?: boolean) => void;
	readonly setEnabled: (enabled: boolean) => void;
	readonly dispose: () => void;
}

export function createGalleryHandoutRunner(opts: {
	readonly win: Window;
	readonly doc: Document;
	readonly kernel: PluginKernel;
	readonly store: WorkspaceStateStore;
	readonly api: Sources;
	readonly getSelectedItems: () => readonly VisualFigureItem[];
	readonly getActiveAlbum: () => FigureAlbumRecord | null;
	readonly onStateChange: (state: GalleryHandoutRunnerState) => void;
}): GalleryHandoutRunner {
	const t = (zh: string, en: string) => tLocale(zh, en, opts.doc);
	const AbortCtor = (opts.win as Window & typeof globalThis).AbortController ?? globalThis.AbortController;
	let enabled = isHandoutEnabled(opts.kernel);
	let activeAbort: AbortController | null = null;
	let runSeq = 0;
	let statusText = '';
	let disposed = false;

	const emit = () => {
		if (disposed) return;
		opts.onStateChange({ enabled, running: Boolean(activeAbort), statusText });
	};

	const cancel = (silent = false) => {
		const hadRun = Boolean(activeAbort);
		if (activeAbort) {
			try { activeAbort.abort(); } catch { /* ignore */ }
			activeAbort = null;
		}
		if (hadRun) {
			statusText = silent || !enabled ? '' : t('已取消图册导出', 'Handout export canceled');
			emit();
		}
	};

	return {
		getState: () => ({ enabled, running: Boolean(activeAbort), statusText }),
		start: async (includePersonalNotes) => {
			if (disposed || !enabled || activeAbort) return;
			const items = [...opts.getSelectedItems()];
			if (!items.length) return;
			const seq = ++runSeq;
			const controller = new AbortCtor();
			activeAbort = controller;
			statusText = t(`正在生成图册 (0/${items.length})…`, `Building handout (0/${items.length})…`);
			emit();
			try {
				const res = await exportFigureHandout({
					win: opts.win,
					doc: opts.doc,
					kernel: opts.kernel,
					store: opts.store,
					api: opts.api,
					items,
					album: opts.getActiveAlbum(),
					includePersonalNotes,
					signal: controller.signal,
					onProgress: ({ current, total }) => {
						if (disposed || seq !== runSeq || controller.signal.aborted) return;
						statusText = t(`正在生成图册 (${current}/${total})…`, `Building handout (${current}/${total})…`);
						emit();
					},
				});
				if (disposed || seq !== runSeq) return;
				activeAbort = null;
				if (res.disabled || !enabled) {
					statusText = '';
				} else if (res.canceled) {
					statusText = t('已取消图册导出', 'Handout export canceled');
				} else if (!res.ok) {
					statusText = t('图册导出失败', 'Handout export failed');
				} else {
					const alerts: string[] = [];
					if (res.missingCount > 0) alerts.push(t(`缺图 ${res.missingCount} 张`, `${res.missingCount} missing`));
					if (res.budgetOmittedCount > 0) alerts.push(t(`内存上限省略 ${res.budgetOmittedCount} 张`, `${res.budgetOmittedCount} omitted`));
					statusText = alerts.length
						? t(`已导出图册（${res.total} 张，${alerts.join('，')}）`, `Exported handout (${res.total}, ${alerts.join(', ')})`)
						: t(`已导出离线图册（${res.total} 张）`, `Exported handout (${res.total} figures)`);
				}
				emit();
			} catch {
				if (disposed || seq !== runSeq) return;
				activeAbort = null;
				statusText = enabled ? t('图册导出失败', 'Handout export failed') : '';
				emit();
			}
		},
		cancel,
		setEnabled: (next) => {
			enabled = next;
			if (!enabled) {
				statusText = '';
				cancel(true);
			}
			emit();
		},
		dispose: () => {
			disposed = true;
			if (activeAbort) {
				try { activeAbort.abort(); } catch { /* ignore */ }
				activeAbort = null;
			}
		},
	};
}
