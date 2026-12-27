import { librarySelected } from '../../services/host/library-tabs.ts';
import { siCommands } from './si-navigation.ts';
import { makeAbortController } from '../../kernel/abort-controller.ts';
import { DisposableStack } from '../../kernel/disposable.ts';
import { tLocale } from '../../kernel/locale.ts';
import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import type { PrefKey } from '../../kernel/pref-schema.ts';
import type { DomainModule } from '../../kernel/types.ts';
import { clearFigureIndexCache } from '../../services/pdf-figures/figure-index-extract.ts';
import {
	buildThumbnailRendererOptions,
	FIGURE_EXTRACT_PREF_KEYS,
	readFigureExtractConfig,
} from '../../services/pdf-figures/figure-extract-config.ts';
import type { ServiceContainer } from '../../services/service-container.ts';
import { navigateReaderToFigure, renderEvidencePage, renderFigureSnapshot } from './preview/evidence-preview.ts';
import { PdfPreviewSectionController } from './preview/pdf-preview-section.ts';
import { PdfFolderSectionController } from './preview/pdf-folder-section.ts';
import { ReaderAttachmentSwitcher } from './switcher/reader-attachment-switcher.ts';
import { ReaderAnnotationTools } from './annotation-tools.ts';
import { ReaderFigureInspectorController } from './figure-inspector-controller.ts';
import { ReaderMarginController } from './margin-controller.ts';

const PDF_READER_WATCHED_PREFS: readonly PrefKey[] = [
	'inspector.annotations.popupLabelsEnable',
	'inspector.annotations.colorLabels',
	'inspector.annotations.enabledColors',
	'visualNotes.citationPreview.enable',
	'visualNotes.figureInspector.enable',
	'visualNotes.marginComments.enable',
	'visualNotes.marginComments.side',
	'visualNotes.marginComments.cleanDisplayText',
	'visualNotes.annotationLinks.enable',
	'visualNotes.minimap.enable',
	'visualNotes.figurePin.enable',
	'visualNotes.marginNotes.enable',
	'visualNotes.marginNotes.avoidWidenedRight',
	'visualNotes.marginNotes.rememberLastPdf',
	'workspace.enableReaderAttachmentSwitcher',
	'workspace.readerSwitcherIncludeSnapshots',
	'modules.images.enable',
	'workspace.research.figures',
	'workspace.research.enable',
	'workspace.research.capture',
	'modules.workspace.enable',
	...FIGURE_EXTRACT_PREF_KEYS,
];

export class PdfReaderDomainModule implements DomainModule {
	public readonly id = 'pdf-reader' as const;
	public readonly enabledPref = 'modules.pdfReader.enable' as const;
	public readonly annotationTools: ReaderAnnotationTools;
	public readonly marginController: ReaderMarginController;
	public readonly figureInspector: ReaderFigureInspectorController;
	public readonly attachmentSwitcher: ReaderAttachmentSwitcher;

	private readonly kernel: PluginKernel;
	private readonly services: ServiceContainer;
	private readonly preview: PdfPreviewSectionController;
	private readonly folder: PdfFolderSectionController;
	private readonly disposables = new DisposableStack();
	private active = false;

	constructor(kernel: PluginKernel, services: ServiceContainer) {
		this.kernel = kernel;
		this.services = services;
		this.preview = new PdfPreviewSectionController(kernel, services);
		this.folder = new PdfFolderSectionController(kernel, services);
		this.annotationTools = new ReaderAnnotationTools(kernel, services?.clipboard);
		this.marginController = new ReaderMarginController(kernel, services?.clipboard, services?.csl);
		this.marginController.setDataSource(services?.getFallbackReadingDataSource?.());
		this.figureInspector = new ReaderFigureInspectorController(kernel);
		this.attachmentSwitcher = new ReaderAttachmentSwitcher(kernel);
	}

	isActive(): boolean { return this.active; }

	// The historical inspector.pdf* keys and Zotero pane IDs preserve user settings and layout.
	private syncPdfSections(): void {
		if (!this.active) return;
		if (this.kernel.prefs.get('inspector.pdfPreview.enable')) this.preview.register();
		else this.preview.unregister();
		if (this.kernel.prefs.get('inspector.pdfFolder.enable')) this.folder.register();
		else this.folder.unregister();
		this.services.panePositions.queueAll();
	}

