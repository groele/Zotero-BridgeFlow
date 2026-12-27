import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceSpotlightEngine } from '../src/domains/workspace/spotlight/spotlight-engine.ts';
import { WorkspaceSpotlightPanel } from '../src/domains/workspace/spotlight/spotlight-panel.ts';
import { spotlightPanelText, spotlightPlaceholder } from '../src/domains/workspace/spotlight/spotlight-panel-text.ts';
import { extractSpotlightHighlightTokens } from '../src/domains/workspace/spotlight/spotlight-row-renderer.ts';

function record(extra = {}) {
	return {
		project: 'Excitons', title: 'ReS₂ bilayer', item: '3:PAPER', attachment: '3:SI', annotation: '3:ANN',
		field: 'PL', value: '1550', unit: 'meV', filename: 'Liang SI.pdf', page: '5', pageLabel: 'S3', figure: 'Fig. S2',
		interpretation: 'Personal hypothesis 1.56 eV', excerpt: 'Measured at 5 K.', source: 'reported', ...extra,
	};
}

function fixture(t, rows = [record()]) {
	const events = [], alerts = [], copies = [], queries = [];
	const paper = { libraryID: 3, key: 'PAPER', id: 11, isRegularItem: () => true };
	const file = { libraryID: 3, key: 'SI', id: 12, parentItemID: 11, attachmentFilename: 'Liang SI.pdf',
		isPDFAttachment: () => true, fileExists: async () => true };
	const ann = { libraryID: 3, key: 'ANN', id: 13, parentItemID: 12, annotationPosition: '{"pageIndex":4}', annotationText: 'Measured at 5 K.' };
	const prefs = new Map(Object.entries({
		'workspace.enableSpotlight': true, 'workspace.research.enable': true, 'workspace.research.quickFind': true,
		'workspace.research.matchUnits': true, 'workspace.spotlightMaxResults': 10,
	}));
	const previous = globalThis.Zotero;
	t.after(() => { globalThis.Zotero = previous; });
	const host = globalThis.Zotero = {
		locale: 'en-US',
		Items: {
			getByLibraryAndKey: (lib, key) => [paper, file, ann].find(r => r.libraryID === lib && r.key === key),
			getAll: () => assert.fail('Must not scan the library'),
		},
		Reader: { open: async (...args) => { events.push(args); return {}; } },
	};
	const win = { document: {}, alert: msg => alerts.push(msg), confirm: () => false };
	const engine = new WorkspaceSpotlightEngine(prefs, { state: {}, research: { value: { rows } } }, {}, undefined, {
		csl: { formatItems: async ([item]) => { assert.equal(item, paper); return { text: '(Liang, 2025)' }; } },
		clipboard: { writePayload: (html, text) => { copies.push({ html, text }); return true; } },
	});
	const off = engine.evidence.attach(win, query => queries.push(query));
	t.after(off);
	const search = (term, page = 1) => engine.query(term, win, page);
	return { engine, win, host, file, ann, search, prefs, events, alerts, copies, queries };
}

test('project selection retains the typed quantity, command restores the window-local query, and ?? changes scope', t => {
	const { engine, win, host, search, queries } = fixture(t, [record(), record({ project: 'Other', value: '1560' })]);
	assert.match(spotlightPlaceholder(engine, win), /\? Evidence/);
	search('> project evidence')[0].action();
	assert.deepEqual(queries, ['?']);
	const choice = search('?1.55 eV');
	assert.deepEqual(choice.map(i => i.title), ['Excitons', 'Other']);
	choice[0].action();
	assert.equal(queries.at(-1), '?1.55 eV');
	const [hit] = search(queries.at(-1));
	assert.match(hit.title, /1550 meV · ReS₂ bilayer/);
	assert.match(hit.subtitle, /^SI · PDF p\. 5 · p\. S3 · Fig\. S2 · Liang SI\.pdf · PL/);
	assert.equal(hit.badge, 'Value');
	assert.match(spotlightPanelText(engine, win, '?').title, /Excitons/);
	assert.equal(engine.query('?1.55 eV', { document: {} }).length, 2);
	host.locale = 'zh-CN';
	search('> 项目证据')[0].action();
	assert.equal(queries.at(-1), '?1.55 eV');
	const projects = search('??oth');
	assert.equal(projects.length, 1);
	projects[0].action();
	assert.equal(queries.at(-1), '?1.55 eV');
	assert.deepEqual(search(queries.at(-1)), []);
	assert.match(spotlightPanelText(engine, win, '?1.55 eV').empty, /Other/);
	assert.equal(search('?1.56 eV').length, 1);
});

