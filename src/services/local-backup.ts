import { createBackup } from '../backup/snapshots.ts';
import type { BackupOptions } from '../backup/location.ts';
import type { PluginKernel } from '../kernel/plugin-kernel.ts';
import { cacheDirectory } from './cache-directory.ts';
import { BackupRestore } from './backup-restore.ts';
import { validateBridgeBackup, type Payload, type WorkspaceValidator } from './backup-files.ts';
import { sha256Hex } from './figure-backup-crypto.ts';

export type BackupStatus = 'saved' | 'empty' | 'failed' | 'restored' | 'restore-failed' | 'cancelled';
type Host = BackupOptions['host'];
export class LocalBackup {
	private readonly kernel: PluginKernel;
	private readonly validate: WorkspaceValidator;
	private readonly source: string;
	private readonly host: Host;
	private readonly disk: BackupRestore;
	private timer: ReturnType<typeof setInterval> | null = null;
	private startupTimer: ReturnType<typeof setTimeout> | null = null;
	private running?: Promise<string>;
	private stopped = false;
	private ready = false;
	constructor(kernel: PluginKernel, validate: WorkspaceValidator, host: Host = globalThis as unknown as Host) {
		this.kernel = kernel;
		this.validate = validate;
		this.source = cacheDirectory(kernel.prefs.get('inspector.lookup.cacheDirectory'));
		this.host = host;
		this.disk = new BackupRestore(host.IOUtils, kernel.prefs, this.source, validate, host.Zotero?.Profile?.dir);
	}
	private get prefs() { return this.kernel.prefs; }
	get root() { return this.prefs.get('backup.root'); }
	private get storage() {
		return createBackup({
			plugin:'BridgeFlow', addonId:'bridgeflow@groele', version:this.kernel.info.version, host:this.host,
			sources:()=>[this.source,cacheDirectory(),cacheDirectory(this.prefs.get('inspector.lookup.cacheDirectory'))],
		});
	}
	private record(code: BackupStatus): void {
		this.prefs.set('backup.status', JSON.stringify({code,at:Date.now()}));
	}
	private async fingerprint(files: Payload) {
		const host = this.host.Zotero.getMainWindow();
		return sha256Hex(new host.TextEncoder().encode(JSON.stringify(Object.entries(files).sort(([a],[b]) => a.localeCompare(b,'en')))));
	}
	async resumeRestore(): Promise<boolean> {
		if (!this.host.Zotero?.Profile?.dir || !this.host.IOUtils?.exists) return false;
		if (await this.disk.recover()) {
			this.prefs.set('backup.pending','');
			this.prefs.set('backup.checkedAt',String(Date.now()));
			this.record('restore-failed');
			return true;
		}
		const pending = this.prefs.get('backup.pending');
		if (!pending) return false;
		this.prefs.set('backup.pending','');
		try {
			const {root,id,source,digest} = JSON.parse(pending);
			if (root !== this.root || source !== this.source) throw new Error('Directory changed');
			const payload = await this.checked(id);
			if (digest !== await this.fingerprint(payload) || this.stopped) throw new Error('Selection changed');
			await this.disk.restore(payload, files => this.storage.save(root,files,'pre-restore',this.prefs.get('backup.keep')));
			this.prefs.set('backup.checkedAt',String(Date.now()));
			this.record('restored');
			return true;
		} catch {
			// Fail closed on rollback errors: no domain may hydrate partially restored data.
			const recovered = await this.disk.recover();
			this.prefs.set('backup.checkedAt',String(Date.now()));
			this.record('restore-failed');
			return recovered;
		}
	}
	start(): void {
		if (this.stopped || this.ready || !this.host.Zotero?.Profile?.dir || !this.host.IOUtils?.exists) return;
		this.ready = true;
		this.timer = setInterval(()=>this.tick(), 300_000);
		this.kernel.disposables.add(this.prefs.observeKeys(['backup.hours','backup.auto','backup.citations','backup.root'], key=>{
			if (key==='backup.root' || key==='backup.citations') this.prefs.set('backup.checkedAt','');
			this.tick();
		}));
		// Let the workspace finish its debounced first disk commit before collecting files.
		this.startupTimer = setTimeout(() => {
			this.startupTimer = null;
			this.tick();
		}, 2_000);
	}
	private tick() {
		if (!this.ready || this.running || this.stopped || this.pending || !this.prefs.get('backup.auto')) return;
		const previous = Number(this.prefs.get('backup.checkedAt')) || 0;
		const elapsed = Date.now() - previous;
		if (previous && elapsed >= 0 && elapsed < this.prefs.get('backup.hours') * 3_600_000) return;
		void this.save('auto').catch(() => {});
	}
	stop(): Promise<unknown> {
		this.stopped = true;
		if (this.timer !== null) clearInterval(this.timer);
		if (this.startupTimer !== null) clearTimeout(this.startupTimer);
		this.startupTimer = null;
		this.timer = null;
		return this.running?.catch(()=>{}) ?? Promise.resolve();
	}
	save(kind: 'manual'|'auto' = 'manual'): Promise<string> {
		if (!this.ready || this.stopped || this.running) return Promise.reject(new Error('Backup unavailable'));
		const run = this.write(kind).finally(()=>{this.running=undefined;});
		this.running = run;
		return run;
	}
	private async write(kind: 'manual'|'auto'): Promise<string> {
		try {
			const root = this.root;
			const history = this.prefs.get('backup.citations');
			const files = await this.disk.collect(history);
			if (this.stopped || root !== this.root || history !== this.prefs.get('backup.citations')) throw new Error('Cancelled');
			if (!Object.keys(files).length) {this.record('empty'); return '';}
			const check = await this.disk.collect(history);
			if (JSON.stringify(files) !== JSON.stringify(check) || this.stopped) throw new Error('Working data changed');
			const result = await this.storage.save(root, files, kind, this.prefs.get('backup.keep'));
			if (!this.stopped && root === this.root && history === this.prefs.get('backup.citations')) {
				if (kind==='auto') this.prefs.set('backup.checkedAt',String(Date.now()));
				this.record('saved');
			}
			return result;
		} catch (error) {
			if (!this.stopped) this.record('failed');
			throw error;
		}
	}
	get pending() { return Boolean(this.prefs.get('backup.pending')); }
	get directory() { return this.storage.directory(this.root); }
	list() { return this.storage.list(this.root); }
	async choose(root: string): Promise<void> {
		if (this.pending || this.running) throw new Error('Backup in progress');
		const effective = await this.storage.validateRoot(root);
		if (this.pending || this.running || this.stopped) throw new Error('Backup in progress');
		this.prefs.set('backup.root', root ? effective : '');
	}
	async open() {
		const storage = this.storage;
		const root = await storage.validateRoot(this.root);
		await this.host.Zotero.launchFile(storage.directory(root));
	}
	async checked(id: string) {
		const files = await this.storage.read(this.root,id);
		validateBridgeBackup(files, this.validate);
		return files;
	}
	cancel() {
		this.prefs.set('backup.pending','');
		this.record('cancelled');
	}
	async request(id: string, confirm: (paths: string[])=>boolean) {
		const root = this.root;
		const files = await this.checked(id);
		const digest = await this.fingerprint(files);
		if (this.stopped || this.running || this.pending || root!==this.root ||
			cacheDirectory(this.prefs.get('inspector.lookup.cacheDirectory'))!==this.source) throw new Error('Storage unavailable');
		if (!confirm(Object.keys(files))) return;
		this.prefs.set('backup.pending', JSON.stringify({root,id,source:this.source,digest}));
	}
}
