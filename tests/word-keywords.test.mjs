import test from 'node:test';
import assert from 'node:assert/strict';
import { addCitationKeywords, createCitationKeywords } from '../src/domains/word-cite/word-panel/word-cite-keywords.ts';

function paper(id = 1) {
	const entries = [{ tag: 'Raman shift', type: 1 }, { tag: '已有', type: 0 }];
	return {
		id, libraryID: 1, saves: 0, entries,
		getTags: () => entries.slice(),
		addTag: (tag, type) => { entries.push({ tag, type }); return true; },
		removeTag: tag => entries.splice(entries.findIndex(t => t.tag === tag), 1),
		async saveTx() { this.saves++; },
	};
}

test('keyword entry saves manual tags in one write, preserving phrases and existing automatic tags', async () => {
	const item = paper();
	assert.equal(await addCitationKeywords(item, ' Raman shift，偏振拉曼、MoS₂; Raman tensor, mos₂；已有', '/Citations'), 'saved');
	assert.deepEqual(item.entries.map(t => t.tag), ['Raman shift', '已有', '偏振拉曼', 'MoS₂', 'Raman tensor']);
	assert.deepEqual(item.entries.map(t => t.type), [1, 0, 0, 0, 0]);
	assert.equal(await addCitationKeywords(item, '偏振拉曼, RAMAN SHIFT', '/Citations'), 'duplicate');
	assert.equal(await addCitationKeywords(item, 'test; /我的引用', '/我的引用'), 'reserved');
	assert.equal(await addCitationKeywords(item, '/citations', '/我的引用'), 'reserved');
	assert.equal(item.saves, 1);
});

test('read-only, deleted and feed items reject writes, failed transaction restores tags and permits retry', async () => {
	for (const field of [{ editable: false }, { deleted: true }, { isFeedItem: true }, { isRegularItem: () => false }]) {
		const item = Object.assign(paper(), field);
		await assert.rejects(addCitationKeywords(item, 'X', '/Citations'));
		assert.equal(item.saves, 0);
	}
	const item = paper(), original = item.getTags();
	item.saveTx = async () => { throw Error('locked'); };
	await assert.rejects(addCitationKeywords(item, 'X, Y', '/Citations'), /locked/);
	assert.deepEqual(item.getTags(), original);
	item.saveTx = async () => {};
	assert.equal(await addCitationKeywords(item, 'X', '/Citations'), 'saved');
});

test('changing targets clears a draft, late completion never clears the next paper’s text', async () => {
	const doc = { createElement: () => ({
		append(...nodes) { this.children = [...(this.children || []), ...nodes]; },
		replaceChildren(...nodes) { this.children = nodes; },
		setAttribute() {}, focus() {}, addEventListener(type, fn) { this[type] = fn; },
	}) };
	const { root, render } = createCitationKeywords(doc, new AbortController().signal);
	const [chips, more, open, edit] = root.children;
	const [input, save] = edit.children;
	const a = paper(), b = paper(2);
	let finish;
	a.saveTx = () => new Promise(resolve => { finish = resolve; });
	render(a, '/Citations', true);
	assert.equal(open.textContent, '＋');
	assert.equal(chips.children.length, 1);
	const empty = paper(3);
	empty.entries.length = 0;
	render(empty, '/Citations', true);
	assert.equal(open.textContent, '＋ 添加关键词');
	for (const tag of ['ReS₂', 'MoS₂', 'Optics', 'Raman spectroscopy']) empty.addTag(tag, 0);
	render(empty, '/Citations', true);
	assert.equal(more.textContent, '+1');
	assert.equal(chips.children.length, 3);
	more.click();
	assert.equal(chips.children.length, 4);
	assert.equal(chips.children.at(-1).title, 'Raman spectroscopy');
	render(a, '/Citations', true);
	assert.equal(more.hidden, true);
	open.click();
	input.value = 'draft';
	render(b, '/Citations', true);
	assert.equal(input.value, '');
	render(a, '/Citations', true);
	open.click();
	input.value = 'first';
	save.click();
	render(b, '/Citations', true);
	open.click();
	input.value = 'next';
	finish();
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(input.value, 'next');
	assert.equal(a.entries.at(-1).tag, 'first');
	assert.equal(b.entries.length, 2);
	render(undefined, '/Citations', true);
	assert.equal(root.hidden, true);
});
