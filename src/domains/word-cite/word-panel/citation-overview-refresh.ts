import { OverviewReadError, type ReadFailure } from '../ipc/overview-reader.ts';
import { addIcon } from './citation-overview-icons.ts';

export function createOverviewRefresh(doc: Document, zh: boolean, life: AbortSignal,
	reload: (signal: AbortSignal) => Promise<void>) {
	const t = (cn: string, en: string) => zh ? cn : en;
	const messages: Record<ReadFailure, string> = {
		busy: t('Word 正在处理引文，请稍后重试。', 'Word is busy. Try again shortly.'),
		different: t('请在 Word 中切换到上方稿件，再刷新。', 'Switch to the manuscript shown above in Word and retry.'),
		invalid: t('有引文域无法读取，请在 Word 中检查引文后重试。', 'Check the citation fields in Word and retry.'),
		unavailable: t('无法读取 Word，请确认稿件已打开后重试。', 'Cannot read Word. Open this manuscript and retry.'),
		changed: t('同步期间引文发生变化，请重试。', 'Citations changed during refresh. Try again.'),
		metadata: t('未能读取 Zotero 文献数据，请重试。', 'Cannot read Zotero item data. Try again.'),
		timeout: t('读取超时，请检查 Word 后重试。', 'Read timed out. Check Word and retry.'),
	};
	const ns = 'http://www.w3.org/1999/xhtml';
	const button = doc.createElementNS(ns, 'button') as HTMLButtonElement;
	button.className = 'co-refresh';
	button.type = 'button';
	button.title = t('重新读取此稿件的 Word 引文和 Zotero 条目，不修改稿件', 'Reread Word citations and Zotero items without editing the manuscript');
	const notice = doc.createElementNS(ns, 'output');
	notice.className = 'co-notice co-error';
	notice.setAttribute('role', 'status');
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pending: AbortController | undefined;
	function state(mode: 'idle' | 'busy' | 'done') {
		button.disabled = mode === 'busy';
		button.setAttribute('aria-busy', String(button.disabled));
		button.dataset.state = mode;
		button.textContent = mode === 'busy' ? t('刷新中', 'Refreshing') : mode === 'done' ? t('已刷新', 'Refreshed') : t('重新读取', 'Reread');
		addIcon(button, mode === 'done' ? 'check' : 'refresh');
	}
	state('idle');
	life.addEventListener('abort', () => { clearTimeout(timer); pending?.abort(); }, { once: true });
	button.addEventListener('click', async () => {
		if (pending || life.aborted) return;
		clearTimeout(timer);
		notice.textContent = '';
		state('busy');
		const request = pending = new (doc.defaultView?.AbortController ?? AbortController)();
		try {
			await Promise.race([reload(request.signal), new Promise<never>((_, reject) => {
				timer = setTimeout(() => { request.abort(); reject(new OverviewReadError('timeout')); }, 30000);
			})]);
			if (life.aborted) return;
			clearTimeout(timer);
			state('done');
			timer = setTimeout(() => state('idle'), 1800);
		} catch (error) {
			clearTimeout(timer);
			if (life.aborted) return;
			state('idle');
			notice.textContent = messages[error instanceof OverviewReadError ? error.reason : 'unavailable'];
		} finally { pending = undefined; }
	}, { signal: life });
	return { button, notice };
}
