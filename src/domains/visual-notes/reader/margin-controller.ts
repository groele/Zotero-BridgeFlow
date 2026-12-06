import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../../kernel/locale.ts';
import type { Disposable } from '../../../kernel/types.ts';
import { getAnnotationLinkIndex } from '../../../services/annotations/annotation-link-index.ts';
import {
	appendLinkToComment,
	formatAnnotationLinkMarkdown,
} from '../../../services/annotations/annotation-link-parser.ts';
import { getLastOpenedAttachmentStore } from '../../../services/annotations/pdf-margin-generator.ts';
import { scanPendingReaders } from '../../../services/host/host-queries.ts';
import {
	extractAnnotationNormalizedRect, getReaderPdfSurface, installLastOpenedPdfHook,
	resolveContextMenuAnnotationItem, resolveGroupIdForLibrary, syncMarginToolbarButton, updateNativeAnnotation,
} from '../../../services/host/reader-margin-adapter.ts';
import type { MarginAnnotationItem } from '../../../services/annotations/margin-layout.ts';
import type { UnifiedClipboardService } from '../../../services/clipboard-service.ts';
import type { CslFormattingEngine } from '../../../services/csl-engine.ts';
import { copyQuoteWithCitation } from '../../../services/quote-citation.ts';
import type { VisualNotesDataSource } from '../data-source.ts';
import { FigurePinManager, pinAnnotationAsFloatingCard } from './figure-pin-window.ts';
import { ReaderMarginSession } from './margin-session.ts';
import { buildMarginToolbarButton } from './margin-styles.ts';
import { runGenerateWidenedPdf } from './margin-widen-actions.ts';
import { ReaderMinimapController } from './reader-minimap.ts';

export class ReaderMarginController {
	private readonly kernel: PluginKernel;
	private readonly clipboard?: UnifiedClipboardService;
	private readonly csl?: CslFormattingEngine;
	private readonly sessions = new Map<object, ReaderMarginSession>();
	private readonly minimaps = new Map<object, ReaderMinimapController>();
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
			for (const [reader, session] of this.sessions.entries()) {
				session.dispose();
				syncMarginToolbarButton(reader, false, false);
			}
			this.sessions.clear();
		}
		if (!marginOn && !minimapOn && !this.kernel.prefs.get('visualNotes.marginNotes.rememberLastPdf')) {
			this.pendingReaders.clear();
			return;
		}
		this.scanReaders();
		for (const [reader, session] of this.sessions.entries()) {
			session.scheduleRender(true);
			syncMarginToolbarButton(reader, true, session.isVisible());
		}
		for (const mm of this.minimaps.values()) mm.refreshFromReader();
	}

	toggleForReader(reader: any): boolean {
		const session = this.sessions.get(reader);
		if (!session) return false;
		const next = !session.isVisible();
		session.setVisible(next);
		syncMarginToolbarButton(reader, this.isEnabled(), next);
		return next;
	}

	private registerReaderEvents(): void {
		const readerApi = (globalThis as any).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;

		const onToolbar = (event: any) => {
			if (!this.active || !this.isEnabled() || typeof event?.append !== 'function' || !event?.doc) return;
			const zh = isChineseLocale(event.doc);
			const session = event.reader ? this.sessions.get(event.reader) : null;
			const initialVisible = session ? session.isVisible() : this.isEnabled();
			const tip = zh ? 'BridgeFlow：显示 / 隐藏页边批注' : 'BridgeFlow: Toggle Margin Comments';
			const btn = buildMarginToolbarButton(event.doc, initialVisible, tip, (el) => {
				if (!event.reader) return;
				const visible = this.toggleForReader(event.reader);
				el.className = visible ? 'toolbar-button active' : 'toolbar-button';
			});
			event.append(btn);
		};

		const onContextMenu = (event: any) => {
			if (!this.active || typeof event?.append !== 'function') return;
			const rawIds: unknown[] = Array.isArray(event?.params?.ids) ? event.params.ids : [];
			if (rawIds.length !== 1) return;
			const ann = resolveContextMenuAnnotationItem(rawIds[0], event.reader);
			if (!ann || ann.deleted) return;
			const annID = Number(ann.id);
			const zh = isChineseLocale();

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
			if (!att || !this.kernel.prefs.get('visualNotes.marginNotes.enable')) return;
			const zh = isChineseLocale();
			event.append(
				{
					label: zh ? 'BridgeFlow：显示 / 隐藏页边批注' : 'BridgeFlow: Toggle Margin Comments',
					onCommand: () => { this.toggleForReader(event.reader); },
				},
				{
					label: zh ? 'BridgeFlow：生成加宽留白版 PDF（*.margin.pdf）' : 'BridgeFlow: Generate Widened Margin PDF (*.margin.pdf)',
					onCommand: () => { void this.runGenerateWidenedPdf(att); },
				},
			);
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
