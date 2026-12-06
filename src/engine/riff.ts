/**
 * Chunks of WAV (RIFF, little-endian) and AIFF (FORM, big-endian) files. Both keep their ID3
 * tag in a chunk of its own: "id3 " in WAV, "ID3 " in AIFF (either spelling is read).
 */
import { readAt } from './io'

export interface Chunk {
  id: string
  /** Position of the chunk's 8-byte header. */
  position: number
  /** Declared size of the chunk's data. */
  size: number
  /** First byte after the chunk, including its pad byte. */
  end: number
}

export interface Container {
  littleEndian: boolean
  /** "WAVE", "AIFF" or "AIFC". */
  formType: string
  /** Declared size in the RIFF/FORM header (the file's length minus 8). */
  declaredSize: number
  chunks: Chunk[]
  /** The last chunk runs past the end of the file (a cut-off or still-recording file). */
  truncated: boolean
}

const PRINTABLE_ID = /^[\x20-\x7e]{4}$/

/** Reads the chunk list. Throws if the file isn't a WAV or AIFF file. */
export function readContainer(fd: number, fileSize: number, kind: 'wav' | 'aiff'): Container {
  const head = readAt(fd, 0, 12)
  const magic = head.toString('latin1', 0, 4)
  const formType = head.toString('latin1', 8, 12)
  const littleEndian = kind === 'wav'
  if (kind === 'wav') {
    if (magic === 'RF64' || magic === 'BW64') throw new Error('Large (RF64) WAV files are not supported')
    if (magic !== 'RIFF' || formType !== 'WAVE') throw new Error('Not a WAV file')
  } else if (magic !== 'FORM' || (formType !== 'AIFF' && formType !== 'AIFC')) {
    throw new Error('Not an AIFF file')
  }
  const declaredSize = littleEndian ? head.readUInt32LE(4) : head.readUInt32BE(4)
  const limit = Math.min(fileSize, 8 + declaredSize)
  const chunks: Chunk[] = []
  let truncated = false
  let pos = 12
  while (pos + 8 <= limit) {
    let h = readAt(fd, pos, 8)
    let id = h.toString('latin1', 0, 4)
    // Some writers forget the pad byte after an odd-sized chunk.
    if (!PRINTABLE_ID.test(id) && pos > 12 && chunks[chunks.length - 1].size % 2 === 1) {
      const back = readAt(fd, pos - 1, 8)
      if (PRINTABLE_ID.test(back.toString('latin1', 0, 4))) {
        chunks[chunks.length - 1].end = pos - 1
        pos -= 1
        h = back
        id = h.toString('latin1', 0, 4)
      }
    }
    if (!PRINTABLE_ID.test(id)) break
    const size = littleEndian ? h.readUInt32LE(4) : h.readUInt32BE(4)
    const end = pos + 8 + size + (size % 2)
    chunks.push({ id, position: pos, size, end: Math.min(end, fileSize) })
    if (pos + 8 + size > fileSize) {
      truncated = true
      break
    }
    pos = end
  }
  return { littleEndian, formType, declaredSize, chunks, truncated }
}

export const isId3Chunk = (c: Chunk) => c.id === 'id3 ' || c.id === 'ID3 '

export function chunkHeader(id: string, size: number, littleEndian: boolean): Buffer {
  const h = Buffer.alloc(8)
  h.write(id, 0, 4, 'latin1')
  if (littleEndian) h.writeUInt32LE(size, 4)
  else h.writeUInt32BE(size, 4)
  return h
}

export function u32(n: number, littleEndian: boolean): Buffer {
  if (n < 0 || n > 0xffffffff) throw new Error('File too large for its format')
  const b = Buffer.alloc(4)
  if (littleEndian) b.writeUInt32LE(n)
  else b.writeUInt32BE(n)
  return b
}

/** Text of a RIFF INFO or AIFF text chunk: UTF-8 when it is valid UTF-8, else Latin-1. */
export function chunkText(b: Buffer): string {
  const zero = b.indexOf(0)
  const raw = zero < 0 ? b : b.subarray(0, zero)
  const utf8 = raw.toString('utf8')
  return (utf8.includes('�') ? raw.toString('latin1') : utf8).trim()
}

/** RIFF INFO fields (ICMT, INAM, IART, …) from a LIST chunk's data. */
export function parseInfoList(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  if (data.toString('latin1', 0, 4) !== 'INFO') return out
  let pos = 4
  while (pos + 8 <= data.length) {
    const id = data.toString('latin1', pos, pos + 4)
    const size = data.readUInt32LE(pos + 4)
    if (!PRINTABLE_ID.test(id) || pos + 8 + size > data.length) break
    out[id] ??= chunkText(data.subarray(pos + 8, pos + 8 + size))
    pos += 8 + size + (size % 2)
  }
  return out
}
