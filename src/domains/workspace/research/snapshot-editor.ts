import type { Evidence } from '../store/research-data.ts';
import type { Panel } from './panel.ts';
import { checkEvidenceSource, makeEvidence, type Sources } from './sources.ts';

export function prepareSnapshotEditor(ui: Panel, form: HTMLElement, draft: Evidence, api: Sources, signal: AbortSignal) {
	const { t, el, body, button, status } = ui;
	const metadata = el('p', body);
	metadata.className = 'zbf-source-context';
	form.before(metadata);
	const describe = () => {
		const saved = draft.capturedAt && new Date(draft.capturedAt);
		metadata.textContent = [draft.filename, 'PDF p. ' + draft.page,
			draft.pageLabel && draft.pageLabel !== draft.page && t('印刷页 ', 'Printed page ') + draft.pageLabel,
			saved && Number.isFinite(saved.getTime()) && t('采集于 ', 'Saved ') + saved.toLocaleString(),
		].filter(Boolean).join('  ·  ');
	};
	describe();
	form.className = 'zbf-snapshot';
	const extra = el('details', body);
	extra.className = 'zbf-snapshot-details';
	el('summary', extra, t('补充数据、论点与写作信息', 'Data, claims and writing details'));
	const fields = el('article', extra);
	const actions = el('section', body);
	actions.className = 'zbf-snapshot-actions';
	let updated = false;
	const changed = () => updated;
	const initial = { ...draft };
	void checkEvidenceSource(initial, api).then(result => {
		if (signal.aborted || result === 'ok') return;
		if (result !== 'changed') {
			status.textContent = t('原批注或附件失联，已保留快照。', 'Original annotation or PDF unavailable. Snapshot retained.');
			return;
		}
		status.textContent = t('原批注已变化，当前显示保存时的快照。', 'Annotation changed. Showing the original snapshot.');
		const paper = api.find(initial.item), pdf = api.find(initial.attachment), ann = api.find(initial.annotation);
		if (!paper || !pdf || !ann?.annotationText?.trim() || !['highlight', 'underline'].includes(ann.annotationType || '')) return;
		const next = makeEvidence(draft.project, paper, pdf, ann);
		if (!next.page) return;
		const diff = el('details', body);
		form.after(diff);
		diff.className = 'zbf-snapshot-details';
		el('summary', diff, t('对照当前批注', 'Compare current annotation'));
		el('p', diff, 'PDF p. ' + next.page + ' · ' + next.excerpt);
		button(diff, t('使用当前原文，保存后生效', 'Use current text when saved'), () => {
			const field = form.querySelector<HTMLTextAreaElement>('[data-evidence="excerpt"]');
			if (signal.aborted || !field) return;
			updated = true;
			draft.excerpt = field.value = next.excerpt;
			draft.page = next.page;
			draft.pageLabel = next.pageLabel;
			draft.capturedAt = new Date().toISOString();
			describe();
			status.textContent = t('已暂存新原文，解读保持不变。取消可放弃此次更新。', 'New text staged. Your interpretation is unchanged. Cancel to discard.');
			diff.remove();
		});
	}).catch(() => {
		if (!signal.aborted) status.textContent = t('当前无法核对批注。', 'Cannot verify the annotation right now.');
	});
	return { fields, actions, changed };
}
