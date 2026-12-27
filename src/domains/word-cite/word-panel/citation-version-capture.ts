import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { OverviewReadError, readOverviewSnapshot } from '../ipc/overview-reader.ts';
import { projectedSource } from '../ipc/session-record.ts';
import { captureVersion, countsFrom, versionBlock } from './citation-version-model.ts';
import type { Translate } from './citation-version-view.ts';

export function recordingIssue(snap: CitationSnapshotPayload | null, pending: boolean, t: Translate) {
	switch (pending ? 'busy' : versionBlock(snap)) {
		case 'inactive': return t('请先在 Word 中同步稿件。', 'Sync a manuscript in Word first.');
		case 'busy': return t('引文正在同步，请稍后再保存。', 'Wait for citation syncing to finish.');
		case 'broken': return t('请先找回断链引文，再保存版本。', 'Resolve broken citations before saving.');
		case 'delayed': return t('Word 已延迟更新引文，请先更新。', 'Citation updates are delayed. Update them in Word first.');
		case 'invalid': return t('稿件名或引文记录不完整，请重新同步。', 'Manuscript name or citations incomplete. Sync again.');
		default: return '';
	}
}

function sourceOf(snap: CitationSnapshotPayload) {
	const path = projectedSource(snap.byItemID)?.normalize('NFC');
	return path && !path.startsWith('/') ? path.replaceAll('\\', '/').toLowerCase() : path;
}

function captureBaseline(snap: CitationSnapshotPayload) {
	if (versionBlock(snap)) throw new OverviewReadError('invalid');
	try {
		return { session: snap.activeSessionID, name: snap.activeDocumentName, source: sourceOf(snap), counts: countsFrom(snap) };
	} catch { throw new OverviewReadError('invalid'); }
}

// Capture an independent baseline before awaiting the host. The current snapshot may
// be updated in place while Word or Zotero is still resolving the previous request.
function matches(baseline: ReturnType<typeof captureBaseline>, snap: CitationSnapshotPayload): boolean {
	if (versionBlock(snap) || baseline.session !== snap.activeSessionID
		|| baseline.name !== snap.activeDocumentName || baseline.counts.size !== snap.byItemID.size) return false;
	try {
		const source = sourceOf(snap);
		if (source && baseline.source && source !== baseline.source) return false;
		const right = countsFrom(snap);
		for (const [id, count] of baseline.counts) if (right.get(id) !== count) return false;
		return true;
	} catch { return false; }
}

export function sameCitationCounts(a: CitationSnapshotPayload, b: CitationSnapshotPayload): boolean {
	try { return matches(captureBaseline(a), b); }
	catch { return false; }
}

class ItemReadTimeout extends Error {}

// Settle the caller immediately on cancellation even for non-interruptible host reads.
// The pending operation remains observed, so a late rejection cannot escape the panel.
async function bounded<T>(ctrl: AbortController, timeout: Error, run: () => Promise<T>): Promise<T> {
	const { signal } = ctrl;
	signal.throwIfAborted();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let abort: () => void = () => {};
	try {
		return await new Promise<T>((resolve, reject) => {
			abort = () => reject(signal.reason);
			signal.addEventListener('abort', abort, { once: true });
			timer = setTimeout(() => { reject(timeout); ctrl.abort(); }, 30_000);
			run().then(resolve, reject);
		});
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', abort);
	}
}

// An optional direct read checks the synchronized list. Neither path updates Word fields.
export async function prepareVersion(snap: CitationSnapshotPayload, label: string, verify: boolean,
	ctrl: AbortController, read = readOverviewSnapshot) {
	ctrl.signal.throwIfAborted();
	const baseline = captureBaseline(snap);
	if (verify) {
		try {
			const fresh = await bounded(ctrl, new OverviewReadError('timeout'), () => read(snap, ctrl.signal));
			ctrl.signal.throwIfAborted();
			if (!matches(baseline, fresh) || !matches(baseline, snap)) throw new OverviewReadError('changed');
		} catch (error) {
			if (error instanceof OverviewReadError || ctrl.signal.aborted) throw error;
			throw new OverviewReadError('unavailable');
		}
	}
	const saved = await bounded(ctrl, new ItemReadTimeout(), () => captureVersion(snap, label, ctrl.signal));
	ctrl.signal.throwIfAborted();
	if (!matches(baseline, snap)) throw new OverviewReadError('changed');
	return saved;
}

export function versionError(error: unknown, t: Translate) {
	if (error instanceof ItemReadTimeout) {
		return t('读取 Zotero 条目超时。未保存版本。', 'Zotero item read timed out. Version not saved.');
	}
	if (error instanceof OverviewReadError) {
		switch (error.reason) {
			case 'changed': return t('Word 引文与同步记录不一致。请重新同步再保存。', 'Word citations differ from the synced record. Sync and retry.');
			case 'different': return t('当前 Word 会话不同，请切回对应稿件。', 'Switch Word to the matching manuscript.');
			case 'busy': return t('Word 正忙，请稍后重试。', 'Word is busy. Retry shortly.');
			case 'timeout': return t('读取 Word 超时。未保存版本。', 'Word read timed out. Version not saved.');
			default: return t('无法核对 Word 引文，请检查稿件和引文域。', 'Could not verify Word citations. Check the manuscript and its citation fields.');
		}
	}
	if (error instanceof Error && /capacity reached|file too large/.test(error.message)) {
		return t('已达版本容量上限，请先移除不再需要的版本。', 'Archive full. Remove an unneeded version first.');
	}
	return t('操作未确认，请重新展开面板并检查记录和存储目录。', 'Operation unconfirmed. Reopen the panel and check records and storage.');
}