	start(): void {
		if (this.active) return;
		this.active = true;
		this.disposables.reset();
		this.annotationTools.register();
		this.marginController.start();
		this.figureInspector.start();
		this.attachmentSwitcher.start();
		this.syncPdfSections();
		this.disposables.add(this.kernel.prefs.observeKeys(
			['inspector.pdfPreview.enable', 'inspector.pdfFolder.enable'], () => this.syncPdfSections(),
		));
		this.disposables.add(this.kernel.prefs.observeKeys(
			['inspector.pdfFolder.extraActions'], () => this.folder.syncFileActions(),
		));
		this.disposables.add(this.kernel.prefs.observeKeys(
			['inspector.pdfPreview.position', 'inspector.pdfFolder.position'], () => this.services.panePositions.queueAll(),
		));
		// Evidence comparison and visual figure library use workspace switches, independent of the item pane.
		this.disposables.add(this.kernel.ports.register('pdf-reader', {
			renderEvidencePage,
			renderFigureSnapshot: (attachmentID, target, signal) => renderFigureSnapshot(
				attachmentID,
				target,
				signal,
				buildThumbnailRendererOptions(readFigureExtractConfig(this.kernel.prefs), 'snapshot'),
			),
			navigateReaderToFigure,
		}));
		this.kernel.bus.emit('pdf-reader:availability', { active: true });
		this.disposables.add(this.kernel.bus.on('images:availability', () => {
			if (this.active) this.figureInspector.syncFigureLibraryState();
		}));

		this.disposables.add(this.kernel.prefs.observeKeys([...PDF_READER_WATCHED_PREFS], (key) => {
			if (!this.active) return;
			if (key === 'inspector.annotations.popupLabelsEnable' || key === 'inspector.annotations.colorLabels' || key === 'inspector.annotations.enabledColors') {
				this.annotationTools.popupLabels.sync();
				this.marginController.sync();
			} else if (key === 'visualNotes.citationPreview.enable') {
				this.annotationTools.citationPreview.sync();
			} else if (key === 'visualNotes.figureInspector.enable') {
				this.figureInspector.sync();
			} else if (key === 'modules.images.enable' || key === 'workspace.research.figures') {
				if (key === 'modules.images.enable') this.figureInspector.sync();
				this.figureInspector.syncFigureLibraryState();
				if (key === 'modules.images.enable' && this.kernel.prefs.get('modules.images.enable')) {
					void this.kernel.syncDomainStates?.().then(() => {
						if (this.active) {
							this.figureInspector.sync();
							this.figureInspector.syncFigureLibraryState();
						}
					});
				}
			} else if (FIGURE_EXTRACT_PREF_KEYS.includes(key)) {
				this.figureInspector.syncExtractConfig();
			} else if (key === 'workspace.enableReaderAttachmentSwitcher' || key === 'workspace.readerSwitcherIncludeSnapshots') {
				this.attachmentSwitcher.syncPref();
			} else {
				this.marginController.sync();
			}
		}));

		this.disposables.add(this.kernel.notifier.subscribe(['item'], ({ event, ids }) => {
			if (!this.active) return;
			if (event === 'modify' || event === 'trash' || event === 'delete') {
				for (const raw of ids) { const n = Number(raw); if (n > 0) clearFigureIndexCache(n); }
			}
		}));

		// A fast disable/re-enable must never revive an old command or its pending PDF.js worker.
		let siLifetime = makeAbortController();
		this.disposables.add(() => siLifetime.abort());
		this.disposables.add(this.kernel.bus.on('prefs:changed', ({ key, value }) => {
			if (value !== false || ![
				'modules.pdfReader.enable', 'modules.images.enable', 'fusion.spotlightCrossDomain',
				'images.gallery.siNavigation', 'images.gallery.siSelection', 'images.gallery.siIncludeLocal',
			].includes(key)) return;
			const previous = siLifetime;
			siLifetime = makeAbortController();
			previous.abort();
		}));
		this.disposables.add(this.kernel.commands.register({
			id: 'pdf-reader-commands',
			owner: 'pdf-reader',
			priority: 55,
			isEnabled: () => this.active && Boolean(this.kernel.prefs.get('fusion.spotlightCrossDomain')),
			build: (win, doc) => {
				const activeTabID = String((win as { Zotero_Tabs?: { selectedID?: string } }).Zotero_Tabs?.selectedID || '');
				const isReaderTab = Boolean(activeTabID && !librarySelected(win));
				const { signal } = siLifetime;
				const siEnabled = () => this.active && !signal.aborted && Boolean(this.kernel.prefs.get('modules.pdfReader.enable')
					&& this.kernel.prefs.get('modules.images.enable') && this.kernel.prefs.get('images.gallery.siNavigation'));
				return [
					...(isReaderTab && siEnabled() ? siCommands(
						win, activeTabID, siEnabled,
						() => Boolean(this.kernel.prefs.get('images.gallery.siSelection')),
						() => Boolean(this.kernel.prefs.get('images.gallery.siIncludeLocal')),
						signal,
					) : []),
					...(isReaderTab && this.kernel.prefs.get('modules.images.enable') && this.kernel.prefs.get('visualNotes.figureInspector.enable') ? [{
						id: 'cmd:toggle-figure-inspector',
						title: tLocale('> 打开当前 PDF 图表目录', '> Browse PDF Figures & Tables', doc),
						subtitle: tLocale('按需提取当前 PDF 的 Figure / Table 题注并支持快速跳转', 'Extract Figure / Table captions in the active PDF for quick jump', doc),
						badge: tLocale('图表', 'Figs', doc),
						keywords: 'figure table figs 图表 目录',
						action: () => { this.figureInspector.toggleActiveReader(activeTabID); },
					}] : []),
				];
			},
		}));
	}

	stop(): void {
		if (!this.active) return;
		this.active = false;
		this.disposables.disposeAll();
		this.kernel.bus.emit('pdf-reader:availability', { active: false });
		this.preview.unregister();
		this.folder.unregister();
		this.annotationTools.unregister();
		this.marginController.stop();
		this.figureInspector.stop();
		this.attachmentSwitcher.stop();
		clearFigureIndexCache();
	}
}
