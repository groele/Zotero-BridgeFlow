import type { TypedEventBus } from '../kernel/event-bus.ts';
import type { CitationCopiedPayload } from '../kernel/types.ts';
import type { CslFormattingEngine } from './csl-engine.ts';
import { sanitizeCitationHtml } from './html-sanitizer.ts';
import { deduplicateRegularItems, isItemTrashedOrDeleted } from './item-resolution.ts';
import { choosePdfAttachmentDialog, showPdfCopyToast } from './pdf-attachment-chooser.ts';
import { resolvePdfAttachments, type ResolvedPdfAttachment } from './pdf-attachment-utils.ts';

export interface ClipboardCopyOptions {
	readonly styleID?: string;
	readonly asCitation?: boolean;
	readonly plainOnly?: boolean;
	readonly source: CitationCopiedPayload['source'];
}

export interface CopyPdfAttachmentOptions {
	readonly win?: Window | null;
	readonly showToast?: boolean;
	readonly chooseAttachment?: (attachments: readonly ResolvedPdfAttachment[]) => Promise<ResolvedPdfAttachment | null>;
}

export interface CopyPdfAttachmentResult {
	readonly ok: boolean;
	readonly filename?: string;
	readonly reason?: 'no-pdf' | 'missing-file' | 'cancelled' | 'clipboard-error';
}

/**
 * Unified Fail-Closed XPCOM clipboard writer shared across ViewFlow preview,
 * TabFlow context menus, and Spotlight quick-copy actions.
 */
export class UnifiedClipboardService {
	private readonly csl: CslFormattingEngine;
	private readonly bus: TypedEventBus;

	constructor(csl: CslFormattingEngine, bus: TypedEventBus) {
		this.csl = csl;
		this.bus = bus;
	}

