import assert from 'node:assert/strict';
import test from 'node:test';
import { discardReminderPage, showReminderPage } from '../src/domains/word-cite/word-panel/reminder-pages.ts';
import {
	buildMetadataRemindersModel, clearReminderFieldsCache, DEFAULT_REMINDER_RULE_CONFIG,
} from '../src/domains/word-cite/word-panel/word-cite-reminders-model.ts';

class Element extends EventTarget {
	constructor(doc, name) {
		super();
		this.ownerDocument = doc;
		this.localName = name;
		this.children = [];
		this.attrs = new Map();
	}
	appendChild(el) { this.children.push(el); el.parent = this; return el; }
	append(...els) { for (const el of els) this.appendChild(el); }
	remove() {
		if (!this.parent) return;
		this.parent.children = this.parent.children.filter(el => el !== this);
		this.parent = null;
	}
	replaceChildren(...els) {
		for (const child of this.children) child.parent = null;
		this.children = [];
		this.append(...els);
	}
	setAttribute(name, value) { this.attrs.set(name, value); }
	click() { this.dispatchEvent(new Event('click')); }
}

function harness() {
	const doc = { defaultView: { AbortController }, createElementNS: (_, tag) => new Element(doc, tag) };
	const refs = { bodyEl: new Element(doc, 'div'), listEl: new Element(doc, 'div') };
	refs.bodyEl.appendChild(refs.listEl);
	const paints = [], actions = [];
	function render(rows, callbacks, signal) {
		paints.push({ rows, callbacks, signal });
		refs.listEl.replaceChildren(...rows.map(row => {
			const button = new Element(doc, 'button');
			button.addEventListener('click', () => callbacks.onLocateItem(row.itemID), { signal });
			return button;
		}));
	}
	const show = (rows, { session = 'A', filter = 'active', zh = true, source = 'one', open = true } = {}) => {
		const callbacks = {
			onLocateItem: id => actions.push([source, 'locate', id]),
			onOpenItem: open ? id => actions.push([source, 'open', id]) : undefined,
			onIgnoreItem: row => actions.push([source, 'ignore', row.itemID]),
			onRestoreItem: row => actions.push([source, 'restore', row.itemID]),
		};
		showReminderPage(refs, { session, filter, rows }, zh, callbacks, render);
	};
	const controls = () => {
		const bar = refs.bodyEl.children.find(el => el.className === 'zbf-wc-rem-pages');
		if (!bar) return null;
		const [prev, input, total, next] = bar.children;
		return { bar, prev, input, total, next };
	};
	return { refs, paints, actions, show, controls, first: () => paints.at(-1).rows[0]?.itemID };
}

const records = n => Array.from({ length: n }, (_, i) => ({ itemID: i + 1 }));
function jump(input, value, key) {
	input.value = String(value);
	const e = new Event(key ? 'keydown' : 'change', { cancelable: true });
	if (key) Object.defineProperty(e, 'key', { value: key });
	input.dispatchEvent(e);
	return e.defaultPrevented;
}

test('10,000 reminders paint only 12 rows and reused DOM listeners call the latest actions', () => {
	const h = harness(), rows = records(10_000);
	h.show(rows);
	const initial = h.paints[0];
	const button = h.refs.listEl.children[0];
	assert.equal(h.refs.listEl.children.length, 12);
	assert.deepEqual(initial.rows.map(r => r.itemID), rows.slice(0, 12).map(r => r.itemID));
	assert.equal(h.controls().input.max, '834');
	const updated = rows.with(9_999, { itemID: 40_000 });
	h.show(updated, { source: 'two' });
	assert.equal(h.paints.length, 1);
	assert.equal(h.refs.listEl.children[0], button);
	button.click();
	initial.callbacks.onOpenItem(2);
	initial.callbacks.onIgnoreItem(rows[2]);
	initial.callbacks.onRestoreItem(rows[3]);
	assert.deepEqual(h.actions, [['two', 'locate', 1], ['two', 'open', 2], ['two', 'ignore', 3], ['two', 'restore', 4]]);
	h.show(updated.with(0, { itemID: 70_000 }));
	assert.equal(h.first(), 70_000);
	assert.equal(h.paints.length, 2);
	assert.ok(initial.signal.aborted);
	button.click();
	assert.equal(h.actions.length, 4);
	discardReminderPage(h.refs);
});

test('buttons, numeric input and Enter reach the exact last partial page and reject invalid numbers', () => {
	const h = harness();
	h.show(records(10_000));
	const { prev, input, total, next } = h.controls();
	assert.ok(prev.disabled && !next.disabled);
	assert.equal(input.attrs.get('aria-label'), '提醒页码');
	assert.equal(total.textContent, '/ 834');
	h.refs.listEl.scrollTop = 250;
	next.click();
	assert.equal(h.refs.listEl.scrollTop, 0);
	assert.equal(h.first(), 13);
	assert.equal(input.value, '2');
	prev.click();
	assert.equal(h.first(), 1);
	jump(input, 51);
	assert.equal(h.first(), 601);
	assert.equal(jump(input, 834, 'Enter'), true);
	assert.deepEqual(h.paints.at(-1).rows.map(r => r.itemID), [9997, 9998, 9999, 10000]);
	assert.ok(!prev.disabled && next.disabled);
	const count = h.paints.length;
	for (const value of ['', 0, -1, 1.5, 835, 'NaN', 'Infinity']) {
		jump(input, value);
		assert.equal(input.value, '834');
	}
	assert.equal(h.paints.length, count);
	prev.click();
	assert.equal(h.first(), 9985);
	discardReminderPage(h.refs);
});

