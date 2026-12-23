import * as v from 'valibot';
import { DurableCacheFile } from './durable-cache-file.ts';

const text = v.string();
const revision = v.strictObject({ at: v.number(), text });
const evidence = v.strictObject({
	project: text, item: text, title: text, attachment: text, page: text, annotation: text,
	field: text, value: text, unit: text, source: text, excerpt: text, figure: text,
	claim: text, relation: text, reviewer: text, section: text, document: text,
});
const data = v.strictObject({
	version: v.literal(1), revisions: v.record(text, v.array(revision)),
	rows: v.array(evidence), views: v.record(text, text),
	manuscriptTargets: v.optional(v.array(v.strictObject({ project: text, item: v.pipe(text, v.regex(/^\d+:[a-zA-Z0-9_]+$/)) }))),
});

export type ResearchData = v.InferOutput<typeof data>;
export type Evidence = v.InferOutput<typeof evidence>;

export function parseResearch(raw: string): ResearchData { return v.parse(data, JSON.parse(raw)); }

export function itemRef(item?: { libraryID?: number; key?: string }): string {
	return item?.libraryID && item.key ? item.libraryID + ':' + item.key : '';
}

export class ResearchStore {
	private file: DurableCacheFile;
	private root: string | undefined;
	private loaded = false;
	private loadPromise: Promise<void> | null = null;
	value: ResearchData = { version: 1, revisions: {}, rows: [], views: {} };

	constructor(root?: string) {
		this.root = root;
		this.file = new DurableCacheFile('reading', 'research-data', root);
	}

	configure(root?: string): void {
		if (this.loaded || this.loadPromise || root === this.root) return;
		this.root = root;
		this.file = new DurableCacheFile('reading', 'research-data', root);
	}

	async load(): Promise<void> {
		const loaded = await this.file.load(parseResearch);
		if (loaded) this.value = loaded;
		this.loaded = true;
	}

	ensureLoaded(): Promise<void> {
		if (this.loaded) return Promise.resolve();
		if (!this.loadPromise) {
			this.loadPromise = this.load().finally(() => { this.loadPromise = null; });
		}
		return this.loadPromise;
	}

	isLoaded(): boolean { return this.loaded; }

	save(replaceBackup = false): Promise<boolean> {
		return this.file.write(() => JSON.stringify(this.value, null, 2), 60000, replaceBackup);
	}

	async clearRevisions(): Promise<boolean> {
		if (!Object.keys(this.value.revisions).length) return true;
		this.value.revisions = {};
		return this.save(true);
	}

	remember(id: number, previous: string): void {
		if (!previous) return;
		const host = globalThis as unknown as { Zotero?: { Items?: { get?(id: number): { libraryID: number; key: string } } } };
		let ref = '';
		try { ref = itemRef(host.Zotero?.Items?.get?.(id)); } catch { return; }
		if (!ref) return;
		const revisions = this.value.revisions[ref] ??= [];
		if (revisions[0]?.text === previous) return;
		revisions.unshift({ at: Date.now(), text: previous });
		revisions.splice(30);
		void this.save();
	}
}
