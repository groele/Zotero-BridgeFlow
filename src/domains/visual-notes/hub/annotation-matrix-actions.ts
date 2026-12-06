import { isChineseLocale } from '../../../kernel/locale.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import {
	renderMatrixCsv,
	renderMatrixMarkdown,
	saveMatrixAsZoteroNote,
	type AnnotationMatrix,
} from '../../../services/annotation-matrix.ts';
import { matrixEl as el, writeMatrixClipboard } from './annotation-matrix-ui.ts';

export function mountAnnotationMatrixFooterActions(opts: {
	doc: Document;
	win: Window;
	title: string;
	libraryID?: number;
	prefs: UnifiedPrefService;
	bus?: TypedEventBus;
	clipboard?: UnifiedClipboardService;
	statusEl: HTMLElement;
	selectedIDs: ReadonlySet<number>;
	getCurrentMatrix: () => AnnotationMatrix;
	flushFilterIfPending: () => void;
}): HTMLElement {
	const { doc, win, title, libraryID, prefs, bus, clipboard, statusEl, selectedIDs, getCurrentMatrix, flushFilterIfPending } = opts;
	const zh = isChineseLocale(doc);
	const hostZotero = (globalThis as unknown as { Zotero?: { Items?: { get?: (id: number) => unknown }; Notes?: { open?: (id: number, a?: unknown, o?: unknown) => Promise<unknown> } } }).Zotero;
	const actions = el(doc, 'div');
	actions.className = 'zbf-matrix-actions';

	const mkBtn = (label: string, primary: boolean, onClick: () => void) => {
		const b = el(doc, 'button') as HTMLButtonElement;
		b.type = 'button';
		b.className = primary ? 'zbf-matrix-btn primary' : 'zbf-matrix-btn';
		b.textContent = label;
		b.addEventListener('click', () => {
			flushFilterIfPending();
			onClick();
		});
		actions.appendChild(b);
	};

	mkBtn(zh ? '存为 Zotero 笔记' : 'Save as Zotero Note', true, () => {
		const heading = zh ? `文献对比矩阵 · ${title}` : `Comparison Matrix · ${title}`;
		void saveMatrixAsZoteroNote(getCurrentMatrix(), heading, libraryID).then(async (id) => {
			statusEl.textContent = id
				? (zh ? `✓ 已生成并打开笔记 (#${id})` : `✓ Saved & opened note (#${id})`)
				: (zh ? '✕ 生成笔记失败' : '✕ Failed to save note');
			if (id) {
				try { await hostZotero?.Notes?.open?.(id, undefined, { openInWindow: false }); } catch { /* ignore */ }
			}
		});
	});
	mkBtn(zh ? '复制 Markdown' : 'Copy Markdown', false, () => {
		statusEl.textContent = writeMatrixClipboard(renderMatrixMarkdown(getCurrentMatrix(), title), clipboard)
			? (zh ? '✓ 已复制 Markdown 表格' : '✓ Copied Markdown table')
			: (zh ? '✕ 复制失败' : '✕ Copy failed');
	});
	mkBtn(zh ? '复制 CSV' : 'Copy CSV', false, () => {
		statusEl.textContent = writeMatrixClipboard(renderMatrixCsv(getCurrentMatrix()), clipboard)
			? (zh ? '✓ 已复制 CSV' : '✓ Copied CSV')
			: (zh ? '✕ 复制失败' : '✕ Copy failed');
	});
	if (clipboard) {
		mkBtn(zh ? '复制勾选 CSL 引文' : 'Copy Selected CSL', false, () => {
			const targets = getCurrentMatrix().rows.filter((r) => selectedIDs.has(r.itemID)).map((r) => hostZotero?.Items?.get?.(r.itemID)).filter(Boolean);
			if (!targets.length) {
				statusEl.textContent = zh ? '请先勾选至少一篇文献' : 'Select at least one item first';
				return;
			}
			void clipboard.copyItems(targets, { source: 'tab-menu' }).then((ok) => {
				statusEl.textContent = ok
					? (zh ? `✓ 已复制 ${targets.length} 篇 CSL 引文并记入反查历史` : `✓ Copied ${targets.length} CSL citation(s)`)
					: (zh ? '✕ 复制引文失败' : '✕ Failed to copy citations');
			});
		});
	}
	if (bus && prefs.get('modules.wordCite.enable')) {
		mkBtn(zh ? '合并插入 Word' : 'Insert to Word', false, () => {
			const ids = getCurrentMatrix().rows.filter((r) => selectedIDs.has(r.itemID)).map((r) => r.itemID);
			if (!ids.length) {
				statusEl.textContent = zh ? '请先勾选至少一篇文献' : 'Select at least one item first';
				return;
			}
			bus.emit('word:insert-items-request', { itemIDs: ids, win });
			statusEl.textContent = zh ? `✓ 已发送 ${ids.length} 篇文献到 Word` : `✓ Sent ${ids.length} item(s) to Word`;
		});
	}

	return actions;
}