test('shrinking clamps a page, a single page hides the bar, and an empty list starts fresh on refill', () => {
	const h = harness(), rows = records(53);
	h.show(rows);
	jump(h.controls().input, 5);
	assert.equal(h.first(), 49);
	h.show(rows.slice(0, 25));
	assert.equal(h.first(), 25);
	assert.equal(h.controls().input.value, '3');
	assert.equal(h.controls().input.max, '3');
	h.show(rows.slice(0, 12));
	assert.equal(h.first(), 1);
	assert.ok(h.controls().bar.hidden);
	h.show(rows);
	assert.equal(h.controls().input.value, '1');
	assert.equal(h.controls().bar.hidden, false);
	h.controls().next.click();
	h.show([]);
	assert.equal(h.refs.listEl.children.length, 0);
	h.show(rows);
	assert.equal(h.controls().input.value, '1');
	assert.equal(h.first(), 1);
	discardReminderPage(h.refs);
});

test('switching manuscripts, filters, language or availability of open actions isolates the new page', () => {
	const h = harness(), rows = records(25);
	h.show(rows);
	for (const opts of [{ session: 'B' }, { session: 'B', filter: 'ignored' },
		{ session: 'B', filter: 'ignored', zh: false }, { session: 'B', filter: 'ignored', zh: false, open: false }]) {
		const stale = h.controls();
		stale.next.click();
		assert.equal(h.first(), 13);
		h.show(rows, opts);
		assert.equal(h.first(), 1);
		assert.equal(h.controls().input.value, '1');
		assert.notEqual(h.controls().bar, stale.bar);
		stale.next.click();
		assert.equal(h.first(), 1);
		assert.equal(h.refs.bodyEl.children.length, 2);
	}
	assert.equal(h.controls().input.attrs.get('aria-label'), 'Reminder page');
	assert.equal(h.paints.at(-1).callbacks.onOpenItem, undefined);
	discardReminderPage(h.refs);
});

test('discarding twice disconnects both the current row and old page controls and clears the old offset', () => {
	const h = harness(), rows = records(31);
	h.show(rows);
	const { next, prev, input } = h.controls();
	next.click();
	const row = h.refs.listEl.children[0], count = h.paints.length;
	discardReminderPage(h.refs);
	discardReminderPage(h.refs);
	assert.equal(h.controls(), null);
	assert.equal(h.refs.listEl.children.length, 0);
	assert.ok(h.paints.at(-1).signal.aborted);
	row.click();
	next.click();
	prev.click();
	jump(input, 3, 'Enter');
	assert.deepEqual(h.actions, []);
	assert.equal(h.paints.length, count);
	h.show(rows);
	assert.equal(h.first(), 1);
	assert.equal(h.controls().input.value, '1');
	discardReminderPage(h.refs);
});

test('library browsing reuses a 10,000-item manuscript and an ignore revision refreshes both tab counts', t => {
	const old = globalThis.Zotero;
	clearReminderFieldsCache();
	t.after(() => {
		clearReminderFieldsCache();
		if (old) globalThis.Zotero = old; else delete globalThis.Zotero;
	});
	let reads = 0, metadata = 0, ignored = 0;
	const paper = id => ({
		id, libraryID: 1, key: 'R' + id, itemType: 'journalArticle', version: 1,
		getCreators: () => [{ lastName: 'Lee' }],
		getField(key) {
			if (id <= 10_000) metadata++;
			return ({ title: 'Article ' + id, publicationTitle: 'Journal', volume: '1', pages: '2' })[key] || '';
		},
	});
	globalThis.Zotero = { Items: { get(id) { reads++; return paper(id); } } };
	const byItemID = new Map(records(10_000).reverse().map(({ itemID }) => [itemID, { itemID, ordinal: itemID }]));
	const view = (selectedItems = [], ignoreRevision = 0, filter = 'active') => buildMetadataRemindersModel({
		zh: true, expanded: true, filter, rules: DEFAULT_REMINDER_RULE_CONFIG, selectedItems, ignoreRevision,
		snap: { activeSessionID: 'A', byItemID }, isIgnored: item => item.id === ignored,
	});
	const initial = view();
	assert.equal(initial.checkedCount, 10_000);
	assert.equal(initial.activeCount, 10_000);
	assert.equal(initial.rows[0].itemID, 1);
	assert.equal(reads, 10_000);
	const before = metadata;
	assert.ok(before > 0);
	const h = harness();
	h.show(initial.rows);
	for (let i = 1; i <= 10; i++) {
		const selection = view([paper(i), paper(10_000 + i)]);
		assert.equal(selection.checkedCount, 10_001);
		assert.equal(selection.activeCount, 10_001);
		assert.equal(selection.rows[0], initial.rows[0]);
		assert.equal(selection.rows.at(-1).itemID, 10_000 + i);
		h.show(selection.rows);
	}
	assert.equal(h.paints.length, 1);
	assert.equal(reads, 10_000);
	assert.equal(metadata, before);
	ignored = 1;
	const muted = view([], 1);
	assert.deepEqual([muted.activeCount, muted.ignoredCount], [9999, 1]);
	assert.notEqual(muted.activeSig, initial.activeSig);
	assert.equal(muted.rows[0].itemID, 2);
	assert.deepEqual(view([], 1, 'ignored').rows.map(r => r.itemID), [1]);
	assert.equal(reads, 10_000);
	ignored = 0;
	const restored = view([], 2);
	assert.deepEqual([restored.activeCount, restored.ignoredCount], [10_000, 0]);
	assert.equal(restored.activeSig, initial.activeSig);
	assert.equal(reads, 10_000);
	discardReminderPage(h.refs);
});
