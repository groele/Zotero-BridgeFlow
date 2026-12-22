import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { PrefKey } from '../../kernel/pref-schema.ts';
import type { Disposable } from '../../kernel/types.ts';

export const ASSET_BACKUP_PREF_KEY = 'images.gallery.assetBackup';

interface HostZoteroPrefsLike {
	registerObserver?(key: string, handler: () => void, global?: boolean): symbol | string | number;
	unregisterObserver?(token: symbol | string | number): void;
}

function parseBoolPref(raw: unknown, fallback = true): boolean {
	if (raw === undefined || raw === null || raw === 'undefined' || raw === 'null') return fallback;
	if (typeof raw === 'boolean') return raw;
	if (raw === false || raw === 'false' || raw === 0 || raw === '0') return false;
	if (raw === true || raw === 'true' || raw === 1 || raw === '1') return true;
	return fallback;
}

function hasPrefInSchema(kernel: PluginKernel): boolean {
	const schema = (kernel as { prefSchema?: Record<string, unknown> } | undefined)?.prefSchema;
	return Boolean(schema && ASSET_BACKUP_PREF_KEY in schema);
}

export function isAssetBackupPrefEnabled(kernel: PluginKernel): boolean {
	if (hasPrefInSchema(kernel)) {
		return Boolean(kernel.prefs.get(ASSET_BACKUP_PREF_KEY as PrefKey));
	}
	const fullKey = `${kernel.prefPrefix ?? 'extensions.zotero.bridgeflow.'}${ASSET_BACKUP_PREF_KEY}`;
	const raw = typeof kernel.prefs.readRaw === 'function' ? kernel.prefs.readRaw(fullKey) : undefined;
	return parseBoolPref(raw, true);
}

export function observeAssetBackupPref(kernel: PluginKernel, onChange: () => void): Disposable {
	if (hasPrefInSchema(kernel)) {
		return kernel.prefs.observeKeys([ASSET_BACKUP_PREF_KEY as PrefKey], () => onChange());
	}
	const disposers: Disposable[] = [];
	disposers.push(kernel.bus.on('prefs:changed', ({ key }) => {
		if (String(key) === ASSET_BACKUP_PREF_KEY) onChange();
	}));
	const hostPrefs = (globalThis as { Zotero?: { Prefs?: HostZoteroPrefsLike } }).Zotero?.Prefs;
	if (hostPrefs?.registerObserver) {
		const fullKey = `${kernel.prefPrefix}${ASSET_BACKUP_PREF_KEY}`;
		try {
			const token = hostPrefs.registerObserver(fullKey, () => onChange(), true);
			disposers.push(() => {
				try { hostPrefs.unregisterObserver?.(token); } catch { /* ignore */ }
			});
		} catch { /* ignore */ }
	}
	return () => {
		for (const dispose of disposers) {
			try { dispose(); } catch { /* ignore */ }
		}
	};
}
