import { addIcon, type OverviewIcon } from './citation-overview-icons.ts';
import type { CitationSnapshotPayload } from '../../../kernel/types.ts';
import { citationTable, distribution, loadCitationRows, matches, yearAxis, type CitationRow, type Dimension, type Metric, type Selection } from './citation-overview.ts';
import { OVERVIEW_CSS } from './citation-overview-style.ts';
import { createOverviewRefresh } from './citation-overview-refresh.ts';
import { OverviewReadError } from '../ipc/overview-reader.ts';

type Context = {
	readAt?: string;
	snapshot: CitationSnapshotPayload;
	zh: boolean;
	locate: (id: number) => Promise<boolean>;
	copy: (text: string) => boolean;
	reload: (signal: AbortSignal) => Promise<void>;
};

function element<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
	const node = parent.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
	if (cls) node.className = cls;
	if (text) node.textContent = text;
	parent.appendChild(node);
	return node;
}

export function mountCitationOverview(container: HTMLElement, context: Context) {
	const doc = container.ownerDocument;
	const { zh } = context;
	const t = (cn: string, en: string) => zh ? cn : en;
	const Controller = doc.defaultView?.AbortController ?? AbortController;
	const life = new Controller();
	const page = element(container, 'section', 'zbf-citation-overview');
	page.setAttribute('aria-label', t('引文概览', 'Citation overview'));
	element(page, 'style').textContent = OVERVIEW_CSS;
	const host = element(page, 'div', 'co-workspace');
	const control = createOverviewRefresh(doc, zh, life.signal, context.reload);
	let visible = 60;
	let pending: AbortController | undefined;
	let rows: CitationRow[] = [];
	let metric: Metric = 'papers';
	let selected: Selection = {};
	let actions: (() => void)[] = [];

	function dispose() {
		if (life.signal.aborted) return;
		life.abort();
		pending?.abort();
		page.remove();
	}

	function action(parent: Element, cls: string, label: string, run: () => void, pressed?: boolean) {
		const btn = element(parent, 'button', cls, label);
		btn.type = 'button';
		btn.dataset.action = String(actions.push(run) - 1);
		if (pressed !== undefined) btn.setAttribute('aria-pressed', String(pressed));
		return btn;
	}

	page.addEventListener('click', event => {
		const target = (event.target as Element)?.closest<HTMLButtonElement>('button[data-action]');
		if (target && !target.disabled) actions[Number(target.dataset.action)]?.();
	}, { signal: life.signal });

	page.addEventListener('keydown', event => {
		if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
		const target = event.target as HTMLElement;
		if (target.closest('input,textarea,[contenteditable=true]')) return;
		if (event.key === 'Escape') {
			const last = (Object.keys(selected) as Dimension[]).at(-1);
			if (!last) return;
			event.preventDefault();
			event.stopPropagation();
			if (!event.repeat) toggle(last, selected[last]!);
			return;
		}
		const group = target.closest('.co-bars,.co-years');
		if (!group || !target.matches('.co-bar,.co-year')) return;
		const [prev, next] = group.matches('.co-bars') ? ['ArrowUp','ArrowDown'] : ['ArrowLeft','ArrowRight'];
		if (![prev, next, 'Home', 'End'].includes(event.key)) return;
		const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('button:enabled'));
		const index = buttons.findIndex(btn => btn === target);
		const to = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : index + (event.key === prev ? -1 : 1);
		event.preventDefault();
		event.stopPropagation();
		buttons[to]?.focus();
	}, { signal: life.signal });

	function header() {
		actions = [];
		host.replaceChildren();
		const head = element(host, 'header');
		const title = element(head, 'div', 'co-heading');
		element(title, 'h2', '', t('引文概览', 'Citation overview'));
		const name = context.snapshot.activeDocumentName || 'Word';
		const file = element(title, 'div', 'co-file');
		addIcon(file, 'file');
		element(file, 'span', 'co-label', name).title = name;
		const tools = element(head, 'div', 'co-tools co-controls');
		tools.append(control.button);
		host.append(control.notice);
		return tools;
	}

	function toggle(dim: Dimension, key: string) {
		const remove = selected[dim] === key;
		delete selected[dim];
		if (!remove) selected[dim] = key;
		visible = 60;
		render();
		if (remove) {
			const selector = dim === 'year' ? '.co-year' : '.co-bar';
			Array.from(host.querySelectorAll<HTMLButtonElement>(selector)).find(b => b.dataset.key === key)?.focus({ preventScroll:true });
		}
	}

	function chart(parent: Element, dim: Dimension) {
		const byYear = dim === 'year';
		const base = rows.filter(row => matches(row, byYear ? { journal: selected.journal } : { year: selected.year }));
		const buckets = distribution(base, dim, metric, zh);
		const { groups, continuous } = byYear ? yearAxis(rows, buckets) : { groups: buckets, continuous: false };
		const total = groups.reduce((n, g) => n + g.count, 0);
		const peak = groups.reduce((n, g) => Math.max(n, g.count), 1);
		const section = element(parent, 'section', 'co-chart');
		const caption = element(section, 'div', 'co-row');
		const heading = element(caption, 'h3', '', byYear ? t('发表年份', 'Publication year') : t('期刊分布', 'Journal distribution'));
		addIcon(heading, byYear ? 'overview' : 'bars');
		const note = byYear
			? (selected.journal === undefined ? (continuous ? t('按出版年统计', 'By publication year') : t('仅列有记录的年份', 'Recorded years only')) : base[0]?.name)
			: (selected.year === undefined ? t('按占比排序', 'Ranked by share') : selected.year || t('年份未知', 'Year unknown'));
		const count = metric === 'papers' ? t(total + ' 篇', total + ' refs') : t(total + ' 次', total + ' mentions');
		const detail = element(caption, 'small', 'co-label', note + ' · ' + count);
		detail.title = detail.textContent || '';
		const container = element(section, 'div', byYear ? 'co-years' : 'co-bars');
		for (const [rank, g] of groups.entries()) {
			const pct = (g.count / total * 100).toFixed(1).replace(/\.0$/, '') + '%';
			const btn = action(container, byYear ? 'co-year' : 'co-bar', '', () => toggle(dim, g.key), selected[dim] === g.key);
			if (byYear ? !g.key : !g.key.startsWith('journal:')) btn.classList.add('co-other');
			btn.dataset.key = g.key;
			btn.title = g.label + ' · ' + g.count + ' / ' + total + ' (' + pct + ')';
			btn.setAttribute('aria-label', btn.title);
			if (byYear) {
				element(btn, 'b', '', String(g.count));
				btn.disabled = g.count === 0;
				element(btn, 'i').style.height = g.count ? 'max(2px, calc((100% - 48px) * ' + (g.count / peak) + '))' : '0px';
				element(btn, 'small', '', g.label);
			} else {
				element(btn, 'span', 'co-rank', String(rank + 1));
				element(btn, 'span', 'co-label', g.label);
				element(element(btn, 'span', 'co-track'), 'i').style.width = (100 * g.count / peak) + '%';
				element(btn, 'b', '', String(g.count));
				element(btn, 'small', '', pct);
			}
		}
		if (byYear) container.scrollLeft = container.scrollWidth;
		return container;
	}

	function results(filtered: CitationRow[]) {
		const card = element(host, 'section', 'co-results');
		const line = element(card, 'div', 'co-row co-selection');
		const left = element(line, 'div', 'co-tools');
		const occurrences = filtered.reduce((n, row) => n + row.mentions, 0);
		addIcon(element(left, 'h3', '', t('文献明细', 'References')), 'list');
		element(left, 'small', 'co-result-count', t(`${filtered.length} 篇 · 引用 ${occurrences} 次`, `${filtered.length} references · ${occurrences} mentions`));
		for (const dim of ['journal', 'year'] as const) {
			const key = selected[dim];
			if (key === undefined) continue;
			const name = dim === 'year' ? key || t('年份未知', 'Year unknown') : filtered[0]?.name;
			const btn = action(left, 'co-tag', name + ' ×', () => toggle(dim, key));
			btn.dataset.filter = dim;
			btn.title = t('取消筛选 · ', 'Remove filter · ') + name;
		}
		if (selected.journal !== undefined && selected.year !== undefined) {
			action(left, 'co-clear', t('清空筛选','Clear filters'), () => {
				selected = {};
				visible = 60;
				render();
				host.querySelector<HTMLButtonElement>('.co-bar')?.focus({ preventScroll:true });
			});
		}
		const tools = element(line, 'div', 'co-tools');
		const result = element(tools, 'output');
		result.setAttribute('aria-live', 'polite');
		const copy = action(tools, 'co-copy', t('复制统计表', 'Copy statistics'), () => {
			let success = false;
			try { success = context.copy(citationTable(filtered, zh)); } catch { /* Report below. */ }
			result.textContent = success ? t('已复制，可粘贴到 Excel', 'Copied for Excel') : t('复制失败', 'Copy failed');
		});
		addIcon(copy, 'copy');
		copy.title = t('复制筛选结果的期刊、年份、篇数和文内引用次数', 'Copy journals, years, references and mentions for the filtered selection');
		const grid = element(card, 'div', 'co-grid');
		const table = element(grid, 'table');
		const headings = element(element(table, 'thead'), 'tr');
		for (const name of zh ? [context.readAt ? '顺序' : '序号', '文献题名', '期刊或类别', '年份', '引用次数'] : [context.readAt ? 'Order' : 'No.', 'Title', 'Journal or category', 'Year', 'Mentions']) element(headings, 'th', '', name);
		const body = element(table, 'tbody');
		let offset = 0;
		function addPage() {
			for (const row of filtered.slice(offset, visible)) {
				const tr = element(body, 'tr');
				element(tr, 'td', '', row.ordinal > 0 ? String(row.ordinal) : '—');
				const title = element(tr, 'td');
				if (row.available) {
					const btn = action(title, 'co-title', row.title, async () => {
						if (!await context.locate(row.id) && !life.signal.aborted) {
							result.textContent = t('未能定位文献，请检查文库条目。', 'Unable to locate the library item.');
						}
					});
					btn.title = t('在 Zotero 文库定位', 'Locate in Zotero');
				} else title.textContent = row.title;
				element(tr, 'td', '', row.name);
				element(tr, 'td', '', row.year || '—');
				element(element(tr, 'td'), 'span', 'co-count', String(row.mentions));
			}
			offset = visible;
			if (offset < filtered.length) {
				const more = action(grid, 'co-tag', t('显示更多文献', 'Show more references'), () => { more.remove(); visible += 60; addPage(); });
			}
		}
		addPage();
		return grid;
	}

	function footer() {
		const foot = element(host, 'footer');
		element(foot, 'span', '', t('点击期刊和年份交叉筛选，点击题名定位文献。每个 Zotero 条目计一篇。方向键浏览图表，Esc 撤销筛选。', 'Filter by journal and year. Click a title to locate it. Each Zotero item counts once. Arrow keys navigate charts. Esc undoes a filter.'));
		const snap = context.snapshot;
		if (context.readAt) element(foot, 'span', '', t(
			`${context.readAt} 读取 Word · 仅更新此页，按引文域出现顺序排列。`,
			`Word read at ${context.readAt} · This page only, in field order.`));
		const missing = snap.orphans?.length ?? 0;
		if (missing) element(foot, 'span', 'co-notice', t(`另有 ${missing} 条断链未计入`, `${missing} broken links excluded`));
		if (!context.readAt && (snap.delayCitationUpdates || snap.isSyncing)) element(foot, 'span', 'co-notice', t('当前为已同步数据，请在 Word 刷新后核对。', 'Showing synced data. Refresh in Word to verify.'));
	}

	function render(preserve = false) {
		const grid = preserve ? host.querySelector('.co-grid') : null;
		const x = grid?.scrollLeft ?? 0, y = grid?.scrollTop ?? 0;
		const pageTop = page.scrollTop;
		const lastY = host.querySelector('.co-years')?.scrollLeft;
		const lastJ = host.querySelector('.co-bars')?.scrollTop;
		const focus = doc.activeElement;
		const focusClass = focus && host.contains(focus) && focus.matches('.co-year,.co-bar,.co-switch button') ? focus.className : '';
		const focusKey = focus?.getAttribute('data-key');
		const title = focus?.getAttribute('title')?.split(' · ')[0] || focus?.textContent;
		const head = header();
		if (!rows.length) {
			element(host, 'p', 'co-empty', t('尚无可统计的引文。请在 Word 中刷新引文。', 'No linked references. Refresh citations in Word.'));
			footer(); return;
		}
		const stats = element(host, 'div', 'co-metrics');
		const journals = new Set(rows.filter(row => row.journal.startsWith('journal:')).map(row => row.journal));
		const years = rows.map(row => row.year).filter(Boolean).sort();
		const summary = (icon: OverviewIcon, count: string | number, label: string) => {
			const part = element(stats, 'div', 'co-stat');
			addIcon(part, icon);
			const content = element(part, 'div');
			element(content, 'small', '', label);
			element(content, 'b', '', String(count));
		};
		summary('books', rows.length, t('已引用文献', 'Cited works'));
		summary('journal', journals.size, t('引用期刊', 'Journals'));
		summary('quote', rows.reduce((n, row) => n + row.mentions, 0), t('文内引用次数', 'Mentions'));
		summary('calendar', years.length ? [...new Set([years[0], years.at(-1)])].join('–') : '—', t('发表年份', 'Publication years'));
		const modes = element(head, 'div', 'co-switch');
		modes.setAttribute('role', 'group');
		modes.setAttribute('aria-label', t('图表统计方式', 'Chart measure'));
		for (const next of ['papers', 'mentions'] as const) {
			const label = next === 'papers' ? t('按篇数', 'References') : t('按引用次数', 'Mentions');
			action(modes, 'co-metric', label, () => { metric = next; render(); }, metric === next);
		}
		const charts = element(host, 'div', 'co-charts');
		charts.style.setProperty('--co-plot', Math.min(248, Math.max(144, new Set(rows.map(r => r.journal)).size * 31)) + 'px');
		const bars = chart(charts, 'journal'), axis = chart(charts, 'year');
		if (lastY !== undefined) axis.scrollLeft = lastY;
		if (lastJ !== undefined) bars.scrollTop = lastJ;
		const activeJournal = bars.querySelector<HTMLElement>('[aria-pressed=true]');
		if (!preserve && activeJournal && (activeJournal.getBoundingClientRect().top < bars.getBoundingClientRect().top
			|| activeJournal.getBoundingClientRect().bottom > bars.getBoundingClientRect().bottom)) {
			bars.scrollTop += activeJournal.getBoundingClientRect().top - bars.getBoundingClientRect().top;
		}
		const table = results(rows.filter(row => matches(row, selected)));
		footer();
		if (preserve) { table.scrollTop = y; table.scrollLeft = x; page.scrollTop = pageTop; }
		if (focusClass) {
			const next = Array.from(host.querySelectorAll('button')).find(b => b.className === focusClass && (focusKey != null ? b.dataset.key === focusKey : b.textContent === title));
			next?.focus({ preventScroll: true });
		}
	}

	async function refresh(next: Context, manual?: AbortSignal) {
		pending?.abort();
		pending = new Controller();
		const signal = pending.signal;
		try {
			const data = await loadCitationRows(next.snapshot, zh, signal, !!manual);
			if (signal.aborted || manual?.aborted) return;
			context = next;
			rows = data;
			if (!rows.some(row => matches(row, selected))) {
				if (!rows.some(row => row.journal === selected.journal)) delete selected.journal;
				if (!rows.some(row => matches(row, selected))) delete selected.year;
				visible = 60;
			}
			render(true);
		} catch {
			if (signal.aborted) return;
			if (manual) throw new OverviewReadError('metadata');
			if (rows.length) {
				control.notice.textContent = t('无法更新统计，已保留原数据。', 'Could not update statistics. Previous data retained.');
				return;
			}
			header();
			element(host, 'p', 'co-empty', t('未能载入引文数据，请刷新 Word 后重试。', 'Could not load references. Refresh Word and try again.'));
		}
	}

	header();
	element(host, 'p', 'co-empty', t('正在读取引文…', 'Loading references…'));
	void refresh(context);
	return { dispose, refresh };
}
