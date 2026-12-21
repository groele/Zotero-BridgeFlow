import { prepareLibraryDrag, isCurrentDrag, type LibraryDrag } from './drag-selection.ts';
import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { tLocale } from '../../../kernel/locale.ts';
import type { Disposable } from '../../../kernel/types.ts';
import type { Win32BridgeService } from '../../../services/win32-bridge.ts';
import { insertItemsIntoWord, type WordInsertResult } from './word-inserter.ts';

/**
 * Word citation inserter:
 * Native drag-to-Word from Zotero itemsView (preserving `zotero/item` while stripping HTML/plain text)
 * and programmatic item insertion via `insertItems`.
 */
export class DragCiteController {
	private readonly windowDisposers = new Map<Window, Disposable>();
	private readonly pendingTimers = new Map<Window, ReturnType<typeof setTimeout>>();
	private readonly activeDrags = new Map<Window, LibraryDrag>();

	private inserting = false;
	private generation = 0;
	private dragGeneration = 0;
	private readonly kernel: PluginKernel;
	private readonly win32: Win32BridgeService;
	private readonly onInserted: (session?: unknown) => void;

	constructor(kernel: PluginKernel, win32: Win32BridgeService, onInserted: (session?: unknown) => void = () => {}) {
		this.kernel = kernel;
		this.win32 = win32;
		this.onInserted = onInserted;
	}

	attachWindow(win: Window): void {
		if (this.windowDisposers.has(win) || this.pendingTimers.has(win)) return;
		const tryBind = (attempt = 0): void => {
			this.pendingTimers.delete(win);
			if ((win as any).closed || this.windowDisposers.has(win)) return;
			const itemsView = (win as any).ZoteroPane?.itemsView;
			if (!itemsView) {
				if (attempt < 120 && typeof win.setTimeout === 'function') {
					this.pendingTimers.set(win, win.setTimeout(() => tryBind(attempt + 1), 50));
				}
				return;
			}
			this.bindWindowImmediate(win, itemsView);
		};
		tryBind();
	}

	private bindWindowImmediate(win: Window, itemsView: any): void {
		if (this.windowDisposers.has(win)) return;
		const disposers: Disposable[] = [];

		if (itemsView && typeof itemsView.onDragStart === 'function' && this.win32.supportsNativeWin32()) {
			const unpatch = this.kernel.runtime.patch(
				itemsView,
				'onDragStart',
				'itemsView',
				(orig) => (event: any, ...rest: unknown[]) => {
					this.activeDrags.delete(win);
					// Zotero selects the source row before setting zotero/item.
					const res = orig.call(itemsView, event, ...rest);
					if (res === false || !event?.dataTransfer || event.altKey || event.defaultPrevented
						|| !this.kernel.prefs.get('wordCite.dragCite.enable')) return res;
					const drag = prepareLibraryDrag(event, itemsView.getSelectedItems?.()
						?? (win as any).ZoteroPane?.getSelectedItems?.() ?? []);
					if (drag) this.activeDrags.set(win, drag);
					return res;
				},
			);
			disposers.push(unpatch);

			const doc = win.document;
			if (doc?.addEventListener) {
				const Abort = (win as Window & typeof globalThis).AbortController ?? AbortController;
				const lifetime = new Abort();
				const options = { capture: true, signal: lifetime.signal };
				const clear = () => { this.activeDrags.delete(win); };
				doc.addEventListener('dragstart', clear, options);
				doc.addEventListener('drop', clear, options);
				doc.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') clear(); }, options);
				doc.addEventListener('dragend', (ev) => {
					const active = this.activeDrags.get(win);
					clear();
					if (!active || !this.kernel.prefs.get('wordCite.dragCite.enable') || !isCurrentDrag(ev, active)) return;
					void this.runInsert(active.items, true, undefined, lifetime.signal);
				}, options);
				disposers.push(() => lifetime.abort());
			}
		}

		this.windowDisposers.set(win, () => {
			for (const fn of disposers.reverse()) {
				try { fn(); } catch { /* ignore */ }
			}
		});
	}

	detachWindow(win: Window): void {
		this.activeDrags.delete(win);
		const timer = this.pendingTimers.get(win);
		if (timer !== undefined) {
			this.pendingTimers.delete(win);
			try { win.clearTimeout?.(timer); } catch { /* ignore */ }
		}
		const disposer = this.windowDisposers.get(win);
		if (!disposer) return;
		this.windowDisposers.delete(win);
		disposer();
	}

	async handleDropEnd(items: readonly any[]): Promise<WordInsertResult> {
		if (!this.kernel.prefs.get('wordCite.dragCite.enable')) return 'unavailable';
		return this.runInsert(items, true);
	}

