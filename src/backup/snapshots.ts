import { backupPaths, checkPart, ensure } from './location.ts'
import type { BackupOptions } from './location.ts'

type Kind = 'manual' | 'auto' | 'pre-restore'
interface Entry { path: string; bytes: number; sha256: string }
interface Manifest {
  format: string; utcOffset?: number; schema: number; plugin: string; addonId: string
  pluginVersion: string; profile: string; snapshot: string; createdAt: string
  kind: Kind; files: Entry[]
}
const legacyId = /^\d{8}T\d{6}Z-[a-f0-9]{16}$/
const flatId = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_(手动备份|自动备份|恢复前备份)(?:_[a-f0-9]{16})?$/
const labels = { manual: '手动备份', auto: '自动备份', 'pre-restore': '恢复前备份' }
function localName(createdAt: string, offset: number, kind: Kind) {
  const local = new Date(Date.parse(createdAt) + offset * 60000)
  return local.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-') + '_' + labels[kind]
}
const format = 'zotero-flow-snapshot'
const limit = 128 * 1024 * 1024
const own = (value: object, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
function relatives(names: string[]) {
  ensure(names.length && names.length <= 1024)
  const seen = new Set<string>()
  for (const name of names) {
    ensure(/^(?:[a-z0-9_-]+\/){0,3}[a-z0-9_-]+\.json$/i.test(name))
    name.split('/').forEach(checkPart)
    ensure(!seen.has(name.toLowerCase()))
    seen.add(name.toLowerCase())
  }
}

export function createBackup(options: BackupOptions) {
  const { host: { IOUtils: io, PathUtils: path }, addonId, plugin, version } = options
  const locations = backupPaths(options)
  const { directory, validateRoot, direct, inspectTree, digest } = locations
  const join = (...names: string[]): string => path.join(...names)
  // The logical path remains stable for restore. "+" cannot occur in a logical segment.
  const child = (dir: string, name: string, schema: number) => schema === 1
    ? join(dir, 'data', ...name.split('/')) : join(dir, name.replaceAll('/', '+'))
  const legacy = (base: string, profile: string) => join(base, 'backups', profile, 'snapshots')
  const locate = (base: string, profile: string, id: string) =>
    join(legacyId.test(id) ? legacy(base, profile) : base, id)
  const folders = async (root: string) => {
    const profile = await locations.profile()
    const snapshots = directory(await locations.resolve(root))
    await inspectTree(snapshots)
    return { snapshots, profile }
  }
  async function ids(base: string, pattern: RegExp): Promise<string[]> {
    await inspectTree(base)
    if (!await io.exists(base)) return []
    const children: string[] = await io.getChildren(base)
    return children.map(file => path.filename(file)).filter(id => pattern.test(id))
  }
  async function list(root: string) {
    const { snapshots, profile } = await folders(root)
    const rows: { id: string; time: string }[] = []
    for (const id of await ids(snapshots, flatId)) {
      const m = await metadata(join(snapshots, id), profile, id).catch(() => undefined)
      if (m) rows.push({ id, time: m.createdAt })
    }
    // Only the old layout has a profile-specific parent for damaged records.
    for (const id of await ids(legacy(snapshots, profile), legacyId)) {
      const m = await metadata(locate(snapshots, profile, id), profile, id).catch(() => undefined)
      rows.push({ id, time: m?.createdAt ?? '' })
    }
    return rows.sort((a,b) => b.time.localeCompare(a.time) || b.id.localeCompare(a.id)).map(row => row.id)
  }

  async function metadata(dir: string, profile: string, id: string) {
    ensure(typeof id === 'string' && (legacyId.test(id) || flatId.test(id)))
    await inspectTree(dir)
    const meta = join(dir, 'manifest.json')
    ensure((await direct(meta, 'regular')).size <= 512 * 1024)
    const m: Manifest = JSON.parse(await io.readUTF8(meta))
    ensure(own(m, [...(legacyId.test(id) ? [] : ["utcOffset"]), 'format','schema','plugin','addonId','pluginVersion','profile','snapshot','createdAt','kind','files']))
    ensure(m.format === format && m.schema === (legacyId.test(id) ? 1 : 2) && m.plugin === plugin && m.addonId === addonId &&
      m.profile === profile && m.snapshot === id && Array.isArray(m.files) &&
      ['auto','manual','pre-restore'].includes(m.kind) && typeof m.pluginVersion === 'string' &&
      typeof m.createdAt === 'string' && new Date(m.createdAt).toISOString() === m.createdAt)
    if (m.schema === 1) {
      ensure(m.createdAt.slice(0, 19).replace(/[-:]/g, '') === id.slice(0, 15))
    } else {
      const offset = m.utcOffset
      ensure(typeof offset === 'number' && Number.isInteger(offset) && Math.abs(offset) <= 840)
      ensure(id.replace(/_[a-f0-9]{16}$/, '') === localName(m.createdAt, offset, m.kind))
      ensure(m.files.every(f => f.path.toLowerCase() !== 'manifest.json'))
    }
    relatives(m.files.map(f => f.path))
    let total = 0
    for (const f of m.files) {
      ensure(own(f, ['path','bytes','sha256']) && Number.isSafeInteger(f.bytes) && f.bytes > 0)
      ensure(typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256));
      total += f.bytes
      ensure(total <= limit, 'Backup too large')
    }
    return m;
  }

  async function inspect(dir: string, profile: string, id: string) {
    const m = await metadata(dir, profile, id);
    await inventory(dir, m);
    const data: Record<string, string> = {};
    for (const f of m.files) {
      const file = child(dir, f.path, m.schema)
      await inspectTree(path.parent(file))
      ensure((await direct(file, 'regular')).size === f.bytes)
      const text = await io.readUTF8(file)
      const info = await digest(text)
      ensure(info.bytes === f.bytes && info.sha256 === f.sha256, 'Backup checksum mismatch')
      JSON.parse(text)
      data[f.path] = text
    }
    return { data, m }
  }
  async function read(root: string, id: string) {
    ensure(typeof id === 'string' && (legacyId.test(id) || flatId.test(id)))
    const { snapshots, profile } = await folders(root)
    return (await inspect(locate(snapshots, profile, id), profile, id)).data
  }

  // Restoration and retention must agree on exactly which entries belong here.
  async function inventory(dir: string, m: Manifest) {
    const dirs = new Set([dir])
    const files = [join(dir, 'manifest.json')]
    for (const f of m.files) {
      const name = child(dir, f.path, m.schema)
      files.push(name)
      let d = path.parent(name)
      while (d !== dir) {
        ensure(d && dirs.size < 4096 && d.length > dir.length)
        dirs.add(d)
        d = path.parent(d)
      }
    }
    const expected = new Set([...files, ...dirs])
    expected.delete(dir);
    for (const d of [...dirs].sort((a, b) => a.length - b.length)) {
      await direct(d, "directory");
      for (const item of await io.getChildren(d)) ensure(expected.delete(item));
    }
    ensure(expected.size === 0);
    return { dirs, files };
  }
  async function prune(dir: string, m: Manifest) {
    const { dirs, files } = await inventory(dir, m);
    const current = await metadata(dir, m.profile, m.snapshot);
    ensure(current.kind === "auto" && JSON.stringify(current) === JSON.stringify(m));
    const retiring = join(path.parent(dir), '.retired-' + m.snapshot)
    await io.move(dir, retiring, { noOverwrite: true })
    const relocated = (p: string) => retiring + p.slice(dir.length)
    for (const file of files) await io.remove(relocated(file))
    for (const folder of [...dirs].sort((a,b) => b.length - a.length)) await io.remove(relocated(folder))
  }
  async function rotate(snapshots: string, profile: string, keep: number) {
    const valid: { dir: string; m: Manifest }[] = [];
    const existing = await ids(snapshots, flatId);
    if (existing.length <= keep) return;
    for (const id of existing) {
      const dir = join(snapshots, id);
      let parsed;
      try {
        parsed = await metadata(dir, profile, id);
      }
      catch {
        continue;
      }
      if (parsed.kind === "auto")
        valid.push({ dir, m: parsed });
    }
    valid.sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt));
    let verified = 0;
    for (const item of valid) {
      const checked = await inspect(item.dir, profile, item.m.snapshot).catch(() => undefined);
      if (checked?.m.kind === "auto" && ++verified > keep)
        await prune(item.dir, checked.m);
    }
  }
  async function write(root: string, files: Record<string, string>, kind: Kind, keep: number) {
    ensure(Number.isInteger(keep) && keep >= 1 && keep <= 1000)
    const names = Object.keys(files).sort()
    ensure(names.every(name => name.toLowerCase() !== "manifest.json"))
    relatives(names)
    const signatures: Entry[] = []
    let total = 0
    for (const name of names) {
      ensure(typeof files[name] === 'string')
      JSON.parse(files[name])
      const info = await digest(files[name])
      total += info.bytes
      ensure(total <= limit)
      signatures.push({ path: name, ...info })
    }
    const effective = await validateRoot(root)
    const { snapshots, profile } = await folders(effective)
    await io.makeDirectory(snapshots, { createAncestors: true, ignoreExisting: true, permissions: 0o700 })
    await inspectTree(snapshots)
    if (kind === "auto") {
      let newest: Manifest | undefined;
      for (const id of await ids(snapshots, flatId)) {

        const m = await metadata(join(snapshots, id), profile, id).catch(() => undefined);
        if (m && m.kind !== "pre-restore" && (!newest || newest.createdAt < m.createdAt)) newest = m;
      }
      if (newest && JSON.stringify(newest.files) === JSON.stringify(signatures)) {
        const dir = join(snapshots, newest.snapshot);
        const verified = await inspect(dir, profile, newest.snapshot).catch(() => undefined);
        if (verified && JSON.stringify(verified.m.files) === JSON.stringify(signatures)) return dir;
      }
    }
    const createdAt = new Date().toISOString()
    const utcOffset = -new Date(createdAt).getTimezoneOffset()
    const label = localName(createdAt, utcOffset, kind)
    const id = await io.exists(join(snapshots, label)) ? label + '_' + locations.nonce() : label
    const dir = join(snapshots, '.pending-' + locations.nonce())
    const dest = join(snapshots, id)
    const manifest: Manifest = {
      format, schema: 2, utcOffset, plugin, addonId, pluginVersion: version, profile,
      snapshot: id, createdAt, kind, files: signatures
    }
    await io.makeDirectory(dir, { ignoreExisting: false, permissions: 0o700 })
    // Schema 2 stages only flat files in a freshly created, private directory.
    // Never sweep unrelated pending folders or recursively remove unknown entries.
    const staged = new Map<string, string>();
    let writing: string | undefined;
    async function stage(file: string, text: string) {
      writing = file;
      staged.set(file, text);
      await io.writeUTF8(file, text, { mode: "create", flush: true });
      writing = undefined;
    }
    async function discard() {
      await inspectTree(dir);
      await direct(dir, "directory");
      const entries: string[] = await io.getChildren(dir);
      for (const file of entries) {
        const expected = staged.get(file);
        ensure(expected !== undefined && path.parent(file) === dir);
        ensure((await direct(file, "regular")).size <= limit);
        const actual: string = await io.readUTF8(file);
        ensure(file === writing ? expected.startsWith(actual) : actual === expected);
      }
      for (const file of entries) {
        await inspectTree(dir);
        await direct(file, "regular");
        await io.remove(file);
      }
      await direct(dir, "directory");
      await io.remove(dir, { recursive: false });
    }
    try {
      for (const name of names)
        await stage(child(dir, name, 2), files[name]);
      await stage(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
      await inspect(dir, profile, id);
      await io.move(dir, dest, { noOverwrite: true });
    }
    catch (error) {
      await discard().catch(() => {});
      throw error;
    }
    await inspect(dest, profile, id)
    if (kind === 'auto') await rotate(snapshots, profile, Math.max(2, keep))
    return dest
  }
  let pending = Promise.resolve()
  function save(root: string, files: Record<string, string>, kind: Kind, keep: number) {
    const captured = { ...files }
    const result = pending.then(() => write(root, captured, kind, keep))
    pending = result.then(() => {}, () => {})
    return result
  }
  return { directory, validateRoot, list, read, save }
}
