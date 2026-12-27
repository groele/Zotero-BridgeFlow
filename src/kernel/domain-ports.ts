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
	captureAnnotation?(win: Window, annotationID: number, chooseProject?: boolean): Promise<boolean>;
	getEvidenceProject?(win: Window, libraryID: number): string | undefined;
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
	openAssetBackup?(win?: Window): boolean;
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

export interface ColorStudioPaletteSwatch {
	readonly hex: string;
	readonly rgb: string;
	readonly hsl: string;
	readonly r: number;
	readonly g: number;
	readonly b: number;
	readonly ratio: number;
	readonly luminance: number;
	readonly pixelCount: number;
}

export interface FigurePaletteSource {
	readonly sourceKey: string;
	readonly name?: string;
	readonly paperTitle?: string;
	readonly figureLabel?: string;
	readonly pageNumber?: number;
	readonly itemID?: number;
	readonly attachmentID?: number;
	readonly itemRef?: string;
	readonly attachmentRef?: string;
	readonly bookmarkId?: string;
}

export interface FigurePaletteExtractInput {
	readonly source: FigurePaletteSource;
	readonly imageDataUrl?: string;
	readonly imageUrl?: string;
	readonly pixels?: Uint8ClampedArray | readonly number[];
	readonly width?: number;
	readonly height?: number;
	readonly maxColors?: number;
}

export interface FigurePaletteExtractResult {
	readonly ok: boolean;
	readonly swatches: readonly ColorStudioPaletteSwatch[];
	readonly savedId?: string;
	readonly errorCode?: 'disabled' | 'no-image' | 'extract-failed' | 'unavailable';
	readonly error?: string;
}

export interface FigurePaletteOpenInput {
	readonly source: FigurePaletteSource;
	readonly swatches: readonly ColorStudioPaletteSwatch[];
	readonly save?: boolean;
	readonly openStudio?: boolean;
}

export interface FigurePaletteOpenResult {
	readonly ok: boolean;
	readonly opened: boolean;
	readonly savedId?: string;
	readonly errorCode?: 'disabled' | 'no-swatches' | 'save-failed' | 'unavailable';
	readonly error?: string;
}

export interface ColorStudioPort {
	isAvailable(): boolean;
	openPaletteLibrary(win?: Window, seed?: FigurePaletteOpenInput): boolean;
	extractPaletteFromImage(
		win: Window,
		input: FigurePaletteExtractInput,
		signal?: AbortSignal,
	): Promise<FigurePaletteExtractResult>;
	openExtractedPalette(
		win: Window,
		input: FigurePaletteOpenInput,
	): Promise<FigurePaletteOpenResult>;
	findSavedPaletteId?(sourceKey: string): string | null;
}

export interface FigurePaletteLinkPort {
	isAvailable(): boolean;
	extractPaletteFromImage(
		win: Window,
		input: FigurePaletteExtractInput,
		signal?: AbortSignal,
	): Promise<FigurePaletteExtractResult>;
	openInColorStudio(
		win: Window,
		input: FigurePaletteOpenInput,
	): Promise<FigurePaletteOpenResult>;
	subscribeAvailability(listener: (available: boolean) => void): Disposable;
}

export interface DomainPortMap {
	workspace: WorkspacePort;
	'word-cite': WordCitePort;
	'visual-notes': VisualNotesPort;
	inspector: InspectorPort;
	'pdf-reader': PdfReaderPort;
	images: ImagesPort;
	'color-studio': ColorStudioPort;
	'figure-palette': FigurePaletteLinkPort;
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
