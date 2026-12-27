import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../kernel/locale.ts';
import type { Disposable } from '../../kernel/types.ts';
import { getAnnotationLinkIndex } from '../../services/annotations/annotation-link-index.ts';
import {
	appendLinkToComment,
	formatAnnotationLinkMarkdown,
} from '../../services/annotations/annotation-link-parser.ts';
import { getLastOpenedAttachmentStore } from '../../services/annotations/pdf-margin-generator.ts';
import { appendEvidenceActions } from './evidence-actions.ts';
import { scanPendingReaders } from '../../services/host/host-queries.ts';
import {
	extractAnnotationNormalizedRect, getReaderPdfSurface, installLastOpenedPdfHook,
	resolveContextMenuAnnotationItem, resolveGroupIdForLibrary, updateNativeAnnotation,
} from '../../services/host/reader-margin-adapter.ts';
import type { MarginAnnotationItem } from '../../services/annotations/margin-layout.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import type { CslFormattingEngine } from '../../services/csl-engine.ts';
import { copyQuoteWithCitation } from '../../services/quote-citation.ts';
import type { VisualNotesDataSource } from '../../services/shared-reading-notes.ts';
import { FigurePinManager, pinAnnotationAsFloatingCard } from './figure-pin-window.ts';
import { ReaderMarginSession } from './margin-session.ts';
import { MarginToolbar } from './margin-toolbar.ts';
import { runGenerateWidenedPdf } from './margin-widen-actions.ts';
import { ReaderMinimapController } from './reader-minimap.ts';

