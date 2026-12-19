import type { PREF_SCHEMA, PrefKey } from './kernel/pref-schema.ts';
import type { UnifiedPrefService } from './kernel/pref-service.ts';
import {
	bindPreferenceActions,
	setStatusFeedback,
	syncMenulistLabels,
	syncWorkspacePersistStatus,
	updatePreferenceDependencies,
} from './prefs/helpers.ts';
import { syncAnnotationColorInputs } from './prefs/color-editor.ts';

declare const document: Document | undefined;
declare const window: Window | undefined;

const SAVED_STATUS_FALLBACK = '✓ Settings saved and applied';
const WRITE_FAILED_FALLBACK = 'Failed to save setting';
const initializedPanes = new WeakSet<Element>();
function resolveDoc(win?: Window): Document | null { return win?.document || (typeof document !== 'undefined' && document ? document : ((globalThis as any).document as Document | undefined) ?? null); }
function resolveWin(doc?: Document | null, win?: Window): Window | null { return win || doc?.defaultView || (typeof window !== 'undefined' && window ? window : ((globalThis as any).window as Window | undefined) ?? null); }

type PrefSchemaRecord = typeof PREF_SCHEMA;

function resolveKernel(doc?: Document | null, win?: Window | null): {
	prefPrefix: string;
	prefSchema: PrefSchemaRecord;
	info?: { rootURI?: string };
	createScopedPrefs: () => UnifiedPrefService;
} | null {
	return (win as any)?.Zotero?.zoterobridgeflow?.kernel
		|| (doc?.defaultView as any)?.Zotero?.zoterobridgeflow?.kernel
		|| (globalThis as any).Zotero?.zoterobridgeflow?.kernel
		|| null;
}

function extractPrefKey(el: Element, prefPrefix: string, prefSchema: PrefSchemaRecord): PrefKey | null {
	const direct = el.getAttribute('data-zbf-pref');
	if (direct && direct in prefSchema) return direct as PrefKey;
	const full = el.getAttribute('preference') || el.getAttribute('data-preference') || '';
	const shortKey = full.startsWith(prefPrefix) ? full.slice(prefPrefix.length) : '';
	return shortKey in prefSchema ? (shortKey as PrefKey) : null;
}

async function populateCslStyles(doc: Document, prefs: UnifiedPrefService): Promise<void> {
	const hostZotero = (doc.defaultView as any)?.Zotero || (globalThis as any).Zotero;
	const hostStyles = hostZotero?.Styles;
	if (!hostStyles) return;
	try {
		await hostStyles.init?.();
		if (!doc.defaultView || (doc.defaultView as any).closed) return;
		const menu = doc.getElementById('zbf-sel-csl-style') as any;
		const popup = menu?.querySelector?.('menupopup') as Element | null;
		if (!menu || !popup) return;
		const createXul = (tag: string): Element =>
			typeof (doc as any).createXULElement === 'function' ? (doc as any).createXULElement(tag) : doc.createElement(tag);
		popup.textContent = '';
		const frag = typeof doc.createDocumentFragment === 'function' ? doc.createDocumentFragment() : null;
		const sink = frag || popup;
		const autoItem = createXul('menuitem');
		autoItem.setAttribute('value', '');
		autoItem.setAttribute('data-l10n-id', 'zbf-opt-style-quickcopy');
		autoItem.setAttribute('label', 'Follow Zotero Quick Copy default style');
		sink.appendChild(autoItem);
		const selectedStyle = String(prefs.get('inspector.cslPreview.citationstyle') || '');
		for (const style of (hostStyles.getVisible?.() || []) as Array<{ styleID: string; title: string }>) {
			if (!style?.styleID) continue;
			const item = createXul('menuitem');
			item.setAttribute('value', style.styleID);
			item.setAttribute('label', style.title || style.styleID);
			sink.appendChild(item);
		}
		if (frag) popup.appendChild(frag);
		menu.value = selectedStyle;
		menu.setAttribute('value', selectedStyle);
		syncMenulistLabels(doc);
	} catch { /* ignore in mock env */ }
}

