import { clearOwnedColors, getRegisteredStatusTags, installStatusColor, isRegisteredStatus, registerStatus } from './status-ownership.ts';
import { getActiveRatingsCache } from './item-ratings-cache.ts';
import { isItemTrashedOrDeleted, isItemWritable, isRegularValidItem } from './item-resolution.ts';
import {
	getCustomStatusColor,
	rememberCustomStatusColor,
	restoreZoteroStatusTagColors,
} from './status-tag-colors.ts';

export interface StatusOption {
	readonly tag: string;
	readonly label: string;
	readonly color: string;
}

const CACHE_LIMIT = 5000;

export const DEFAULT_STATUS_PRESETS_ZH: readonly StatusOption[] = [
	{ tag: '/待读', label: '待读', color: '#64748b' },
	{ tag: '/在读', label: '在读', color: '#2563eb' },
	{ tag: '/精读', label: '精读', color: '#0d9488' },
	{ tag: '/核心', label: '核心', color: '#e11d48' },
	{ tag: '/已读', label: '已读', color: '#16a34a' },
];

export const DEFAULT_STATUS_PRESETS_EN: readonly StatusOption[] = [
	{ tag: '/Unread', label: 'Unread', color: '#64748b' },
	{ tag: '/Reading', label: 'Reading', color: '#2563eb' },
	{ tag: '/DeepRead', label: 'DeepRead', color: '#0d9488' },
	{ tag: '/Core', label: 'Core', color: '#e11d48' },
	{ tag: '/Done', label: 'Done', color: '#16a34a' },
];

const FALLBACK_PALETTE = ['#2563eb', '#0d9488', '#e11d48', '#d97706', '#7c3aed', '#16a34a', '#0284c7', '#64748b'];
const statusCache = new Map<number, { stamp: string; excludedTag: string; value: StatusOption | null }>();

export function clearStatusTagCache(itemIDs?: Iterable<number>): void {
	if (!itemIDs) { statusCache.clear(); return; }
	for (const id of itemIDs) statusCache.delete(id);
}

export function resolveTargetRegularItem(item: any): any {
	if (!item || isItemTrashedOrDeleted(item)) return null;
	let candidate = item;
	if (!isRegularValidItem(candidate) && (candidate.parentItem || candidate.parentItemID)) {
		candidate = candidate.parentItem || (globalThis as any).Zotero?.Items?.get?.(candidate.parentItemID) || candidate;
	}
	return isRegularValidItem(candidate) ? candidate : null;
}

export function isStatusTagName(tagName: string, excludedTag = '/Citations'): boolean {
	const t = String(tagName || '').trim();
	if (!t.startsWith('/') || t.length < 2) return false;
	return !(excludedTag && t.toLowerCase() === excludedTag.trim().toLowerCase());
}

const presetNames = new Set([...DEFAULT_STATUS_PRESETS_EN, ...DEFAULT_STATUS_PRESETS_ZH].map(p => p.tag.toLowerCase()));

export function isManagedStatus(tag: string, libraryID: number | undefined, excludedTag: string): boolean {
	return isStatusTagName(tag, excludedTag) && (presetNames.has(tag.toLowerCase()) || (libraryID !== undefined && isRegisteredStatus(libraryID, tag)));
}

