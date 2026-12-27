import type { Evidence } from '../store/research-data.ts';
import type { Panel } from './panel.ts';

type Translate = (zh: string, en: string) => string;

export function sourceLabel(row: Evidence) {
	return [row.title, row.filename, row.figure, row.page && 'p. ' + row.page, row.pageLabel && '[' + row.pageLabel + ']',
		row.item, row.attachment, row.annotation].filter(Boolean).join(' · ');
}

export function legacy(row: Evidence) {
	return row.interpretation === undefined && !row.figureNote && !!row.excerpt;
}

export function csv(rows: Evidence[], personal = false, figureNotes = true) {
	if (!rows.length) return '';
	const escape = (text = '') => '"' + (/^(?:[\s\t\r]*[=+@-]|[\t\r])/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
	const publicKeys = ['project', 'item', 'title', 'attachment', 'filename', 'page', 'pageLabel', 'annotation', 'capturedAt', 'figure'] as const;
	const extra = ['interpretation', 'field', 'value', 'unit', 'source', 'claim', 'relation', 'reviewer', 'section', 'document'] as const;
	const header = [...publicKeys, 'excerpt', 'legacyMixedNotes', 'figureNotes', ...(personal ? extra : [])];
	return [header.join(','), ...rows.map(row => {
		const values = [
			...publicKeys.map(k => row[k]),
			row.interpretation !== undefined ? row.excerpt : '',
			legacy(row) ? personal ? row.excerpt : '[omitted]' : '',
			row.figureNote && figureNotes ? row.excerpt : '',
			...(personal ? extra.map(k => row[k]) : []),
		];
		return values.map(escape).join(',');
	})].join('\r\n');
}

function clean(text: string) {
	return text.replace(/[\r\n]+/g, ' ').replace(/([\\*_[\]<>])/g, '\\$1');
}

export function evidenceMarkdown(rows: Evidence[], personal: boolean, t: Translate) {
	const lines: string[] = [];
	for (const row of rows) {
		lines.push('### ' + clean(sourceLabel(row)));
		if (row.interpretation !== undefined) {
			if (row.excerpt) lines.push('> ' + clean(row.excerpt));
			if (personal && row.interpretation) lines.push('**' + t('我的解读', 'My interpretation') + '**  ' + clean(row.interpretation));
		} else if (legacy(row)) {
			lines.push('**' + t('历史摘录与评注', 'Legacy mixed excerpt and notes') + '**  ' + (personal ? clean(row.excerpt) : t('已省略', 'Omitted')));
		} else if (personal && row.figureNote && row.excerpt) lines.push('**' + t('图表评注', 'Figure notes') + '**  ' + clean(row.excerpt));
		if (personal) {
			const notes = [row.claim, row.relation, row.section, row.reviewer, row.field, row.value, row.unit, row.source].filter(Boolean);
			if (notes.length) lines.push('**' + t('研究记录', 'Research notes') + '**  ' + clean(notes.join(' · ')));
		}
		lines.push('');
	}
	return lines.join('\n');
}

export function personalOption(ui: Panel, bar: HTMLElement) {
	const label = ui.el('label', bar);
	label.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:13px';
	const box = ui.el('input', label);
	box.type = 'checkbox';
	box.checked = false;
	ui.el('span', label, ui.t('包含我的解读、研究记录及历史混合摘录', 'Include my interpretation, research notes and legacy mixed excerpts'));
	return box;
}

export function matrixExports(ui: Panel, bar: HTMLElement, rows: Evidence[]) {
	const win = ui.dialog.ownerDocument.defaultView;
	if (!win) return;
	const box = personalOption(ui, bar);
	const download = (text: string, ext: string, mime: string) => {
		const url = win.URL.createObjectURL(new win.Blob([text], { type: mime + ';charset=utf-8' }));
		const link = ui.el('a', bar);
		link.href = url;
		link.download = 'BridgeFlow-evidence.' + ext;
		link.click();
		link.remove();
		win.setTimeout(() => win.URL.revokeObjectURL(url), 30000);
	};
	ui.button(bar, ui.t('导出 CSV', 'Export CSV'), () => download('\uFEFF' + csv(rows, box.checked, box.checked), 'csv', 'text/csv'));
	ui.button(bar, ui.t('导出 Markdown', 'Export Markdown'), () => download(evidenceMarkdown(rows, box.checked, ui.t), 'md', 'text/markdown'));
}
