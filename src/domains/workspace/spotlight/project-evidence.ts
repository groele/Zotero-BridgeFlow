import { tLocale } from '../../../kernel/locale.ts';
import type { UnifiedPrefService } from '../../../kernel/pref-service.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import { stripItemTitleMarkup } from '../../../services/item-resolution.ts';
import { getPdfAttachmentSortRank } from '../../../services/pdf-attachment-utils.ts';
import { copyQuoteWithCitation } from '../../../services/quote-citation.ts';
import type { ServiceContainer } from '../../../services/service-container.ts';
import { evidenceMatcher, type EvidenceMatch } from '../research/evidence-filter.ts';
import { checkEvidenceSource, sources } from '../research/sources.ts';
import { itemRef, type Evidence } from '../store/research-data.ts';
import type { WorkspaceStateStore } from '../store/state-store.ts';

type Scope = { project: string; query: string };
export type CitationServices = Pick<ServiceContainer, 'csl' | 'clipboard'>;
const commandID = 'cmd:project-evidence';
const projectPrefix = 'evidence-project:';

export function isProjectNavigation(item: SpotlightItemResult): boolean {
	return item.id === commandID || item.id.startsWith(projectPrefix);
}

function matchLabel(doc: Document, field: EvidenceMatch['field']) {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	switch (field) {
		case 'value': return t('记录数值', 'Value');
		case 'excerpt': return t('原文', 'Excerpt');
		case 'title': return t('题名', 'Title');
		case 'field': return t('字段', 'Field');
		case 'figure': return t('图表', 'Figure');
		case 'source': return t('来源', 'Origin');
		case 'filename': return t('文件名', 'Filename');
		case 'page': return t('页码', 'Page');
		case 'record': return t('证据', 'Evidence');
	}
}

function location(row: Evidence) {
	const page = row.page ? 'PDF p. ' + row.page : '';
	const label = row.pageLabel && row.pageLabel !== row.page ? 'p. ' + row.pageLabel : '';
	return [page, label, row.figure].filter(Boolean).join(' · ');
}

/** Window-local scope. Entering via the command restores the last query without saving it to disk. */
export class ProjectEvidenceSearch {
	private readonly scopes = new WeakMap<Window, Scope>();
	private readonly panels = new WeakMap<Window, (query: string) => void>();
	private readonly prefs: UnifiedPrefService;
	private readonly store: WorkspaceStateStore;
	private readonly services?: CitationServices;

	constructor(prefs: UnifiedPrefService, store: WorkspaceStateStore, services?: CitationServices) {
		this.prefs = prefs;
		this.store = store;
		this.services = services;
	}

	enabled() {
		return Boolean(this.prefs.get('modules.workspace.enable') !== false &&
			this.prefs.get('workspace.enableSpotlight') && this.prefs.get('workspace.research.enable')
			&& this.prefs.get('workspace.research.quickFind'));
	}

	attach(win: Window, open: (query: string) => void) {
		this.panels.set(win, open);
		return () => {
			if (this.panels.get(win) !== open) return;
			this.panels.delete(win);
			this.scopes.delete(win);
		};
	}

	observe(refresh: () => void) {
		return this.prefs.observeKeys?.(['workspace.enableSpotlight', 'workspace.research.quickFind',
			'workspace.research.enable', 'workspace.research.matchUnits'], refresh);
	}

	private resume(win: Window) {
		if (this.enabled()) this.panels.get(win)?.('?' + (this.scopes.get(win)?.query || ''));
	}

	commands(win: Window): SpotlightItemResult[] {
		if (!this.enabled()) return [];
		return [{
			id: commandID, category: 'command', title: tLocale('> 项目证据', '> Project evidence', win.document),
			subtitle: tLocale('? 查项目记录与原文 · ?? 切换项目', '? Search saved evidence · ?? Change project', win.document),
			action: () => this.resume(win),
		}];
	}

	view(raw: string, win: Window) {
		if (!raw.trim().startsWith('?') || !this.enabled()) return;
		const t = (zh: string, en: string) => tLocale(zh, en, win.document);
		const project = this.scopes.get(win)?.project;
		if (!project || raw.trim().startsWith('??')) return {
			title: t('选择证据项目', 'Choose a project'),
			footer: t('Enter 选择项目　 ?? 按项目名筛选', 'Enter Select project　 ?? Filter project names'),
			empty: t('没有可选项目。请先保存项目证据，或修改项目名筛选。', 'No projects. Save evidence or change the project filter.'),
		};
		return {
			title: t('项目证据 · ', 'Evidence · ') + project,
			footer: t('Enter 定位原文　 Alt+Enter 复制带引文原文　 ?? 切换项目', 'Enter Open　 Alt+Enter Copy cited excerpt　 ?? Change project'),
			empty: t('项目内无匹配记录', 'No matching evidence in') + ' · ' + project + t('。不搜索 PDF 全文。', '. PDF full text is not searched.'),
		};
	}