export function normalizeHexColor(raw: string, fallback = '#2563eb'): string {
	const hex = String(raw || '').trim();
	if (/^#[\da-f]{6}$/i.test(hex)) return hex.toLowerCase();
	if (/^#[\da-f]{3}$/i.test(hex)) return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`.toLowerCase();
	return fallback;
}

export function parseCustomStatusInput(name: string, color: string, excludedTag = '/Citations'): StatusOption | null {
	const cleanLabel = String(name || '').trim().replace(/^\/+/, '').trim();
	if (!cleanLabel || /[\r\n]/.test(cleanLabel)) return null;
	const tag = `/${cleanLabel}`;
	if (!isStatusTagName(tag, excludedTag)) return null;
	return { tag, label: cleanLabel, color: normalizeHexColor(color, '#2563eb') };
}

function hashTagColor(tag: string): string {
	let h = 0;
	for (let i = 0; i < tag.length; i++) h = ((h << 5) - h + tag.charCodeAt(i)) | 0;
	return FALLBACK_PALETTE[Math.abs(h) % FALLBACK_PALETTE.length];
}

export function resolveStatusColor(libraryID: number | undefined, tag: string): string {
	const savedCustom = getCustomStatusColor(tag);
	if (savedCustom) return savedCustom;
	for (const p of [...DEFAULT_STATUS_PRESETS_ZH, ...DEFAULT_STATUS_PRESETS_EN]) {
		if (p.tag.toLowerCase() === tag.toLowerCase()) return p.color;
	}
	try {
		const zTags = (globalThis as any).Zotero?.Tags;
		const colorEntry = libraryID ? zTags?.getColor?.(libraryID, tag) : null;
		const hex = typeof colorEntry === 'string' ? colorEntry : colorEntry?.color;
		if (hex && /^#[\da-f]{3,6}$/i.test(hex)) return normalizeHexColor(hex);
	} catch { /* ignore */ }
	return hashTagColor(tag);
}

export function getItemStatus(rawItem: any, excludedTag = '/Citations'): StatusOption | null {
	const item = resolveTargetRegularItem(rawItem);
	if (!item || typeof item.getTags !== 'function') return null;
	const id = Number(item.id || 0);
	const stamp = String(item.dateModified || item.version || '');
	const cached = statusCache.get(id);
	if (cached && cached.stamp === stamp && cached.excludedTag === excludedTag) {
		statusCache.delete(id);
		statusCache.set(id, cached);
		return cached.value;
	}
	let found: StatusOption | null = null;
	for (const entry of item.getTags() || []) {
		const t = String(entry?.tag || '').trim();
		if (isManagedStatus(t, item.libraryID, excludedTag)) {
			found = { tag: t, label: t.replace(/^\/+/, ''), color: resolveStatusColor(item.libraryID, t) };
			break;
		}
	}
	if (id > 0 && stamp) {
		statusCache.delete(id);
		if (statusCache.size >= CACHE_LIMIT) {
			const oldest = statusCache.keys().next().value;
			if (oldest !== undefined) statusCache.delete(oldest);
		}
		statusCache.set(id, { stamp, excludedTag, value: found });
	}
	return found;
}

export function listAvailableStatuses(items: readonly any[], zh = true, excludedTag = '/Citations', includeUnmanaged = false, libraryID?: number): StatusOption[] {
	const presets = zh ? DEFAULT_STATUS_PRESETS_ZH : DEFAULT_STATUS_PRESETS_EN;
	const byLower = new Map<string, StatusOption>();
	const add = (tag: string, sourceLibraryID?: number) => {
		const name = tag.toLowerCase();
		if (isStatusTagName(tag, excludedTag) && !byLower.has(name)) {
			byLower.set(name, { tag, label: tag.replace(/^\/+/, ''), color: resolveStatusColor(sourceLibraryID, tag) });
		}
	};
	for (const p of presets) add(p.tag, libraryID);
	if (libraryID !== undefined) for (const tag of getRegisteredStatusTags(libraryID)) add(tag, libraryID);
	for (const raw of items) {
		const item = resolveTargetRegularItem(raw);
		if (!item || typeof item.getTags !== 'function' || (libraryID !== undefined && item.libraryID !== libraryID)) continue;
		for (const entry of item.getTags() || []) {
			const t = String(entry?.tag || '').trim();
			if (includeUnmanaged || isManagedStatus(t, item.libraryID, excludedTag)) add(t, item.libraryID);
		}
	}
	return [...byLower.values()];
}

export async function setItemStatus(
	rawItem: any,
	statusTag: string | null,
	options?: { color?: string; excludedTag?: string; syncZoteroTagColor?: boolean },
): Promise<boolean> {
	const item = resolveTargetRegularItem(rawItem);
	if (!item || !isItemWritable(item) || typeof item.getTags !== 'function') return false;
	const excluded = options?.excludedTag ?? '/Citations';
	if (statusTag !== null && !isStatusTagName(statusTag, excluded)) return false;

	let changed = false;
	for (const entry of item.getTags() || []) {
		const t = String(entry?.tag || '').trim();
		if (isManagedStatus(t, item.libraryID, excluded) && t !== statusTag) {
			item.removeTag?.(t);
			changed = true;
		}
	}
	if (statusTag !== null) {
		const hasAlready = (item.getTags() || []).some((e: any) => String(e?.tag || '').trim() === statusTag);
		if (!hasAlready) {
			item.addTag?.(statusTag);
			changed = true;
		}
	}
	if (changed) {
		clearStatusTagCache([Number(item?.id || 0), Number(rawItem?.id || 0)].filter((n) => n > 0));
		try { await item.saveTx?.(); }
		finally { clearStatusTagCache([Number(item.id)]); }
	}
	if (statusTag && !presetNames.has(statusTag.toLowerCase()) && !isRegisteredStatus(item.libraryID, statusTag)) {
		registerStatus(item.libraryID, statusTag);
		clearStatusTagCache();
	}
	if (statusTag && options?.color) {
		const color = normalizeHexColor(options.color);
		rememberCustomStatusColor(statusTag, color);
		clearStatusTagCache([Number(item.id)]);
		if (options.syncZoteroTagColor && item.libraryID) {
			try { await installStatusColor(item.libraryID, statusTag, color); }
			catch { /* The reading status was already saved. */ }
		}
	}
	return changed;
}

let syncGeneration = 0;

export function syncNativeStatusTagDots(enable: boolean, excludedTag = '/Citations'): Promise<number> {
	const generation = ++syncGeneration;
	statusCache.clear();
	return enable
		? restoreZoteroStatusTagColors(isManagedStatus, resolveStatusColor, excludedTag, () => generation === syncGeneration)
		: clearOwnedColors(excludedTag);
}

export { getActiveRatingsCache };