	private async runInsert(
		source: readonly any[] | (() => Promise<readonly any[]>),
		drop: boolean, onInserted?: (sessionID: string) => void, sourceWindow?: AbortSignal, owner?: Window,
	): Promise<WordInsertResult> {
		if (!this.kernel.prefs.get('modules.wordCite.enable')) return 'unavailable';
		if (this.inserting) {
			if (!onInserted) this.reportFailure('busy');
			return 'busy';
		}
		this.inserting = true;
		const generation = this.generation;
		const dragGeneration = this.dragGeneration;
		const isCurrent = () => !sourceWindow?.aborted && !owner?.closed && generation === this.generation && this.kernel.prefs.get('modules.wordCite.enable')
			&& (!drop || (dragGeneration === this.dragGeneration && this.kernel.prefs.get('wordCite.dragCite.enable')));
		try {
			if (drop) {
				const probe = this.win32.probeCursorWordDropTarget();
				if (probe.status !== 'word-confirmed') {
					if (probe.status === 'unknown') this.reportFailure('non-word');
					if (probe.status === 'outside-editor') this.notifyHint(tLocale(
						'请将文献拖到 Word 文档正文编辑区内，或使用插入引文按钮。',
						'Drop the reference in the Word editing area or use Insert Citation.',
					));
					return 'non-word';
				}
			}
			const items = typeof source === 'function' ? await source() : source;
			if (!isCurrent()) return 'cancelled';
			const result = await insertItemsIntoWord(this.kernel, this.win32, items, {
				verifyCursor: drop, isCurrent,
				onCommitted: (session) => {
					this.onInserted(session);
					onInserted?.((session as { sessionID?: string } | undefined)?.sessionID || '');
				},
			});
			if (!onInserted && (isCurrent() || (result === 'uncertain-write' && generation === this.generation))) {
				this.reportFailure(result);
			}
			return result;
		} catch (error) {
			this.kernel.logger.error('word-cite:insert', error);
			if (isCurrent() && !onInserted) this.reportFailure('unavailable');
			return 'unavailable';
		} finally {
			this.inserting = false;
			if (drop) this.win32.clearLastDroppedWordTarget();
		}
	}

	private reportFailure(result: WordInsertResult): void {
		if (result === 'non-word') {
			const hints = {
				focus: ['Word 未切到前台。请先点击目标稿件正文，再拖放文献。', 'Click in the Word document to bring it to the front, then drag again.'],
				changed: ['拖放后目标窗口或标题发生变化，已停止插入。请重新选择稿件。', 'The target window or title changed. Select the document again.'],
				duplicate: ['检测到多个同名 Word 窗口，请确认目标稿件后重试。', 'Several Word windows have the same title. Check the target and retry.'],
				processes: ['检测到多个独立 Word 进程，无法确认活动稿件。', 'Multiple Word processes were detected. Cannot confirm the active document.'],
				expired: ['本次拖放已超时。请确认 Word 已就绪后重试。', 'The drop timed out. Retry when Word is ready.'],
				unknown: ['无法读取 Word 窗口信息，请确认文档可编辑后重试。', 'Cannot read the Word window. Check that the document is editable and retry.'],
			};
			const [zh, en] = hints[this.win32.dropFailure] ?? hints.unknown;
			this.notifyHint(tLocale(zh, en));
		}
		else if (result === 'busy') this.notifyHint(tLocale(
			'Word 正在处理另一项引用操作，请稍候再试。',
			'Word is processing another citation. Please try again shortly.',
		));
		else if (result === 'field-conflict') this.notifyHint(tLocale(
			'光标位于无法编辑的域中，请将光标移到正文后重试。',
			'The cursor is in a field that cannot be edited. Move it to the document body and retry.',
		));
		else if (result === 'invalid-selection') this.notifyHint(tLocale(
			'所选文献不可用或已发生变化，请重新选择后重试。',
			'The selected items are unavailable or have changed. Select them again and retry.',
		));
		else if (result === 'unavailable') this.notifyHint(tLocale(
			'无法连接 Word 引用服务，请确认文档已打开且 Zotero Word 插件可用。',
			'Could not connect to Word citation integration. Check the document and Zotero Word add-in.',
		));
		else if (result === 'uncertain-write') this.notifyHint(tLocale(
			'Word 可能已写入引文，重试前请检查光标处的引文。',
			'Word may have written the citation. Check the citation at the cursor before retrying.',
		));
	}

	insertItems(
		items: readonly any[] | (() => Promise<readonly any[]>), onInserted?: (sessionID: string) => void, owner?: Window,
	): Promise<WordInsertResult> {
		return this.runInsert(items, false, onInserted, undefined, owner);
	}

	cancelDrags(): void {
		this.dragGeneration++;
		this.activeDrags.clear();
		this.win32.clearLastDroppedWordTarget();
	}

	disposeAll(): void {
		this.generation++;
		this.cancelDrags();
		for (const [win, timer] of this.pendingTimers.entries()) {
			try { win.clearTimeout?.(timer); } catch { /* ignore */ }
		}
		this.pendingTimers.clear();
		for (const disposer of this.windowDisposers.values()) disposer();
		this.windowDisposers.clear();
	}

	private notifyHint(message: string): void {
		try {
			const pw = new (globalThis as any).Zotero.ProgressWindow();
			pw.changeHeadline(tLocale('Zotero BridgeFlow · Word 引用', 'Zotero BridgeFlow · Word Cite'));
			pw.addDescription(message);
			pw.show();
			pw.startCloseTimer(4000);
		} catch { /* headless safe */ }
	}
}