export class ReaderMarginController {
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly csl?: CslFormattingEngine;
	private readonly sessions = new Map<object, ReaderMarginSession>();
	private readonly minimaps = new Map<object, ReaderMinimapController>();
	private readonly toolbar = new MarginToolbar(
		reader => this.toggleForReader(reader), err => this.kernel.logger.error('pdf-reader:margin-toolbar', err),
	);
	private readonly figurePins = new FigurePinManager();
	private readonly pendingReaders = new Set<object>();
	private readonly disposables: Disposable[] = [];
	private dataSource?: VisualNotesDataSource;
	private active = false;
	private lastCopiedLinkMd = '';

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService, csl?: CslFormattingEngine) {
		this.kernel = kernel; this.clipboard = clipboard; this.csl = csl;
	}
	setDataSource(source?: VisualNotesDataSource): void { this.dataSource = source; }
	isEnabled(): boolean { return Boolean(this.kernel.prefs.get('visualNotes.marginComments.enable')); }
	private isRememberLastPdfEnabled(): boolean {
		return Boolean(this.kernel.prefs.get('visualNotes.marginNotes.enable'))
			&& Boolean(this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf'));
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		void getAnnotationLinkIndex().load();
		void getLastOpenedAttachmentStore().load();
		this.disposables.push(
			installLastOpenedPdfHook(
				this.kernel.runtime,
				() => this.active && this.isRememberLastPdfEnabled(),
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
		this.toolbar.clear();
		while (this.disposables.length) {
			try { this.disposables.pop()?.(); } catch { /* ignore */ }
		}
		this.pendingReaders.clear();
		for (const session of this.sessions.values()) session.dispose();
		this.sessions.clear();
		for (const mm of this.minimaps.values()) mm.dispose();
		this.minimaps.clear();
		this.figurePins.dispose();
		void getAnnotationLinkIndex().persistNow().catch(() => {});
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
			this.toolbar.clear();
			for (const session of this.sessions.values()) session.dispose();
			this.sessions.clear();
		}
		if (!marginOn && !minimapOn && !this.isRememberLastPdfEnabled()) {
			this.pendingReaders.clear();
			return;
		}
		this.scanReaders();
		for (const [reader, session] of this.sessions.entries()) {
			session.scheduleRender(true);
			this.toolbar.setVisible(reader, session.isVisible());
		}
		for (const mm of this.minimaps.values()) mm.refreshFromReader();
	}

	toggleForReader(reader: any): boolean {
		if (this.active && this.isEnabled() && !this.sessions.has(reader)) this.scanReaders();
		const session = this.sessions.get(reader);
		if (!session) return false;
		const next = !session.isVisible();
		session.setVisible(next);
		this.toolbar.setVisible(reader, next);
		return next;
	}
	private registerReaderEvents(): void {
		const readerApi = (globalThis as any).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;

		const onToolbar = (event: any) => {
			const reader = event?.reader;
			if (!this.active || !this.isEnabled() || !reader || (reader.type && reader.type !== 'pdf')) return;
			if (event.doc && typeof event.append === 'function') {
				this.toolbar.mount(reader, event.doc, this.sessions.get(reader)?.isVisible() ?? true, event.append);
			}
		};

		const onContextMenu = (event: any) => {
			if (!this.active || typeof event?.append !== 'function') return;
			const rawIds: unknown[] = Array.isArray(event?.params?.ids) ? event.params.ids : [];
			if (rawIds.length !== 1) return;
			const ann = resolveContextMenuAnnotationItem(rawIds[0], event.reader);
			if (!ann || ann.deleted) return;
			const annID = Number(ann.id);
			const zh = isChineseLocale();
			appendEvidenceActions(this.kernel, event, ann, zh);
			if (this.isEnabled()) {
				event.append({
					label: zh ? '在页边显示 / 编辑评注' : 'Show / Edit Comment in Margin',
					onCommand: () => {
						const r = event?.reader;
						const session = r ? this.sessions.get(r) : null;
						if (session) this.toolbar.setVisible(r, true);
						session?.focusAnnotationForEdit(String(ann.key || ''));
					},
				});
			}

			if (this.kernel.prefs.get('visualNotes.annotationLinks.enable')) {
				const att = ann.parentItem;
				const attKey = String(att?.key || '').toUpperCase();
				const parsedPos = extractAnnotationNormalizedRect(ann);
				const page = parsedPos ? parsedPos.pageIndex + 1 : (Number(ann.annotationPageLabel) || 1);
				const groupID = resolveGroupIdForLibrary(att?.libraryID ?? ann?.libraryID);
				const md = formatAnnotationLinkMarkdown({
					itemKey: attKey, annotationKey: String(ann.key || ''), page, groupID, label: `P.${ann.annotationPageLabel || page}`,
				});
				event.append({
					label: zh ? '复制批注互链（zotero://）' : 'Copy Annotation Link (zotero://)',
					onCommand: () => this.copyLink(md),
				});
				if (this.lastCopiedLinkMd && annID > 0) {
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
							void pinAnnotationAsFloatingCard(surface.primaryDoc, ann, hint, this.figurePins);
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

		const onViewContextMenu = (event: any) => {
			if (!this.active || typeof event?.append !== 'function' || !event?.reader || event.reader.type !== 'pdf') return;
			const zotero = (globalThis as any).Zotero;
			const att = Number(event.reader.itemID) > 0 ? zotero?.Items?.get?.(Number(event.reader.itemID)) : null;
			const zh = isChineseLocale();
			if (this.isEnabled()) {
				event.append({
					label: zh ? 'BridgeFlow：显示 / 隐藏页边批注' : 'BridgeFlow: Toggle Margin Comments',
					onCommand: () => { this.toggleForReader(event.reader); },
				});
			}
			if (att && this.kernel.prefs.get('visualNotes.marginNotes.enable')) {
				event.append({
					label: zh ? 'BridgeFlow：生成加宽留白版 PDF（*.margin.pdf）' : 'BridgeFlow: Generate Widened Margin PDF (*.margin.pdf)',
					onCommand: () => { void this.runGenerateWidenedPdf(att); },
				});
			}
		};

		try {
			readerApi.registerEventListener('renderToolbar', onToolbar, this.kernel.info.id);
			readerApi.registerEventListener('createAnnotationContextMenu', onContextMenu, this.kernel.info.id);
			readerApi.registerEventListener('createViewContextMenu', onViewContextMenu, this.kernel.info.id);
			this.disposables.push(() => {
				try { readerApi.unregisterEventListener?.('renderToolbar', onToolbar); } catch { /* ignore */ }
				try { readerApi.unregisterEventListener?.('createAnnotationContextMenu', onContextMenu); } catch { /* ignore */ }
				try { readerApi.unregisterEventListener?.('createViewContextMenu', onViewContextMenu); } catch { /* ignore */ }
			});
		} catch { /* ignore */ }
	}

	private registerNotifier(): void {
		const sub = this.kernel.notifier.subscribe(['tab', 'item'], ({ event, type, ids, extraData }) => {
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
					const extra = extraData as Record<string, { readonly key?: string } | undefined> | undefined;
					for (const rawID of ids || []) {
						const extraKey = extra?.[String(rawID)]?.key ?? extra?.[Number(rawID)]?.key;
						const key = String(extraKey || zotero?.Items?.get?.(Number(rawID))?.key || '').trim();
						if (key) linkIndex.removeAnnotation(key);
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
		const rememberOn = this.isRememberLastPdfEnabled();
		if (!marginOn && !minimapOn && !rememberOn) return;
		scanPendingReaders(
			this.pendingReaders,
			() => this.active && (this.isEnabled() || Boolean(this.kernel.prefs.get('visualNotes.minimap.enable')) || this.isRememberLastPdfEnabled()),
			(doc) => Boolean(doc?.body),
			(reader, doc) => {
				if (reader.type && reader.type !== 'pdf') return;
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
				this.toolbar.mount(reader, doc, this.sessions.get(reader)?.isVisible() ?? true);
				if (this.sessions.has(reader)) {
					this.sessions.get(reader)?.scheduleRender();
					return;
				}
				const session = new ReaderMarginSession(this.kernel, reader, {
					onPinAnnotation: (item) => this.pinMarginItem(reader, item),
					onCopyAnnotationLink: (md) => this.copyLink(md),
					onCopyQuoteCitation: (item, md) => copyQuoteWithCitation({
						itemOrID: surface?.parentItemID || surface?.attachmentID || 0, quoteText: item.text,
						commentText: item.comment, pageLabel: item.pageLabel, markdownMode: md, csl: this.csl, clipboard: this.clipboard,
					}).then((r) => r.ok),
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
				this.toolbar.remove(reader);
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

	private async pinMarginItem(reader: any, item: MarginAnnotationItem): Promise<boolean> {
		if (!this.kernel.prefs.get('visualNotes.figurePin.enable')) return false;
		const surface = getReaderPdfSurface(reader);
		if (!surface) return false;
		const hostAnn = item.id > 0 ? (globalThis as any).Zotero?.Items?.get?.(item.id) : null;
		const ann = hostAnn || {
			key: item.key,
			annotationType: item.type,
			annotationPageLabel: item.pageLabel,
			annotationColor: item.color,
			annotationText: item.text,
			annotationComment: item.comment,
			annotationPosition: { pageIndex: item.pageIndex },
			parentItemID: surface.attachmentID,
		};
		return pinAnnotationAsFloatingCard(surface.primaryDoc, ann, `${item.colorLabel} · P.${item.pageLabel}`, this.figurePins);
	}

	async runGenerateWidenedPdf(attachmentItem: any): Promise<boolean> {
		return runGenerateWidenedPdf(attachmentItem, {
			rightPercent: Number(this.kernel.prefs.get('visualNotes.marginNotes.rightPercent') ?? 38),
			copyAnnotations: Boolean(this.kernel.prefs.get('visualNotes.marginNotes.copyAnnotations')),
		});
	}
}
