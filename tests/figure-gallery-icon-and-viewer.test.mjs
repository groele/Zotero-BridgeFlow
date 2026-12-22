import test from 'node:test';
import assert from 'node:assert/strict';
import { DomainPortRegistry } from '../src/kernel/domain-ports.ts';
import {
	FIGURE_LIBRARY_ICON_DATA_URI,
	FIGURE_LIBRARY_ICON_SVG,
	FIGURE_LIBRARY_TAB_ICON_CSS,
	FIGURE_LIBRARY_TAB_ICON_STYLE_ID,
	FIGURE_LIBRARY_TAB_TYPE,
	createFigureLibraryIcon,
	ensureFigureLibraryTabIconStyle,
} from '../src/domains/workspace/research/figure-library-icon.ts';
import {
	FIGURE_LIBRARY_PAGE_ID,
	closeFigureLibraryPage,
	openFigureLibraryPage,
} from '../src/domains/workspace/research/figure-gallery-page.ts';
import { FIGURE_GALLERY_CSS } from '../src/domains/workspace/research/figure-gallery-styles.ts';
import {
	FIGURE_LIBRARY_TOOLBAR_BTN_ID,
	FigureLibraryToolbarController,
} from '../src/domains/workspace/research/figure-toolbar-button.ts';
import { FigureBookmarksStore } from '../src/domains/workspace/store/figure-bookmarks.ts';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
const HD_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAACAAMAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

function createMemoryIOUtils() {
	const files = new Map();
	return {
		files,
		io: {
			async makeDirectory() {},
			async exists(p) { return files.has(p); },
			async readUTF8(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8');
			},
			async writeUTF8(p, text) { files.set(p, String(text)); },
			async read(p) {
				const raw = files.get(p);
				if (raw === undefined) throw new Error('ENOENT');
				return raw instanceof Uint8Array ? raw : new Uint8Array(Buffer.from(String(raw)));
			},
			async write(p, bytes) { files.set(p, new Uint8Array(bytes)); },
			async remove(p) { files.delete(p); },
			async copy(src, dst) { if (files.has(src)) files.set(dst, files.get(src)); },
		},
	};
}

