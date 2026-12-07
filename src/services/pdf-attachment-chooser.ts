import { tLocale } from '../kernel/locale.ts';
import type { ResolvedPdfAttachment } from './pdf-attachment-utils.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const CHOOSER_ID = 'zbf-pdf-copy-chooser';

export function showPdfCopyToast(
	doc: Document | null | undefined,
	ok: boolean,
	filename?: string,
	reason?: string,
): void {
	try {
		const PW = (globalThis as any).Zotero?.ProgressWindow;
		if (typeof PW !== 'function') return;
		const win = new PW({ closeOnClick: true });
		win.changeHeadline(tLocale('BridgeFlow 复制 PDF', 'BridgeFlow Copy PDF', doc));
		if (ok) {
			win.addDescription(
				filename
					? tLocale(`已复制 PDF 文件到剪贴板：${filename}`, `Copied PDF file to clipboard: ${filename}`, doc)
					: tLocale('已复制 PDF 文件到剪贴板', 'Copied PDF file to clipboard', doc),
			);
		} else {
			const msg = reason === 'no-pdf'
				? tLocale('未找到可用的 PDF 附件', 'No PDF attachment found', doc)
				: reason === 'missing-file'
					? tLocale('本地 PDF 文件不存在或尚未下载', 'Local PDF file is missing or not downloaded', doc)
					: tLocale('无法将 PDF 文件写入剪贴板', 'Unable to copy PDF file to clipboard', doc);
			win.addDescription(msg);
		}
		win.show();
		win.startCloseTimer(2400);
	} catch { /* ignore */ }
}

export function choosePdfAttachmentDialog(
	win: Window | null | undefined,
	attachments: readonly ResolvedPdfAttachment[],
): Promise<ResolvedPdfAttachment | null> {
	const doc = win?.document;
	if (!doc || !doc.documentElement || !attachments.length) {
		return Promise.resolve(attachments[0] ?? null);
	}
	doc.getElementById?.(CHOOSER_ID)?.remove?.();

	return new Promise((resolve) => {
		let settled = false;
		const finish = (choice: ResolvedPdfAttachment | null) => {
			if (settled) return;
			settled = true;
			doc.removeEventListener('keydown', onKey, true);
			backdrop.remove();
			resolve(choice);
		};
		const onKey = (ev: Event) => {
			const ke = ev as KeyboardEvent;
			if (ke.key === 'Escape') {
				ke.preventDefault();
				ke.stopPropagation();
				finish(null);
			}
		};

		const backdrop = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		backdrop.id = CHOOSER_ID;
		backdrop.style.cssText = 'position:fixed;inset:0;z-index:2147483640;background:rgba(15,23,42,0.34);display:flex;align-items:center;justify-content:center;padding:16px;';

		const card = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		card.style.cssText = 'width:min(420px,92vw);max-height:70vh;display:flex;flex-direction:column;gap:10px;background:var(--material-background,#fff);color:var(--fill-primary,#0f172a);border:1px solid var(--fill-quinary,rgba(15,23,42,0.14));border-radius:12px;padding:14px 16px;box-shadow:0 18px 42px rgba(15,23,42,0.22);font-family:system-ui,"Microsoft YaHei UI",sans-serif;';

		const title = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		title.style.cssText = 'font-size:14px;font-weight:600;';
		title.textContent = tLocale('选择要复制的 PDF 附件', 'Choose PDF Attachment to Copy', doc);

		const list = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		list.style.cssText = 'display:flex;flex-direction:column;gap:6px;overflow-y:auto;max-height:48vh;';

		attachments.forEach((att, idx) => {
			const btn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
			btn.type = 'button';
			btn.style.cssText = 'text-align:left;padding:8px 10px;border-radius:8px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.12));background:var(--material-sidepane,rgba(248,250,252,0.9));color:inherit;cursor:pointer;display:flex;flex-direction:column;gap:2px;';
			const name = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
			name.style.cssText = 'font-size:13px;font-weight:500;word-break:break-word;';
			name.textContent = att.title || att.filename || `PDF ${idx + 1}`;
			btn.appendChild(name);
			if (att.filename && att.filename !== att.title) {
				const sub = doc.createElementNS(HTML_NS, 'span') as HTMLElement;
				sub.style.cssText = 'font-size:12px;opacity:0.72;word-break:break-all;';
				sub.textContent = att.filename;
				btn.appendChild(sub);
			}
			btn.addEventListener('click', () => finish(att));
			list.appendChild(btn);
		});

		const footer = doc.createElementNS(HTML_NS, 'div') as HTMLElement;
		footer.style.cssText = 'display:flex;justify-content:flex-end;';
		const cancelBtn = doc.createElementNS(HTML_NS, 'button') as HTMLButtonElement;
		cancelBtn.type = 'button';
		cancelBtn.style.cssText = 'padding:5px 12px;border-radius:6px;border:1px solid var(--fill-quinary,rgba(15,23,42,0.16));background:transparent;color:inherit;font-size:12.5px;cursor:pointer;';
		cancelBtn.textContent = tLocale('取消', 'Cancel', doc);
		cancelBtn.addEventListener('click', () => finish(null));
		footer.appendChild(cancelBtn);

		card.append(title, list, footer);
		backdrop.appendChild(card);
		backdrop.addEventListener('click', (ev) => {
			if (ev.target === backdrop) finish(null);
		});
		doc.addEventListener('keydown', onKey, true);
		doc.documentElement.appendChild(backdrop);
	});
}
