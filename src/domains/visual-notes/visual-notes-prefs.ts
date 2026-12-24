import { resetTocJobs } from '../../services/toc-service.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { PrefKey } from '../../kernel/pref-schema.ts';
import { clearStatusTagCache } from '../../services/status-tag-dots.ts';
import { loadCustomStatusColors } from '../../services/status-tag-colors.ts';
import { clearGalleryCardCache } from './gallery/gallery-board-helpers.ts';
import type { GalleryBoardController } from './gallery/gallery-view.ts';
import { closeHubPage } from './hub/hub-page.ts';
import type { ReadingColumnsController } from './columns/library-columns.ts';
import type { StatusRatingColumnsController } from './columns/status-rating-columns.ts';

export const VISUAL_NOTES_WATCHED_PREFS: readonly PrefKey[] = [
	'visualNotes.infoBriefNote.enable', 'visualNotes.showTitleTagDots', 'visualNotes.statusColumn.enable', 'visualNotes.statusSyncZoteroTagColor',
	'visualNotes.statusCustomColors', 'visualNotes.ratingColumn.enable', 'visualNotes.ratingStorage', 'visualNotes.gallery.enable',
	'visualNotes.gallery.defaultMode', 'visualNotes.gallery.groupBy', 'visualNotes.gallery.defaultSort', 'visualNotes.gallery.cardDensity',
	'visualNotes.gallery.coverSource', 'visualNotes.gallery.customCovers',
	'visualNotes.gallery.tocSnapshots', 'visualNotes.gallery.tocOnline', 'visualNotes.gallery.tocAuto', 'visualNotes.gallery.tocPublisher', 'visualNotes.gallery.tocPreferWeb', 'visualNotes.gallery.tocCache',
	'visualNotes.gallery.cardWidth', 'visualNotes.gallery.coverHeight', 'visualNotes.gallery.showBriefNote', 'visualNotes.gallery.showRatingStars',
	'visualNotes.gallery.paperTones', 'visualNotes.gallery.showTags', 'visualNotes.gallery.showReadTime', 'visualNotes.collectionHub.enable',
	'visualNotes.collectionHub.ignoreFigureTable', 'visualNotes.collectionHub.preferCommentOverQuote', 'workspace.remarkColumn.enable',
	'workspace.readingColumn.enable', 'workspace.readingTitleHeatmap.enable', 'workspace.readingHeatmap.color', 'workspace.readingHeatmap.opacity',
	'workspace.annotationColumn.enable', 'inspector.annotations.colorLabels', 'wordCite.citationTags.text',
];

export interface VisualNotesPrefContext {
	kernel: PluginKernel;
	windows: ReadonlySet<Window>;
	readingColumns: ReadingColumnsController;
	statusRatingColumns: StatusRatingColumnsController;
	galleryBoard: GalleryBoardController;
	syncFeatureStates: () => void;
	runStatusTagDotSync: (enable: boolean) => void;
}

export function handleVisualNotesPrefChange(ctx: VisualNotesPrefContext, key: PrefKey): void {
	ctx.syncFeatureStates();
	if (key === 'visualNotes.statusCustomColors') {
		loadCustomStatusColors(ctx.kernel.prefs.get('visualNotes.statusCustomColors'));
		clearStatusTagCache();
		clearGalleryCardCache();
		ctx.statusRatingColumns.refreshColumns();
		ctx.galleryBoard.refreshWindows();
	}
	if (key === 'visualNotes.statusSyncZoteroTagColor') {
		ctx.runStatusTagDotSync(Boolean(ctx.kernel.prefs.get('visualNotes.statusSyncZoteroTagColor')));
	}
	if (key === 'inspector.annotations.colorLabels') ctx.readingColumns.refreshColumns();
	if (key === 'workspace.readingHeatmap.color') ctx.readingColumns.syncPrefs();
	if (key === 'visualNotes.collectionHub.enable' && !ctx.kernel.prefs.get(key)) {
		for (const win of ctx.windows) closeHubPage(win);
	}
	if (key === 'visualNotes.ratingStorage' || key === 'wordCite.citationTags.text' || key === 'visualNotes.statusSyncZoteroTagColor') {
		ctx.statusRatingColumns.refreshPrefs();
	}
	if (key === 'visualNotes.ratingStorage' || key === 'wordCite.citationTags.text') {
		clearGalleryCardCache();
		ctx.statusRatingColumns.refreshColumns();
		ctx.galleryBoard.refreshWindows();
	}
	if (key.startsWith('visualNotes.gallery.toc') || key === 'visualNotes.gallery.coverSource' || key === 'visualNotes.gallery.customCovers') {
		resetTocJobs();
		ctx.galleryBoard.refreshWindows();
	}
	if (key === 'visualNotes.gallery.defaultSort') ctx.galleryBoard.syncDefaultSort();
	if (key === 'visualNotes.collectionHub.ignoreFigureTable' || key === 'visualNotes.collectionHub.preferCommentOverQuote') {
		ctx.galleryBoard.refreshWindows();
	}
}