function createInteractiveDom(itemsById, locale = 'zh-CN') {
	const openedTabs = [];
	const tabMap = new Map();
	const docListeners = new Map();
	const revokedUrls = [];
	const focusCalls = [];
	let blobSeq = 0;

	const makeEl = (tag) => {
		const attrs = new Map();
		const listeners = new Map();
		const children = [];
		let text = '';
		let explicitValue = null;
		const el = {
			tagName: String(tag).toUpperCase(),
			ownerDocument: null,
			parentElement: null,
			id: '',
			type: '',
			className: '',
			title: '',
			placeholder: '',
			alt: '',
			src: '',
			hidden: false,
			disabled: false,
			draggable: true,
			tabIndex: 0,
			scrollTop: 0,
			clientWidth: 0,
			clientHeight: 0,
			naturalWidth: 0,
			naturalHeight: 0,
			isContentEditable: false,
			dataset: {},
			style: { cssText: '', aspectRatio: '', minWidth: '', overflow: '', display: '', transform: '', setProperty() {} },
			children,
			get value() {
				if (explicitValue !== null) return explicitValue;
				if (el.tagName === 'SELECT') return el.options[0]?.value ?? '';
				return '';
			},
			set value(v) { explicitValue = String(v ?? ''); },
			get options() { return children.filter((c) => c.tagName === 'OPTION'); },
			get nextSibling() {
				if (!el.parentElement) return null;
				const idx = el.parentElement.children.indexOf(el);
				return idx >= 0 ? (el.parentElement.children[idx + 1] ?? null) : null;
			},
			get isConnected() {
				let cur = el;
				while (cur) {
					if (cur === doc.documentElement || cur === doc.body || cur.dataset?.tabHostRoot === '1') return true;
					cur = cur.parentElement;
				}
				return false;
			},
			get textContent() {
				if (children.length) return text + children.map((c) => c.textContent).join('');
				return text;
			},
			set textContent(v) {
				text = String(v ?? '');
				children.length = 0;
			},
			contains(node) {
				let cur = node;
				while (cur) {
					if (cur === el) return true;
					cur = cur.parentElement;
				}
				return false;
			},
			focus(focusOpts) {
				doc.activeElement = el;
				focusCalls.push({ el, focusOpts });
			},
			setAttribute(k, v) {
				attrs.set(k, String(v));
				if (k === 'id') el.id = String(v);
				if (k === 'class') el.className = String(v);
			},
			getAttribute(k) {
				if (k === 'class') return el.className || attrs.get(k) || null;
				return attrs.has(k) ? attrs.get(k) : null;
			},
			removeAttribute(k) { attrs.delete(k); },
			hasAttribute(k) { return attrs.has(k); },
			appendChild(node) {
				if (node.parentElement) node.remove();
				node.parentElement = el;
				children.push(node);
				return node;
			},
			append(...nodes) { for (const n of nodes) el.appendChild(n); },
			insertBefore(child, ref) {
				if (!ref) return el.appendChild(child);
				const idx = children.indexOf(ref);
				if (idx < 0) return el.appendChild(child);
				if (child.parentElement) child.remove();
				child.parentElement = el;
				children.splice(children.indexOf(ref), 0, child);
				return child;
			},
			replaceChildren(...nodes) {
				for (const c of children) c.parentElement = null;
				children.length = 0;
				text = '';
				for (const n of nodes) el.appendChild(n);
			},
			remove() {
				if (!el.parentElement) return;
				const idx = el.parentElement.children.indexOf(el);
				if (idx >= 0) el.parentElement.children.splice(idx, 1);
				el.parentElement = null;
			},
			addEventListener(type, fn) {
				const list = listeners.get(type) ?? [];
				list.push(fn);
				listeners.set(type, list);
			},
			removeEventListener(type, fn) {
				const list = listeners.get(type);
				if (!list) return;
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			dispatchEvent(ev) {
				const event = { target: el, defaultPrevented: false, stopped: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, ...ev };
				for (const fn of [...(listeners.get(event.type) ?? [])]) fn(event);
				return event;
			},
			click(override) {
				if (el.disabled) return null;
				return el.dispatchEvent({ type: 'click', ...override });
			},
			querySelectorAll(sel) {
				const out = [];
				const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
				const matchOne = (n, part) => {
					if (part.startsWith('.')) return n.className.split(/\s+/).includes(part.slice(1));
					if (part.startsWith('#')) return n.id === part.slice(1);
					const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
					if (attrMatch) return attrMatch[2] === undefined ? n.hasAttribute(attrMatch[1]) : n.getAttribute(attrMatch[1]) === attrMatch[2];
					return n.tagName.toLowerCase() === part.toLowerCase();
				};
				const walk = (node) => {
					for (const c of node.children) {
						if (parts.some((p) => matchOne(c, p))) out.push(c);
						walk(c);
					}
				};
				walk(el);
				return out;
			},
			querySelector(sel) { return el.querySelectorAll(sel)[0] ?? null; },
		};
		el.ownerDocument = doc;
		return el;
	};

	const doc = {
		defaultView: null,
		documentElement: null,
		head: null,
		body: null,
		activeElement: null,
		addEventListener(type, fn) {
			const list = docListeners.get(type) ?? [];
			list.push(fn);
			docListeners.set(type, list);
		},
		removeEventListener(type, fn) {
			const list = docListeners.get(type);
			if (!list) return;
			const idx = list.indexOf(fn);
			if (idx >= 0) list.splice(idx, 1);
		},
		dispatchDocEvent(ev) {
			const event = { defaultPrevented: false, stopped: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() { event.stopped = true; }, ...ev };
			for (const fn of [...(docListeners.get(event.type) ?? [])]) fn(event);
			return event;
		},
		listenerCount(type) { return (docListeners.get(type) ?? []).length; },
		createElementNS(_ns, tag) { return makeEl(tag); },
		getElementById(id) {
			const walk = (node) => {
				if (!node) return null;
				if (node.id === id) return node;
				for (const c of node.children) {
					const hit = walk(c);
					if (hit) return hit;
				}
				return null;
			};
			return walk(doc.documentElement);
		},
		querySelector(sel) { return doc.documentElement.querySelector(sel); },
		querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
	};
	doc.documentElement = makeEl('html');
	doc.head = makeEl('head');
	doc.body = makeEl('body');
	doc.documentElement.append(doc.head, doc.body);

	const toolbar = makeEl('toolbar');
	toolbar.id = 'zotero-items-toolbar';
	const spacer = makeEl('spacer');
	spacer.setAttribute('flex', '1');
	toolbar.appendChild(spacer);
	doc.body.appendChild(toolbar);

	const byLibKey = new Map();
	for (const it of itemsById.values()) byLibKey.set(`${it.libraryID}:${it.key}`, it);

	const tabHost = {
		selectedID: 'zotero-pane',
		add(spec) {
			const id = `tab-${openedTabs.length + 1}`;
			const container = makeEl('div');
			container.dataset.tabHostRoot = '1';
			doc.body.appendChild(container);
			// Mirror real Zotero TabBar DOM: <div class="tab"><span class="icon icon-css icon-item-type tab-icon" data-item-type={icon}></span></div>
			const tabNode = makeEl('div');
			tabNode.className = 'tab selected';
			tabNode.setAttribute('data-id', id);
			const iconSpan = makeEl('span');
			iconSpan.className = 'icon icon-css icon-item-type tab-icon';
			if (spec.data?.icon) iconSpan.setAttribute('data-item-type', String(spec.data.icon));
			tabNode.appendChild(iconSpan);
			doc.body.appendChild(tabNode);
			const rec = { id, spec, container, tabNode, iconSpan, closed: false };
			openedTabs.push(rec);
			tabMap.set(id, rec);
			tabHost.selectedID = id;
			return { id, container };
		},
		select(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) throw new Error('Tab missing');
			tabHost.selectedID = id;
			for (const entry of tabMap.values()) {
				entry.tabNode.className = entry.id === id ? 'tab selected' : 'tab';
			}
		},
		close(id) {
			const rec = tabMap.get(id);
			if (!rec || rec.closed) return;
			rec.closed = true;
			rec.container.remove();
			rec.tabNode.remove();
			rec.spec.onClose?.();
		},
	};

	const win = {
		document: doc,
		AbortController,
		Blob,
		Zotero_Tabs: tabHost,
		URL: {
			createObjectURL: () => `blob:test-${++blobSeq}`,
			revokeObjectURL: (url) => { revokedUrls.push(url); },
		},
		confirm: () => true,
		ZoteroPane: { getSelectedItems: () => [], getSelectedCollections: () => [] },
		Zotero: {
			locale,
			Items: {
				get: (id) => itemsById.get(id),
				getByLibraryAndKey: (lib, key) => byLibKey.get(`${lib}:${key}`),
				getAll: async () => [],
				getAsync: async () => [],
			},
			Annotations: {
				hasCacheImage: async (ann) => ann.annotationType === 'image',
				getCacheImagePath: (ann) => `C:\\zotero\\cache\\${ann.key}.png`,
			},
			File: {
				generateDataURI: async (p) => `data:image/png;base64,${Buffer.from(`HD-PNG:${p}`).toString('base64')}`,
			},
		},
	};
	doc.defaultView = win;
	return { win, doc, toolbar, tabHost, openedTabs, revokedUrls, focusCalls, makeEl };
}

