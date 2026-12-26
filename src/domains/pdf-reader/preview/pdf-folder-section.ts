import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { createFilePane } from './pdf-folder-view.ts';
import type { Disposable } from '../../../kernel/types.ts';
import { resolveBestFileAttachment, revealItemAttachmentInFilesystem } from '../../../services/item-resolution.ts';
import { normalizePanePosition } from '../../../services/pane-positioner.ts';
import type { ServiceContainer } from '../../../services/service-container.ts';
import { resolveAllPdfAttachments, type PdfAttachmentEntry } from './pdf-renderer.ts';

export function displayAttachmentName(raw: string): string {
	return raw.replace(/(?:%[a-f\d]{2})+/gi, (encoded) => {
		try { return decodeURIComponent(encoded); } catch { return encoded; }
	});
}

interface FolderPaneState extends ReturnType<typeof createFilePane> {
	selection: number;
	body: HTMLElement;
	controller: AbortController;
	refreshRevision: number;
	refreshPending?: boolean;
	lastEnabled?: boolean;
	lastAttKey?: string;
	lastRefreshedAt?: number;
	item: any | null;
	selectedAttachment: any | null;
	entries: PdfAttachmentEntry[];
	setSectionSummary?: (summary: string) => void;
}

type ItemPaneSidenav = Element & { container?: { item?: any } };
const FOLDER_ICON = 'item-pane-sidenav .btn[data-l10n-id="zbf-pane-pdf-folder-sidenav"]';

function folderActionTarget(event: Event): Element | undefined {
	return event.composedPath?.().find((node): node is Element =>
		(node as Element).matches?.(FOLDER_ICON) === true,
	);
}

export class PdfFolderSectionController {
	private unregisterFn: Disposable | null = null;
	private readonly states = new Map<HTMLElement, FolderPaneState>();
	private readonly listeners = new Map<Document, AbortController>();
	private readonly openingFolders = new WeakSet<Window>();

	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;

	constructor(kernel: PluginKernel, services: ServiceContainer) {
		this.kernel = kernel;
		this.services = services;
	}