test('exact powers and original excerpts remain case-sensitive, private and legacy notes never become reported measurements', t => {
	const rows = [record(), record({ value: '12', unit: 'mW' }), record({ value: '12', unit: 'MW' }),
		record({ value: '', unit: '', excerpt: 'Legacy mix 1.56 eV', interpretation: undefined })];
	const before = structuredClone(rows);
	const { search, prefs } = fixture(t, rows);
	search('?')[0].action();
	assert.equal(search('?ReS2 1.55 eV PL').length, 1);
	assert.deepEqual(extractSpotlightHighlightTokens('?12 mW'), ['12', 'mW']);
	assert.equal(search('?1.56 eV').length, 0);
	assert.equal(search('?Personal hypothesis').length, 0);
	assert.equal(search('?Legacy mix').length, 0);
	assert.equal(search('?')[3].secondaryActions, undefined);
	for (const [query, amount] of [['?12 MW', '12 MW'], ['?12 mW', '12 mW'], ['?0.012 W', '12 mW']]) {
		const hits = search(query);
		assert.equal(hits.length, 1);
		assert.ok(hits[0].title.startsWith(amount));
	}
	const [excerpt] = search('?5 K');
	assert.equal(excerpt.badge, 'Excerpt');
	assert.ok(excerpt.title.startsWith('5 K'));
	assert.doesNotMatch(excerpt.subtitle, /hypothesis/);
	prefs.set('workspace.research.matchUnits', false);
	assert.equal(search('?1.55 eV').length, 0);
	assert.equal(search('?12 MW').length, 1);
	assert.deepEqual(rows, before);
});

test('Enter opens the exact annotation, Alt+Enter copies only verified source text and its citation', async t => {
	const { win, engine, search, events, copies, ann, alerts } = fixture(t);
	const panel = new WorkspaceSpotlightPanel(win, engine);
	let closes = 0;
	panel.open = () => {};
	panel.close = () => { closes++; };
	const enter = (items, altKey = false) => {
		panel.results = items;
		panel.handleKeydown({ key: 'Enter', altKey, preventDefault() {} });
	};
	enter(search('> project evidence'));
	enter(search('?'));
	assert.equal(closes, 0);
	const hits = search('?1.55 eV');
	enter(hits);
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(events, [[12, { annotationID: 'ANN' }, { openInWindow: false }]]);
	enter(hits, true);
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(closes, 2);
	assert.equal(copies[0].text, '“Measured at 5 K.” (Liang, 2025, p. S3)');
	assert.doesNotMatch(copies[0].html, /hypothesis/);
	ann.annotationText = 'Altered';
	await hits[0].secondaryActions.copyCitation();
	assert.equal(copies.length, 1);
	assert.equal(alerts.length, 1);
});

test('missing files, misplaced annotations, deleted projects and changed records cannot redirect a stale result', async t => {
	const rows = [record()];
	const { file, ann, search, events, copies, alerts } = fixture(t, rows);
	search('?')[0].action();
	const [hit] = search('?');
	file.fileExists = async () => false;
	await hit.action();
	await hit.secondaryActions.copyCitation();
	file.fileExists = async () => true;
	ann.parentItemID = 42;
	await hit.action();
	ann.parentItemID = 12;
	ann.deleted = true;
	await hit.action();
	ann.deleted = false;
	rows[0].annotation = '9:ANN';
	await hit.action();
	await search('?')[0].action();
	rows.length = 0;
	await hit.action();
	assert.deepEqual(search('?'), []);
	assert.deepEqual(events, []);
	assert.deepEqual(copies, []);
	assert.equal(alerts.length, 7);
});

