import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { isItemWritable } from '../../../services/item-resolution.ts';
import {
	readItemRemarkWithFallback,
	resolveParentItemID,
	writeItemRemarkWithSync,
	type VisualNotesDataSource,
} from '../data-source.ts';

const BRIEF_NOTE_ROW_ID = 'bridgeflow-brief-note';
const BRIEF_NOTE_ROW_SELECTOR = `.meta-row[data-custom-row-id="${BRIEF_NOTE_ROW_ID}"]`;
const LIVE_INPUT_DEBOUNCE_MS = 80;

interface InfoBoxHostElement extends Element {
	item?: unknown;
}

interface ValueBearingElement extends Element {
	value?: string;
}

interface PendingLiveEdit {
	item: unknown;
	itemID: number;
	value: string;
	originalValue: string;
	liveWritten: boolean;
}

interface WindowHookEntry {
	doc: Document;
	onInput: (ev: Event) => void;
	onKeyDown: (ev: Event) => void;
	onCompositionStart: (ev: Event) => void;
	onCompositionEnd: (ev: Event) => void;
	onFocusIn: (ev: Event) => void;
	onFocusOut: (ev: Event) => void;
}

export class InfoBriefNoteController {
	private readonly kernel: PluginKernel;
	private dataSource?: VisualNotesDataSource;
	private registeredRowID = '';
	private readonly onUpdated: (affectedIDs?: readonly number[], liveTyping?: boolean) => void;
	private readonly attachedWindows = new Map<Window, WindowHookEntry>();
	private liveTimer: ReturnType<typeof setTimeout> | null = null;
	private pendingEdit: PendingLiveEdit | null = null;
	private activeEditingItemID = 0;
	private sessionOriginalValue = '';
	private sessionItem: unknown = null;
	private sessionCancelled = false;
	private composing = false;

	constructor(kernel: PluginKernel, onUpdated: (affectedIDs?: readonly number[], liveTyping?: boolean) => void) {
		this.kernel = kernel;
		this.onUpdated = onUpdated;
	}

	setDataSource(source?: VisualNotesDataSource): void {
		this.dataSource = source;
	}

	isEditingItem(itemID?: number): boolean {
		if (this.activeEditingItemID <= 0) return false;
		if (itemID === undefined) return true;
		return this.activeEditingItemID === itemID;
	}

	register(): boolean {
		if (this.registeredRowID) return true;
		const zotero = (globalThis as unknown as {
			Zotero?: {
				ItemPaneManager?: { registerInfoRow?: (opts: Record<string, unknown>) => unknown };
				getMainWindows?: () => Window[];
			};
		}).Zotero;
		const manager = zotero?.ItemPaneManager;
		if (typeof manager?.registerInfoRow !== 'function') return false;

		try {
			const rowID = manager.registerInfoRow({
				rowID: BRIEF_NOTE_ROW_ID,
				pluginID: this.kernel.info.id,
				label: { l10nID: 'zbf-info-brief-note-label' },
				position: 'start',
				multiline: true,
				nowrap: false,
				editable: true,
				onGetData: ({ item }: { item?: unknown }) => readItemRemarkWithFallback(item, this.dataSource),
				onSetData: ({ item, value }: { item?: unknown; value?: string }) => {
					if (!item) return;
					this.clearTimers();
					this.pendingEdit = null;
					this.activeEditingItemID = 0;
					this.sessionItem = null;
					this.sessionCancelled = false;
					this.composing = false;
					const syncExtra = this.shouldSyncExtra();
					writeItemRemarkWithSync(item, String(value ?? ''), syncExtra, this.dataSource);
					const targetID = resolveParentItemID(item);
					this.refresh();
					this.onUpdated(targetID > 0 ? [targetID] : undefined, false);
				},
				onItemChange: ({ item, setEnabled, setEditable }: {
					item?: { id?: number; deleted?: boolean; isRegularItem?: () => boolean; isAttachment?: () => boolean };
					setEnabled?: (v: boolean) => void;
					setEditable?: (v: boolean) => void;
				}) => {
					const nextID = resolveParentItemID(item);
					if (this.pendingEdit && this.pendingEdit.itemID !== nextID) {
						this.flushPendingEdit(true);
					}
					const valid = Boolean(item && !item.deleted && (item.isRegularItem?.() || item.isAttachment?.()));
					setEnabled?.(valid);
					setEditable?.(Boolean(valid && (this.dataSource ? true : isItemWritable(item))));
				},
			});
			if (typeof rowID === 'string' && rowID) {
				this.registeredRowID = rowID;
				for (const win of zotero?.getMainWindows?.() || []) this.attachWindow(win);
				return true;
			}
		} catch { /* ignore */ }
		return false;
	}