test('Icon consistency: Zotero tab, page header title, and main toolbar share the same colorful picture-bookmark SVG, scoped 16px tab CSS, self-heals stale style, and persists on switch & reopen', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const { win, doc, tabHost, openedTabs } = createInteractiveDom(new Map(), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	// Pre-inject a stale 4-square tab icon style to verify self-healing overwrite
	const staleStyle = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
	staleStyle.id = FIGURE_LIBRARY_TAB_ICON_STYLE_ID;
	staleStyle.textContent = '.tab-icon[data-item-type="bridgeflow-figure-library"]{background:url("data:image/svg+xml;charset=utf-8,old-four-squares")}';
	doc.head.appendChild(staleStyle);

	// Mount main toolbar button
	const tbCtrl = new FigureLibraryToolbarController({ isVisible: () => true, onOpen() {} });
	tbCtrl.attachWindow(win);
	t.after(() => tbCtrl.dispose());

	const figureBookmarks = new FigureBookmarksStore('mem-icon');
	await figureBookmarks.load();
	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};
	const kernel = { ports: new DomainPortRegistry(), prefs: { get: () => true } };

	assert.equal(openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} }), true);
	t.after(() => closeFigureLibraryPage(win));

	// 1. Verify tab icon style is self-healed to the exact shared picture-bookmark SVG (no 4-square remnant)
	const styleEl = doc.getElementById(FIGURE_LIBRARY_TAB_ICON_STYLE_ID);
	assert.ok(styleEl);
	assert.equal(styleEl.textContent, FIGURE_LIBRARY_TAB_ICON_CSS);
	assert.ok(styleEl.textContent.includes(FIGURE_LIBRARY_ICON_DATA_URI));
	assert.doesNotMatch(styleEl.textContent, /old-four-squares|e11d48|rx%3D%221\.4%22/i);

	// Verify exact 16px tab sizing matching Zotero's native `.tab .tab-icon`, and strict selector scoping
	assert.match(styleEl.textContent, /width:16px !important;height:16px !important;flex:0 0 16px/);
	const selectorBlock = styleEl.textContent.split('{')[0];
	for (const selector of selectorBlock.split(',')) {
		assert.ok(
			selector.includes(`[data-item-type="${FIGURE_LIBRARY_TAB_TYPE}"]`),
			`Selector must be scoped strictly to Figure Library tab: ${selector}`,
		);
	}

	// Verify Zotero tab DOM carries data-item-type="bridgeflow-figure-library"
	assert.equal(openedTabs.length, 1);
	assert.equal(openedTabs[0].spec.type, FIGURE_LIBRARY_TAB_TYPE);
	assert.equal(openedTabs[0].spec.data.icon, FIGURE_LIBRARY_TAB_TYPE);
	assert.equal(openedTabs[0].iconSpan.getAttribute('data-item-type'), FIGURE_LIBRARY_TAB_TYPE);

	// 2. Verify all 3 surfaces (toolbar button, page header title, tab data URI) share identical geometry & colors
	const tbSvg = doc.getElementById(FIGURE_LIBRARY_TOOLBAR_BTN_ID).querySelector('svg');
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	const brandSvg = pageEl.querySelector('.zbf-fl-brand-icon');
	assert.ok(tbSvg && brandSvg);

	const decodeTabSvg = decodeURIComponent(FIGURE_LIBRARY_ICON_DATA_URI.replace('data:image/svg+xml;charset=utf-8,', ''));
	assert.equal(decodeTabSvg, FIGURE_LIBRARY_ICON_SVG);

	const extractShapeFingerprint = (svgEl) => ({
		viewBox: svgEl.getAttribute('viewBox'),
		rect: svgEl.querySelector('rect')?.getAttribute('x') + ',' + svgEl.querySelector('rect')?.getAttribute('width'),
		circle: svgEl.querySelector('circle')?.getAttribute('cx') + ',' + svgEl.querySelector('circle')?.getAttribute('fill'),
		paths: svgEl.querySelectorAll('path').map((p) => p.getAttribute('d')),
		stops: svgEl.querySelectorAll('stop').map((s) => s.getAttribute('stop-color')),
	});
	const tbFp = extractShapeFingerprint(tbSvg);
	const brandFp = extractShapeFingerprint(brandSvg);
	assert.deepEqual(tbFp, brandFp);
	assert.equal(tbFp.viewBox, '0 0 24 24');
	assert.deepEqual(tbFp.stops, ['#4F8BFF', '#4338CA', '#A5F3FC', '#38BDF8', '#FCD34D', '#F59E0B']);
	for (const d of tbFp.paths) assert.ok(decodeTabSvg.includes(d), 'tab SVG shares exact path geometry');
	for (const c of tbFp.stops) assert.ok(decodeTabSvg.includes(c), 'tab SVG shares exact gradient palette');

	// Verify unique gradient IDs between toolbar SVG and page header SVG (zero DOM ID collision)
	const tbGradIds = new Set(tbSvg.querySelectorAll('linearGradient').map((g) => g.getAttribute('id')));
	const brandGradIds = new Set(brandSvg.querySelectorAll('linearGradient').map((g) => g.getAttribute('id')));
	assert.equal(tbGradIds.size, 3);
	assert.equal(brandGradIds.size, 3);
	for (const id of tbGradIds) assert.equal(brandGradIds.has(id), false, 'inline SVG gradient IDs must not collide');

	// 3. Switch away and back, then close and reopen -> tab icon & style stay intact
	tabHost.selectedID = 'zotero-pane';
	assert.equal(openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} }), true);
	assert.equal(openedTabs.length, 1);
	assert.equal(tabHost.selectedID, openedTabs[0].id);
	assert.equal(openedTabs[0].iconSpan.getAttribute('data-item-type'), FIGURE_LIBRARY_TAB_TYPE);
	assert.equal(doc.getElementById(FIGURE_LIBRARY_TAB_ICON_STYLE_ID).textContent, FIGURE_LIBRARY_TAB_ICON_CSS);

	// Close tab and remove style tag externally, then reopen -> icon style restores automatically
	tabHost.close(openedTabs[0].id);
	doc.getElementById(FIGURE_LIBRARY_TAB_ICON_STYLE_ID).remove();
	assert.equal(openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} }), true);
	assert.equal(openedTabs.length, 2);
	assert.equal(openedTabs[1].iconSpan.getAttribute('data-item-type'), FIGURE_LIBRARY_TAB_TYPE);
	assert.equal(doc.getElementById(FIGURE_LIBRARY_TAB_ICON_STYLE_ID).textContent, FIGURE_LIBRARY_TAB_ICON_CSS);

	// Direct helper sanity check
	const directIcon = createFigureLibraryIcon(doc, 16);
	assert.equal(directIcon.getAttribute('width'), '16');
	assert.equal(directIcon.getAttribute('height'), '16');
	ensureFigureLibraryTabIconStyle(doc);
});

