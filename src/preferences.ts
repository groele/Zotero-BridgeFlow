import { bindPreferenceTabs } from './prefs/navigation.ts';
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

async function populateCslStyles(doc: Document, prefs: UnifiedPrefService, alive: () => boolean): Promise<void> {
	const hostZotero = (doc.defaultView as any)?.Zotero || (globalThis as any).Zotero;
	const hostStyles = hostZotero?.Styles;
	if (!hostStyles) return;
	try {
		await hostStyles.init?.();
		if (!alive()) return;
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
		const keyOf = (el: Element) => extractPrefKey(el, prefPrefix, prefSchema);
		const prefs = kernel.createScopedPrefs();
		// Defaults and migration run once at kernel startup, never again while opening settings.
		const Ctor = (targetWin as (Window & typeof globalThis) | null)?.AbortController;
		const life = Ctor && new Ctor();
		const options = life ? { signal: life.signal } : undefined;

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
		const inputs = Array.from(pane.querySelectorAll<HTMLInputElement>('input[data-zbf-pref]')).filter(input => input.id !== 'zbf-backup-root');

		let unbindTabs: (() => void) | undefined;
		let unbindBackup: (() => void) | undefined;
		let disposed = false;
		const alive = () => !disposed && !!doc.defaultView && !doc.defaultView.closed && pane.isConnected;
		const pending = new Set<PrefKey>();
		const cleanup = (): void => {
			if (disposed) return;
			disposed = true;
			pending.clear();
			life?.abort();
			unbindTabs?.();
			unbindBackup?.();
			prefs.dispose();
		};
		const reflectCheck = (el: Element, checked: boolean) => {
			try { (el as Element & { checked: boolean }).checked = checked; } catch { /* attribute fallback */ }
			if (checked) el.setAttribute('checked', 'true');
			else el.removeAttribute('checked');
		};

		// Index by key so an unrelated update never touches a user's unfinished text.
		const controls = new Map<PrefKey, Array<() => void>>();
		const track = (key: PrefKey, render: () => void) => {
			const entries = controls.get(key);
			if (entries) entries.push(render);
			else controls.set(key, [render]);
		};
		const renderKey = (key: PrefKey) => {
			for (const render of controls.get(key) ?? []) render();
		};
		const dependencies = () => updatePreferenceDependencies(doc, prefs, false);
		const syncAll = () => {
			if (!alive()) { cleanup(); return; }
			pending.clear();
			prefs.invalidate();
			for (const key of controls.keys()) renderKey(key);
			dependencies();
			syncWorkspacePersistStatus(doc);
		};
		const scheduleSync = (key: PrefKey) => {
			if (disposed) return;
			const queued = pending.size > 0;
			pending.add(key);
			if (queued) return;
			void Promise.resolve().then(() => {
				if (!alive()) { cleanup(); return; }
				const changed = [...pending];
				pending.clear();
				for (const k of changed) renderKey(k);
				if (changed.some(k => typeof prefSchema[k].defaultValue === 'boolean'
					|| k === 'workspace.horizontalTabCompactMode' || k === 'workspace.newTabMode')) dependencies();
				else if (changed.some(k => 'enumValues' in prefSchema[k])) syncMenulistLabels(doc);
			});
		};
		const showSaved = () => setStatusFeedback(doc, 'zbf-prefs-status-saved', SAVED_STATUS_FALLBACK);
		const trySet = (key: PrefKey, val: unknown): { ok: true; value: unknown } | { ok: false } => {
			if (!alive()) return { ok: false };
			try {
				const value = prefs.set(key, val as never);
				pending.delete(key);
				return { ok: true, value };
			}
			catch { setStatusFeedback(doc, 'zbf-prefs-write-failed', WRITE_FAILED_FALLBACK); return { ok: false }; }
		};

		for (const cb of checkboxes) {
			const key = keyOf(cb);
			if (!key) continue;
			track(key, () => reflectCheck(cb, Boolean(prefs.get(key))));
			cb.addEventListener('command', () => {
				const prev = Boolean(prefs.get(key));
				const hostCb = cb as unknown as { checked?: boolean };
				const next = Boolean(hostCb.checked ?? cb.hasAttribute('checked'));
				if (!trySet(key, next).ok) {
					reflectCheck(cb, prev);
					return;
				}
				dependencies();
				showSaved();
			}, options);
		}

		for (const ml of menulists) {
			const key = keyOf(ml);
			if (!key) continue;
			const hostMl = ml as HTMLSelectElement & { selectedItem?: Element };
			track(key, () => {
				const val = String(prefs.get(key));
				hostMl.value = val;
				ml.setAttribute('value', val);
			});
			const onSelect = () => {
				const prev = String(prefs.get(key));
				const val = String(hostMl.selectedItem?.getAttribute('value') ?? hostMl.value ?? '');
				if (prev === val) return;
				if (!trySet(key, val).ok) {
					try { hostMl.value = prev; } catch { /* ignore */ }
					ml.setAttribute('value', prev);
					return;
				}
				dependencies();
				showSaved();
			};
			ml.addEventListener('command', onSelect, options);
			ml.addEventListener('change', onSelect, options);
		}
		for (const input of inputs) {
			const key = keyOf(input);
			if (!key) continue;
			track(key, () => {
				const val = String(prefs.get(key));
				if (input.type === 'radio') input.checked = input.value === val;
				else { input.value = val; input.setAttribute('value', val); }
			});
			if (input.type === 'radio') {
				input.addEventListener('change', () => {
					if (!input.checked) return;
					if (trySet(key, input.value).ok) { dependencies(); showSaved(); } else syncAll();
				}, options);
				continue;
			}
			const commitInput = () => {
				if (input.type === 'number' && !input.value.trim()) { input.value = String(prefs.get(key)); return; }
				const raw = input.type === 'number' ? Number(input.value) : input.value.trim();
				const res = trySet(key, raw);
				if (!res.ok) { input.value = String(prefs.get(key)); return; }
				input.value = String(res.value);
				renderKey(key);
				showSaved();
			};
			if (key === 'workspace.readingHeatmap.color') {
				input.addEventListener('input', () => {
					const val = input.value.trim();
					if (!trySet(key, val).ok) return;
					const hexEl = doc.getElementById('zbf-heatmap-color-hex');
					if (hexEl) hexEl.textContent = val;
					showSaved();
				}, options);
			} else if (key === 'workspace.readingHeatmap.opacity') {
				input.addEventListener('input', () => {
					const range = doc.getElementById('zbf-range-heatmap-opacity') as HTMLInputElement | null;
					const n = Number(input.value);
					if (Number.isFinite(n) && range) range.value = String(n);
				}, options);
			}
			input.addEventListener('change', commitInput, options);
			input.addEventListener('keydown', (ev: KeyboardEvent) => { if (!ev.isComposing && ev.key === 'Enter') commitInput(); }, options);
		}
		const heatOpacityRange = doc.getElementById('zbf-range-heatmap-opacity') as HTMLInputElement | null;
		const heatOpacityNum = doc.getElementById('zbf-num-heatmap-opacity') as HTMLInputElement | null;
		const cacheDir = doc.getElementById('zbf-input-cachedir') as HTMLInputElement | null;
		if (cacheDir) cacheDir.placeholder = (globalThis as any).Zotero?.zoterobridgeflow?.services?.history?.getDirectoryPath?.() || '';
		const hex = doc.getElementById('zbf-heatmap-color-hex');
		if (hex) track('workspace.readingHeatmap.color', () => { hex.textContent = prefs.get('workspace.readingHeatmap.color'); });
		const syncColors = () => syncAnnotationColorInputs(doc, prefs.get('inspector.annotations.colorLabels'), prefs.get('inspector.annotations.enabledColors'));
		track('inspector.annotations.colorLabels', syncColors);
		track('inspector.annotations.enabledColors', syncColors);
		if (heatOpacityRange) {
			track('workspace.readingHeatmap.opacity', () => { heatOpacityRange.value = String(prefs.get('workspace.readingHeatmap.opacity')); });
			const syncRange = () => {
				const res = trySet('workspace.readingHeatmap.opacity', Number(heatOpacityRange.value));
				if (!res.ok) return;
				const next = String(res.value);
				if (heatOpacityNum) { heatOpacityNum.value = next; heatOpacityNum.setAttribute('value', next); }
				showSaved();
			};
			heatOpacityRange.addEventListener('input', syncRange, options);
			heatOpacityRange.addEventListener('change', syncRange, options);
		}

		unbindBackup = bindPreferenceActions(doc, targetWin, prefs, syncAll, options);
		let stylesRequested = false;
		const ensureStyles = () => {
			if (stylesRequested) return;
			stylesRequested = true;
			void populateCslStyles(doc, prefs, alive);
		};
		unbindTabs = bindPreferenceTabs(pane, ensureStyles);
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
				showSaved();
			};
			btn.addEventListener('command', enableMod, options);
			btn.addEventListener('click', enableMod, options);
		});
		(doc as { l10n?: { ready?: Promise<unknown> } }).l10n?.ready?.then?.(() => { if (!disposed) syncMenulistLabels(doc); });

		prefs.observeKeys((Object.keys(prefSchema) as PrefKey[]).filter(k => k !== 'workspace.document'), scheduleSync);
		targetWin?.addEventListener?.('pagehide', cleanup, { once: true });
		targetWin?.addEventListener?.('unload', cleanup, { once: true });
		syncAll();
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