test('pagination, closed panels and all three settings constrain searches and previously rendered actions', async t => {
	const { search, engine, win, prefs, events } = fixture(t, Array.from({ length: 25 }, () => record()));
	search('?')[0].action();
	assert.equal(search('?').length, 11);
	assert.equal(search('?', 2).length, 21);
	assert.equal(search('?', 3).length, 25);
	const [hit] = search('?');
	for (const key of ['workspace.research.quickFind', 'workspace.research.enable', 'workspace.enableSpotlight']) {
		prefs.set(key, false);
		assert.deepEqual(search('?'), []);
		assert.deepEqual(search('> project evidence'), []);
		assert.doesNotMatch(spotlightPlaceholder(engine, win), /\? Evidence/);
		await hit.action();
		prefs.set(key, true);
	}
	win.closed = true;
	await hit.action();
	assert.deepEqual(events, []);
});

test('switching project or disabling quick find while checking local file availability cancels the pending jump', async t => {
	const { file, events, search, prefs } = fixture(t, [record(), record({ project: 'B' })]);
	let finish;
	file.fileExists = () => new Promise(resolve => { finish = resolve; });
	search('?')[0].action();
	const run = search('?')[0].action();
	search('??B')[0].action();
	finish(true);
	await run;
	const another = search('?')[0].action();
	prefs.set('workspace.research.quickFind', false);
	finish(true);
	await another;
	assert.deepEqual(events, []);
});

test('the actual panel keeps project navigation inside the combobox and flushes pending input before Enter', async t => {
	const { win, engine, events } = fixture(t);
	const create = () => ({
		style: {}, children: [], classList: { add() {}, remove() {} }, isConnected: true,
		setAttribute() {}, removeAttribute() {}, addEventListener() {}, focus() {}, select() {},
		append(...items) { this.children.push(...items); }, appendChild(item) { this.append(item); },
		querySelector() { return null; }, replaceChildren(...items) { this.children = items; },
		remove() { this.isConnected = false; }, setSelectionRange(a, b) { this.range = [a, b]; },
	});
	Object.assign(win.document, { documentElement: create(), createElementNS: create, createDocumentFragment: create,
		querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {} });
	let ownedTasks = 0;
	Object.assign(win, { setTimeout: () => 7, clearTimeout() {},
		AbortController: class extends AbortController { constructor() { super(); ownedTasks++; } },
	});
	const panel = new WorkspaceSpotlightPanel(win, engine);
	const enter = () => panel.handleKeydown({ key: 'Enter', preventDefault() {} });
	engine.query('> project evidence', win)[0].action();
	assert.ok(panel.isOpen());
	assert.equal(panel.inputEl.value, '?');
	panel.inputEl.value = '?1.55 eV';
	panel.scheduleResults(75);
	enter();
	assert.ok(ownedTasks > 0, 'Use the owning window even when the add-on sandbox lacks AbortController');
	assert.ok(panel.isOpen());
	assert.equal(panel.inputEl.value, '?1.55 eV');
	assert.deepEqual(panel.inputEl.range, [1, 8]);
	assert.equal(panel.results.length, 1);
	assert.match(panel.results[0].title, /^1550 meV/);
	panel.inputEl.value = '?1.56 eV';
	panel.scheduleResults(75);
	enter();
	assert.deepEqual(events, []);
	assert.deepEqual(panel.results, []);
	panel.close();
	assert.ok(!panel.isOpen());
	engine.query('??Excitons', win)[0].action();
	assert.equal(panel.inputEl.value, '?1.56 eV');
	panel.destroy();
	engine.query('> project evidence', win)[0].action();
	assert.ok(!panel.isOpen());
});
