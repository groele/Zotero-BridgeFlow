/** Per-library records of explicit status selections and native colors installed by BridgeFlow. */
interface StatusRecord {
	libraryID: number;
	tag: string;
	managed: boolean;
	color?: string;
}

const records = new Map<string, StatusRecord>();
const key = (libraryID: number, tag: string) => JSON.stringify([libraryID, tag.toLowerCase()]);
let save: ((raw: string) => void) | undefined;
let pending = Promise.resolve();

export function loadStatusOwnership(raw: string, persist: (raw: string) => void): void {
	records.clear();
	try {
		const entries: unknown = JSON.parse(raw || '[]');
		if (Array.isArray(entries)) for (const entry of entries) {
			if (!Number.isSafeInteger(entry?.libraryID) || entry.libraryID <= 0 || typeof entry.tag !== 'string' || !entry.tag.startsWith('/')) continue;
			records.set(key(entry.libraryID, entry.tag), {
				libraryID: entry.libraryID, tag: entry.tag, managed: entry.managed === true,
				color: typeof entry.color === 'string' && /^#[0-9a-f]{6}$/i.test(entry.color) ? entry.color : undefined,
			});
		}
	} catch { /* An unreadable record gives no ownership. */ }
	save = persist;
}

function update(record: StatusRecord): void {
	const id = key(record.libraryID, record.tag);
	if (record.managed || record.color) records.set(id, record);
	else records.delete(id);
	save?.(JSON.stringify([...records.values()]));
}

export function isRegisteredStatus(libraryID: number, tag: string): boolean {
	return records.get(key(libraryID, tag))?.managed === true;
}

export function getRegisteredStatusTags(libraryID: number): string[] {
	return [...records.values()]
		.filter(record => record.libraryID === libraryID && record.managed)
		.map(record => record.tag);
}

export function registerStatus(libraryID: number, tag: string): void {
	if (!Number.isSafeInteger(libraryID) || libraryID <= 0 || isRegisteredStatus(libraryID, tag)) return;
	update({ ...records.get(key(libraryID, tag)), libraryID, tag, managed: true });
}

function enqueue<T>(run: () => Promise<T>): Promise<T> {
	const next = pending.then(run);
	pending = next.then(() => {}, () => {});
	return next;
}

export function installStatusColor(libraryID: number, tag: string, color: string): Promise<boolean> {
	return enqueue(async () => {
		const tags = (globalThis as any).Zotero?.Tags;
		if (!tags?.getColor || !tags?.setColor || tags.getColor(libraryID, tag)) return false;
		await tags.setColor(libraryID, tag, color);
		update({ libraryID, tag, managed: isRegisteredStatus(libraryID, tag), color });
		return true;
	});
}

export function clearOwnedColors(excludedTag: string): Promise<number> {
	return enqueue(async () => {
		const tags = (globalThis as any).Zotero?.Tags;
		let removed = 0;
		if (!tags?.getColor || !tags?.setColor) return removed;
		for (const entry of [...records.values()]) {
			if (!entry.color || entry.tag.toLowerCase() === excludedTag.toLowerCase()) continue;
			try {
				const value = tags.getColor(entry.libraryID, entry.tag);
				if (String(value?.color ?? value ?? '').toLowerCase() === entry.color.toLowerCase()) {
					await tags.setColor(entry.libraryID, entry.tag, false);
					removed++;
				}
				update({ ...(records.get(key(entry.libraryID, entry.tag)) ?? entry), color: undefined });
			} catch { /* Retain the record so a later attempt can finish. */ }
		}
		return removed;
	});
}
