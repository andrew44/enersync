/**
 * Small, careful file I/O helpers for the tag engine.
 *
 * Tags are read with positioned reads, so the audio is never loaded. Writes change as few
 * bytes as possible: when a tag still fits in the space it had, only the tag is overwritten.
 * When it has to grow or shrink and the audio after it has to move, a backup copy of the file
 * is made first and copied back if anything goes wrong.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const CHUNK = 1 << 20

/** Reads up to `length` bytes at `position`. Returns fewer at the end of the file. */
export function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(Math.max(0, length))
  let done = 0
  while (done < length) {
    const n = fs.readSync(fd, buf, done, length - done, position + done)
    if (n === 0) break
    done += n
  }
  return done === length ? buf : buf.subarray(0, done)
}

export function writeAt(fd: number, position: number, data: Buffer): void {
  let done = 0
  while (done < data.length) done += fs.writeSync(fd, data, done, data.length - done, position + done)
}

/** Copies `length` bytes from `src` at `from` to `dst` at `to`, in chunks. */
function copyRange(src: number, from: number, dst: number, to: number, length: number): void {
  const buf = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(1, length)))
  let done = 0
  while (done < length) {
    const n = fs.readSync(src, buf, 0, Math.min(buf.length, length - done), from + done)
    if (n === 0) throw new Error('File ended unexpectedly')
    writeAt(dst, to + done, buf.subarray(0, n))
    done += n
  }
}

export interface Patch {
  /** Where to write, counted from the start of the file. Must lie before the spliced region. */
  position: number
  data: Buffer
}

/** Where the backup copy of a file goes while its audio is being moved. */
function backupPathFor(filePath: string, inTemp: boolean): string {
  const name = `.${path.basename(filePath)}.${process.pid}.${Date.now()}.enersync-backup`
  return inTemp ? path.join(os.tmpdir(), name) : path.join(path.dirname(filePath), name)
}

function makeBackup(filePath: string): string {
  // Next to the file first: on APFS, Btrfs and ReFS the copy is a near-instant clone.
  for (const inTemp of [false, true]) {
    const backup = backupPathFor(filePath, inTemp)
    try {
      fs.copyFileSync(filePath, backup, fs.constants.COPYFILE_FICLONE)
      return backup
    } catch (e) {
      if (inTemp) throw e
    }
  }
  throw new Error('Could not make a backup copy')
}

/**
 * Replaces the bytes `[start, end)` of a file with `data`, then applies `patches` (such as a
 * container's size field). The file is changed in place, so it keeps its identity, permissions,
 * Finder tags and other extended attributes.
 */
export function spliceFile(filePath: string, start: number, end: number, data: Buffer, patches: Patch[] = []): void {
  const fd = fs.openSync(filePath, 'r+')
  try {
    const size = fs.fstatSync(fd).size
    if (start < 0 || end < start || end > size) throw new Error('Invalid file region')
    for (const p of patches) if (p.position + p.data.length > start) throw new Error('Patch overlaps the edited region')

    // Same length, or nothing after the region: nothing has to move.
    if (data.length === end - start || end === size) {
      writeAt(fd, start, data)
      if (end === size && data.length !== end - start) fs.ftruncateSync(fd, start + data.length)
      for (const p of patches) writeAt(fd, p.position, p.data)
      fs.fsyncSync(fd)
      return
    }

    // The audio after the region has to move. Work from a backup so nothing can be lost.
    const backup = makeBackup(filePath)
    // Cleared only when the original could not be put back, so the backup is kept.
    let dropBackup = true
    try {
      const src = fs.openSync(backup, 'r')
      try {
        writeAt(fd, start, data)
        copyRange(src, end, fd, start + data.length, size - end)
        fs.ftruncateSync(fd, start + data.length + (size - end))
        for (const p of patches) writeAt(fd, p.position, p.data)
        fs.fsyncSync(fd)
      } catch (e) {
        // Put the original back, byte for byte.
        try {
          copyRange(src, 0, fd, 0, size)
          fs.ftruncateSync(fd, size)
          fs.fsyncSync(fd)
        } catch {
          dropBackup = false
          throw new Error(`Write failed and the file could not be restored. A copy of the original is at ${backup}`)
        }
        throw e
      } finally {
        fs.closeSync(src)
      }
    } finally {
      if (dropBackup) fs.rmSync(backup, { force: true })
    }
  } finally {
    fs.closeSync(fd)
  }
}

/** Opens a file for reading, runs `fn`, and always closes it. */
export function withFile<T>(filePath: string, fn: (fd: number, size: number) => T): T {
  const fd = fs.openSync(filePath, 'r')
  try {
    return fn(fd, fs.fstatSync(fd).size)
  } finally {
    fs.closeSync(fd)
  }
}

/** Throws a clear error when a file can't be opened for writing. */
export function assertWritable(filePath: string): void {
  fs.closeSync(fs.openSync(filePath, 'r+'))
}