test('Lightbox browsing: filtered-only prev/next & arrow keys, text-input & IME shortcut guard, zoom fit/100% + drag pan, and scroll/focus preservation on Esc close', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paper = { id: 1, key: 'P1', libraryID: 1, isRegularItem: () => true, getField: () => 'MoS2 Photonics', getAttachments: () => [2] };
	const pdf = { id: 2, key: 'PDF1', libraryID: 1, parentItemID: 1, attachmentFilename: 'mos2.pdf', isPDFAttachment: () => true, getAnnotations: () => [] };
	const { win, doc, revokedUrls, focusCalls } = createInteractiveDom(new Map([[1, paper], [2, pdf]]), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-viewer');
	await figureBookmarks.load();
	const addBm = async (figure, kind, category, page) => {
		const res = await figureBookmarks.toggle(`att:1:PDF1|p:${page}|fig:${figure.toLowerCase()}`, {
			item: '1:P1', title: 'MoS2 Photonics', attachment: '1:PDF1', annotation: '',
			page, pageLabel: '', figure, kind, caption: `${figure} caption`,
		}, { attachmentID: 2, page, figure, thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 900, height: 600 });
		await figureBookmarks.update(res.id, { category });
		await new Promise((r) => setTimeout(r, 2));
		return res.id;
	};
	const id1 = await addBm('Fig. 1', 'figure', 'Raman', 1);
	await addBm('Table 1', 'table', 'Summary', 2);
	const id3 = await addBm('Fig. 2', 'figure', 'Raman', 3);
	await addBm('Fig. 3', 'figure', 'XRD', 4);

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};
	const kernel = { ports: new DomainPortRegistry(), prefs: { get: () => true } };

	openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} });
	t.after(() => closeFigureLibraryPage(win));
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	const scrollEl = pageEl.querySelector('.zbf-fl-scroll');

	// Filter to category "Raman" -> strictly 2 figures from same paper ordered naturally (Fig. 1, then Fig. 2)
	const catSelect = pageEl.querySelector('.zbf-fl-cat');
	catSelect.value = 'Raman';
	catSelect.dispatchEvent({ type: 'change' });
	await new Promise((r) => setTimeout(r, 15));

	const filteredCards = pageEl.querySelectorAll('.zbf-fl-card');
	assert.equal(filteredCards.length, 2);
	assert.deepEqual(filteredCards.map((c) => c.getAttribute('data-figure-id')), [id1, id3]);

	// Simulate user scrolled down and focused on first filtered card
	scrollEl.scrollTop = 480;
	filteredCards[0].focus();
	assert.equal(doc.activeElement, filteredCards[0]);

	// Open detail lightbox
	filteredCards[0].click();
	await new Promise((r) => setTimeout(r, 15));
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	assert.ok(detail);
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 2');
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 1');
	const prevBtn = detail.querySelector('[data-nav="prev"]');
	const nextBtn = detail.querySelector('[data-nav="next"]');
	assert.equal(prevBtn.disabled, true);
	assert.equal(nextBtn.disabled, false);
	// Opening moves focus into lightbox stage with preventScroll so keyboard works immediately
	assert.equal(doc.activeElement, detail.querySelector('.zbf-fl-stage'));

	// ArrowRight moves to 2nd filtered item; repeated ArrowRight stays strictly within filtered results
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '2 / 2');
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2');
	assert.equal(prevBtn.disabled, false);
	assert.equal(nextBtn.disabled, true);

	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowRight' });
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2', 'never leaks unfiltered items');

	// Text input & IME guard: ArrowLeft inside input/textarea/contentEditable/isComposing MUST NOT navigate
	const noteArea = detail.querySelector('textarea');
	noteArea.focus();
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowLeft', target: noteArea });
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2');

	const figInput = detail.querySelectorAll('input')[0];
	figInput.focus();
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowLeft', target: figInput });
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2');

	// IME composing blocks both ArrowLeft and Escape
	detail.querySelector('.zbf-fl-stage').focus();
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowLeft', isComposing: true });
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2');
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape', isComposing: true });
	assert.ok(pageEl.querySelector('.zbf-fl-detail-backdrop'), 'IME Escape must not close lightbox');

	// Modifier key ignores ArrowLeft
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowLeft', ctrlKey: true });
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 2');

	// Plain ArrowLeft returns to item 1
	doc.dispatchDocEvent({ type: 'keydown', key: 'ArrowLeft' });
	await new Promise((r) => setTimeout(r, 10));
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 2');
	assert.equal(detail.querySelector('.zbf-fl-side-title').textContent, 'Fig. 1');

	// Zoom fit -> actual (100%) -> pointer drag pan -> post-drag click does NOT zoom out -> next plain click returns to fit
	const stageView = detail.querySelector('.zbf-fl-stage-view');
	const img = stageView.querySelector('img');
	assert.ok(img);
	assert.equal(stageView.getAttribute('data-zoom'), 'fit');
	assert.equal(img.draggable, false);
	assert.match(FIGURE_GALLERY_CSS, /\.zbf-fl-stage-view img\{[^}]*object-fit:contain/);

	const zoomBtn = detail.querySelectorAll('button').find((b) => b.textContent === '原尺寸');
	assert.ok(zoomBtn);
	zoomBtn.click();
	assert.equal(stageView.getAttribute('data-zoom'), 'actual');
	assert.equal(zoomBtn.textContent, '适应窗口');

	stageView.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, clientX: 100, clientY: 100 });
	assert.equal(stageView.getAttribute('data-panning'), 'true');
	doc.dispatchDocEvent({ type: 'pointermove', clientX: 155, clientY: 132 });
	assert.equal(stageView.getAttribute('data-pan-x'), '55');
	assert.equal(stageView.getAttribute('data-pan-y'), '32');
	assert.equal(img.style.transform, 'translate(55px, 32px)');
	doc.dispatchDocEvent({ type: 'pointerup' });
	assert.equal(stageView.getAttribute('data-panning'), null);

	// Immediate click after drag must NOT zoom back to fit
	img.click();
	assert.equal(stageView.getAttribute('data-zoom'), 'actual');
	// Subsequent plain click returns to fit and resets pan
	img.click();
	assert.equal(stageView.getAttribute('data-zoom'), 'fit');
	assert.equal(stageView.getAttribute('data-pan-x'), '0');
	assert.equal(stageView.getAttribute('data-pan-y'), '0');
	assert.equal(img.style.transform, '');

	// Edit & save inside modal (re-renders grid), then Esc closes and restores exact scrollTop + card focus
	noteArea.value = 'Updated Raman shift';
	const saveBtn = detail.querySelectorAll('button').find((b) => b.textContent === '保存修改');
	await saveBtn.click();
	await new Promise((r) => setTimeout(r, 15));
	assert.equal(scrollEl.scrollTop, 480);

	// Close via Escape
	const keydownListenersBefore = doc.listenerCount('keydown');
	assert.ok(keydownListenersBefore >= 1);
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	assert.equal(pageEl.querySelector('.zbf-fl-detail-backdrop'), null);
	assert.equal(doc.listenerCount('keydown'), keydownListenersBefore - 1);
	assert.equal(scrollEl.scrollTop, 480, 'scroll position preserved on close');
	assert.equal(doc.activeElement?.getAttribute?.('data-figure-id'), id1, 'focus restored to opened card');
	assert.equal(focusCalls.at(-1)?.focusOpts?.preventScroll, true);
	assert.ok(revokedUrls.length >= 1, 'deferred blob URLs revoked on close');
});

