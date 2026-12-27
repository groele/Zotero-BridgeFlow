type Location = { annotationID: string } | { pageIndex: number };
type Reader = { open(id: number, location: Location, options: { openInWindow: boolean }): Promise<unknown> };

/** Do not silently fall back to the last-read page if a requested evidence location fails. */
export async function openEvidenceReader(attachmentID: number, location: Location): Promise<boolean> {
	const reader = (globalThis as unknown as { Zotero?: { Reader?: Reader } }).Zotero?.Reader;
	if (!reader?.open) return false;
	try {
		return (await reader.open(attachmentID, location, { openInWindow: false })) !== false;
	} catch { return false; }
}
