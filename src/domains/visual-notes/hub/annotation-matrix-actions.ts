import { isChineseLocale } from '../../../kernel/locale.ts';
import type { TypedEventBus } from '../../../kernel/event-bus.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { WordInsertResultPayload } from '../../../kernel/types.ts';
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
}): { actions: HTMLElement; cleanup: () => void } {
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
	let cleanup = () => {};
	if (bus && prefs.get('modules.wordCite.enable')) {
		let pendingUnsub: (() => void) | null = null;
		let pendingTimer: ReturnType<typeof setTimeout> | null = null;
		const clearPending = () => {
			if (pendingTimer !== null) { clearTimeout(pendingTimer); pendingTimer = null; }
			pendingUnsub?.();
			pendingUnsub = null;
		};
		cleanup = clearPending;
		mkBtn(zh ? '合并插入 Word' : 'Insert to Word', false, () => {
			const ids = getCurrentMatrix().rows.filter((r) => selectedIDs.has(r.itemID)).map((r) => r.itemID);
			if (!ids.length) {
				statusEl.textContent = zh ? '请先勾选至少一篇文献' : 'Select at least one item first';
				return;
			}
			clearPending();
			const requestId = `matrix-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
			statusEl.textContent = zh ? `正在插入 ${ids.length} 篇文献到 Word…` : `Inserting ${ids.length} item(s) to Word…`;
			pendingUnsub = bus.on('word:insert-result', (res: WordInsertResultPayload) => {
				if (res.requestId !== requestId) return;
				clearPending();
				if (res.status === 'inserted') {
					statusEl.textContent = zh ? `✓ 已插入 ${res.itemCount} 篇到《${res.documentName || 'Word'}》` : `✓ Inserted ${res.itemCount} into "${res.documentName || 'Word'}"`;
				} else if (res.status === 'non-word') {
					statusEl.textContent = zh ? '未检测到活动 Word 文档，请先打开 Word 并定位光标' : 'No active Word document detected';
				} else if (res.status === 'busy') {
					statusEl.textContent = zh ? 'Word 当前正忙，请稍后重试' : 'Word is busy; please retry';
				} else if (res.status === 'cancelled') {
					statusEl.textContent = zh ? '已取消插入 Word' : 'Word insertion cancelled';
				} else {
					statusEl.textContent = zh ? `插入未完成 (${res.status})` : `Insert incomplete (${res.status})`;
				}
			});
			pendingTimer = setTimeout(() => { clearPending(); }, 12_000);
			bus.emit('word:insert-items-request', { itemIDs: ids, win, requestId });
		});
	}

	return { actions, cleanup };
}
