// Companion extension for smoke-gallery.ps1. Never bundled with the plugin.
function install() {}
function uninstall() {}
function shutdown() {}
function startup() {
	if (Services.dirsvc.get('ProfD', Ci.nsIFile).path.toLowerCase() !== cfg.profile.toLowerCase()) return;
	Services.io.manageOfflineStatus = false;
	Services.io.offline = true;
	Zotero.initializationPromise.then(run);
}

const delay = ms => Zotero.Promise.delay(ms);
async function until(check, label) {
	for (let i = 0; i < 300; i++) {
		if (check()) return;
		await delay(25);
	}
	throw new Error('Timeout waiting for ' + label);
}

// Observe real ref writes. Never assign null ourselves or fake a successful selection.
async function duringRedraw(view, action) {
	const desc = Object.getOwnPropertyDescriptor(view, 'tree');
	if (!desc?.configurable || !desc.value) throw new Error('Expected a mounted item tree');
	let value = desc.value, observed = false, error;
	Object.defineProperty(view, 'tree', {
		configurable: true,
		get() { return value; },
		set(next) {
			value = next;
			if (next !== null || observed || !view._treebox) return;
			observed = true;
			try { action(); } catch (e) { error = e; }
		},
	});
	try { await new Promise(resolve => view.forceUpdate(resolve)); }
	finally { Object.defineProperty(view, 'tree', { ...desc, value }); }
	if (error) throw error;
	if (!observed || !view.tree) throw new Error('Did not observe the expected React ref cycle');
}

// Negative control. Schedule the last step of ZoteroPane.selectItem at ref detach.
async function reproduce(pane, id) {
	const view = pane.itemsView;
	const original = view.selectItems;
	const own = Object.getOwnPropertyDescriptor(view, 'selectItems');
	try {
		view.selectItems = async function (...args) {
			let result;
			await duringRedraw(view, () => {
				result = original.apply(this, args).then(count => ({ count }), error => ({ error }));
			});
			const outcome = await result;
			if (outcome.error) throw outcome.error;
			return outcome.count;
		};
		await pane.selectItem(id);
		return null;
	} catch (e) {
		return { message: String(e), stack: String(e.stack).split('\n').filter(line => line.includes('chrome://zotero/')) };
	} finally {
		if (own) Object.defineProperty(view, 'selectItems', own);
		else delete view.selectItems;
	}
}

async function run() {
	if (Zotero.DataDirectory.dir.toLowerCase() !== cfg.data.toLowerCase()) return;
	const result = { host: Zotero.version, pass: false };
	try {
		await Zotero.uiReadyPromise;
		const win = Zotero.getMainWindow();
		const pane = win.ZoteroPane;
		await until(() => pane.itemsView?.tree && (cfg.hostOnly || Zotero.zoterobridgeflow?.kernel.ports.get('visual-notes')), 'startup');
		const plugin = Zotero.zoterobridgeflow;
		if (cfg.hostOnly ? !!plugin : plugin?.kernel.info.version !== cfg.version) throw new Error('Unexpected plugin version');
		result.version = plugin?.kernel.info.version || null;
		const ids = [];
		for (let i = 0; i < 4; i++) {
			const item = new Zotero.Item('journalArticle');
			item.setField('title', 'Gallery fixture ' + i);
			await item.saveTx();
			ids.push(item.id);
		}
		const view = pane.itemsView;
		await until(() => view.tree && ids.every(id => view.getRowIndexByID(id) !== false), 'rows');
		const selected = id => {
			const actual = pane.getSelectedItems(true);
			return actual.length === 1 && actual[0] === id;
		};
		if (cfg.hostOnly) {
			result.control = await reproduce(pane, ids[0]);
			await pane.selectItem(ids[0]);
			result.pass = selected(ids[0]) && !!result.control?.message.includes('_rowHeight')
				&& result.control.stack.some(line => line.includes('ensureRowsAreVisible'));
			return;
		}

		const visual = plugin.kernel.ports.get('visual-notes');
		const stats = () => ({
			geometry: ['#zotero-items-pane', '#zbf-gallery-panel', '.zbf-gal-viewport', '.zbf-gal-card'].map(selector => {
				const node = win.document.querySelector(selector);
				return node && [node.clientWidth, node.clientHeight, node.scrollHeight, node.scrollTop, win.getComputedStyle(node).display];
			}),
			rows: view.rowCount, indices: ids.map(id => view.getRowIndexByID(id)),
			pane: !!win.document.getElementById('zotero-items-pane'),
			panel: !!win.document.getElementById('zbf-gallery-panel'),
			open: plugin.visualNotes.galleryBoard.hasOpenGallery(),
			cards: [...win.document.querySelectorAll('.zbf-gal-card')].map(node => node.dataset.itemId),
		});
		const card = id => win.document.querySelector('.zbf-gal-card[data-item-id="' + id + '"]');
		const click = id => card(id).dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
		const matches = id => selected(id) && card(id)?.hasAttribute('data-selected')
			&& ids.every(n => n === id || !card(n)?.hasAttribute('data-selected'));
		// The gallery virtualizes offscreen rows, especially in a narrow headless window.
		async function reveal(id) {
			if (card(id)) return;
			// Startup notifications can replace the viewport between scrolls.
			for (let i = 0; i < 6; i++) {
				const viewport = win.document.querySelector('#zbf-gallery-panel .zbf-gal-viewport');
				if (!viewport) throw new Error('Gallery viewport missing');
				viewport.scrollTop = i % 2 ? 0 : viewport.scrollHeight;
				viewport.dispatchEvent(new win.Event('scroll'));
				await delay(200);
				(result.scrolls ??= []).push({ id, top: viewport.scrollTop, attached: viewport.isConnected });
				if (card(id)) return;
			}
			throw new Error('Missing gallery fixture ' + id);
		}
		visual.toggleGallery(win, 'gallery');
		result.initial = stats();
		try {
			await until(() => ids.some(card), 'gallery');
			for (const id of ids) await reveal(id);
		}
		catch (error) { result.failed = stats(); throw error; }
		result.verified = 0;
		for (let i = 0; i < 20; i++) {
			const target = ids[1 + i % 2];
			await reveal(target);
			await duringRedraw(view, () => click(target));
			await until(() => matches(target), 'matching host and card selection');
			result.verified++;
		}
		const visible = ids.filter(id => card(id) && !selected(id));
		if (visible.length < 2) throw new Error('Need two visible unselected cards');
		await duringRedraw(view, () => { click(visible[0]); click(visible[1]); });
		await until(() => matches(visible[1]), 'latest click');
		result.latest = true;
		await duringRedraw(view, () => { click(visible[0]); visual.toggleGallery(win); });
		await delay(350);
		result.closeCancelled = selected(visible[1]) && !plugin.visualNotes.galleryBoard.hasOpenGallery();
		result.pass = result.closeCancelled;
	} catch (e) {
		result.error = String(e);
	} finally {
		result.pass = result.pass && Services.io.offline;
		await Zotero.File.putContentsAsync(cfg.output, JSON.stringify(result, null, 2));
		Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
	}
}