	query(raw: string, win: Window, limit: number): SpotlightItemResult[] {
		if (!this.enabled()) return [];
		const rows = this.store.research.value.rows;
		const scope = this.scopes.get(win) ?? { project: '', query: '' };
		this.scopes.set(win, scope);
		const switchProject = raw.startsWith('??');
		if (!switchProject) scope.query = raw.slice(1).trim();
		if (scope.project && !rows.some(row => row.project === scope.project)) scope.project = '';
		const results: SpotlightItemResult[] = [];
		if (switchProject || !scope.project) {
			const filter = switchProject ? raw.slice(2).trim().toLowerCase() : '';
			const counts = new Map<string, number>();
			for (const { project } of rows) {
				if (project && (!filter || project.toLowerCase().includes(filter))) counts.set(project, (counts.get(project) || 0) + 1);
			}
			for (const [project, count] of counts) {
				results.push({
					id: projectPrefix + project, category: 'collection', title: project,
					subtitle: scope.query || tLocale('浏览已保存的记录', 'Browse saved evidence', win.document),
					badge: String(count),
					action: () => {
						if (!this.enabled()) return;
						scope.project = project;
						this.resume(win);
					},
				});
				if (results.length >= limit) break;
			}
			return results;
		}

		const match = evidenceMatcher(scope.query, this.prefs.get('workspace.research.matchUnits'), true);
		let api: ReturnType<typeof sources> | undefined;
		for (const [index, row] of rows.entries()) {
			if (row.project !== scope.project) continue;
			const hit = match(row);
			if (!hit) continue;
			let filename = row.filename;
			if (!filename && row.attachment) {
				try {
					api ??= sources(win);
					const file = api.find(row.attachment);
					if (file && itemRef(file) === row.attachment) filename = file.attachmentFilename;
				} catch { /* A missing attachment must not hide a saved record. */ }
			}
			const amount = hit.original || [row.value, row.unit].filter(Boolean).join(' ');
			const title = [amount, stripItemTitleMarkup(row.title) || row.item].filter(Boolean).join(' · ');
			const file = filename || (row.attachment ? tLocale('附件不可用', 'Attachment unavailable', win.document)
				: tLocale('未关联 PDF', 'No PDF linked', win.document));
			const quote = row.interpretation !== undefined && row.excerpt.trim() && row.annotation;
			const rank = getPdfAttachmentSortRank('', filename || '');
			const role = rank === 3 ? 'SI' : rank === 0 ? tLocale('正文', 'Main', win.document) : '';
			const subtitle = [role, location(row), file, row.field, row.source, quote && row.excerpt.slice(0, 160)].filter(Boolean).join(' · ');
			const snapshot = { ...row };
			results.push({
				id: 'evidence:' + index, category: 'tab', title, subtitle, badge: matchLabel(win.document, hit.field),
				action: () => this.activate(win, row, snapshot, false),
				secondaryActions: quote ? { copyCitation: () => this.activate(win, row, snapshot, true) } : undefined,
			});
			if (results.length >= limit) break;
		}
		return results;
	}

	private async activate(win: Window, row: Evidence, snapshot: Evidence, copy: boolean) {
		if (!this.enabled() || win.closed) return;
		const t = (zh: string, en: string) => tLocale(zh, en, win.document);
		try {
			const current = () => this.scopes.get(win)?.project === snapshot.project && this.store.research.value.rows.includes(row)
				&& JSON.stringify(row) === JSON.stringify(snapshot);
			const stale = t('证据已变更，请重新查找。', 'This record changed. Run the search again.');
			if (!current()) throw new Error(stale);
			if (!row.attachment) throw new Error(t('这条证据未关联 PDF。', 'No PDF is linked to this record.'));
			const api = sources(win);
			if (!copy) return await api.jump(snapshot, () => !win.closed && this.enabled() && current());
			const status = await checkEvidenceSource(snapshot, api);
			if (!this.enabled() || win.closed) return;
			if (!current()) throw new Error(stale);
			const paper = api.find(snapshot.item);
			if (status !== 'ok' || !paper || itemRef(paper) !== snapshot.item) {
				throw new Error(t('原文已更改或不可用，请先核对来源。', 'The source changed or is unavailable. Check it before copying.'));
			}
			const result = await copyQuoteWithCitation({
				itemOrID: paper, quoteText: snapshot.excerpt, pageLabel: snapshot.pageLabel || snapshot.page,
				csl: this.services?.csl, clipboard: this.services?.clipboard,
			});
			if (!result.ok) throw new Error(t('复制失败，请重试。', 'Could not copy. Try again.'));
		} catch (error) {
			if (!win.closed) win.alert(error instanceof Error ? error.message : t('操作失败，请核对来源。', 'Could not access the source.'));
		}
	}
}
