import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { FORMAT_BY_EXT } from './tags'

/** Folders that never hold a DJ's music but can be huge or slow to walk. */
const SKIP_DIRS = new Set([
  'node_modules',
  '$recycle.bin',
  'system volume information',
  '.trash',
  '.trashes',
  '.spotlight-v100',
  '.fseventsd',
  '.git'
])

export function isAudioFile(p: string): boolean {
  const base = path.basename(p)
  // "._name.mp3" files are macOS resource forks on non-Apple drives, not audio.
  if (base.startsWith('._')) return false
  return path.extname(base).toLowerCase() in FORMAT_BY_EXT
}

/**
 * Yields every supported audio file under `inputs` (files or folders), recursively, once
 * each. Hidden folders are skipped. `shouldStop` is polled so a scan can be cancelled.
 */
export async function* walk(
  inputs: string[],
  shouldStop: () => boolean = () => false,
  onDir?: (dir: string) => void
): AsyncGenerator<string> {
  const seen = new Set<string>()
  const stack: string[] = []

  for (const input of inputs) {
    let st
    try {
      st = await fs.stat(input)
    } catch {
      continue
    }
    if (st.isDirectory()) stack.push(input)
    else if (st.isFile() && isAudioFile(input) && !seen.has(input)) {
      seen.add(input)
      yield input
    }
  }

  while (stack.length > 0) {
    if (shouldStop()) return
    const dir = stack.pop()!
    onDir?.(dir)
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    const subdirs: string[] = []
    for (const e of entries) {
      if (shouldStop()) return
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && !SKIP_DIRS.has(e.name.toLowerCase())) subdirs.push(full)
      } else if ((e.isFile() || e.isSymbolicLink()) && isAudioFile(full) && !seen.has(full)) {
        seen.add(full)
        yield full
      }
    }
    // Depth-first, in name order.
    for (let i = subdirs.length - 1; i >= 0; i--) stack.push(subdirs[i])
  }
}
