import { DomainLifecycle } from './domain-lifecycle.ts';
import { CommandRegistry } from './command-registry.ts';
import { DisposableStack } from './disposable.ts';
import { DomainPortRegistry } from './domain-ports.ts';
import { TypedEventBus } from './event-bus.ts';
import { KernelLogger } from './logger.ts';
import { NativeRuntime } from './native-runtime.ts';
import { UnifiedNotifierHub } from './notifier-hub.ts';
import { PREF_PREFIX, PREF_SCHEMA, type PrefKey } from './pref-schema.ts';
import { UnifiedPrefService, type HostPrefsAdapter } from './pref-service.ts';
import type { BridgeModule, DomainModule, PluginInfo } from './types.ts';

export class PluginKernel {
	public info: PluginInfo = { id: 'bridgeflow@groele', version: typeof __BRIDGEFLOW_VERSION__ === 'string' ? __BRIDGEFLOW_VERSION__ : '', rootURI: '' };
	public readonly logger = new KernelLogger();
	public readonly bus: TypedEventBus;
	public readonly commands: CommandRegistry;
	public readonly ports = new DomainPortRegistry();
	public readonly prefs: UnifiedPrefService;
	public readonly runtime = new NativeRuntime(err => this.logger.error('host:restore', err));
	public readonly notifier: UnifiedNotifierHub;
	public readonly disposables = new DisposableStack();
	public readonly prefPrefix = PREF_PREFIX;
	public readonly prefSchema = PREF_SCHEMA;
	public _ftlRegistered = false;

	private readonly lifecycle = new DomainLifecycle(
		domain => Boolean(this.prefs.get(domain.enabledPref)),
		(scope, error) => this.logger.error(scope, error),
	);
	private opening?: Promise<void>;
	private initialized = false;
	private started = false;
	private disposed = false;
	get isDisposed(): boolean { return this.disposed; }

	constructor(options: { prefAdapter?: HostPrefsAdapter } = {}) {
		this.bus = new TypedEventBus((event, err) => this.logger.error(`bus:${event}`, err));
		this.commands = new CommandRegistry((id, err) => this.logger.error(`command:${id}`, err));
		this.prefs = new UnifiedPrefService({ bus: this.bus, adapter: options.prefAdapter });
		this.notifier = new UnifiedNotifierHub(this.bus, (type, err) => this.logger.error('notifier:' + type, err));
	}

	init(info: PluginInfo): void {
		if (this.initialized) return;
		this.info = { ...info };
		this.initialized = true;
		this.syncLoggerConfig();
	}

	registerDomain(domain: DomainModule): void {
		this.lifecycle.register(domain);
	}

	registerBridge(bridge: BridgeModule): void {
		this.lifecycle.connect(bridge);
	}

	start(): Promise<void> {
		if (this.disposed) return Promise.resolve();
		return this.opening ??= Promise.resolve().then(() => this.initialize());
	}

	private async initialize() {
		if (this.disposed) return;
		this.started = true;
		this.prefs.seedDefaults();
		this.syncLoggerConfig();
		this.notifier.start();

		const watchedKeys: PrefKey[] = [
			'debug',
			'wordCite.perfSlowThresholdMs',
			'wordCite.healthWindowMs',
			...this.lifecycle.preferences(),
		];
		this.disposables.add(
			this.prefs.observeKeys(watchedKeys, (key) => {
				if (key === 'debug' || key === 'wordCite.perfSlowThresholdMs' || key === 'wordCite.healthWindowMs') {
					this.syncLoggerConfig();
					return;
				}
				void this.syncDomainStates();
			}),
		);

		await this.syncDomainStates();
		if (this.disposed) return;

		// Attach to already-open main windows
		const zot = (globalThis as any).Zotero;
		const existing = zot?.getMainWindows?.() as Window[] | undefined;
		if (Array.isArray(existing) && existing.length) {
			for (const win of existing) this.onMainWindowLoad(win);
		} else {
			const mainWin = zot?.getMainWindow?.() as Window | undefined;
			if (mainWin) this.onMainWindowLoad(mainWin);
		}
	}

	isBridgeActive(bridgeId: string): boolean { return this.lifecycle.active(bridgeId); }

	syncDomainStates(): Promise<void> {
		return this.started && !this.disposed ? this.lifecycle.sync() : Promise.resolve();
	}

	onMainWindowLoad(win: Window): void { this.lifecycle.open(win); }
	onMainWindowUnload(win: Window): void { this.lifecycle.close(win); }

	shutdown(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.lifecycle.dispose();
		this.notifier.stop();
		this.disposables.disposeAll((err) => this.logger.error('dispose', err));
		this.runtime.unregisterAll();
		this.prefs.dispose();
		this.commands.clear();
		this.ports.clear();
		this.bus.clear();
		this.started = false;
		this.initialized = false;
	}

	createScopedPrefs(): UnifiedPrefService {
		return new UnifiedPrefService();
	}

	private syncLoggerConfig(): void {
		this.logger.configure({
			debug: this.prefs.get('debug'),
			slowThresholdMs: this.prefs.get('wordCite.perfSlowThresholdMs'),
			healthWindowMs: this.prefs.get('wordCite.healthWindowMs'),
		});
	}
}
