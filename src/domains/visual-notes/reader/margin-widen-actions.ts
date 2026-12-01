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
	const isObjStm = /ObjStm|object streams?/i.test(reason);
	const detail = isObjStm
		? (zh
			? '该 PDF 使用压缩对象流，当前无法无损加宽；请换用未压缩导出本或手工留白。'
			: 'This PDF uses compressed object streams and cannot be widened losslessly. Try an uncompressed export.')
		: (reason
			? (zh ? `生成失败：${reason}` : `Failed: ${reason}`)
			: (zh ? '生成宽页边 PDF 失败' : 'Failed to create widened-margin PDF'));
	notifyWidenResult(detail);
	return false;
}