const BridgeFlowPreferences = {
	init(win?: Window): boolean {
		const doc = resolveDoc(win);
		const targetWin = resolveWin(doc, win);
		const pane = doc?.getElementById('zotero-prefpane-zotero-bridgeflow') ?? null;
		const kernel = resolveKernel(doc, targetWin);
		if (!doc || !pane || !kernel) return false;
		if (initializedPanes.has(pane)) return true;
		initializedPanes.add(pane);

		const prefPrefix = kernel.prefPrefix;
		const prefSchema = kernel.prefSchema;
		const prefs = kernel.createScopedPrefs();
		prefs.seedDefaults();

		const versionEl = doc.getElementById('zbf-version-badge');
		if (versionEl) {
			versionEl.setAttribute('data-l10n-args', JSON.stringify({ version: __BRIDGEFLOW_VERSION__ }));
			versionEl.textContent = `v${__BRIDGEFLOW_VERSION__}`;
		}
		const brandIcon = doc.querySelector('.zbf-brand-icon') as HTMLImageElement | null;
		const rootURI = String(kernel.info?.rootURI || '');
		if (brandIcon && rootURI) brandIcon.src = `${rootURI}assets/bridgeflow.svg`;

		const checkboxes = Array.from(pane.querySelectorAll('checkbox[preference]')) as Element[];
		const menulists = Array.from(pane.querySelectorAll('menulist[preference]')) as Element[];
		const inputs = Array.from(pane.querySelectorAll('input[data-zbf-pref]')) as HTMLInputElement[];

		let disposed = false;
		const localObservers: Array<symbol | string | number> = [];
		const cleanup = (): void => {
			if (disposed) return;
			disposed = true;
			for (const id of localObservers.splice(0)) {
				try { (globalThis as any).Zotero?.Prefs?.unregisterObserver?.(id); } catch { /* ignore */ }
			}
			prefs.dispose();
		};

		const syncAll = (): void => {
			if (disposed) return;
			try {
				if (!doc.defaultView || (doc.defaultView as any).closed || !pane.isConnected) { cleanup(); return; }
				prefs.invalidate();
				for (const cb of checkboxes) {
					const key = extractPrefKey(cb, prefPrefix, prefSchema);
					if (!key) continue;
					const checked = Boolean(prefs.get(key));
					try { (cb as any).checked = checked; } catch { /* ignore */ }
					if (checked) cb.setAttribute('checked', 'true');
					else cb.removeAttribute('checked');
				}
				for (const ml of menulists) {
					const key = extractPrefKey(ml, prefPrefix, prefSchema);
					if (!key) continue;
					const val = String(prefs.get(key));
					try { (ml as any).value = val; } catch { /* ignore */ }
					ml.setAttribute('value', val);
				}
				for (const input of inputs) {
					const key = extractPrefKey(input, prefPrefix, prefSchema);
					if (!key) continue;
					const val = prefs.get(key);
					const strVal = val == null || val === 'undefined' ? String(prefSchema[key].defaultValue) : String(val);
					input.value = strVal;
					input.setAttribute('value', strVal);
				}
				const cacheDirInput = doc.getElementById('zbf-input-cachedir') as HTMLInputElement | null;
				const defaultDir = (globalThis as any).Zotero?.zoterobridgeflow?.services?.history?.getDirectoryPath?.() || '';
				if (cacheDirInput && defaultDir) cacheDirInput.placeholder = defaultDir;
				const heatColorHex = doc.getElementById('zbf-heatmap-color-hex');
				if (heatColorHex) heatColorHex.textContent = String(prefs.get('workspace.readingHeatmap.color') || '#0d9488');
				const heatRange = doc.getElementById('zbf-range-heatmap-opacity') as HTMLInputElement | null;
				if (heatRange) {
					const op = String(prefs.get('workspace.readingHeatmap.opacity') || 42);
					heatRange.value = op;
					heatRange.setAttribute('value', op);
				}
				syncAnnotationColorInputs(doc, String(prefs.get('inspector.annotations.colorLabels') || ''), String(prefs.get('inspector.annotations.enabledColors') || ''));
				updatePreferenceDependencies(doc, prefs);
				syncWorkspacePersistStatus(doc);
			} catch {
				if (!doc.defaultView || (doc.defaultView as any).closed || !pane.isConnected) cleanup();
			}
		};

		const trySet = (key: PrefKey, val: unknown): { ok: true; value: unknown } | { ok: false } => {
			try { return { ok: true, value: prefs.set(key, val as never) }; }
			catch { setStatusFeedback(doc, 'zbf-prefs-write-failed', WRITE_FAILED_FALLBACK); return { ok: false }; }
		};

		for (const cb of checkboxes) {
			const key = extractPrefKey(cb, prefPrefix, prefSchema);
			if (!key) continue;
			cb.addEventListener('command', () => {
				const prev = Boolean(prefs.get(key));
				const hostCb = cb as unknown as { checked?: boolean };
				const next = Boolean(hostCb.checked ?? cb.hasAttribute('checked'));
				if (!trySet(key, next).ok) {
					try { hostCb.checked = prev; } catch { /* ignore */ }
					if (prev) cb.setAttribute('checked', 'true'); else cb.removeAttribute('checked');
					return;
				}
				updatePreferenceDependencies(doc, prefs);
				setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
			});
		}

		for (const ml of menulists) {
			const key = extractPrefKey(ml, prefPrefix, prefSchema);
			if (!key) continue;
			let lastSelectAt = 0;
			const onSelect = () => {
				const now = Date.now();
				if (now - lastSelectAt < 80) return;
				lastSelectAt = now;
				const hostMl = ml as any;
				const prev = String(prefs.get(key));
				const val = String(hostMl.selectedItem?.getAttribute?.('value') ?? hostMl.value ?? '');
				if (!trySet(key, val).ok) {
					try { hostMl.value = prev; } catch { /* ignore */ }
					ml.setAttribute('value', prev);
					return;
				}
				updatePreferenceDependencies(doc, prefs);
				setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
			};
			ml.addEventListener('command', onSelect);
			ml.addEventListener('change', onSelect);
		}

		for (const input of inputs) {
			const key = extractPrefKey(input, prefPrefix, prefSchema);
			if (!key) continue;
			const commitInput = () => {
				if (input.type === 'number' && !input.value.trim()) { input.value = String(prefs.get(key)); return; }
				const raw = input.type === 'number' ? Number(input.value) : input.value.trim();
				const res = trySet(key, raw);
				if (!res.ok) { input.value = String(prefs.get(key)); return; }
				input.value = String(res.value);
				updatePreferenceDependencies(doc, prefs);
				setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
			};
			if (key === 'workspace.readingHeatmap.color') {
				input.addEventListener('input', () => {
					const val = input.value.trim();
					if (!trySet(key, val).ok) return;
					const hexEl = doc.getElementById('zbf-heatmap-color-hex');
					if (hexEl) hexEl.textContent = val;
					setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
				});
			} else if (key === 'workspace.readingHeatmap.opacity') {
				input.addEventListener('input', () => {
					const range = doc.getElementById('zbf-range-heatmap-opacity') as HTMLInputElement | null;
					const n = Number(input.value);
					if (Number.isFinite(n) && range) range.value = String(n);
				});
			}
			input.addEventListener('change', commitInput);
			input.addEventListener('keydown', (ev: KeyboardEvent) => { if (!ev.isComposing && ev.key === 'Enter') commitInput(); });
		}

		const heatOpacityRange = doc.getElementById('zbf-range-heatmap-opacity') as HTMLInputElement | null;
		const heatOpacityNum = doc.getElementById('zbf-num-heatmap-opacity') as HTMLInputElement | null;
		if (heatOpacityRange) {
			const syncRange = () => {
				const res = trySet('workspace.readingHeatmap.opacity', Number(heatOpacityRange.value));
				if (!res.ok) return;
				const next = String(res.value);
				if (heatOpacityNum) { heatOpacityNum.value = next; heatOpacityNum.setAttribute('value', next); }
				setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
			};
			heatOpacityRange.addEventListener('input', syncRange);
			heatOpacityRange.addEventListener('change', syncRange);
		}

		bindPreferenceActions(doc, targetWin, prefs, syncAll);
		syncAnnotationColorInputs(doc, String(prefs.get('inspector.annotations.colorLabels') || ''), String(prefs.get('inspector.annotations.enabledColors') || ''));
		let stylesRequested = false;
		const ensureStyles = () => {
			if (stylesRequested) return;
			stylesRequested = true;
			void populateCslStyles(doc, prefs);
		};
		const tabs = Array.from(pane.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
		const panels = Array.from(pane.querySelectorAll('[role="tabpanel"]')) as HTMLElement[];
		const selectTab = (tabId: string, focusTab = false) => {
			for (const tab of tabs) {
				const active = tab.getAttribute('data-zbf-tab') === tabId;
				tab.setAttribute('aria-selected', String(active));
				tab.tabIndex = active ? 0 : -1;
				tab.classList.toggle('is-active', active);
				if (active && focusTab) tab.focus();
			}
			for (const panel of panels) panel.hidden = panel.getAttribute('data-zbf-panel') !== tabId;
			if (tabId === 'inspector') ensureStyles();
		};
		tabs.forEach((tab, idx) => {
			tab.addEventListener('click', () => selectTab(tab.getAttribute('data-zbf-tab') || 'overview'));
			tab.addEventListener('keydown', (ev: KeyboardEvent) => {
				if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
				ev.preventDefault();
				const next = ev.key === 'Home' ? 0
					: ev.key === 'End' ? tabs.length - 1
					: (idx + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
				selectTab(tabs[next]?.getAttribute('data-zbf-tab') || 'overview', true);
			});
		});
		pane.querySelectorAll('[data-zbf-jump]').forEach((btn) => btn.addEventListener('click', () => { const target = btn.getAttribute('data-zbf-jump'); if (target) selectTab(target); }));
		pane.querySelectorAll('[data-zbf-enable-mod]').forEach((btn) => {
			const modKey = btn.getAttribute('data-zbf-enable-mod') as PrefKey | null;
			if (!modKey || !(modKey in prefSchema)) return;
			let lastEnableAt = 0;
			const enableMod = () => {
				const now = Date.now();
				if (now - lastEnableAt < 80) return;
				lastEnableAt = now;
				if (!trySet(modKey, true).ok) return;
				syncAll();
				setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
			};
			btn.addEventListener('command', enableMod);
			btn.addEventListener('click', enableMod);
		});
		(doc as { l10n?: { ready?: Promise<unknown> } }).l10n?.ready?.then?.(() => { if (!disposed) syncMenulistLabels(doc); });

		let syncQueued = false;
		const scheduleSync = (): void => {
			if (disposed || syncQueued) return;
			syncQueued = true;
			void Promise.resolve().then(() => { syncQueued = false; if (!disposed) syncAll(); });
		};

		if ((globalThis as any).Zotero?.Prefs?.registerObserver) {
			const keys = (Object.keys(prefSchema) as PrefKey[]).filter((k) => k !== 'workspace.document');
			for (const k of keys) {
				try { localObservers.push((globalThis as any).Zotero.Prefs.registerObserver(prefPrefix + k, () => scheduleSync(), true)); } catch { /* ignore */ }
			}
			targetWin?.addEventListener?.('pagehide', cleanup, { once: true });
			targetWin?.addEventListener?.('unload', cleanup, { once: true });
		}

		syncAll();
		targetWin?.setTimeout?.(() => { if (!disposed) syncAll(); }, 30);
		targetWin?.setTimeout?.(() => { if (!disposed) syncAll(); }, 150);
		return true;
	},
};

(globalThis as any).BridgeFlowPreferences = BridgeFlowPreferences;

(() => {
	const doc = resolveDoc();
	const win = resolveWin(doc);
	if (!doc) return;
	// Zotero 10 loads pane scripts before inserting the fragment, then dispatches
	// a non-bubbling load event on the inserted pane element.
	doc.addEventListener('load', (ev: Event) => {
		const target = ev.target as Element | null;
		if (!target || target.id === 'zotero-prefpane-zotero-bridgeflow' || doc.getElementById('zotero-prefpane-zotero-bridgeflow')) {
			BridgeFlowPreferences.init(win || undefined);
		}
	}, true);

	if (!BridgeFlowPreferences.init(win || undefined)) {
		const Obs = (win as any)?.MutationObserver || (globalThis as any).MutationObserver;
		if (Obs && doc.documentElement) {
			const mo = new Obs(() => {
				if (BridgeFlowPreferences.init(win || undefined)) mo.disconnect();
			});
			mo.observe(doc.documentElement, { childList: true, subtree: true });
			win?.addEventListener?.('unload', () => mo.disconnect(), { once: true });
		}
	}
})();
