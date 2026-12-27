var Zotero;
var startupGeneration = 0;
var activePrefPaneID = null;
var startupTask = null;
var shutdownTask = null;

function startup(data) {
	if (startupTask) return startupTask;
	const generation = ++startupGeneration;
	startupTask = Promise.resolve().then(async () => {
		if (shutdownTask) await shutdownTask;
		if (generation !== startupGeneration) return;
		await Promise.all([
			Zotero.initializationPromise,
			Zotero.unlockPromise,
			Zotero.uiReadyPromise,
		].filter(Boolean));
		if (generation !== startupGeneration) return;
		const { id, version, rootURI } = data;
		Services.scriptloader.loadSubScript(rootURI + 'zoterobridgeflow.js');
		const bridgeflow = Zotero.zoterobridgeflow;
		bridgeflow.init({ id, version, rootURI });
		if (Zotero.ftl?.addResourceIds) {
			Zotero.ftl.addResourceIds(['zotero-bridgeflow.ftl']);
			bridgeflow._ftlRegistered = true;
		}
		const panePromise = Zotero.PreferencePanes.register({
			pluginID: id,
			src: rootURI + 'prefs.xhtml',
			scripts: [rootURI + 'zoterobridgeflow_prefs.js'],
			stylesheets: [rootURI + 'settings.css'],
			defaultXUL: true,
		});
		Promise.resolve(panePromise).then((paneID) => {
			if (generation === startupGeneration && paneID) activePrefPaneID = paneID;
			else if (paneID && paneID !== activePrefPaneID) return Zotero.PreferencePanes?.unregister?.(paneID);
		}).catch(error => Zotero?.logError?.(error));
		await bridgeflow.start();
	}).catch(async error => {
		if (generation === startupGeneration) await shutdown();
		throw error;
	});
	return startupTask;
}

function shutdown(_data, reason) {
	startupGeneration++;
	startupTask = null;
	if (shutdownTask) return shutdownTask;
	const app = Zotero?.zoterobridgeflow;
	const paneID = activePrefPaneID;
	activePrefPaneID = null;
	shutdownTask = Promise.resolve().then(async () => {
		try { await app?.shutdown(); }
		catch (error) { Zotero?.logError?.(error); }
		// A different bootstrap scope can already own the global after a reload.
		if (Zotero?.zoterobridgeflow !== app) return;
		if (Zotero) delete Zotero.zoterobridgeflow;
		if (app?._ftlRegistered) {
			try { Zotero.ftl?.removeResourceIds?.(['zotero-bridgeflow.ftl']); }
			catch (error) { Zotero?.logError?.(error); }
		}
		if (typeof APP_SHUTDOWN !== 'undefined' && reason === APP_SHUTDOWN) return;
		try {
			if (paneID) await Zotero?.PreferencePanes?.unregister?.(paneID);
		} catch (error) { Zotero?.logError?.(error); }
		try {
			if (typeof Cc !== 'undefined' && typeof Ci !== 'undefined') {
				Cc['@mozilla.org/intl/stringbundle;1'].getService(Ci.nsIStringBundleService).flushBundles();
			}
		} catch (error) { Zotero?.logError?.(error); }
		try {
			if (typeof ADDON_DISABLE !== 'undefined' && reason === ADDON_DISABLE) {
				Services.obs.notifyObservers(null, 'startupcache-invalidate', null);
			}
		} catch (error) { Zotero?.logError?.(error); }
	}).finally(() => { shutdownTask = null; });
	return shutdownTask;
}

function onMainWindowLoad({ window }) {
	Zotero?.zoterobridgeflow?.onMainWindowLoad(window);
}

function onMainWindowUnload({ window }) {
	Zotero?.zoterobridgeflow?.onMainWindowUnload(window);
}

function install() {}
function uninstall() {}
