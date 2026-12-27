export function validCitationItem(item: Record<string, unknown>) {
	if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
	const id = item.id ?? item.itemID;
	// The shared extractor uses Number(id). Never let true, [11], "0xB" or
	// "11e0" resolve to a real library item when the original field is corrupt.
	if (id != null && typeof id !== 'number' && typeof id !== 'string') return false;
	if (typeof id === 'number' && (!Number.isSafeInteger(id) || id < 1)) return false;
	if (typeof id === 'string' && id.trim() && !Number.isNaN(Number(id))
		&& (!/^\d+$/.test(id.trim()) || !Number.isSafeInteger(Number(id)) || Number(id) < 1)) return false;
	const hasText = (value: unknown) => typeof value === 'string' && !!value.trim();
	if (item.uris != null && (!Array.isArray(item.uris) || !item.uris.every(hasText))) return false;
	if (item.uri != null && !hasText(item.uri)) return false;
	if (typeof id === 'number' || hasText(id) || (Array.isArray(item.uris) && item.uris.length) || hasText(item.uri)) return true;
	const data = item.itemData;
	return !!data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 0;
}
