export interface CacheIO {
	exists(path: string): Promise<boolean>;
	readUTF8(path: string): Promise<string>;
	writeUTF8(path: string, text: string, options: { tmpPath: string; flush?: boolean }): Promise<unknown>;
	makeDirectory?(path: string, options: { ignoreExisting: boolean; createAncestors: boolean }): Promise<unknown>;
	copy?(path: string, destination: string, options: { noOverwrite: boolean }): Promise<unknown>;
}

export function cacheIO(): Partial<CacheIO> | undefined {
	return (globalThis as { IOUtils?: Partial<CacheIO> }).IOUtils;
}

export type ReadOutcome =
	| { status: 'ok'; text: string }
	| { status: 'missing' }
	| { status: 'error'; error: unknown };

/** Only a negative existence check establishes absence. Unsupported reads never authorize writes. */
export async function readTextOutcome(path: string, io = cacheIO()): Promise<ReadOutcome> {
	try {
		if (!io?.exists || !io.readUTF8) throw new Error('Cache reads unavailable');
		const exists = await io.exists(path);
		if (exists === false) return { status: 'missing' };
		if (exists !== true) throw new Error('Cache existence unknown');
		const text = await io.readUTF8(path);
		if (typeof text !== 'string') throw new Error('Cache read did not return text');
		return { status: 'ok', text };
	} catch (error) {
		return { status: 'error', error };
	}
}

/** A copy operation must actually preserve the bytes we failed to parse. */
export async function quarantineFile(path: string, expected: string): Promise<boolean> {
	const io = cacheIO();
	if (!io?.copy) return false;
	const destination = path + '.corrupt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
	try {
		await io.copy(path, destination, { noOverwrite: true });
		const copy = await readTextOutcome(destination, io);
		return copy.status === 'ok' && copy.text === expected;
	} catch {
		return false;
	}
}

/** The picker returns a user-selected path. Check both file APIs before writing
 * and confirm the exact text before the UI acknowledges an exported backup. */
export async function writeVerifiedBackup(path: string, text: string): Promise<void> {
	const files = (globalThis as { Zotero?: { File?: {
		putContentsAsync?(path: string, text: string): Promise<unknown>;
		getContentsAsync?(path: string): Promise<string>;
	} } }).Zotero?.File;
	if (!path || !text || !files?.putContentsAsync || !files.getContentsAsync) {
		throw new Error('Backup storage is unavailable');
	}
	await files.putContentsAsync(path, text);
	if (await files.getContentsAsync(path) !== text) throw new Error('Backup verification failed');
}
