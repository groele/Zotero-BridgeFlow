// The queue key never replaces the actual file path supplied to IOUtils.
// Serialize only access to the same logical cache, even across controller restarts.
function queueKey(path: string): string {
	const windows = /^[a-z]:[\\/]|^(?:\\\\|\/\/)/i.test(path);
	const normalized = windows ? path.replaceAll('\\', '/').toLowerCase() : path;
	const key: string[] = [];
	for (const part of normalized.split('/')) {
		if (!part || part === '.') continue;
		if (part === '..' && key.length && key.at(-1) !== '..') key.pop();
		else key.push(part);
	}
	return (normalized.startsWith('/') ? '/' : '') + key.join('/');
}

const pending = new Map<string, Promise<void>>();

export function serializeCacheOperation<T>(path: string, run: () => Promise<T>): Promise<T> {
	const key = queueKey(path);
	const result = (pending.get(key) ?? Promise.resolve()).then(run);
	const release = () => { if (pending.get(key) === done) pending.delete(key); };
	const done = result.then(release, release);
	pending.set(key, done);
	return result;
}

/** Wait for queued IO to settle after the application's producers have stopped.
 * Include work chained by completion handlers, without a timer or background poll. */
export async function finishCacheOperations(): Promise<void> {
	while (pending.size) await Promise.all([...pending.values()]);
}
