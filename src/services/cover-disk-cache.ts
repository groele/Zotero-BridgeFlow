import { computeCoverCacheEvictions, type CoverCacheFileEntry } from './pdf-cover-queue.ts';

const MAX_COVER_BYTES = 4 * 1024 * 1024;
const touchedAt = new Map<string, number>();
const writingPaths = new Set<string>();
let configuredCoverCacheDir = '';
let lastSweepAt = 0;
let sweepingPromise: Promise<void> | null = null;
export let clearing: Promise<boolean> | undefined;
const pendingWrites = new Set<Promise<void>>();

export function configurePdfCoverCacheDirectory(customDir = ''): void {
	configuredCoverCacheDir = String(customDir || '').trim();
}

function getCoversDir(customDir = ''): string | null {
	try {
		const zotero = (globalThis as any).Zotero;
		const pathUtils = (globalThis as any).PathUtils || zotero?.getMainWindow?.()?.PathUtils;
		const effectiveDir = String(customDir || configuredCoverCacheDir || '').trim();
		const base = effectiveDir || (zotero?.DataDirectory?.dir ? pathUtils?.join?.(zotero.DataDirectory.dir, 'bridgeflow-cache') : '');
		return base && pathUtils?.join ? pathUtils.join(base, 'covers') : null;
	} catch { return null; }
}

export function isValidJpegDataUrl(url: unknown): url is string {
	return typeof url === 'string' && url.length > 32 && url.length <= MAX_COVER_BYTES && url.startsWith('data:image/jpeg;base64,');
}

function isBridgeFlowCoverFile(name: string): boolean {
	return /^(?:cover-(?:v\d+-)?\d+\.txt|\d+-[a-z0-9_%]+-\d+\.json(?:\.[a-z0-9]+\.tmp)?)$/i.test(name);
}

export function triggerCoverCacheSweep(force = false): void {
	if (clearing || sweepingPromise || (!force && Date.now() - lastSweepAt < 3600_000)) return;
	const dir = getCoversDir();
	const ioUtils = (globalThis as any).IOUtils || (globalThis as any).Zotero?.getMainWindow?.()?.IOUtils;
	if (!dir || typeof ioUtils?.getChildren !== 'function') return;
	lastSweepAt = Date.now();
	sweepingPromise = (async () => {
		const children: string[] = await ioUtils.getChildren(dir).catch(() => []);
		const entries: CoverCacheFileEntry[] = [];
		for (const p of children) {
			if (writingPaths.has(p)) continue;
			const name = String(p.split(/[\\/]/).pop() || '');
			const isLegacyTxt = /^cover-(?:v\d+-)?\d+\.txt$/i.test(name);
			if (!isBridgeFlowCoverFile(name)) continue;
			try {
				const st = await ioUtils.stat(p);
				if (st.type === 'regular') {
					entries.push({ path: p, size: st.size || 0, modified: st.lastModified || 0, temporary: name.endsWith('.tmp'), legacy: isLegacyTxt });
				}
			} catch { /* ignore */ }
		}
		for (const ev of computeCoverCacheEvictions(entries, Date.now())) {
			if (!writingPaths.has(ev.path)) await ioUtils.remove(ev.path, { ignoreAbsent: true }).catch(() => {});
		}
	})().finally(() => { sweepingPromise = null; });
}

export async function readDiskEnvelope(key: string): Promise<{ revision: string; stamp: string; url: string } | null> {
	const dir = getCoversDir();
	const pathUtils = (globalThis as any).PathUtils || (globalThis as any).Zotero?.getMainWindow?.()?.PathUtils;
	const ioUtils = (globalThis as any).IOUtils || (globalThis as any).Zotero?.getMainWindow?.()?.IOUtils;
	if (!dir || !pathUtils?.join || !ioUtils?.readUTF8) return null;
	const filePath = pathUtils.join(dir, `${key}.json`);
	try {
		const st = await ioUtils.stat?.(filePath);
		if (st && (!st.size || st.size > MAX_COVER_BYTES + 8192)) return null;
		const raw = await ioUtils.readUTF8(filePath);
		const parsed = JSON.parse(raw);
		if (parsed?.version !== 2 || typeof parsed.revision !== 'string' || !isValidJpegDataUrl(parsed.url)) return null;
		if (typeof ioUtils.setModificationTime === 'function' && Date.now() - (touchedAt.get(key) ?? 0) >= 3600_000) {
			if (touchedAt.size >= 1024) touchedAt.clear();
			touchedAt.set(key, Date.now());
			void ioUtils.setModificationTime(filePath).catch(() => {});
		}
		triggerCoverCacheSweep();
		return { revision: parsed.revision, stamp: String(parsed.stamp || ''), url: parsed.url };
	} catch { return null; }
}

async function writeDiskEnvelope(key: string, payload: { revision: string; stamp: string; url: string }): Promise<void> {
	const dir = getCoversDir();
	const pathUtils = (globalThis as any).PathUtils || (globalThis as any).Zotero?.getMainWindow?.()?.PathUtils;
	const ioUtils = (globalThis as any).IOUtils || (globalThis as any).Zotero?.getMainWindow?.()?.IOUtils;
	if (!dir || !pathUtils?.join || !ioUtils?.writeUTF8) return;
	const filePath = pathUtils.join(dir, `${key}.json`);
	const tmpPath = `${filePath}.${Math.random().toString(36).slice(2, 8)}.tmp`;
	writingPaths.add(filePath);
	writingPaths.add(tmpPath);
	try {
		await ioUtils.makeDirectory?.(dir, { ignoreExisting: true, createAncestors: true });
		await ioUtils.writeUTF8(filePath, `${JSON.stringify({ version: 2, ...payload }, null, 2)}\n`, { tmpPath });
	} catch { /* ignore */ } finally {
		writingPaths.delete(filePath);
		writingPaths.delete(tmpPath);
		await ioUtils.remove?.(tmpPath, { ignoreAbsent: true }).catch(() => {});
		triggerCoverCacheSweep();
	}
}

export function storeCoverEnvelope(key: string, stamp: string, url: string, revision = 'stamp:' + stamp): Promise<void> {
	if (clearing || !isValidJpegDataUrl(url)) return Promise.resolve();
	const write = writeDiskEnvelope(key, { revision, stamp, url });
	pendingWrites.add(write);
	void write.then(() => pendingWrites.delete(write), () => pendingWrites.delete(write));
	return write;
}

export function clearCoverFiles(customDir: string): Promise<boolean> {
	if (clearing) return clearing;
	touchedAt.clear();
	clearing = (async () => {
		await Promise.allSettled([...pendingWrites, sweepingPromise]);
		const io = (globalThis as any).IOUtils || (globalThis as any).Zotero?.getMainWindow?.()?.IOUtils;
		const dir = getCoversDir(customDir);
		if (!dir || !io?.getChildren || !io?.remove) return false;
		if (io.exists && !(await io.exists(dir))) return true;
		const paths: string[] = await io.getChildren(dir);
		for (const path of paths) {
			if (isBridgeFlowCoverFile(path.split(/[\\/]/).pop() || '')) await io.remove(path, { ignoreAbsent: true });
		}
		return true;
	})().catch(() => false).finally(() => { clearing = undefined; });
	return clearing;
}
