import type { OrphanCitationInfo } from '../../../kernel/types.ts';

export interface WordSessionRecord {
	readonly sessionID: string;
	readonly documentPath: string;
	readonly displayName: string;
	readonly itemCitations: ReadonlyMap<number, { ordinal: number; shortText: string; occurrences?: number }>;
	readonly orphans: readonly OrphanCitationInfo[];
	readonly delayCitationUpdates?: boolean;
}

export interface RawWordSession {
	sessionID: string;
	documentPath: string;
	citations: ReadonlyArray<{ itemID: number; ordinal: number; shortText: string; occurrences?: number }>;
	orphans?: readonly OrphanCitationInfo[];
	delayCitationUpdates?: boolean;
}
