import { clearing, readDiskEnvelope, storeCoverEnvelope } from './cover-disk-cache.ts';
import { createGalleryWorkQueue, makeAbortController } from './pdf-cover-queue.ts';
import { fetchGraphic, snapshotGraphic, waitTocOperation } from './toc-fetch.ts';
import type { TocPaper, TocResult } from './toc-sources.ts';

export interface TocOptions {
	snapshots: boolean;
	online: boolean;
	auto: boolean;
	publisher: boolean;
	preferWeb: boolean;
	cache: boolean;
}
export type TocAction = 'visible' | 'batch' | 'refresh';
interface Job {
	ctrl: AbortController;
	clients: Set<symbol>;
	work: Promise<TocResult | undefined>;
}
const jobs = new Map<string, Job>();
const misses = new Map<string, number>();
const memory = new Map<string, TocResult>();
const queue = createGalleryWorkQueue(async () => {}, 2);
let bytes = 0;
let nextStart = 0;

function remember(key: string, result: TocResult) {
	bytes -= memory.get(key)?.url.length ?? 0;
	memory.delete(key);
	memory.set(key, result);
	bytes += result.url.length;
	while (bytes > 8 * 1024 * 1024 || memory.size > 128) {
		const first = memory.keys().next().value!;
		bytes -= memory.get(first)!.url.length;
		memory.delete(first);
	}
}

export function resetTocJobs(): void {
	for (const job of jobs.values()) job.ctrl.abort();
	jobs.clear();
	misses.clear();
	memory.clear();
	bytes = 0;
	nextStart = 0;
}

function delay(ms: number, signal: AbortSignal) {
	return new Promise<void>(resolve => {
		const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
		const timer = setTimeout(finish, ms);
		signal.addEventListener('abort', finish, {once:true});
		if (signal.aborted) finish();
	});
}

function permitted(result: TocResult, opts: TocOptions) {
	if (result.source === 'snapshot') return opts.snapshots;
	return opts.online && (result.source === 'pmc' || (result.source === 'publisher' && opts.publisher));
}

export async function resolveToc(
	doc: Document, paper: TocPaper, opts: TocOptions, signal: AbortSignal, action: TocAction,
): Promise<TocResult | undefined> {
	if (signal.aborted || clearing || (!opts.online && !opts.snapshots)) return;
	const prefix = paper.libraryID + '-' + paper.key;
	const slot = (local: boolean) => {
		const key = prefix + (local ? '_tocsnap-720' : '_tocweb-720');
		const stamp = JSON.stringify([paper.doi, local ? paper.snapshots : null]);
		return {key, stamp, identity:key + ':' + stamp};
	};
	const webSlot = slot(false), localSlot = slot(true);
	const identity = webSlot.identity + ':' + localSlot.stamp;
	const network = opts.online && !!paper.doi && (action !== 'visible' || opts.auto);
	const jobKey = [identity, opts.online, network, opts.publisher, opts.snapshots, opts.preferWeb, opts.cache, action === 'refresh'].join('|');
	const cooling = (misses.get(jobKey) || 0) > Date.now();
	let job = jobs.get(jobKey);
	if (!job) {
		const ctrl = makeAbortController(doc.defaultView);
		const stop = ctrl.signal;
		const work = queue(async () => {
			if (stop.aborted) return;
			const cached = async ({key, stamp, identity}: ReturnType<typeof slot>, snapshot: boolean) => {
				if (action === 'refresh' || stop.aborted) return;
				const hit = memory.get(identity);
				if (hit && permitted(hit, opts)) return hit;
				if (!opts.cache) return;
				const record = await waitTocOperation(stop, () => readDiskEnvelope(key));
				if (stop.aborted || record?.stamp !== stamp) return;
				const source = record.revision;
				if (snapshot ? source !== 'snapshot' : source !== 'publisher' && source !== 'pmc') return;
				const result = {source, url:record.url} as TocResult;
				if (permitted(result, opts)) { remember(identity, result); return result; }
				return;
			};
			let webMiss = false;
			let attempted = false;
			let incomplete = false;
			const unavailable = () => { incomplete = true; };
			const local = async () => {
				if (!opts.snapshots || !paper.snapshots.length || stop.aborted) return;
				const hit = await cached(localSlot, true);
				if (hit || cooling) return hit;
				attempted = true;
				return waitTocOperation(stop, () => snapshotGraphic(doc, paper, stop, unavailable));
			};
			const remote = async () => {
				if (!opts.online || !paper.doi || stop.aborted) return;
				const hit = await cached(webSlot, false);
				if (hit || !network || cooling || stop.aborted) return hit;
				webMiss = true;
				const when = Math.max(nextStart, Date.now());
				nextStart = when + 700;
				await delay(when - Date.now(), stop);
				if (stop.aborted) return;
				const client = doc.defaultView?.AbortController ? new doc.defaultView.AbortController() : makeAbortController();
				const abort = () => client.abort();
				stop.addEventListener('abort', abort, {once:true});
				const timer = setTimeout(abort, 20_000);
				try {
					attempted = true;
					const result = await fetchGraphic(doc, paper, client.signal, opts.publisher, unavailable);
					if (client.signal.aborted) unavailable();
					return client.signal.aborted ? undefined : result;
				} finally { clearTimeout(timer); stop.removeEventListener('abort',abort); }
			};
			const found = opts.preferWeb || action === 'refresh' ? await remote() || await local() : await local() || await remote();
			if (stop.aborted || clearing) return;
			if (!found || (webMiss && found.source === 'snapshot')) {
				// A busy scheduler, a denied response or a timeout says nothing about
				// whether a graphical abstract exists. Cache confirmed misses only.
				if (attempted && !incomplete && action !== 'refresh' && !cooling) {
					if (misses.size >= 1000) misses.delete(misses.keys().next().value!);
					misses.set(jobKey, Date.now() + 30 * 60_000);
				}
				if (!found) return;
			}
			const target = found.source === 'snapshot' ? localSlot : webSlot;
			if (memory.get(target.identity) !== found) {
				remember(target.identity, found);
				if (opts.cache) await storeCoverEnvelope(target.key, target.stamp, found.url, found.source);
			}
			return found;
		}, stop, () => action === 'refresh' ? 3 : action === 'visible' ? 2 : 1)
			.catch(() => undefined).finally(() => {
				if (jobs.get(jobKey)?.ctrl === ctrl) jobs.delete(jobKey);
			});
		job = {ctrl, clients:new Set(), work:waitTocOperation(stop, () => work).catch(() => undefined)};
		jobs.set(jobKey, job);
	}
	const current = job;
	const client = Symbol();
	current.clients.add(client);
	const drop = () => {
		current.clients.delete(client);
		if (!current.clients.size && jobs.get(jobKey) === current) {
			current.ctrl.abort();
			jobs.delete(jobKey);
		}
	};
	signal.addEventListener('abort',drop,{once:true});
	try {
		const result = await waitTocOperation(signal, () => current.work).catch(() => undefined);
		return signal.aborted || current.ctrl.signal.aborted ? undefined : result;
	} finally { signal.removeEventListener('abort',drop); drop(); }
}
