import { setPanelText } from './panel-text.ts';
import { isItemWritable, isRegularValidItem } from '../../../services/item-resolution.ts';

interface KeywordItem {
	id: number;
	libraryID: number;
	isFeedItem?: boolean | (() => boolean);
	getTags(): { tag: string; type?: number }[];
	addTag(tag: string, type: number): boolean | void;
	removeTag(tag: string): void;
	saveTx(): Promise<unknown>;
}

const norm = (s: string) => s.trim().normalize('NFC').toLowerCase();
const saving = new WeakSet<KeywordItem>();

function writable(item: KeywordItem) {
	const feed = typeof item.isFeedItem === 'function' ? item.isFeedItem() : item.isFeedItem;
	return !feed && isRegularValidItem(item) && isItemWritable(item)
		&& typeof item.addTag === 'function' && typeof item.removeTag === 'function' && typeof item.saveTx === 'function';
}

export async function addCitationKeywords(item: KeywordItem, value: string, managed: string) {
	if (!writable(item) || saving.has(item)) throw new Error('Tag editing unavailable');
	const seen = new Set(item.getTags().map(t => norm(t.tag)));
	const additions: string[] = [];
	for (const part of value.split(/[,，;；、\r\n]+/)) {
		const tag = part.trim().normalize('NFC');
		const key = norm(tag);
		if (!key) continue;
		if (key === norm(managed) || key === '/citations') return 'reserved';
		if (seen.has(key)) continue;
		seen.add(key);
		additions.push(tag);
	}
	if (!additions.length) return 'duplicate';
	const added: string[] = [];
	saving.add(item);
	try {
		for (const tag of additions) {
			if (item.addTag(tag, 0) !== false) added.push(tag);
		}
		if (!added.length) return 'duplicate';
		await item.saveTx();
		return 'saved';
	} catch (err) {
		for (const tag of added) item.removeTag(tag);
		throw err;
	} finally {
		saving.delete(item);
	}
}

export function createCitationKeywords(doc: Document, signal: AbortSignal) {
	const make = <T extends keyof HTMLElementTagNameMap>(tag: T, name: string) => {
		const el = doc.createElementNS?.('http://www.w3.org/1999/xhtml', tag) ?? doc.createElement(tag);
		el.className = 'zbf-wc-kw-' + name;
		return el as HTMLElementTagNameMap[T];
	};
	const root = make('div', 'root');
	const chips = make('div', 'chips');
	const more = make('button', 'more');
	const open = make('button', 'open');
	const edit = make('div', 'edit');
	const input = make('input', 'input');
	const save = make('button', 'save');
	const status = make('div', 'status');
	open.type = more.type = save.type = 'button';
	input.type = 'text';
	input.autocomplete = 'off';
	status.setAttribute('role', 'status');
	edit.append(input, save);
	root.append(chips, more, open, edit, status);
	root.hidden = edit.hidden = status.hidden = true;
	let current: KeywordItem | undefined;
	let displayed: string[] = [];
	let managed = '', expanded = false, zh = true, generation = 0, busy = false;
	const t = (cn: string, en: string) => zh ? cn : en;
	function draw() {
		if (!current) return;
		const tags = current.getTags().filter(o => !o.type && norm(o.tag) !== norm(managed) && norm(o.tag) !== '/citations');
		const visible = expanded ? tags : tags.slice(0, 3);
		setPanelText(open, tags.length ? '＋' : t('＋ 添加关键词', '+ Add keyword'));
		open.setAttribute('aria-label', t('添加关键词', 'Add keyword'));
		if (visible.length !== displayed.length || visible.some(({ tag }, i) => displayed[i] !== tag)) {
			displayed = visible.map(({ tag }) => tag);
			chips.replaceChildren(...displayed.map(tag => {
				const label = make('span', 'chip');
				label.textContent = label.title = tag;
				return label;
			}));
		}
		more.hidden = tags.length <= 3;
		setPanelText(more, expanded ? t('收起', 'Less') : '+' + (tags.length - 3));
		more.setAttribute('aria-expanded', String(expanded));
		more.title = expanded ? t('收起关键词', 'Collapse keywords') : t('展开全部关键词', 'Show all keywords');
		open.hidden = !edit.hidden || !writable(current);
		root.hidden = !tags.length && open.hidden && edit.hidden;
	}
	function close() {
		input.value = '';
		edit.hidden = status.hidden = true;
		input.disabled = save.disabled = busy = false;
	}
	function render(item: KeywordItem | undefined, reserved: string, chinese: boolean) {
		zh = chinese;
		managed = reserved;
		if (!item?.id || typeof item.getTags !== 'function') item = undefined;
		if (current !== item || (current && !edit.hidden && !writable(current))) {
			generation++;
			expanded = false;
			close();
		}
		current = item;
		if (!item) {
			root.hidden = true;
			if (displayed.length) { displayed = []; chips.replaceChildren?.(); }
			return;
		}
		open.title = t('保存为当前文献的 Zotero 标签', 'Save as Zotero tags on this item');
		input.placeholder = t('多个关键词用逗号分隔', 'Separate keywords with commas');
		input.setAttribute('aria-label', open.title);
		setPanelText(save, t('添加', 'Add'));
		draw();
	}
	async function submit() {
		const item = current;
		if (!item || edit.hidden || busy || signal.aborted) return;
		if (!input.value.trim()) { input.focus(); return; }
		const key = generation;
		busy = input.disabled = save.disabled = true;
		let message = '';
		try {
			const result = await addCitationKeywords(item, input.value, managed);
			if (result === 'duplicate') message = t('关键词已存在或为空', 'Enter a new keyword');
			if (result === 'reserved') message = t('请去掉自动引用标签后再添加', 'Remove the automatic citation tag first');
		} catch {
			message = t('保存失败，请检查编辑权限后重试', 'Cannot save. Check edit access and retry.');
		}
		if (signal.aborted || key !== generation) return;
		busy = input.disabled = save.disabled = false;
		if (message) {
			status.textContent = message;
			status.hidden = false;
			input.focus();
			return;
		}
		close();
		draw();
		open.focus();
	}
	more.addEventListener('click', () => { expanded = !expanded; draw(); }, { signal });
	open.addEventListener('click', () => {
		edit.hidden = false;
		open.hidden = true;
		input.focus();
	}, { signal });
	save.addEventListener('click', () => void submit(), { signal });
	input.addEventListener('input', () => { status.hidden = true; }, { signal });
	input.addEventListener('keydown', e => {
		e.stopPropagation();
		if (e.isComposing || e.keyCode === 229 || busy) return;
		if (e.key === 'Enter') { e.preventDefault(); void submit(); }
		if (e.key === 'Escape') { e.preventDefault(); close(); draw(); open.focus(); }
	}, { signal });
	edit.addEventListener('focusout', e => {
		if (!busy && !input.value.trim() && !edit.contains(e.relatedTarget as Node | null)) { close(); draw(); }
	}, { signal });
	return { root, render };
}