	attachWindow(win: Window | null | undefined): void {
		if (!this.registeredRowID || !win?.document || this.attachedWindows.has(win)) return;
		const doc = win.document;
		if (typeof doc.addEventListener !== 'function') return;
		const onInput = (ev: Event) => {
			if (this.composing || (ev as { isComposing?: boolean }).isComposing) return;
			this.handleLiveInput(ev, win);
		};
		const onKeyDown = (ev: Event) => {
			const ke = ev as KeyboardEvent;
			if (ke.key !== 'Escape' || this.composing || ke.isComposing) return;
			if (!this.findBriefNoteRow(ev.target)) return;
			this.sessionCancelled = true;
			this.revertActiveEdit();
		};
		const onCompositionStart = (ev: Event) => {
			if (!this.findBriefNoteRow(ev.target)) return;
			this.composing = true;
		};
		const onCompositionEnd = (ev: Event) => {
			if (!this.findBriefNoteRow(ev.target)) return;
			this.composing = false;
			this.handleLiveInput(ev, win);
		};
		const onFocusIn = (ev: Event) => {
			const row = this.findBriefNoteRow(ev.target);
			if (!row) return;
			const item = this.resolveItemForRow(row, win);
			const itemID = resolveParentItemID(item);
			if (this.pendingEdit && this.pendingEdit.itemID !== itemID) {
				this.flushPendingEdit(true);
			}
			this.activeEditingItemID = itemID;
			this.sessionItem = item;
			this.sessionOriginalValue = item ? readItemRemarkWithFallback(item, this.dataSource) : '';
			this.sessionCancelled = false;
		};
		const onFocusOut = (ev: Event) => {
			const row = this.findBriefNoteRow(ev.target);
			if (!row) return;
			this.composing = false;
			const related = (ev as FocusEvent).relatedTarget as Node | null | undefined;
			if (related && typeof row.contains === 'function' && row.contains(related)) return;
			const cancelled = this.sessionCancelled || this.isRowCancelled(row);
			this.activeEditingItemID = 0;
			if (cancelled) {
				this.revertActiveEdit();
				this.sessionCancelled = false;
				this.sessionItem = null;
				return;
			}
			this.flushPendingEdit(true);
			this.sessionItem = null;
		};
		doc.addEventListener('input', onInput, true);
		doc.addEventListener('keydown', onKeyDown, true);
		doc.addEventListener('compositionstart', onCompositionStart, true);
		doc.addEventListener('compositionend', onCompositionEnd, true);
		doc.addEventListener('focusin', onFocusIn, true);
		doc.addEventListener('focusout', onFocusOut, true);
		this.attachedWindows.set(win, { doc, onInput, onKeyDown, onCompositionStart, onCompositionEnd, onFocusIn, onFocusOut });
	}

	detachWindow(win: Window | null | undefined): void {
		if (!win) return;
		const entry = this.attachedWindows.get(win);
		if (!entry) return;
		this.attachedWindows.delete(win);
		try {
			entry.doc.removeEventListener('input', entry.onInput, true);
			entry.doc.removeEventListener('keydown', entry.onKeyDown, true);
			entry.doc.removeEventListener('compositionstart', entry.onCompositionStart, true);
			entry.doc.removeEventListener('compositionend', entry.onCompositionEnd, true);
			entry.doc.removeEventListener('focusin', entry.onFocusIn, true);
			entry.doc.removeEventListener('focusout', entry.onFocusOut, true);
		} catch { /* ignore */ }
	}

	unregister(): void {
		const hadPending = Boolean(this.pendingEdit);
		this.flushPendingEdit(true);
		if (hadPending) {
			void this.dataSource?.persistRemarks?.().catch(() => false);
		}
		this.clearTimers();
		this.activeEditingItemID = 0;
		this.sessionItem = null;
		this.sessionCancelled = false;
		this.composing = false;
		for (const win of [...this.attachedWindows.keys()]) this.detachWindow(win);
		if (!this.registeredRowID) return;
		const id = this.registeredRowID;
		this.registeredRowID = '';
		try {
			(globalThis as unknown as { Zotero?: { ItemPaneManager?: { unregisterInfoRow?: (rowID: string) => void } } })
				.Zotero?.ItemPaneManager?.unregisterInfoRow?.(id);
		} catch { /* ignore */ }
	}

	refresh(affectedIDs?: Iterable<number>): void {
		if (!this.registeredRowID) return;
		if (this.activeEditingItemID > 0) {
			if (!affectedIDs) return;
			for (const id of affectedIDs) {
				if (Number(id) === this.activeEditingItemID) return;
			}
		}
		try {
			(globalThis as unknown as { Zotero?: { ItemPaneManager?: { refreshInfoRow?: (rowID: string) => void } } })
				.Zotero?.ItemPaneManager?.refreshInfoRow?.(this.registeredRowID);
		} catch { /* ignore */ }
	}

