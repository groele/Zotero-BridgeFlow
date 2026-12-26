// Embedded in this add-on. All path decisions are scoped to its own identity.
export interface BackupOptions {
  plugin: string
  addonId: string
  version: string
  host: { Zotero: any; IOUtils: any; PathUtils: any }
  sources: () => string[]
}

export function ensure(condition: unknown, message = 'Invalid backup data'): asserts condition {
  if (!condition) throw new Error(message)
}

const winPath = /^[a-z]:[\\/]/i
function compare(path: string) {
  const clean = path.replaceAll('\\', '/').replace(/\/+$/, '')
  return winPath.test(path) ? clean.toLowerCase() : clean
}
const reserved = /^(?:nul|prn|aux|con|com\d|lpt\d)(?:\.|$)/i
export function checkPart(name: string) {
  ensure(name && !/[\\/:*?"<>|\x00-\x1f]|[ .]$/.test(name) && !reserved.test(name), 'Unsafe backup path')
}

export function backupPaths(options: BackupOptions) {
  const { plugin, host: { Zotero: z, IOUtils: io, PathUtils: path } } = options
  const pref = (plugin === 'TaskFlow' ? 'extensions.' : 'extensions.zotero.') + plugin.toLowerCase() + '.backup.resolvedDefault'
  function local() {
    const home = path.localProfileDir && compare(path.localProfileDir) !== compare(z.Profile.dir)
      ? path.localProfileDir : path.parent(z.Profile.dir)
    return path.join(home, 'Zotero Flow')
  }
  function defaultPath(): string {
    const pinned = z.Prefs?.get(pref, true)
    if (typeof pinned === 'string' && pinned) return pinned
    return z.isWin ? 'D:\\Zotero Flow' : local()
  }
  function directory(root: string): string {
    return path.join(root.trim() || defaultPath(), plugin)
  }

  async function direct(file: string, type: 'regular' | 'directory') {
    const stat = await io.stat(file)
    ensure(stat.type === type, 'Wrong backup entry type')
    const entry = await io.getFile(file)
    ensure(!entry.isSymlink(), 'Backup links are not allowed')
    // On Windows resolving fileSize first also identifies junctions.
    if (winPath.test(file)) {
      ensure(Number.isFinite(entry.fileSize) && entry.target === entry.path, 'Redirected backup entry')
    }
    return stat
  }

  async function inspectTree(dir: string) {
    const chain: string[] = []
    let here = dir
    while (here && here !== '/' && !/^[a-z]:[\\/]?$/i.test(here)) {
      ensure(chain.length < 100 && !chain.includes(here))
      chain.unshift(here)
      here = path.parent(here)
    }
    for (const part of chain) {
      if (await io.exists(part)) await direct(part, 'directory')
      else {
        const parent = path.parent(part)
        if (parent && await io.exists(parent)) {
          const entries: string[] = await io.getChildren(parent)
          ensure(!entries.some(child => compare(child) === compare(part)), 'Broken link')
        }
        break
      }
    }
  }
  async function resolve(root: string): Promise<string> {
    const pinned = z.Prefs?.get(pref, true)
    let dir = root.trim() || defaultPath()
    if (!root && !pinned && z.isWin && !await io.exists('D:\\')) dir = local()
    ensure(z.isWin ? winPath.test(dir) : /^\/[^/]/.test(dir), 'Absolute local folder required')
    const parts = dir.slice(z.isWin ? 3 : 1).replace(/[\\/]+$/, '').split(/[\\/]/)
    parts.forEach(checkPart)
    ensure(!parts.some(p => /^(?:windows|program files(?: \(x86\))?|storage|snapshots|p-[a-f0-9]{8,32}|(?:meta|bridge|ref|task|atlas|mind|journal|paper)flow)$/i.test(p)))
    const canonical = path.normalize(dir)
    for (const test of [dir, canonical]) {
      const dst = compare(test) + '/'
      for (const source of [z.DataDirectory.dir, z.Profile.dir, ...options.sources()]) {
        if (!source) continue
        const src = compare(path.normalize(source)) + '/'
        ensure(!dst.startsWith(src) && !src.startsWith(dst), 'Backup folder overlaps working data')
      }
      await inspectTree(test)
    }
    return canonical
  }
  async function validateRoot(root: string): Promise<string> {
    const dir = await resolve(root)
    const target = directory(dir)
    await inspectTree(target)
    await io.makeDirectory(target, { createAncestors: true, ignoreExisting: true, permissions: 0o700 })
    await inspectTree(target)
    const probe = path.join(target, '.check-' + nonce())
    await io.makeDirectory(probe, { ignoreExisting: false, permissions: 0o700 })
    await io.remove(probe, { recursive: true })
    if (!root && !z.Prefs?.get(pref, true)) z.Prefs?.set(pref, dir, true)
    return dir
  }
  const windowForCrypto = () => z.getMainWindow()
  function nonce() {
    const host = windowForCrypto()
    const bytes = host.crypto.getRandomValues(new host.Uint8Array(8))
    return hex(bytes)
  }
  function hex(bytes: Uint8Array) {
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  }
  async function digest(text: string) {
    const host = windowForCrypto()
    const bytes = new host.TextEncoder().encode(text)
    return { bytes: bytes.length, sha256: hex(new Uint8Array(await host.crypto.subtle.digest('SHA-256', bytes))) }
  }
  async function profile() {
    const key = [options.addonId, compare(z.Profile.dir), compare(z.DataDirectory.dir)].join('\n')
    return 'p-' + (await digest(key)).sha256.slice(0, 32)
  }
  return { directory, resolve, validateRoot, direct, inspectTree, profile, digest, nonce }
}
