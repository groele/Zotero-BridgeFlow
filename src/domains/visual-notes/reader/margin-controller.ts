import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import type { Disposable } from '../../../kernel/types.ts';
import { getAnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import {
	appendLinkToComment,
	formatAnnotationLinkMarkdown,
} from '../../../services/annotations/annotation-link-parser.ts';
import {
	createWidenedMarginAttachment,
	getLastOpenedAttachmentStore,
} from '../../../services/annotations/pdf-margin-generator.ts';
import {
	openAttachmentReaderTab,
	scanPendingReaders,
} from '../../../services/host/host-queries.ts';
import {
	getReaderPdfSurface,
	installLastOpenedPdfHook,
	updateNativeAnnotation,
} from '../../../services/host/reader-margin-adapter.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { VisualNotesDataSource } from '../data-source.ts';
import { FigurePinManager, pinAnnotationAsFloatingCard } from './figure-pin-window.ts';
import { ReaderMarginSession } from './margin-session.ts';
import { ReaderMinimapController } from './reader-minimap.ts';

export class ReaderMarginController {
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly sessions = new Map<object, ReaderMarginSession>();
	private readonly minimaps = new Map<object, ReaderMinimapController>();
	private readonly figurePins = new FigurePinManager();
	private readonly pendingReaders = new Set<object>();
	private readonly disposables: Disposable[] = [];
	private dataSource?: VisualNotesDataSource;
	private active = false;
	private lastCopiedLinkMd = '';

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService) {
		this.kernel = kernel;
		this.clipboard = clipboard;
	}

	setDataSource(source?: VisualNotesDataSource): void {
		this.dataSource = source;
	}

	isEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.marginComments.enable'));
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		void getAnnotationLinkIndex().load();
		void getLastOpenedAttachmentStore().load();
		this.disposables.push(
			installLastOpenedPdfHook(
				this.kernel.runtime,
				() => this.active && Boolean(this.kernel.prefs.get('visualNotes.marginNotes.enable')) && Boolean(this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf')),
				(parentItemID) => getLastOpenedAttachmentStore().getPreferredAttachmentID(parentItemID),
			),
		);
		this.registerReaderEvents();
		this.registerNotifier();
		this.sync();
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		while (this.disposables.length) {
			try { this.disposables.pop()?.(); } catch { /* ignore */ }
		}
		this.pendingReaders.clear();
		for (const session of this.sessions.values()) session.dispose();
		this.sessions.clear();
		for (const mm of this.minimaps.values()) mm.dispose();
		this.minimaps.clear();
		this.figurePins.dispose();
	}

	sync(): void {
		if (!this.active) return;
		const marginOn = this.isEnabled();
		const minimapOn = Boolean(this.kernel.prefs.get('visualNotes.minimap.enable'));
		const pinOn = Boolean(this.kernel.prefs.get('visualNotes.figurePin.enable'));
		if (!minimapOn) {
			for (const mm of this.minimaps.values()) mm.dispose();
			this.minimaps.clear();
		}
		if (!pinOn) {
			this.figurePins.dispose();
		}
		if (!marginOn) {
			for (const session of this.sessions.values()) session.dispose();
			this.sessions.clear();
		}
		if (!marginOn && !minimapOn && !this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf')) {
			this.pendingReaders.clear();
			return;
		}
		this.scanReaders();
		for (const session of this.sessions.values()) session.scheduleRender(true);
		for (const mm of this.minimaps.values()) mm.refreshFromReader();
	}

	toggleForReader(reader: any): boolean {
		const session = this.sessions.get(reader);
		if (!session) return false;
		const next = !session.isVisible();
		session.setVisible(next);
		return next;
	}

	private registerReaderEvents(): void {
		const readerApi = (globalThis as any).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;

		const toolbarIconSvg = 'data:image/svg+xml,' + encodeURIComponent(
			'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="2.2" width="7.2" height="11.6" rx="1.2"/><rect x="10.8" y="3.2" width="3.6" height="4.4" rx="0.9"/><path d="M9 5.4h1.8"/><rect x="10.8" y="9.2" width="3.6" height="3.6" rx="0.9"/></svg>',
		);
		const onToolbar = (event: any) => {
			if (!this.active || !this.isEnabled() || typeof event?.appendImageButton !== 'function') return;
			const zh = Boolean((globalThis as any).Zotero?.locale?.startsWith?.('zh'));
			event.appendImageButton({
				id: 'zbf-margin-comments-toggle',
				src: toolbarIconSvg,
				tooltip: zh ? 'BridgeFlow：显示 / 隐藏页边批注' : 'BridgeFlow: Toggle Margin Comments',
				onCommand: () => {
					const r = event?.reader;
					if (r) this.toggleForReader(r);
				},
			});
		};

		const onContextMenu = (event: any) => {
			if (!this.active || typeof event?.append !== 'function') return;
			const ids: number[] = Array.isArray(event?.params?.ids)
				? event.params.ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
				: [];
			if (ids.length !== 1) return;
			const annID = ids[0];
			const zotero = (globalThis as any).Zotero;
			const ann = zotero?.Items?.get?.(annID);
			if (!ann || ann.deleted) return;
			const zh = Boolean(zotero?.locale?.startsWith?.('zh'));

			if (this.isEnabled()) {
				event.append({
					label: zh ? '在页边显示 / 编辑评注' : 'Show / Edit Comment in Margin',
					onCommand: () => {
						const r = event?.reader;
						const session = r ? this.sessions.get(r) : null;
						session?.focusAnnotationForEdit(String(ann.key || ''));
					},
				});
			}

			if (this.kernel.prefs.get('visualNotes.annotationLinks.enable')) {
				const att = ann.parentItem;
				const attKey = String(att?.key || '').toUpperCase();
				const page = Number(ann.annotationPageLabel) || 1;
				const md = formatAnnotationLinkMarkdown({
					itemKey: attKey,
					annotationKey: String(ann.key || ''),
					page,
					label: `P.${page}`,
				});
				event.append({
					label: zh ? '复制批注互链（zotero://）' : 'Copy Annotation Link (zotero://)',
					onCommand: () => this.copyLink(md),
				});
				if (this.lastCopiedLinkMd) {
					event.append({
						label: zh ? '关联到最近复制的批注' : 'Link to Last Copied Annotation',
						onCommand: () => {
							const next = appendLinkToComment(String(ann.annotationComment || ''), this.lastCopiedLinkMd);
							void updateNativeAnnotation(annID, { comment: next }).then(() => this.sync());
						},
					});
				}
			}

			if (this.kernel.prefs.get('visualNotes.figurePin.enable')) {
				event.append({
					label: zh ? '📌 钉选为悬浮对照窗（图表 / 公式）' : '📌 Pin as Floating Figure / Equation',
					onCommand: () => {
						const surface = event?.reader ? getReaderPdfSurface(event.reader) : null;
						if (surface) {
							const hint = `P.${ann.annotationPageLabel || '?'} · ${surface.filename || 'PDF'}`;
							pinAnnotationAsFloatingCard(surface.primaryDoc, ann, hint, this.figurePins);
						}
					},
				});
			}

			if (this.kernel.prefs.get('visualNotes.marginNotes.enable') && ann.parentItem) {
				event.append({
					label: zh ? '生成加宽留白批注版 PDF（*.margin.pdf）' : 'Generate Widened Margin PDF (*.margin.pdf)',
					onCommand: () => { void this.runGenerateWidenedPdf(ann.parentItem); },
				});
			}
		};

		try {
			readerApi.registerEventListener('renderToolbar', onToolbar, this.kernel.info.id);
			readerApi.registerEventListener('createAnnotationContextMenu', onContextMenu, this.kernel.info.id);
			this.disposables.push(() => {
				try { readerApi.unregisterEventListener?.('renderToolbar', onToolbar); } catch { /* ignore */ }
				try { readerApi.unregisterEventListener?.('createAnnotationContextMenu', onContextMenu); } catch { /* ignore */ }
			});
		} catch { /* ignore */ }
	}

	private registerNotifier(): void {
		const sub = this.kernel.notifier.subscribe(['tab', 'item'], ({ event, type, ids }) => {
			if (!this.active) return;
			if (type === 'tab') {
				if (event === 'add' || event === 'select' || event === 'open') {
					this.scanReaders();
				} else if (event === 'close') {
					this.pruneClosedSessions();
				}
				return;
			}
			if (event === 'add' || event === 'modify' || event === 'delete' || event === 'trash') {
				if (event === 'delete' || event === 'trash') {
					const zotero = (globalThis as any).Zotero;
					const linkIndex = getAnnotationLinkIndex();
					for (const rawID of ids || []) {
						const it = zotero?.Items?.get?.(Number(rawID));
						if (it?.key) linkIndex.removeAnnotation(String(it.key));
					}
				}
				for (const session of this.sessions.values()) session.scheduleRender(true);
				for (const mm of this.minimaps.values()) mm.refreshFromReader();
			}
		});
		this.disposables.push(sub);
	}

	private scanReaders(): void {
		const marginOn = this.isEnabled();
		const minimapOn = Boolean(this.kernel.prefs.get('visualNotes.minimap.enable'));
		const rememberOn = Boolean(this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf'));
		if (!marginOn && !minimapOn && !rememberOn) return;
		scanPendingReaders(
			this.pendingReaders,
			() => this.active && (this.isEnabled() || Boolean(this.kernel.prefs.get('visualNotes.minimap.enable')) || Boolean(this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf'))),
			(doc) => Boolean(doc?.body),
			(reader) => {
				const surface = getReaderPdfSurface(reader);
				if (surface && surface.parentItemID > 0 && rememberOn) {
					getLastOpenedAttachmentStore().record(surface.parentItemID, surface.attachmentID);
				}
				if (minimapOn && !this.minimaps.has(reader)) {
					const mm = new ReaderMinimapController(
						this.kernel,
						reader,
						(itemID) => this.dataSource?.getReadingProgress(itemID) ?? null,
					);
					this.minimaps.set(reader, mm);
					mm.mount();
				} else if (minimapOn) {
					this.minimaps.get(reader)?.refreshFromReader();
				}
				if (!marginOn) return;
				if (this.sessions.has(reader)) {
					this.sessions.get(reader)?.scheduleRender();
					return;
				}
				const session = new ReaderMarginSession(this.kernel, reader, {
					onAppendBriefNote: (parentItemID, line) => this.appendToBriefNote(parentItemID, line),
					onCopyAnnotationLink: (md) => this.copyLink(md),
					onRendered: () => {
						this.minimaps.get(reader)?.refreshFromReader();
					},
				});
				this.sessions.set(reader, session);
				session.mount();
			},
		);
	}

	private pruneClosedSessions(): void {
		for (const [reader, session] of [...this.sessions.entries()]) {
			if (!getReaderPdfSurface(reader)) {
				session.dispose();
				this.sessions.delete(reader);
			}
		}
		for (const [reader, mm] of [...this.minimaps.entries()]) {
			if (!getReaderPdfSurface(reader)) {
				mm.dispose();
				this.minimaps.delete(reader);
			}
		}
		this.figurePins.pruneDisconnected();
	}

	private copyLink(md: string): void {
		this.lastCopiedLinkMd = md;
		if (this.clipboard?.writePayload('', md, true)) return;
		try { (globalThis as any).Zotero?.Utilities?.Internal?.copyTextToClipboard?.(md); } catch { /* ignore */ }
	}

	private appendToBriefNote(parentItemID: number, line: string): void {
		if (!this.dataSource || !(parentItemID > 0) || !line) return;
		const existing = String(this.dataSource.getRemark(parentItemID) || '').trim();
		const next = existing ? `${existing}\n${line}` : line;
		this.dataSource.setRemark(parentItemID, next);
		void this.dataSource.persistRemarks?.();
	}

	async runGenerateWidenedPdf(attachmentItem: any): Promise<boolean> {
		const rightPercent = Number(this.kernel.prefs.get('visualNotes.marginNotes.rightPercent') ?? 38);
		const copyAnns = Boolean(this.kernel.prefs.get('visualNotes.marginNotes.copyAnnotations'));
		const res = await createWidenedMarginAttachment(attachmentItem, { rightPercent }, copyAnns);
		if (res.ok && res.newAttachmentID) {
			if (attachmentItem?.parentItemID > 0) {
				getLastOpenedAttachmentStore().record(Number(attachmentItem.parentItemID), res.newAttachmentID);
			}
			await openAttachmentReaderTab(res.newAttachmentID);
			return true;
		}
		return false;
	}
}
