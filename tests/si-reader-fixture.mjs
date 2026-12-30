import assert from 'node:assert/strict';
import { siCommands } from '../src/domains/pdf-reader/si-navigation.ts';

const pdf = pages => ({
	numPages: pages.length,
	getPage: async n => ({ getTextContent: async () => ({ items: pages[n - 1] ? [{
		str: pages[n - 1], width: 270, fontName: 'Regular', transform: [9, 0, 0, 9, 40, 280],
	}] : [] }) }),
});

export function setup(t) {
	const saved = globalThis.Zotero;
	t.after(() => { if (saved) globalThis.Zotero = saved; else delete globalThis.Zotero; });
	const opened = [], reads = [], released = [], alerts = [], prompts = [], confirms = [];
	const files = new Map(), items = new Map(), readers = [];
	const doc = new EventTarget();
	// A large scan may outlast the progress UI delay on a busy host.
	const panels = new Set();
	doc.createElementNS = () => Object.assign(new EventTarget(), {
		style: {}, children: [], setAttribute() {},
		append(...nodes) { this.children.push(...nodes); },
		remove() { panels.delete(this); },
	});
	doc.documentElement = { append(panel) { panels.add(panel); } };
	const win = Object.assign(new EventTarget(), {
		document: doc, closed: false, AbortController, setTimeout, clearTimeout, setInterval, clearInterval,
		Zotero_Tabs: { selectedID: 'tab1', select(id) { this.selectedID = id; } },
		confirm(message) { confirms.push(message); return true; },
		alert(message) { alerts.push(message); },
		prompt(message) { prompts.push(message); return prompts.length === 1 ? 'Fig. S3' : '2'; },
		ChromeUtils: {
			importESModule: url => url.includes('worker') ? {} : {
				getDocument: args => args.ownerDocument.load(args),
			},
		},
		IOUtils: {
			async stat(path) {
				const f = files.get(path);
				if (!f) throw new Error('Not on disk');
				return { type: 'regular', size: f.size ?? 1, lastModified: f.stamp };
			},
			async read(path, options) {
				reads.push(path);
				assert.ok(options.maxBytes <= 80 * 1024 * 1024 + 1);
				return new Uint8Array([files.get(path).id]);
			},
		},
	});
	doc.load = args => {
		assert.equal(args.url, undefined);
		const path = items.get(args.data[0]).attachmentFilename;
		const f = files.get(path);
		return {
			promise: f.encrypted ? Promise.reject(Error('Password required')) : Promise.resolve(pdf(f.pages)),
			destroy() { released.push(path); },
		};
	};
	const owner = { id: 100, libraryID: 42, isRegularItem: () => true, getAttachments: () => [...items.keys()].filter(i => i < 100) };
	items.set(100, owner);
	function attach(id, name, pages, props) {
		const a = {
			id, parentItemID: 100, libraryID: 42, key: 'K' + id, attachmentFilename: name,
			isPDFAttachment: () => true, getField: () => name, getFilePathAsync: async () => name, ...props,
		};
		items.set(id, a);
		if (pages) files.set(name, { id, stamp: 11, pages });
		return a;
	}
	function reader(id) {
		const container = { isConnected: true, scrollLeft: 3, scrollTop: 141, scrollTo(x, y) { this.scrollLeft = x; this.scrollTop = y; } };
		const view = {
			document: { getElementById: () => container },
			getSelection: () => 'Fig. S3',
			PDFViewerApplication: { page: 2, pdfDocument: pdf(files.get(items.get(id).attachmentFilename).pages) },
		};
		const r = {
			itemID: id, tabID: 'tab' + id, view, container, _internalReader: { _primaryView: { _iframeWindow: view } },
		};
		readers.push(r);
		return r;
	}
	const current = attach(1, 'main.pdf', ['Figure 3. Main caption.', 'Fig. S3 shows a distribution.']);
	const source = reader(current.id);
	globalThis.Zotero = {
		getMainWindow: () => win,
		Items: { get: id => items.get(id) },
		Reader: {
			_readers: readers, getByTabID: tab => readers.find(r => r.tabID === tab),
			async open(id, location) { opened.push([id, location.pageIndex]); return readers.find(r => r.itemID === id) || reader(id); },
		},
	};
	const config = { enabled: true, local: true, smart: true };
	const run = (id = 'cmd:si-find') => siCommands(win, win.Zotero_Tabs.selectedID,
		() => config.enabled, () => config.smart, () => config.local).find(c => c.id === id).action();
	return { win, attach, source, files, config, alerts, prompts, confirms, opened, released, reads, run, reader };
}