	private shouldSyncExtra(): boolean {
		// When Workspace dataSource is unavailable, fall back to Extra so edits are never silently discarded.
		if (!this.dataSource) return true;
		return Boolean(this.kernel.prefs.get('workspace.syncRemarkToExtra'));
	}

	private findBriefNoteRow(target: EventTarget | null): Element | null {
		const el = target as Element | null;
		if (!el || typeof el.closest !== 'function') return null;
		return el.closest(BRIEF_NOTE_ROW_SELECTOR);
	}

	private isRowCancelled(row: Element): boolean {
		const customVal = typeof row.querySelector === 'function' ? row.querySelector('.custom-row-value') : null;
		return Boolean(customVal && typeof customVal.hasAttribute === 'function' && customVal.hasAttribute('cancelled'));
	}

	private resolveItemForRow(row: Element, win: Window): unknown {
		const infoBox = typeof row.closest === 'function' ? (row.closest('info-box') as InfoBoxHostElement | null) : null;
		if (infoBox?.item) return infoBox.item;
		const pane = (win as { ZoteroPane?: { getSelectedItems?: () => unknown[] } }).ZoteroPane;
		return pane?.getSelectedItems?.()?.[0] ?? null;
	}

	private extractLiveValue(target: EventTarget | null, row: Element): string {
		const el = target as ValueBearingElement | null;
		if (typeof el?.value === 'string') return el.value;
		const customVal = typeof row.querySelector === 'function'
			? (row.querySelector('.custom-row-value') as ValueBearingElement | null)
			: null;
		return typeof customVal?.value === 'string' ? customVal.value : '';
	}

	private handleLiveInput(ev: Event, win: Window): void {
		const row = this.findBriefNoteRow(ev.target);
		if (!row) return;
		const item = this.resolveItemForRow(row, win);
		const itemID = resolveParentItemID(item);
		if (!item || itemID <= 0) return;
		if (this.pendingEdit && this.pendingEdit.itemID !== itemID) {
			this.flushPendingEdit(true);
		}
		const value = this.extractLiveValue(ev.target, row);
		const originalValue = this.pendingEdit?.itemID === itemID
			? this.pendingEdit.originalValue
			: (this.activeEditingItemID === itemID ? this.sessionOriginalValue : readItemRemarkWithFallback(item, this.dataSource));
		this.activeEditingItemID = itemID;
		this.sessionItem = item;
		this.sessionCancelled = false;
		this.pendingEdit = {
			item,
			itemID,
			value,
			originalValue,
			liveWritten: this.pendingEdit?.itemID === itemID ? this.pendingEdit.liveWritten : false,
		};
		if (this.liveTimer !== null) clearTimeout(this.liveTimer);
		this.liveTimer = setTimeout(() => {
			this.liveTimer = null;
			this.flushLiveMemoryUpdate();
		}, LIVE_INPUT_DEBOUNCE_MS);
	}

	private revertActiveEdit(): void {
		this.clearTimers();
		const pending = this.pendingEdit;
		this.pendingEdit = null;
		if (pending && pending.liveWritten) {
			writeItemRemarkWithSync(pending.item, pending.originalValue, false, this.dataSource);
			this.onUpdated([pending.itemID], false);
		} else if (!pending && this.sessionItem && this.activeEditingItemID > 0) {
			const current = readItemRemarkWithFallback(this.sessionItem, this.dataSource);
			if (current !== this.sessionOriginalValue) {
				writeItemRemarkWithSync(this.sessionItem, this.sessionOriginalValue, false, this.dataSource);
				this.onUpdated([this.activeEditingItemID], false);
			}
		}
	}

	private flushLiveMemoryUpdate(): void {
		const pending = this.pendingEdit;
		if (!pending || this.sessionCancelled) return;
		// Live phase updates memory + local brief-notes.json + targeted row redraw ONLY.
		// Extra (item.saveTx) is deferred until blur/switch so Zotero's info-box._forceRenderAll()
		// never steals focus or resets the cursor mid-typing.
		if (this.dataSource) {
			writeItemRemarkWithSync(pending.item, pending.value, false, this.dataSource);
			pending.liveWritten = true;
			this.onUpdated([pending.itemID], true);
		}
	}

	private flushPendingEdit(syncExtraNow: boolean): void {
		this.clearTimers();
		const pending = this.pendingEdit;
		if (!pending) return;
		this.pendingEdit = null;
		const syncExtra = syncExtraNow && this.shouldSyncExtra();
		writeItemRemarkWithSync(pending.item, pending.value, syncExtra, this.dataSource);
		this.onUpdated([pending.itemID], this.activeEditingItemID === pending.itemID);
	}

	private clearTimers(): void {
		if (this.liveTimer !== null) { clearTimeout(this.liveTimer); this.liveTimer = null; }
	}
}
