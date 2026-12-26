import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { backupFiles, citationFile, validateBridgeBackup, workspaceFile, type Payload, type WorkspaceValidator } from './backup-files.ts';
import { cacheFile } from './cache-directory.ts';

type Disk = {
	exists(path: string): Promise<boolean>;
	readUTF8(path: string): Promise<string>;
	writeUTF8(path: string, raw: string, options: { tmpPath: string; flush: boolean }): Promise<unknown>;
	makeDirectory(path: string, options: {createAncestors: boolean; ignoreExisting: boolean}): Promise<void>;
	remove(path: string, options: {ignoreAbsent: boolean}): Promise<void>;
};
interface Journal {
	format: 'bridgeflow-restore';
	root: string;
	before: Payload;
	absent: string[];
	layout: string | null;
}

export class BackupRestore {
	private readonly io: Disk;
	private readonly prefs: UnifiedPrefService;
	private readonly root: string;
	private readonly validate: WorkspaceValidator;
	private readonly journal: string;
	constructor(io: Disk, prefs: UnifiedPrefService, root: string, validate: WorkspaceValidator, profile = root) {
		this.io = io;
		this.prefs = prefs;
		this.root = root;
		this.validate = validate;
		this.journal = cacheFile(profile, '.bridgeflow-restore.json');
	}
	private path(rel: string) {
		const [folder, file] = rel.split('/');
		const dir = cacheFile(this.root, folder);
		const path = cacheFile(dir, file);
		const fileApi = (globalThis as { Zotero?: { File?: { pathToFile?(p: string): { exists(): boolean; isSymlink(): boolean }}}}).Zotero?.File;
		for (const p of [this.root, dir, path]) {
			const f = fileApi?.pathToFile?.(p);
			if (f?.exists() && f.isSymlink()) throw new Error('Unsafe working path');
		}
		return { dir, path };
	}
	private async put(path: string, text: string): Promise<void> {
		const tmpPath = path + '.restore-' + Math.random().toString(36).slice(2);
		await this.io.writeUTF8(path, text, { tmpPath, flush: true });
		if (await this.io.readUTF8(path) !== text) throw new Error('Restore readback failed');
	}
	private async replace(files: Payload, layout: string | null): Promise<void> {
		for (const [rel, value] of Object.entries(files)) {
			const { path, dir } = this.path(rel);
			await this.io.makeDirectory(dir, {createAncestors: true, ignoreExisting: true});
			await this.put(path, value);
		}
		if (layout !== null) {
			this.prefs.set('workspace.document', layout);
			this.prefs.invalidate('workspace.document');
			if (this.prefs.get('workspace.document') !== layout) throw new Error('Workspace preference did not persist');
		}
	}
	async collect(history: boolean): Promise<Payload> {
		const files: Payload = Object.create(null);
		for (const rel of backupFiles) {
			if (rel === citationFile && !history) continue;
			const { path } = this.path(rel);
			if (await this.io.exists(path)) files[rel] = await this.io.readUTF8(path);
		}
		if (Object.keys(files).length) validateBridgeBackup(files, this.validate);
		return files;
	}
	/** Finish any interrupted transaction before allowing services to read or write caches. */
	async recover(): Promise<boolean> {
		if (!this.io?.exists || !await this.io.exists(this.journal)) return false;
		const j: Journal = JSON.parse(await this.io.readUTF8(this.journal));
		if (j?.format !== 'bridgeflow-restore' || j.root !== this.root || !j.before || !Array.isArray(j.absent) ||
			j.absent.some(k => !backupFiles.includes(k as typeof backupFiles[number]) || Object.hasOwn(j.before, k)) ||
			(j.layout !== null && typeof j.layout !== 'string')) throw new Error('Invalid recovery transaction');
		if (Object.keys(j.before).length) validateBridgeBackup(j.before, this.validate);
		if (j.layout) this.validate(workspaceFile, JSON.stringify({format:'zotero-bridgeflow-workspace',version:2,state:JSON.parse(j.layout)}));
		await this.replace(j.before, j.layout);
		for (const k of j.absent) await this.io.remove(this.path(k).path, {ignoreAbsent:true});
		await this.io.remove(this.journal, {ignoreAbsent:false});
		return true;
	}
	/** Invoked exclusively before startup. Unselected files and existing .bak copies are not touched. */
	async restore(files: Payload, protect: (files: Payload) => Promise<unknown>): Promise<void> {
		validateBridgeBackup(files, this.validate);
		const current = await this.collect(Object.hasOwn(files, citationFile));
		const keys = Object.keys(files);
		const before = Object.fromEntries(keys.filter(k => Object.hasOwn(current,k)).map(k => [k,current[k]]));
		const layout = Object.hasOwn(files, workspaceFile) ? this.prefs.get('workspace.document') : null;
		const safety = { ...current };
		if (layout) {
			safety[workspaceFile] = JSON.stringify({format:'zotero-bridgeflow-workspace',version:2,state:JSON.parse(layout)});
			this.validate(workspaceFile, safety[workspaceFile]);
		}
		if (Object.keys(safety).length) await protect(safety);
		const j: Journal = {format: 'bridgeflow-restore', root: this.root, before, absent: keys.filter(k => !Object.hasOwn(current,k)), layout};
		if (await this.io.exists(this.journal) || JSON.stringify(current) !== JSON.stringify(await this.collect(Object.hasOwn(files, citationFile))) ||
			(layout !== null && layout !== this.prefs.get('workspace.document'))) throw new Error('Storage changed during restore');
		await this.io.makeDirectory(this.root, {createAncestors: true, ignoreExisting: true});
		await this.put(this.journal, JSON.stringify(j));
		await this.replace(files, layout === null ? null : JSON.stringify(JSON.parse(files[workspaceFile]).state));
		await this.io.remove(this.journal, {ignoreAbsent:false});
	}
}