	register(): void {
		if (this.unregisterFn) return;
		const icon = `${this.kernel.info.rootURI}assets/pdf-folder.svg`;
		const reg = this.services.itemPanes.register({
			paneID: 'bridgeflow-pdf-folder',
			pluginID: this.kernel.info.id,
			header: { l10nID: 'zbf-pane-pdf-folder-header', icon },
			sidenav: { l10nID: 'zbf-pane-pdf-folder-sidenav', icon, orderable: true },
			onInit: ({ doc, body, item, setEnabled, setSectionSummary }: { doc?: Document; body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.initBody(doc || body.ownerDocument!, body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
			},
			onDestroy: ({ doc, body }: { doc?: Document; body: HTMLElement }) => {
				this.onDestroy(doc || body.ownerDocument, body);
			},
			onItemChange: ({ body, item, setEnabled, setSectionSummary }: { body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.updateState(body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
				return this.kernel.prefs.get('inspector.pdfFolder.enable') && Boolean(item);
			},
			onRender: ({ body, item, setEnabled, setSectionSummary }: { body: HTMLElement; item?: any; setEnabled?: (v: boolean) => void; setSectionSummary?: (s: string) => void }) => {
				this.updateState(body, item, setEnabled, setSectionSummary);
				this.services.panePositions.observeAndQueue(body);
			},
		});
		this.unregisterFn = reg.dispose;
		if (reg.sectionID) {
			this.services.panePositions.setTarget('pdf-folder', {
				sectionID: reg.sectionID,
				getPosition: () => normalizePanePosition(this.kernel.prefs.get('inspector.pdfFolder.position'), 'zotero-editpane-related'),
			});
		}
	}

	async revealAttachmentFolder(item: any, fallbackWin?: Window | null): Promise<boolean> {
		return revealItemAttachmentInFilesystem(item, {
			openMode: this.kernel.prefs.get('inspector.pdfFolder.openMode'),
			win: fallbackWin,
		});
	}

	unregister(): void {
		this.services.panePositions.setTarget('pdf-folder', null);
		for (const state of this.states.values()) state.controller.abort();
		for (const controller of this.listeners.values()) controller.abort();
		this.listeners.clear();
		this.unregisterFn?.();
		this.unregisterFn = null;
		this.states.clear();
	}

	private initBody(doc: Document | null, body: HTMLElement, item?: any, setEnabled?: (v: boolean) => void, setSectionSummary?: (s: string) => void): void {
		const win = doc?.defaultView;
		if (!doc || !win) return;
		(win as any).MozXULElement?.insertFTLIfNeeded?.('zotero-bridgeflow.ftl');
		let controller = this.listeners.get(doc);
		if (!controller) {
			controller = new (win as Window & typeof globalThis).AbortController();
			this.listeners.set(doc, controller);
			this.bindFolderActions(doc, win, controller.signal);
		}

		body.textContent = '';
		const view = createFilePane(doc);
		const { wrap, selectEl, btn, copy } = view;
		this.states.get(body)?.controller.abort();
		const panelController = new win.AbortController();
		const st: FolderPaneState = { body, controller: panelController, refreshRevision: 0, item: null, selectedAttachment: null, entries: [], ...view, selection: 0, setSectionSummary };
		copy.addEventListener('click', () => {
			if (!copy.disabled) void this.copySelected(st);
		}, { signal: panelController.signal });
		btn.addEventListener('click', () => {
			if (!btn.disabled) this.openFolder(st.selectedAttachment, win);
		}, { signal: panelController.signal });
		selectEl.addEventListener('change', () => {
			const hit = st.entries.find((e) => String(e.id) === selectEl.value);
			if (hit) {
				this.selectFile(st, hit.attachment, hit.title);
				try {
					const CustomEv = (win as any)?.CustomEvent || CustomEvent;
					doc.dispatchEvent?.(new CustomEv('zbf:pdf-folder-attachment-selected', {
						detail: { attachmentID: hit.id, owner: body.closest?.('item-details') || null },
					}));
				} catch { /* ignore */ }
			}
		}, { signal: panelController.signal });
		doc.addEventListener('zbf:pdf-attachment-selected', ((ev: CustomEvent) => {
			const owner = body.closest?.('item-details') || null;
			if (ev?.detail?.owner && owner && ev.detail.owner !== owner) return;
			const attID = Number(ev?.detail?.attachmentID || 0);
			if (!attID || !st.entries.length) return;
			const hit = st.entries.find((e) => e.id === attID);
			if (hit && st.selectedAttachment !== hit.attachment) {
				this.selectFile(st, hit.attachment, hit.title);
			}
		}) as EventListener, { signal: panelController.signal });

		body.append(wrap);
		this.states.set(body, st);
		this.updateState(body, item, setEnabled, setSectionSummary);
	}

	private bindFolderActions(doc: Document, win: Window, signal: AbortSignal): void {
		const options = { capture: true, signal };
		let pressed: Element | undefined;
		let keyed: Element | undefined;
		doc.addEventListener('pointerdown', (event: PointerEvent) => {
			keyed = undefined;
			pressed = event.isTrusted && event.button === 0 ? folderActionTarget(event) : undefined;
		}, options);
		doc.addEventListener('pointercancel', () => { pressed = undefined; }, options);
		doc.addEventListener('keydown', (event: KeyboardEvent) => {
			pressed = undefined;
			keyed = event.isTrusted && !event.repeat && (event.key === 'Enter' || event.key === ' ')
				? folderActionTarget(event) : undefined;
		}, options);
		doc.addEventListener('click', (event: MouseEvent) => {
			const target = folderActionTarget(event);
			const activated = target && (!event.isTrusted || (event.detail === 0 ? keyed : pressed) === target);
			keyed = pressed = undefined;
			if (!activated || event.button !== 0 || event.detail > 1) return;
			if (!this.kernel.prefs.get('inspector.pdfFolder.enable')) return;

			const sidenav = target.closest('item-pane-sidenav') as ItemPaneSidenav | null;
			const item = sidenav?.container?.item ?? (win as any).ZoteroPane?.getSelectedItems?.()?.[0];
			const state = [...this.states.values()].find((s) => s.body.ownerDocument === doc && s.item === item);
			this.openFolder(state?.selectedAttachment ?? item, win);
		}, options);
	}

	private openFolder(item: any, win: Window): void {
		if (!item || this.openingFolders.has(win) || !this.kernel.prefs.get('inspector.pdfFolder.enable')) return;
		this.openingFolders.add(win);
		void this.revealAttachmentFolder(item, win)
			.then((ok) => {
				if (ok) return;
				for (const st of this.states.values()) {
					if (st.body.ownerDocument === win.document && st.selectedAttachment === item) {
						this.feedback(st, 'missing');
					}
				}
			})
			.catch((error) => this.kernel.logger.error('pdf-folder', error))
			.finally(() => this.openingFolders.delete(win));
	}

	private onDestroy(doc: Document | null, body: HTMLElement): void {
		this.states.get(body)?.controller.abort();
		this.states.delete(body);
		if (!doc || [...this.states.keys()].some((other) => other.ownerDocument === doc)) return;
		this.listeners.get(doc)?.abort();
		this.listeners.delete(doc);
	}

	private updateState(body: HTMLElement, item: any, setEnabled?: (v: boolean) => void, setSectionSummary?: (s: string) => void): void {
		const enabled = this.kernel.prefs.get('inspector.pdfFolder.enable') && Boolean(item);
		setEnabled?.(enabled);
		const st = this.states.get(body);
		if (!st) return;
		if (setSectionSummary) st.setSectionSummary = setSectionSummary;
		if (!enabled) st.setSectionSummary?.('');
		const targetItem = enabled ? item : null;
		const attKey = targetItem ? String((targetItem.parentItem?.getAttachments?.() || targetItem.getAttachments?.() || []).join(',')) : '';
		const now = Date.now();
		if (
			st.lastEnabled === enabled &&
			st.item === targetItem &&
			st.lastAttKey === attKey &&
			(st.refreshPending || !targetItem || (st.lastRefreshedAt && now - st.lastRefreshedAt < 1500))
		) {
			return;
		}
		const previousID = st.item === item ? st.selectedAttachment?.id : null;
		st.lastEnabled = enabled;
		st.lastAttKey = attKey;
		st.item = targetItem;
		st.refreshPending = true;
		const revision = ++st.refreshRevision;
		st.btn.disabled = st.copy.disabled = st.selectEl.disabled = true;
		st.selectedAttachment = null;
		st.selection++;
		this.feedback(st);
		st.setSectionSummary?.('');
		void Promise.resolve().then(() => {
			if (this.states.get(body) === st && revision === st.refreshRevision) {
				st.refreshPending = false;
				st.lastRefreshedAt = Date.now();
				void this.refreshMeta(st, revision, previousID);
			}
		});
	}

	private async refreshMeta(st: FolderPaneState, revision: number, previousID: unknown): Promise<void> {
		const item = st.item;
		st.actions.hidden = st.picker.hidden = st.selectEl.hidden = true;
		st.selectEl.textContent = '';
		st.entries = [];
		st.selectedAttachment = null;
		st.meta.textContent = '';
		st.meta.removeAttribute('title');
		st.selectEl.removeAttribute('title');
		st.meta.removeAttribute('data-l10n-id');
		if (!item) return;
		const entries = await resolveAllPdfAttachments(item).catch(() => []);
		const att = entries[0]?.attachment || await this.resolveFileAttachment(item).catch(() => null);
		if (this.states.get(st.body) !== st || st.refreshRevision !== revision) return;
		if (!att) {
			st.meta.setAttribute('data-l10n-id', 'zbf-pdf-folder-unavailable');
			return;
		}
		st.entries = entries;
		const doc = st.body.ownerDocument;
		if (doc && entries.length > 1) {
			entries.forEach((entry, idx) => {
				const opt = doc.createElementNS('http://www.w3.org/1999/xhtml', 'option') as HTMLOptionElement;
				opt.value = String(entry.id);
				const compact = displayAttachmentName(entry.shortLabel || entry.title);
				opt.textContent = `${idx + 1}. ${compact}`;
				opt.title = `${idx + 1}. ${displayAttachmentName(entry.fullTitle || entry.title)}`;
				st.selectEl.append(opt);
			});
			const directID = Number(item?.id) || 0;
			const initial = entries.find((e) => e.id === previousID) || entries.find((e) => e.id === directID) || entries[0];
			this.selectFile(st, initial.attachment, initial.title);
		} else {
			this.selectFile(st, att);
		}
	}

	private feedback(st: FolderPaneState, key?: string): void {
		st.status.textContent = '';
		if (key) st.status.setAttribute('data-l10n-id', 'zbf-pdf-folder-' + key);
		else st.status.removeAttribute('data-l10n-id');
	}

	private selectFile(st: FolderPaneState, att: any, fallback = ''): void {
		st.selectedAttachment = att;
		st.selection++;
		this.feedback(st);
		const name = displayAttachmentName(String(att.attachmentFilename || fallback || att.getField?.('title') || 'PDF'));
		st.meta.title = st.meta.textContent = st.selectEl.title = name;
		const multiple = st.entries.length > 1;
		st.picker.hidden = st.selectEl.hidden = st.selectEl.disabled = !multiple;
		if (multiple) {
			st.selectEl.value = String(att.id);
			st.count.textContent = (st.selectEl.selectedIndex + 1) + ' / ' + st.entries.length;
		}
		st.setSectionSummary?.(multiple ? st.entries.length + ' · ' + name : name);
		st.actions.hidden = st.btn.disabled = st.copy.disabled = false;
	}

	private async copySelected(st: FolderPaneState): Promise<void> {
		const att = st.selectedAttachment;
		if (!att || st.copy.disabled || !this.kernel.prefs.get('inspector.pdfFolder.enable')) return;
		const token = st.selection;
		const current = () => token === st.selection && !st.controller.signal.aborted && this.kernel.prefs.get('inspector.pdfFolder.enable');
		st.copy.disabled = true;
		this.feedback(st);
		try {
			const path = await (att.getFilePathAsync?.() ?? att.getFilePath?.());
			if (!current()) return;
			if (!path || att.deleted || (typeof att.fileExists === 'function' && !await att.fileExists())) {
				if (current()) this.feedback(st, 'missing');
				return;
			}
			if (!current()) return;
			const ok = this.services.clipboard.copyFileToClipboard(path);
			this.feedback(st, ok ? 'copied' : 'failed');
		} catch {
			if (current()) this.feedback(st, 'failed');
		} finally {
			if (current()) st.copy.disabled = false;
		}
	}

	private async resolveFileAttachment(item: any): Promise<any | null> {
		return resolveBestFileAttachment(item);
	}
}
