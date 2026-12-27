import type { ReminderItemRecord, ReminderSectionViewModel } from './word-cite-reminders-model.ts';
import type { ReminderCardDomRefs, ReminderDomCallbacks } from './word-cite-reminders-ui.ts';

type Actions = Pick<ReminderDomCallbacks, 'onLocateItem' | 'onOpenItem' | 'onIgnoreItem' | 'onRestoreItem'>;
type Paint = (rows: readonly ReminderItemRecord[], actions: Actions, signal: AbortSignal) => void;
const pageSize = 12;

type Page = {
	key: string;
	offset: number;
	paint: Paint;
	actions: Actions;
	rows: readonly ReminderItemRecord[];
	displayed: readonly ReminderItemRecord[];
	life: AbortController;
	listeners?: AbortController;
	bar?: HTMLElement;
	update?: () => void;
};
const pages = new WeakMap<ReminderCardDomRefs, Page>();

export function discardReminderPage(refs: ReminderCardDomRefs) {
	const page = pages.get(refs);
	if (!page) return;
	page.listeners?.abort();
	page.life.abort();
	page.bar?.remove();
	refs.listEl.replaceChildren?.();
	pages.delete(refs);
}

function controller(doc: Document) {
	return new (doc?.defaultView?.AbortController ?? AbortController)();
}

function paintPage(refs: ReminderCardDomRefs, page: Page) {
	const data = page.rows.slice(page.offset, page.offset + pageSize);
	if (data.length === page.displayed.length && data.every((row, i) => row === page.displayed[i])) return;
	page.listeners?.abort();
	page.listeners = controller(refs.listEl.ownerDocument);
	const latest: Actions = {
		onLocateItem: id => page.actions.onLocateItem(id),
		onIgnoreItem: rec => page.actions.onIgnoreItem(rec),
		onRestoreItem: rec => page.actions.onRestoreItem(rec),
		onOpenItem: page.actions.onOpenItem ? id => page.actions.onOpenItem?.(id) : undefined,
	};
	page.paint(data, latest, page.listeners.signal);
	page.displayed = data;
}

function createControls(refs: ReminderCardDomRefs, page: Page, zh: boolean) {
	const doc = refs.listEl.ownerDocument;
	const create = <K extends keyof HTMLElementTagNameMap>(tag: K) =>
		doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K];
	const bar = page.bar = create('div');
	bar.className = 'zbf-wc-rem-pages';
	const prev = create('button'), next = create('button'), input = create('input'), total = create('span');
	prev.type = next.type = 'button';
	prev.textContent = zh ? '上一页' : 'Previous';
	next.textContent = zh ? '下一页' : 'Next';
	input.type = 'number';
	input.min = '1';
	input.setAttribute('aria-label', zh ? '提醒页码' : 'Reminder page');
	const last = () => Math.ceil(page.rows.length / pageSize);
	page.update = () => {
		const index = page.offset / pageSize + 1;
		prev.disabled = index <= 1;
		next.disabled = index >= last();
		input.value = String(index);
		input.max = String(last());
		total.textContent = '/ ' + last();
	};
	const move = (n: number) => {
		if (page.life.signal.aborted) return;
		if (Number.isSafeInteger(n) && n > 0 && n <= last()) {
			page.offset = (n - 1) * pageSize;
			paintPage(refs, page);
			refs.listEl.scrollTop = 0;
		}
		page.update?.();
	};
	const options = { signal: page.life.signal };
	prev.addEventListener('click', () => move(page.offset / pageSize), options);
	next.addEventListener('click', () => move(page.offset / pageSize + 2), options);
	input.addEventListener('change', () => move(Number(input.value)), options);
	input.addEventListener('keydown', e => {
		e.stopPropagation();
		if (e.key === 'Enter') { e.preventDefault(); move(Number(input.value)); }
	}, options);
	bar.append(prev, input, total, next);
	refs.bodyEl.appendChild(bar);
}

export function showReminderPage(refs: ReminderCardDomRefs, model: ReminderSectionViewModel, zh: boolean, actions: Actions, paint: Paint) {
	if (!model.rows.length) return discardReminderPage(refs);
	const key = JSON.stringify([model.session, model.filter, zh, !!actions.onOpenItem]);
	let page = pages.get(refs);
	if (page?.key !== key) {
		discardReminderPage(refs);
		page = { key, offset: 0, life: controller(refs.listEl.ownerDocument), rows: [], displayed: [], actions, paint };
		pages.set(refs, page);
	}
	const resized = page.rows.length !== model.rows.length;
	page.rows = model.rows;
	page.actions = actions;
	page.paint = paint;
	if (page.offset >= page.rows.length) page.offset = Math.floor((page.rows.length - 1) / pageSize) * pageSize;
	if (resized) {
		if (!page.bar && page.rows.length > pageSize) createControls(refs, page, zh);
		if (page.bar) page.bar.hidden = page.rows.length <= pageSize;
		page.update?.();
	}
	paintPage(refs, page);
}