	writePayload(html: string, text: string, plainOnly = false): boolean {
		const cleanText = String(text || '').trim();
		const rawHtml = plainOnly ? '' : String(html || '');
		const mainDoc = (globalThis as any).Zotero?.getMainWindow?.()?.document ?? null;
		const hasParser = Boolean(mainDoc?.defaultView?.DOMParser || (globalThis as any).DOMParser);
		const cleanHtml = rawHtml
			? (hasParser
				? sanitizeCitationHtml(mainDoc, rawHtml)
				: rawHtml.replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '').replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ''))
			: '';
		if (!cleanText && !cleanHtml) return false;

		const hostCc = (globalThis as any).Cc;
		const hostCi = (globalThis as any).Ci;
		if (hostCc && hostCi) {
			try {
				const transferable = hostCc['@mozilla.org/widget/transferable;1'].createInstance(hostCi.nsITransferable);
				transferable.init?.(null);
				if (cleanHtml) {
					const htmlStr = hostCc['@mozilla.org/supports-string;1'].createInstance(hostCi.nsISupportsString);
					htmlStr.data = cleanHtml;
					transferable.addDataFlavor('text/html');
					transferable.setTransferData('text/html', htmlStr, cleanHtml.length * 2);
				}
				if (cleanText) {
					const textStr = hostCc['@mozilla.org/supports-string;1'].createInstance(hostCi.nsISupportsString);
					textStr.data = cleanText;
					transferable.addDataFlavor('text/plain');
					transferable.setTransferData('text/plain', textStr, cleanText.length * 2);
				}
				const clipboard = hostCc['@mozilla.org/widget/clipboard;1'].getService(hostCi.nsIClipboard);
				clipboard.setData(transferable, null, hostCi.nsIClipboard.kGlobalClipboard);
				return true;
			} catch {
				// Fall through to Zotero clipboard helper below
			}
		}

		// Headless/browser fallback
		const clipHelper = (globalThis as any).Zotero?.Utilities?.Internal?.copyTextToClipboard;
		if (cleanText && typeof clipHelper === 'function') {
			try { clipHelper(cleanText); return true; } catch { return false; }
		}
		return false;
	}

	async copyItems(rawItems: readonly any[], options: ClipboardCopyOptions): Promise<boolean> {
		const { items } = deduplicateRegularItems(rawItems);
		if (!items.length) return false;
		try {
			const formatted = await this.csl.formatItems(items, {
				styleID: options.styleID,
				asCitation: options.asCitation,
			});
			if (!formatted.text && !formatted.html) return false;
			const ok = this.writePayload(formatted.html, formatted.text, Boolean(options.plainOnly));
			if (ok) {
				this.emitCopied(items, formatted.styleID, formatted.html, formatted.text, options.source, Boolean(options.asCitation));
			}
			return ok;
		} catch {
			return false;
		}
	}

	copyRendered(
		rawItems: readonly any[],
		payload: { html: string; text: string; styleID: string },
		options: { asCitation?: boolean; plainOnly?: boolean; source: CitationCopiedPayload['source'] },
	): boolean {
		const { items } = deduplicateRegularItems(rawItems);
		if (!items.length || (!payload.text && !payload.html)) return false;
		const ok = this.writePayload(payload.html, payload.text, Boolean(options.plainOnly));
		if (ok) {
			this.emitCopied(items, payload.styleID, payload.html, payload.text, options.source, Boolean(options.asCitation));
		}
		return ok;
	}

	private emitCopied(
		items: readonly any[],
		styleID: string,
		html: string,
		text: string,
		source: CitationCopiedPayload['source'],
		asCitation: boolean,
	): void {
		const rawText = text.trim();
		const canRecord = !asCitation || (rawText.length >= 8 && !/^\[?\d+(?:[,\s\u2010-\u2015-]+\d+)*\]?$/.test(rawText));
		if (!canRecord) return;
		this.bus.emit('citation:copied', {
			itemIDs: items.map((it) => Number(it.id || 0)).filter((n) => n > 0),
			styleID,
			html,
			text,
			source,
		});
	}

	copyFileToClipboard(filePath: string): boolean {
		const cleanPath = String(filePath || '').trim();
		if (!cleanPath) return false;
		const zotero = (globalThis as any).Zotero;
		const hostCc = (globalThis as any).Cc;
		const hostCi = (globalThis as any).Ci;
		if (!hostCc || !hostCi) return false;
		try {
			const nsFile = zotero?.File?.pathToFile?.(cleanPath);
			if (!nsFile || (typeof nsFile.exists === 'function' && !nsFile.exists())) return false;
			const transferable = hostCc['@mozilla.org/widget/transferable;1'].createInstance(hostCi.nsITransferable);
			transferable.init?.(null);
			transferable.addDataFlavor('application/x-moz-file');
			transferable.setTransferData('application/x-moz-file', nsFile);
			const clipboard = hostCc['@mozilla.org/widget/clipboard;1'].getService(hostCi.nsIClipboard);
			clipboard.setData(transferable, null, hostCi.nsIClipboard.kGlobalClipboard);
			return true;
		} catch {
			return false;
		}
	}

	async copyPdfAttachment(
		itemOrID: any,
		options: CopyPdfAttachmentOptions = {},
	): Promise<CopyPdfAttachmentResult> {
		const hostItems = (globalThis as any).Zotero?.Items;
		const rawItem = typeof itemOrID === 'number'
			? (hostItems?.get?.(itemOrID) || await hostItems?.getAsync?.(itemOrID)?.catch(() => null))
			: itemOrID;
		const win = options.win ?? (globalThis as any).Zotero?.getMainWindow?.() ?? null;
		const doc = win?.document ?? null;
		const notify = (res: CopyPdfAttachmentResult): CopyPdfAttachmentResult => {
			if (options.showToast && res.reason !== 'cancelled') {
				showPdfCopyToast(doc, res.ok, res.filename, res.reason);
			}
			return res;
		};

		if (!rawItem || isItemTrashedOrDeleted(rawItem)) {
			return notify({ ok: false, reason: 'no-pdf' });
		}

		let chosen: ResolvedPdfAttachment | null = null;
		if (rawItem.isPDFAttachment?.()) {
			chosen = {
				item: rawItem,
				id: Number(rawItem.id || 0),
				title: String(rawItem.getField?.('title') || rawItem.attachmentFilename || 'PDF'),
				filename: String(rawItem.attachmentFilename || ''),
			};
		} else {
			const pdfs = await resolvePdfAttachments(rawItem);
			if (!pdfs.length) return notify({ ok: false, reason: 'no-pdf' });
			if (pdfs.length === 1) {
				chosen = pdfs[0];
			} else {
				const chooser = options.chooseAttachment ?? ((list) => choosePdfAttachmentDialog(win, list));
				chosen = await chooser(pdfs);
				if (!chosen) return { ok: false, reason: 'cancelled' };
			}
		}

		const att = chosen.item;
		const exists = typeof att.fileExists === 'function' ? await att.fileExists().catch(() => false) : true;
		if (!exists) return notify({ ok: false, filename: chosen.filename, reason: 'missing-file' });

		const filePath = typeof att.getFilePathAsync === 'function'
			? await att.getFilePathAsync().catch(() => '')
			: String(att.getFilePath?.() || '');
		if (!filePath) return notify({ ok: false, filename: chosen.filename, reason: 'missing-file' });

		const ok = this.copyFileToClipboard(filePath);
		return notify({
			ok,
			filename: chosen.filename || chosen.title,
			reason: ok ? undefined : 'clipboard-error',
		});
	}
}
