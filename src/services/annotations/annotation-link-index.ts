import { DurableCacheFile } from '../durable-cache-file.ts';
import { extractAnnotationLinks, type AnnotationLinkRelation } from './annotation-link-parser.ts';

export interface AnnotationLinkEdge {
	/** Source annotation key (or itemKey if non-annotation) */
	readonly fromKey: string;
	readonly fromAttachmentKey: string;
	readonly fromLibraryID: number;
	readonly fromPageLabel: string;
	readonly fromColor: string;
	readonly fromSnippet: string;
	/** Target annotation key (if linking to specific annotation) or target attachment/item key */
	readonly toKey: string;
	readonly toItemKey: string;
	readonly toPage?: number;
	readonly relation: AnnotationLinkRelation;
	readonly label: string;
	readonly uri: string;
	readonly updatedAt: number;
}

interface PersistedLinkIndex {
	readonly schemaVersion: 1;
	readonly edges: readonly AnnotationLinkEdge[];
}

export class AnnotationLinkIndex {
	private readonly file: DurableCacheFile;
	private readonly outgoing = new Map<string, AnnotationLinkEdge[]>();
	private readonly incoming = new Map<string, AnnotationLinkEdge[]>();
	private readonly mutatedKeys = new Set<string>();
	private loaded = false;
	private disposed = false;
	private persistTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(cacheRoot?: string) {
		this.file = new DurableCacheFile('reading', 'annotation-links', cacheRoot);
	}

