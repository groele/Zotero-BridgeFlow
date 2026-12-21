import type {
	CitationBadgeInfo,
	CitationSnapshotPayload,
	Disposable,
	OpenItemRequestPayload,
	ReaderNeighborsPayload,
	SpotlightProvider,
	WordInsertResultPayload,
	WordRecoverOrphansResultPayload,
	WordRefreshResultPayload,
	WorkspaceGroupSummary,
} from './types.ts';

export interface FigureLibrarySeed {
	readonly itemID?: number;
	readonly attachmentID?: number;
	readonly annotationID?: number;
	readonly page?: number;
	readonly figure?: string;
	readonly excerpt?: string;
}

export interface FigureBookmarkAnchor {
	readonly kind: 'figure' | 'table' | 'annotation';
	readonly pageNumber: number;
	readonly pageLabel?: string;
	readonly rect?: readonly [number, number, number, number];
	readonly x?: number;
	readonly endX?: number;
	readonly y?: number;
	readonly bottomY?: number;
}

export interface FigureBookmarkQuery {
	readonly attachmentID?: number;
	readonly annotationID?: number;
	readonly page?: number;
	readonly figure?: string;
}

export interface FigureBookmarkInput extends FigureBookmarkQuery {
	readonly itemID?: number;
	readonly pageLabel?: string;
	readonly kind?: 'figure' | 'table' | 'annotation';
	readonly caption?: string;
	readonly thumbnailDataUrl?: string;
	readonly width?: number;
	readonly height?: number;
	readonly anchor?: FigureBookmarkAnchor;
}

export interface FigureBookmarkToggleResult {
	readonly ok: boolean;
	readonly saved: boolean;
	readonly id?: string;
	readonly error?: string;
}

export interface WorkspacePort {
	focusOrOpenItem(req: OpenItemRequestPayload, preferredWin?: Window): Promise<'focused' | 'opened' | 'not-found'>;
	groupOpenTabsByItemIDs(groupName: string, itemIDs: readonly number[], preferredWin?: Window): { groupId: string; count: number } | null;
	setCitationBadges(badges: ReadonlyMap<number, CitationBadgeInfo>): void;
	getGroupSummaries(): readonly WorkspaceGroupSummary[];
	getReaderNeighbors(win?: Window): ReaderNeighborsPayload | null;
	registerSpotlightProvider(provider: SpotlightProvider): Disposable;
	createAttachmentHandoff?(
		owner: Window | null | undefined,
		currentAttID: number,
		targetAttID: number,
		parentID: number,
	): () => void;
	openResearchDesk?(win?: Window, seed?: FigureLibrarySeed): boolean;
	openFigureLibrary?(win?: Window, seed?: FigureLibrarySeed): boolean;
	isFigureBookmarked?(query: FigureBookmarkQuery): boolean;
	toggleFigureBookmark?(input: FigureBookmarkInput): Promise<FigureBookmarkToggleResult>;
	getFigureBookmarkCount?(): number;
	subscribeFigureBookmarks?(listener: () => void): Disposable;
}

export interface WordCitePort {
	getSnapshot(): CitationSnapshotPayload | null;
	citeCurrentSelection(win?: Window): Promise<void>;
	insertItems(itemIDs: readonly number[], win?: Window, requestId?: string): Promise<WordInsertResultPayload>;
	refreshActiveDocument(sessionID?: string, requestId?: string): Promise<WordRefreshResultPayload>;
	switchSession(sessionID: string): void;
	selectCollection(sessionID?: string, win?: Window): void;
	recoverOrphans(opts: {
		sessionID?: string;
		keys?: readonly string[];
		requestId?: string;
		source?: 'panel' | 'spotlight';
		win?: Window;
	}): Promise<WordRecoverOrphansResultPayload>;
}

export interface VisualNotesPort {
	openMatrix(win: Window, title: string, itemIDs: readonly number[]): void;
	openHub(win: Window, initialTab?: 'annotations' | 'notes', initialScope?: 'collection' | 'selected' | 'tabs' | 'word' | 'group'): void;
	toggleGallery(win: Window, mode?: 'gallery' | 'board'): void;
	refreshLibraryViews(affectedIDs?: Iterable<number>, readingOnly?: boolean): void;
}

export interface InspectorLookupCandidate {
	readonly itemID: number;
	readonly title: string;
	readonly score: number;
	readonly source: string;
	readonly item?: unknown;
}

export interface PdfReaderPort {
	renderEvidencePage(attachmentID: number, page: number, canvas: HTMLCanvasElement, signal: AbortSignal): Promise<void>;
	renderFigureSnapshot?(
		attachmentID: number,
		target: FigureBookmarkAnchor,
		signal: AbortSignal,
	): Promise<{ readonly url: string; readonly cropped: boolean; readonly width?: number; readonly height?: number } | null>;
	navigateReaderToFigure?(
		attachmentID: number,
		target: FigureBookmarkAnchor,
	): Promise<boolean>;
}

export interface ImagesPort {
	openFigureLibrary(win?: Window, seed?: FigureLibrarySeed): boolean;
	isFigureBookmarked(query: FigureBookmarkQuery): boolean;
	toggleFigureBookmark(input: FigureBookmarkInput): Promise<FigureBookmarkToggleResult>;
	getFigureBookmarkCount(): number;
	subscribeFigureBookmarks(listener: () => void): Disposable;
}

export interface InspectorPort {
	clearCache(target: 'memory' | 'disk' | 'all'): void;
	lookupCitation?(
		query: string,
		options?: { libraryID?: number; signal?: AbortSignal },
	): Promise<{ readonly candidates: readonly InspectorLookupCandidate[] }>;
	openLookup?(query: string, win?: Window): boolean;
}

export interface DomainPortMap {
	workspace: WorkspacePort;
	'word-cite': WordCitePort;
	'visual-notes': VisualNotesPort;
	inspector: InspectorPort;
	'pdf-reader': PdfReaderPort;
	images: ImagesPort;
}

export type DomainPortId = keyof DomainPortMap;

export class DomainPortRegistry {
	private readonly ports = new Map<DomainPortId, DomainPortMap[DomainPortId]>();

	register<K extends DomainPortId>(id: K, port: DomainPortMap[K]): Disposable {
		this.ports.set(id, port);
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			if (this.ports.get(id) === port) this.ports.delete(id);
		};
	}

	get<K extends DomainPortId>(id: K): DomainPortMap[K] | undefined {
		return this.ports.get(id) as DomainPortMap[K] | undefined;
	}

	has(id: DomainPortId): boolean {
		return this.ports.has(id);
	}

	clear(): void {
		this.ports.clear();
	}
}
