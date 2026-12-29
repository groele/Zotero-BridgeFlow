import { makeAbortController } from './kernel/abort-controller.ts';
import { CiteBadgeBridge } from './bridges/cite-badge-bridge.ts';
import { CopyHistoryBridge } from './bridges/copy-history-bridge.ts';
import { FigurePaletteBridge } from './bridges/figure-palette-bridge.ts';
import { SpotlightLookupBridge } from './bridges/spotlight-lookup-bridge.ts';
import { SpotlightFusionBridge } from './bridges/spotlight-fusion-bridge.ts';
import { VisualNotesBridge } from './bridges/visual-notes-bridge.ts';
import { ColorStudioDomainModule } from './domains/color-studio/module.ts';
import { DailyFolderDomainModule } from './domains/daily-folder/module.ts';
import { ImagesDomainModule } from './domains/images/module.ts';
import { InspectorDomainModule } from './domains/inspector/module.ts';
import { PdfReaderDomainModule } from './domains/pdf-reader/module.ts';
import { VisualNotesDomainModule } from './domains/visual-notes/module.ts';
import { WordCiteDomainModule } from './domains/word-cite/module.ts';
import { WorkspaceDomainModule } from './domains/workspace/module.ts';
import { createFigureLibraryViewAdapter } from './domains/workspace/research/figure-gallery-host.ts';
import { PluginKernel } from './kernel/plugin-kernel.ts';
import type { HostPrefsAdapter } from './kernel/pref-service.ts';
import type { PluginInfo } from './kernel/types.ts';
import { LocalBackup } from './services/local-backup.ts';
import { validateWorkspaceBackup } from './domains/workspace/store/validate-backup.ts';
import { bindBackupSettings } from './prefs/backup-settings.ts';
import { sweepBridgeFlowCacheDirectory } from './services/cache-hygiene.ts';
import { probeHostCapabilities, type HostCapabilitiesSnapshot } from './services/host/host-capabilities.ts';
import { finishCacheOperations } from './services/cache-transactions.ts';
import { ServiceContainer } from './services/service-container.ts';
import { connectFlowNetwork, disconnectFlowNetwork } from './services/flowNetwork.ts';

export class BridgeFlowApp {
	public readonly kernel: PluginKernel;
	public readonly services: ServiceContainer;
	public readonly backup: LocalBackup;

	bindBackupSettings(doc: Document): () => void {
		return bindBackupSettings(doc, this.backup, this.kernel.prefs);
	}
	public readonly workspace: WorkspaceDomainModule;
	public readonly inspector: InspectorDomainModule;
	public readonly wordCite: WordCiteDomainModule;
	public readonly visualNotes: VisualNotesDomainModule;
	public readonly dailyFolder: DailyFolderDomainModule;
	public readonly pdfReader: PdfReaderDomainModule;
	public readonly colorStudio: ColorStudioDomainModule;
	public readonly images: ImagesDomainModule;
	public _ftlRegistered = false;
	private readonly lifetime = makeAbortController();
	private starting?: Promise<void>;
	private closing?: Promise<void>;

	constructor(options: { prefAdapter?: HostPrefsAdapter } = {}) {
		this.kernel = new PluginKernel(options);
		this.services = new ServiceContainer(this.kernel);
		this.backup = new LocalBackup(this.kernel, validateWorkspaceBackup);

		this.workspace = new WorkspaceDomainModule(this.kernel, this.services);
		this.inspector = new InspectorDomainModule(this.kernel, this.services);
		this.wordCite = new WordCiteDomainModule(this.kernel, this.services);
		this.visualNotes = new VisualNotesDomainModule(this.kernel, this.services);
		this.dailyFolder = new DailyFolderDomainModule(this.kernel, this.services);
		this.pdfReader = new PdfReaderDomainModule(this.kernel, this.services);
		this.colorStudio = new ColorStudioDomainModule(this.kernel, this.services);
		this.images = new ImagesDomainModule(this.kernel, this.services, createFigureLibraryViewAdapter());

		this.kernel.registerDomain(this.workspace);
		this.kernel.registerDomain(this.inspector);
		this.kernel.registerDomain(this.wordCite);
		this.kernel.registerDomain(this.visualNotes);
		this.kernel.registerDomain(this.dailyFolder);
		this.kernel.registerDomain(this.pdfReader);
		this.kernel.registerDomain(this.colorStudio);
		this.kernel.registerDomain(this.images);

		this.kernel.registerBridge(new CopyHistoryBridge(this.kernel, this.services));
		this.kernel.registerBridge(new CiteBadgeBridge(this.kernel, this.workspace));
		this.kernel.registerBridge(new SpotlightLookupBridge(this.kernel));
		this.kernel.registerBridge(new SpotlightFusionBridge(this.kernel, this.workspace, this.wordCite, this.services.clipboard));
		this.kernel.registerBridge(new VisualNotesBridge(this.kernel, this.workspace, this.visualNotes));
		this.kernel.registerBridge(new FigurePaletteBridge(this.kernel));
	}

	init(info: PluginInfo): void {
		this.kernel.init(info);
	}

	start(): Promise<void> {
		if (this.kernel.isDisposed || this.lifetime.signal.aborted) return Promise.resolve();
		return this.starting ??= Promise.resolve().then(() => this.initialize()).catch(async error => {
			await this.shutdown();
			throw error;
		});
	}

	private async initialize(): Promise<void> {
		if (this.kernel.isDisposed) return;
		if (typeof Zotero !== 'undefined') connectFlowNetwork(Zotero, 'BridgeFlow');
		if (await this.backup.resumeRestore()) this.workspace.store.load();
		if (this.kernel.isDisposed) return;
		await Promise.all([this.services.init(), this.workspace.initPersistence()]);
		if (this.kernel.isDisposed) return;
		void sweepBridgeFlowCacheDirectory(this.kernel.prefs.get('inspector.lookup.cacheDirectory'), this.lifetime.signal)
			.catch(error => this.kernel.logger.error('cache:maintenance', error));
		await this.kernel.start();
		if (!this.kernel.isDisposed) this.backup.start();
	}

	onMainWindowLoad(win: Window): void {
		this.kernel.onMainWindowLoad(win);
	}

	onMainWindowUnload(win: Window): void {
		this.kernel.onMainWindowUnload(win);
	}

	getHostCapabilities(win?: Window | null): HostCapabilitiesSnapshot {
		return probeHostCapabilities(win);
	}

	shutdown(): Promise<void> {
		if (this.closing) return this.closing;
		const pending: Promise<unknown>[] = [];
		// Publish the barrier first. Host teardown may itself trigger shutdown.
		this.closing = Promise.resolve().then(async () => {
			const settled = await Promise.allSettled(pending);
			for (const result of settled) {
				if (result.status === 'rejected') this.kernel.logger.error('shutdown:flush', result.reason);
			}
			await finishCacheOperations();
		});
		this.lifetime.abort();
		disconnectFlowNetwork();
		for (const stop of [
			() => this.backup.stop(), () => this.kernel.shutdown(), () => this.workspace.flushPendingNotes(),
			() => this.services.dispose(), () => this.wordCite.finishPendingWrites(), () => this.services.finishPendingWrites(),
		]) {
			try { pending.push(Promise.resolve(stop())); }
			catch (error) { this.kernel.logger.error('shutdown:stop', error); }
		}
		return this.closing;
	}
}

const host = (globalThis as any).Zotero;
if (host && !host.zoterobridgeflow) {
	host.zoterobridgeflow = new BridgeFlowApp();
}