	async load(): Promise<void> {
		if (this.loaded || this.disposed) return;
		this.loaded = true;
		try {
			const parsed = await this.file.load<PersistedLinkIndex>((text) => {
				const raw = JSON.parse(text);
				if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.edges)) {
					throw new Error('Invalid annotation-links schema');
				}
				return raw as PersistedLinkIndex;
			});
			if (this.disposed) return;
			if (parsed?.edges?.length) {
				this.mergeLoadedEdges(parsed.edges);
			}
		} catch (error) {
			this.loaded = false;
			throw error;
		}
	}

	private mergeLoadedEdges(edges: readonly AnnotationLinkEdge[]): void {
		if (!this.mutatedKeys.size && !this.outgoing.size) {
			this.replaceAllEdges(edges);
			return;
		}
		for (const edge of edges) {
			if (!edge || !edge.fromKey || !edge.toKey) continue;
			const fk = String(edge.fromKey).trim().toUpperCase();
			const tk = String(edge.toKey).trim().toUpperCase();
			if (!fk || !tk || this.mutatedKeys.has(fk) || this.mutatedKeys.has(tk)) continue;
			const outList = this.outgoing.get(fk) || [];
			if (outList.some((e) => e.toKey === edge.toKey && e.uri === edge.uri)) continue;
			outList.push(edge);
			this.outgoing.set(fk, outList);
			const inList = this.incoming.get(tk) || [];
			inList.push(edge);
			this.incoming.set(tk, inList);
		}
	}

	replaceAllEdges(edges: readonly AnnotationLinkEdge[]): void {
		this.outgoing.clear();
		this.incoming.clear();
		for (const edge of edges) {
			if (!edge || !edge.fromKey || !edge.toKey) continue;
			const outList = this.outgoing.get(edge.fromKey) || [];
			outList.push(edge);
			this.outgoing.set(edge.fromKey, outList);

			const inList = this.incoming.get(edge.toKey) || [];
			inList.push(edge);
			this.incoming.set(edge.toKey, inList);
		}
	}

	reindexAnnotation(params: {
		readonly annotationKey: string;
		readonly attachmentKey: string;
		readonly libraryID: number;
		readonly pageLabel: string;
		readonly color: string;
		readonly comment: string;
	}): boolean {
		const fromKey = String(params.annotationKey || '').trim().toUpperCase();
		if (!fromKey) return false;
		this.mutatedKeys.add(fromKey);

		const links = extractAnnotationLinks(params.comment);
		const prev = this.outgoing.get(fromKey) || [];
		const snippet = String(params.comment || '').replace(/\[([^\]]+)\]\(zotero:\/\/[^)]+\)/gi, '$1').trim().slice(0, 80);
		const now = Date.now();
		const nextEdges: AnnotationLinkEdge[] = links.map((lk) => ({
			fromKey,
			fromAttachmentKey: String(params.attachmentKey || '').trim().toUpperCase(),
			fromLibraryID: Number(params.libraryID || 1),
			fromPageLabel: String(params.pageLabel || ''),
			fromColor: String(params.color || '#ffd400'),
			fromSnippet: snippet,
			toKey: (lk.annotationKey || lk.itemKey).toUpperCase(),
			toItemKey: lk.itemKey.toUpperCase(),
			toPage: lk.page,
			relation: lk.relation,
			label: lk.label,
			uri: lk.uri,
			updatedAt: now,
		}));

		const same = prev.length === nextEdges.length && prev.every((p, i) =>
			p.toKey === nextEdges[i].toKey
			&& p.relation === nextEdges[i].relation
			&& p.uri === nextEdges[i].uri
			&& p.fromSnippet === nextEdges[i].fromSnippet,
		);
		if (same) return false;

		// Remove old incoming references
		for (const old of prev) {
			const list = this.incoming.get(old.toKey);
			if (!list) continue;
			const filtered = list.filter((e) => e.fromKey !== fromKey);
			if (filtered.length) this.incoming.set(old.toKey, filtered);
			else this.incoming.delete(old.toKey);
		}

		if (nextEdges.length) {
			this.outgoing.set(fromKey, nextEdges);
			for (const edge of nextEdges) {
				const list = this.incoming.get(edge.toKey) || [];
				list.push(edge);
				this.incoming.set(edge.toKey, list);
			}
		} else {
			this.outgoing.delete(fromKey);
		}

		this.schedulePersist();
		return true;
	}

	removeAnnotation(annotationKey: string): boolean {
		const key = String(annotationKey || '').trim().toUpperCase();
		if (!key) return false;
		this.mutatedKeys.add(key);
		let changed = false;

		// Drop edges that originate from the deleted annotation.
		const prevOutgoing = this.outgoing.get(key) || [];
		if (this.outgoing.delete(key) || prevOutgoing.length) {
			changed = true;
			for (const old of prevOutgoing) {
				const list = this.incoming.get(old.toKey);
				if (!list) continue;
				const filtered = list.filter((e) => e.fromKey !== key);
				if (filtered.length) this.incoming.set(old.toKey, filtered);
				else this.incoming.delete(old.toKey);
			}
		}

		// Drop edges that targeted the deleted annotation (stale backlinks / orphan targets).
		const prevIncoming = this.incoming.get(key) || [];
		if (this.incoming.delete(key) || prevIncoming.length) {
			changed = true;
			for (const edge of prevIncoming) {
				const outList = this.outgoing.get(edge.fromKey);
				if (!outList) continue;
				const filtered = outList.filter((e) => e.toKey !== key);
				if (filtered.length) this.outgoing.set(edge.fromKey, filtered);
				else this.outgoing.delete(edge.fromKey);
			}
		}

		if (changed) this.schedulePersist();
		return changed;
	}

	getOutgoing(annotationKey: string): readonly AnnotationLinkEdge[] {
		const key = String(annotationKey || '').trim().toUpperCase();
		return this.outgoing.get(key) || [];
	}

	getBacklinks(targetKey: string): readonly AnnotationLinkEdge[] {
		const key = String(targetKey || '').trim().toUpperCase();
		return this.incoming.get(key) || [];
	}

	getAllEdges(): readonly AnnotationLinkEdge[] {
		const all: AnnotationLinkEdge[] = [];
		for (const list of this.outgoing.values()) all.push(...list);
		return all;
	}

	serialize(): string {
		const payload: PersistedLinkIndex = {
			schemaVersion: 1,
			edges: this.getAllEdges(),
		};
		return JSON.stringify(payload, null, 2);
	}

	async persistNow(replaceBackup = false, force = replaceBackup): Promise<boolean> {
		if (!this.loaded && !force) return false;
		if (this.persistTimer !== null) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
		}
		return this.file.write(() => this.serialize(), 60_000, replaceBackup);
	}

	async clear(): Promise<boolean> {
		this.outgoing.clear();
		this.incoming.clear();
		this.mutatedKeys.clear();
		return this.persistNow(true, true);
	}

	dispose(): void {
		this.disposed = true;
		if (this.persistTimer !== null) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
			if (this.loaded) void this.persistNow();
		}
	}

	private schedulePersist(): void {
		if (this.disposed) return;
		if (this.persistTimer !== null) clearTimeout(this.persistTimer);
		this.persistTimer = setTimeout(() => {
			this.persistTimer = null;
			if (this.disposed) return;
			void this.file.write(() => this.serialize(), 60_000, false);
		}, 450);
	}
}

let sharedLinkIndex: AnnotationLinkIndex | null = null;

export function getAnnotationLinkIndex(): AnnotationLinkIndex {
	if (!sharedLinkIndex) sharedLinkIndex = new AnnotationLinkIndex();
	return sharedLinkIndex;
}

export function resetSharedAnnotationLinkIndex(instance?: AnnotationLinkIndex | null): void {
	if (sharedLinkIndex && sharedLinkIndex !== instance) sharedLinkIndex.dispose();
	sharedLinkIndex = instance ?? null;
}