test('High-resolution image priority: prefers lossless annotation PNG, upgrades low-res cached bookmark via PDF snapshot, supports collapsible info drawer & en-US copy', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => { globalThis.Zotero = prevZ; globalThis.IOUtils = prevIO; });

	const paper = { id: 10, key: 'P10', libraryID: 1, isRegularItem: () => true, getField: () => 'Perovskite Film', getAttachments: () => [20] };
	const pdf = { id: 20, key: 'PDF20', libraryID: 1, parentItemID: 10, attachmentFilename: 'perov.pdf', isPDFAttachment: () => true, getAnnotations: () => [30] };
	const ann = { id: 30, key: 'ANN30', libraryID: 1, parentItemID: 20, annotationType: 'image', annotationPosition: '{"pageIndex":2}' };
	const { win, doc } = createInteractiveDom(new Map([[10, paper], [20, pdf], [30, ann]]), 'en-US');
	globalThis.Zotero = win.Zotero;

	const figureBookmarks = new FigureBookmarksStore('mem-hd');
	await figureBookmarks.load();
	// 1. Low-res PDF figure bookmark (320x200) -> should upgrade via renderFigureSnapshot (880x550)
	await figureBookmarks.toggle('att:1:PDF20|p:2|fig:fig. 1', {
		item: '1:P10', title: 'Perovskite Film', attachment: '1:PDF20', annotation: '',
		page: 2, pageLabel: '', figure: 'Fig. 1', kind: 'figure', caption: 'SEM image',
	}, { attachmentID: 20, page: 2, figure: 'Fig. 1', thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 320, height: 200 });
	await new Promise((r) => setTimeout(r, 2));
	// 2. Annotation bookmark with cached jpeg -> should prefer lossless Zotero annotation PNG
	await figureBookmarks.toggle('ann:1:ANN30', {
		item: '1:P10', title: 'Perovskite Film', attachment: '1:PDF20', annotation: '1:ANN30',
		page: 3, pageLabel: '', figure: 'Fig. 2', kind: 'annotation', caption: 'Snapped plot',
	}, { annotationID: 30, page: 3, figure: 'Fig. 2', thumbnailDataUrl: TINY_JPEG_DATA_URL, width: 400, height: 300 });

	let snapCalls = 0;
	const ports = new DomainPortRegistry();
	ports.register('pdf-reader', {
		renderEvidencePage: async () => {},
		renderFigureSnapshot: async () => {
			snapCalls++;
			return { url: HD_JPEG_DATA_URL, cropped: true, width: 880, height: 550 };
		},
	});
	const kernel = { ports, prefs: { get: () => true } };
	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};

	openFigureLibraryPage({ win, kernel, store, onOpenResearchDesk() {} });
	t.after(() => closeFigureLibraryPage(win));
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	await new Promise((r) => setTimeout(r, 15));

	const cards = pageEl.querySelectorAll('.zbf-fl-card');
	assert.equal(cards.length, 2);

	// Open first card (Fig. 1 low-res bookmark) -> upgrades to 880x550 HD snapshot
	cards[0].click();
	await new Promise((r) => setTimeout(r, 20));
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	const stageView = detail.querySelector('.zbf-fl-stage-view');
	assert.equal(snapCalls, 1);
	const img0 = stageView.querySelector('img');
	assert.ok(img0);
	assert.equal(img0.src, HD_JPEG_DATA_URL);
	assert.equal(img0.getAttribute('data-source'), 'hd');

	// Verify en-US bilingual controls & collapsible info drawer
	const infoBtn = detail.querySelectorAll('button').find((b) => b.textContent === 'Info');
	const modal = detail.querySelector('.zbf-fl-detail');
	assert.ok(infoBtn);
	assert.equal(modal.getAttribute('data-side-open'), 'true');
	infoBtn.click();
	assert.equal(modal.getAttribute('data-side-open'), 'false');
	infoBtn.click();
	assert.equal(modal.getAttribute('data-side-open'), 'true');
	assert.equal(detail.querySelector('[data-nav="prev"]').getAttribute('aria-label'), 'Previous (←)');
	assert.equal(detail.querySelector('[data-nav="next"]').getAttribute('aria-label'), 'Next (→)');

	// Navigate to second card (Fig. 2 annotation) -> prefers lossless PNG from Zotero.Annotations
	detail.querySelector('[data-nav="next"]').click();
	await new Promise((r) => setTimeout(r, 15));
	const img1 = stageView.querySelector('img');
	assert.ok(img1);
	assert.ok(img1.src.startsWith('data:image/png;base64,'));
	assert.equal(img1.getAttribute('data-source'), 'hd');
});

