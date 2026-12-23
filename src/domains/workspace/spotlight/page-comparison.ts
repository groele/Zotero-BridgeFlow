import { tLocale } from '../../../kernel/locale.ts';
import type { SpotlightItemResult } from '../../../kernel/types.ts';
import { libraryDestinations } from '../../../services/host/library-tabs.ts';
import { comparePageItems, openPageSelection } from '../../../services/host/library-results.ts';
import { createWorkspaceElement } from '../workspace-elements.ts';

type Page = ReturnType<typeof libraryDestinations>[number];
const panels = new WeakMap<Window, () => void>();

export function closePageComparison(win: Window) {
	panels.get(win)?.();
}

function snapshot(a: Page, b: Page) {
	const first = a.items(), second = b.items();
	if (!first || !second) return;
	return comparePageItems(first, second);
}

function showComparison(win: Window, a: Page, b: Page, enabled: () => boolean) {
	closePageComparison(win);
	const doc = win.document;
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const panel = createWorkspaceElement(doc, 'div');
	panel.id = 'zbf-page-comparison';
	panel.setAttribute('role', 'region');
	const heading = t('对比文库页', 'Compare library tabs');
	panel.setAttribute('aria-label', heading);
	const control = new ((win as Window & typeof globalThis).AbortController ?? globalThis.AbortController)();
	const opts = { signal: control.signal };
	const close = () => {
		control.abort();
		panel.remove();
		panels.delete(win);
	};
	panels.set(win, close);
	const header = createWorkspaceElement(doc, 'div');
	const title = createWorkspaceElement(doc, 'strong');
	title.textContent = heading;
	const cancel = createWorkspaceElement(doc, 'button');
	cancel.textContent = t('关闭', 'Close');
	cancel.addEventListener('click', close, opts);
	header.append(title, cancel);
	panel.append(header);
	for (const [index, page] of [a, b].entries()) {
		const label = createWorkspaceElement(doc, 'p');
		label.textContent = (index ? 'B　' : 'A　') + (page.query || page.title)
			+ '   ·   ' + t('窗口 ', 'Window ') + page.windowNumber + ' / ' + page.position;
		label.title = label.textContent;
		panel.append(label);
	}
	const rows = createWorkspaceElement(doc, 'div');
	rows.className = 'zbf-compare-groups';
	const note = createWorkspaceElement(doc, 'small');
	note.setAttribute('role', 'status');
	panel.append(rows, note);
	const labels = [t('仅 A', 'Only A'), t('两页共有', 'In both'), t('仅 B', 'Only B')];
	function render(groups: ReturnType<typeof snapshot>, changed = false) {
		rows.replaceChildren();
		if (!groups) {
			note.textContent = t('页面不可用，请重新选择。', 'Tab unavailable. Select the tabs again.');
			return;
		}
		note.textContent = changed ? t('检索结果已变化，已重新计算。请重新选择。', 'Results changed. Choose a group again.')
			: t('按库和条目键对比普通文献。点击数量，在新页中选中该组。', 'Compares regular items by library and key. Select a count to open that group in a new tab.');
		groups.forEach((items, index) => {
			const button = createWorkspaceElement(doc, 'button');
			button.disabled = !items.length;
			button.textContent = labels[index];
			const count = createWorkspaceElement(doc, 'strong');
			count.textContent = String(items.length);
			button.append(count);
			button.addEventListener('click', () => {
				if (!enabled()) return close();
				const fresh = snapshot(a, b);
				if (!fresh || fresh.some((group, i) => group.length !== groups[i].length
					|| group.some((item, k) => item.id !== groups[i][k].id))) return render(fresh, true);
				if (openPageSelection(win, fresh[index])) close();
				else render(undefined);
			}, { once: true });
			rows.append(button);
		});
	}
	render(snapshot(a, b));
	doc.documentElement.append(panel);
	doc.addEventListener('pointerdown', event => { if (!event.composedPath().includes(panel)) close(); }, { ...opts, capture: true });
	win.addEventListener('keydown', event => { if (event.key === 'Escape') close(); }, opts);
	win.addEventListener('unload', close, opts);
	(rows.querySelector('button:enabled') as HTMLButtonElement | null ?? cancel).focus();
}

export function comparePagesCommand(win: Window, term: string, enabled: () => boolean): SpotlightItemResult[] {
	const pages = libraryDestinations(win);
	const current = pages.find(page => page.active);
	if (!current) return [];
	const tokens = term.trim().toLowerCase().split(/\s+/);
	return pages.flatMap((other): SpotlightItemResult[] => {
		if (other.active || other.unloaded) return [];
		const title = other.query || other.title;
		const subtitle = [other.query && other.title, tLocale('窗口 ', 'Window ', win.document)
			+ other.windowNumber + ' / ' + other.position].filter(Boolean).join(' · ');
		if (!tokens.every(word => (title + ' ' + subtitle).toLowerCase().includes(word))) return [];
		return [{
			id: 'compare:' + other.windowNumber + ':' + other.id, category: 'tab', title, subtitle,
			badge: tLocale('对比', 'Compare', win.document),
			action: () => {
				if (enabled() && libraryDestinations(win).some(p => p.active && p.id === current.id))
					showComparison(win, current, other, enabled);
			},
		}];
	});
}
