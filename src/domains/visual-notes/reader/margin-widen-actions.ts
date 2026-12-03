import { isChineseLocale } from '../../../kernel/locale.ts';
import {
	createWidenedMarginAttachment,
	getLastOpenedAttachmentStore,
} from '../../../services/annotations/pdf-margin-generator.ts';
import { openAttachmentReaderTab } from '../../../services/host/host-queries.ts';
import { showHostToast } from '../../../services/host/reader-margin-adapter.ts';

function isZhLocale(): boolean {
	return isChineseLocale();
}

function notifyWidenResult(detail: string): void {
	const zh = isZhLocale();
	showHostToast(zh ? 'BridgeFlow 宽页边 PDF' : 'BridgeFlow Widened-Margin PDF', detail);
}

export async function runGenerateWidenedPdf(
	attachmentItem: any,
	opts: { readonly rightPercent: number; readonly copyAnnotations: boolean },
): Promise<boolean> {
	const zh = isZhLocale();
	const res = await createWidenedMarginAttachment(
		attachmentItem,
		{ rightPercent: opts.rightPercent },
		opts.copyAnnotations,
	);
	if (res.ok && res.newAttachmentID) {
		if (attachmentItem?.parentItemID > 0) {
			getLastOpenedAttachmentStore().record(Number(attachmentItem.parentItemID), res.newAttachmentID);
		}
		await openAttachmentReaderTab(res.newAttachmentID);
		const baseMsg = zh
			? `已生成宽页边副本：${res.filename || '*.margin.pdf'}`
			: `Created widened-margin copy: ${res.filename || '*.margin.pdf'}`;
		const failNote = res.cloneFailures
			? (zh ? `（${res.cloneFailures} 条批注复制失败）` : ` (${res.cloneFailures} annotation(s) failed to copy)`)
			: '';
		notifyWidenResult(baseMsg + failNote);
		return true;
	}
	const reason = String(res.reason || '').trim();
	const isEncrypted = /Encrypted PDF/i.test(reason);
	const isObjStm = /ObjStm|object streams?/i.test(reason);
	const detail = isEncrypted
		? (zh
			? '该 PDF 已加密，请先解除密码保护后再生成宽页边副本。'
			: 'This PDF is encrypted; please decrypt it before widening margins.')
		: isObjStm
			? (zh
				? '该 PDF 的压缩对象流未包含可识别页面尺寸，无法无损加宽。'
				: 'This PDF uses compressed object streams without readable page boxes and cannot be widened losslessly.')
			: (reason
				? (zh ? `生成失败：${reason}` : `Failed: ${reason}`)
				: (zh ? '生成宽页边 PDF 失败' : 'Failed to create widened-margin PDF'));
	notifyWidenResult(detail);
	return false;
}