test('Figure Library: removes Research Desk button, copies PNG & caption, navigates via edge buttons & filmstrip, zooms, and sorts', async (t) => {
	const prevZ = globalThis.Zotero;
	const prevIO = globalThis.IOUtils;
	const mem = createMemoryIOUtils();
	globalThis.IOUtils = mem.io;
	t.after(() => {
		globalThis.Zotero = prevZ;
		globalThis.IOUtils = prevIO;
	});

	const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
	const pngBytes = Buffer.from(PNG_1X1_BASE64, 'base64');
	const paper = { id: 10, key: 'P10', libraryID: 1, isRegularItem: () => true, getField: () => 'Ferroelectricity in ReS2', getAttachments: () => [20] };
	const pdf = { id: 20, key: 'PDF20', libraryID: 1, parentItemID: 10, attachmentFilename: 'ReS2.pdf', isPDFAttachment: () => true, getAnnotations: () => [] };
	const { win, doc } = createInteractiveDom(new Map([[10, paper], [20, pdf]]), 'zh-CN');
	globalThis.Zotero = win.Zotero;

	const copiedPayloads = [];
	const copiedTexts = [];
	const downloads = [];
	const origCreateNS = doc.createElementNS.bind(doc);
	doc.createElementNS = (ns, tag) => {
		const node = origCreateNS(ns, tag);
		if (String(tag).toLowerCase() === 'a') {
			node.click = () => { downloads.push({ href: node.href, download: node.download }); };
		}
		return node;
	};
	class MockClipboardItem {
		constructor(items) { this.items = items; }
	}
	win.ClipboardItem = MockClipboardItem;
	win.navigator = {
		clipboard: {
			write: async (items) => { copiedPayloads.push(items); },
			writeText: async (text) => { copiedTexts.push(text); },
		},
	};

	const figureBookmarks = new FigureBookmarksStore('mem-enh');
	await figureBookmarks.load();
	const addBm = async (figure, category, page, note) => {
		const res = await figureBookmarks.toggle(`att:1:PDF20|p:${page}|fig:${figure.toLowerCase()}`, {
			item: '1:P10', title: 'Ferroelectricity in ReS2', attachment: '1:PDF20', annotation: '',
			page, pageLabel: '', figure, kind: 'figure', caption: note,
		}, {
			attachmentID: 20, page, figure,
			thumbnailDataUrl: `data:image/png;base64,${PNG_1X1_BASE64}`,
			width: 400, height: 300,
		});
		await figureBookmarks.update(res.id, { category, note });
		await new Promise((r) => setTimeout(r, 3));
		return res.id;
	};
	await addBm('Fig. 1', 'Crystal', 1, 'Top and side views');
	await addBm('Fig. 2', 'Band', 2, 'Electronic structure');
	await addBm('Fig. 3', 'Raman', 3, 'Raman shifts');
	mem.files.forEach((_, k) => { if (k.endsWith('.png')) mem.files.set(k, pngBytes); });

	const store = {
		figureBookmarks,
		research: { value: { version: 1, revisions: {}, rows: [], views: {} }, save: async () => true },
	};
	const kernel = { ports: new DomainPortRegistry(), prefs: { get: () => true } };

	openFigureLibraryPage({ win, kernel, store });
	t.after(() => closeFigureLibraryPage(win));
	const pageEl = doc.getElementById(FIGURE_LIBRARY_PAGE_ID);
	await new Promise((r) => setTimeout(r, 20));

	// 1. No "高级科研工作区" button anywhere
	assert.equal(pageEl.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);

	// 2. Sort selector works (recent reverses chronological order; category sorts alphabetically)
	const sortSelect = pageEl.querySelector('.zbf-fl-sort');
	assert.ok(sortSelect);
	sortSelect.value = 'recent';
	sortSelect.dispatchEvent({ type: 'change' });
	assert.match(pageEl.querySelectorAll('.zbf-fl-card-title')[0].textContent, /Fig\. 3/);
	sortSelect.value = 'category';
	sortSelect.dispatchEvent({ type: 'change' });
	assert.match(pageEl.querySelectorAll('.zbf-fl-card-title')[0].textContent, /Fig\. 2/);
	sortSelect.value = 'paper';
	sortSelect.dispatchEvent({ type: 'change' });
	assert.match(pageEl.querySelectorAll('.zbf-fl-card-title')[0].textContent, /Fig\. 1/);

	// 3. Card quick-copy copies PNG via Web Clipboard API
	const quickCopyBtn = pageEl.querySelectorAll('.zbf-fl-card')[0].querySelector('[data-action="quick-copy"]');
	assert.ok(quickCopyBtn);
	// Override fetch to serve PNG blob for blob: URLs
	win.fetch = async () => ({ ok: true, blob: async () => new Blob([pngBytes], { type: 'image/png' }) });
	quickCopyBtn.click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(copiedPayloads.length, 1);
	assert.equal(quickCopyBtn.getAttribute('data-copied'), 'true');

	// 4. Open lightbox: verify no Research Desk button, edge nav buttons, bottom filmstrip, copy, download, caption copy, zoom
	pageEl.querySelectorAll('.zbf-fl-card')[0].click();
	await new Promise((r) => setTimeout(r, 20));
	const detail = pageEl.querySelector('.zbf-fl-detail-backdrop');
	assert.equal(detail.querySelectorAll('button').some((b) => b.textContent === '高级科研工作区'), false);

	const edgePrev = detail.querySelector('[data-edge-nav="prev"]');
	const edgeNext = detail.querySelector('[data-edge-nav="next"]');
	assert.ok(edgePrev && edgeNext);
	assert.equal(edgePrev.disabled, true);
	assert.equal(edgeNext.disabled, false);

	// Edge next moves 1 -> 2
	edgeNext.click();
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '2 / 3');
	assert.equal(edgePrev.disabled, false);
	assert.equal(edgeNext.disabled, false);

	// Filmstrip direct jump to index 2 (3 / 3)
	const thumbs = detail.querySelectorAll('.zbf-fl-thumb');
	assert.equal(thumbs.length, 3);
	thumbs[2].click();
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '3 / 3');
	assert.equal(thumbs[2].getAttribute('data-active'), 'true');
	assert.equal(edgeNext.disabled, true);

	// Home / End keyboard navigation
	doc.dispatchDocEvent({ type: 'keydown', key: 'Home' });
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '1 / 3');
	doc.dispatchDocEvent({ type: 'keydown', key: 'End' });
	assert.equal(detail.querySelector('.zbf-fl-counter').textContent, '3 / 3');

	// Multi-level zoom via + / - / 0 and buttons
	const stageView = detail.querySelector('.zbf-fl-stage-view');
	detail.querySelector('[data-zoom-step="in"]').click();
	assert.equal(stageView.getAttribute('data-zoom'), 'actual');
	assert.equal(stageView.getAttribute('data-scale'), '1.25');
	doc.dispatchDocEvent({ type: 'keydown', key: '0' });
	assert.equal(stageView.getAttribute('data-zoom'), 'fit');
	assert.equal(stageView.getAttribute('data-scale'), '1');

	// Copy image button, download PNG button, and copy caption button
	detail.querySelector('[data-action="copy-image"]').click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(copiedPayloads.length, 2);

	detail.querySelector('[data-action="download-image"]').click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(downloads.length, 1);
	assert.match(downloads[0].download, /\.png$/);

	detail.querySelector('[data-action="copy-caption"]').click();
	await new Promise((r) => setTimeout(r, 20));
	assert.equal(copiedTexts.length, 1);
	assert.match(copiedTexts[0], /Fig\. 3/);
	assert.match(copiedTexts[0], /Raman shifts/);

	// Toggle info drawer via 'i' key
	const modal = detail.querySelector('.zbf-fl-detail');
	assert.equal(modal.getAttribute('data-side-open'), 'true');
	doc.dispatchDocEvent({ type: 'keydown', key: 'i' });
	assert.equal(modal.getAttribute('data-side-open'), 'false');
	doc.dispatchDocEvent({ type: 'keydown', key: 'i' });

	// 5. Lightbox 3-tone stage backdrop switcher, metadata badges, dirty save dot, and shortcut hint bar
	const stage = detail.querySelector('.zbf-fl-stage');
	assert.equal(stage.getAttribute('data-backdrop'), 'neutral');
	const darkDot = detail.querySelectorAll('.zbf-fl-bg-dot').find((b) => b.getAttribute('data-tone') === 'dark');
	assert.ok(darkDot);
	darkDot.click();
	assert.equal(stage.getAttribute('data-backdrop'), 'dark');
	assert.ok(detail.querySelector('.zbf-fl-meta-card'));
	assert.ok(detail.querySelector('.zbf-fl-shortcut-hint'));

	const saveBtn = detail.querySelectorAll('button').find((b) => b.textContent === '保存修改');
	assert.equal(saveBtn.getAttribute('data-dirty'), null);
	const noteArea = detail.querySelector('textarea');
	noteArea.value = 'Edited note';
	noteArea.dispatchEvent({ type: 'input' });
	assert.equal(saveBtn.getAttribute('data-dirty'), 'true');
	// Rotate 90 degrees via button & 'r' key, and reset on '0'
	const rotateBtn = detail.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'rotate-image');
	assert.ok(rotateBtn);
	rotateBtn.click();
	assert.equal(stageView.getAttribute('data-rotation'), '90');
	doc.dispatchDocEvent({ type: 'keydown', key: 'r' });
	assert.equal(stageView.getAttribute('data-rotation'), '180');
	doc.dispatchDocEvent({ type: 'keydown', key: '0' });
	assert.equal(stageView.getAttribute('data-rotation'), '0');

	// Close lightbox and test category chip strip, layout modes (uniform / grouped), batch Markdown & PNG export
	doc.dispatchDocEvent({ type: 'keydown', key: 'Escape' });
	const catChips = pageEl.querySelectorAll('.zbf-fl-cat-chip');
	assert.ok(catChips.length >= 3);
	const ramanChip = catChips.find((c) => c.textContent.includes('Raman'));
	assert.ok(ramanChip);
	ramanChip.click();
	assert.equal(pageEl.querySelectorAll('.zbf-fl-card').length, 1);
	catChips[0].click();
	assert.equal(pageEl.querySelectorAll('.zbf-fl-card').length, 3);

	const uniformBtn = pageEl.querySelectorAll('button').find((b) => b.getAttribute('data-layout') === 'uniform');
	const groupedBtn = pageEl.querySelectorAll('button').find((b) => b.getAttribute('data-layout') === 'grouped');
	assert.ok(uniformBtn && groupedBtn);
	uniformBtn.click();
	assert.equal(pageEl.querySelector('.zbf-fl-masonry').getAttribute('data-layout'), 'uniform');
	groupedBtn.click();
	assert.ok(pageEl.querySelectorAll('.zbf-fl-group').length >= 1);

	const batchBtn = pageEl.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'toggle-batch');
	assert.ok(batchBtn);
	batchBtn.click();
	pageEl.querySelectorAll('.zbf-fl-card')[0].click();
	const exportMdBtn = pageEl.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'export-markdown');
	const batchPngBtn = pageEl.querySelectorAll('button').find((b) => b.getAttribute('data-action') === 'batch-download-png');
	assert.ok(exportMdBtn && batchPngBtn);
	const dlBefore = downloads.length;
	exportMdBtn.click();
	assert.equal(downloads.length, dlBefore + 1);
	assert.match(downloads.at(-1).download, /\.md$/);
	batchPngBtn.click();
	await new Promise((r) => setTimeout(r, 30));
	assert.equal(downloads.length, dlBefore + 2);
	assert.match(downloads.at(-1).download, /\.png$/);
});
