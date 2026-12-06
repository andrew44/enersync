/**
 * ID3v2 (2.2, 2.3 and 2.4) and ID3v1, just enough of them for EnerSync: read the text frames
 * Mixed In Key writes and the Popularimeter (POPM) rating frames, and rebuild a tag in which
 * nothing but POPM frames has changed.
 *
 * Frames are kept as the raw bytes they were stored as. A rewritten tag is the same frames, in
 * the same order, with the same bytes and flags, except the POPM frames EnerSync updates or adds.
 */
import { inflateSync } from 'node:zlib'

export type Id3Major = 2 | 3 | 4

export interface Id3Header {
  major: Id3Major
  revision: number
  flags: number
  /** Bytes the whole tag takes up: header, frames, padding and (2.4) footer. */
  size: number
}

export interface Id3Frame {
  /** Frame ID as stored: four characters, three in ID3v2.2. */
  id: string
  /** The two flag bytes (0 in ID3v2.2). */
  flags: number
  /** The frame's bytes as stored, after undoing whole-tag unsynchronisation. */
  body: Buffer
}

export interface Id3Tag extends Id3Header {
  frames: Id3Frame[]
}

/** Something to read a tag from: a buffer or a file, starting at the tag header. */
export interface ByteSource {
  length: number
  read(position: number, length: number): Buffer
}

export const bufferSource = (buf: Buffer): ByteSource => ({
  length: buf.length,
  read: (position, length) => buf.subarray(position, position + length)
})

const HEADER_FLAG_UNSYNC = 0x80
const HEADER_FLAG_EXTENDED = 0x40
const HEADER_FLAG_FOOTER = 0x10

/** Space left for later edits when a tag has to grow. */
export const NEW_TAG_PADDING = 2048

// ---------------------------------------------------------------------------------------------
// Headers and sizes
// ---------------------------------------------------------------------------------------------

function readSynchsafe(b: Buffer, o: number): number {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
}

function synchsafe(n: number): Buffer {
  if (n < 0 || n >= 1 << 28) throw new Error('ID3 tag too large')
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
}

/** Parses a 10-byte ID3v2 header, or returns null if `h` isn't one. */
export function parseHeader(h: Buffer): Id3Header | null {
  if (h.length < 10 || h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return null
  const major = h[3]
  if (major !== 2 && major !== 3 && major !== 4) return null
  if (h[4] === 0xff || (h[6] | h[7] | h[8] | h[9]) & 0x80) return null
  const flags = h[5]
  const footer = major === 4 && flags & HEADER_FLAG_FOOTER ? 10 : 0
  return { major, revision: h[4], flags, size: 10 + readSynchsafe(h, 6) + footer }
}

/** Undoes unsynchronisation: every FF 00 becomes FF. */
export function removeUnsync(b: Buffer): Buffer {
  if (b.indexOf(Buffer.from([0xff, 0x00])) < 0) return b
  const out = Buffer.allocUnsafe(b.length)
  let o = 0
  for (let i = 0; i < b.length; i++) {
    out[o++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0x00) i++
  }
  return out.subarray(0, o)
}

const FRAME_ID = /^[A-Z0-9]{3,4}$/

function idLength(major: Id3Major) {
  return major === 2 ? 3 : 4
}

function frameHeaderLength(major: Id3Major) {
  return major === 2 ? 6 : 10
}

// ---------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------

export interface ParsedFrames {
  frames: Id3Frame[]
  /** Frames we skipped without reading their bodies (only when `want` was given). */
  skipped: number
  /** A frame ran past the end of the tag: rewriting it would lose data. */
  damaged: boolean
}

/**
 * Parses the frames of a tag. `src` starts at the tag header. With `want`, only frames it
 * accepts have their body read; the rest are skipped, which keeps artwork out of memory.
 */
export function parseFrames(src: ByteSource, header: Id3Header, want?: (id: string) => boolean): ParsedFrames {
  const { major } = header
  let body: ByteSource = src
  let pos = 10
  let end = Math.min(src.length, header.size - (major === 4 && header.flags & HEADER_FLAG_FOOTER ? 10 : 0))

  // Up to ID3v2.3 unsynchronisation covers the whole tag, so decode it up front.
  if (header.flags & HEADER_FLAG_UNSYNC && major < 4) {
    const decoded = removeUnsync(src.read(10, end - 10))
    body = bufferSource(Buffer.concat([Buffer.alloc(10), decoded]))
    end = 10 + decoded.length
  }

  if (header.flags & HEADER_FLAG_EXTENDED) {
    if (major === 2) return { frames: [], skipped: 0, damaged: true } // 2.2: tag-wide compression, never used
    const ext = body.read(pos, 4)
    if (ext.length < 4) return { frames: [], skipped: 0, damaged: true }
    pos += major === 3 ? 4 + ext.readUInt32BE(0) : readSynchsafe(ext, 0)
  }

  const frames: Id3Frame[] = []
  let skipped = 0
  let damaged = false
  const hl = frameHeaderLength(major)
  const il = idLength(major)

  const looksLikeFrameAt = (at: number) => {
    if (at === end) return true
    if (at > end) return false
    const b = body.read(at, Math.min(il, end - at))
    return b[0] === 0 || (b.length === il && FRAME_ID.test(b.toString('latin1')))
  }

  while (pos + hl <= end) {
    const h = body.read(pos, hl)
    if (h[0] === 0) break // padding
    const id = h.toString('latin1', 0, il)
    if (!FRAME_ID.test(id)) break // junk where padding should be

    let size: number
    if (major === 2) size = h.readUIntBE(3, 3)
    else if (major === 3) size = h.readUInt32BE(4)
    else {
      // ID3v2.4 sizes are synchsafe, but old iTunes versions wrote plain ones.
      const plain = h.readUInt32BE(4)
      const safe = readSynchsafe(h, 4)
      if (plain & 0x80808080) size = plain
      else if (plain === safe || looksLikeFrameAt(pos + hl + safe)) size = safe
      else if (looksLikeFrameAt(pos + hl + plain)) size = plain
      else size = safe
    }
    const flags = major === 2 ? 0 : h.readUInt16BE(8)
    const start = pos + hl
    if (start + size > end) {
      damaged = true
      break
    }
    if (!want || want(id)) frames.push({ id, flags, body: Buffer.from(body.read(start, size)) })
    else skipped++
    pos = start + size
  }
  return { frames, skipped, damaged }
}

/** Reads a whole tag from a buffer that starts with it. */
export function parseTag(buf: Buffer): (Id3Tag & { damaged: boolean }) | null {
  const header = parseHeader(buf)
  if (!header) return null
  const { frames, damaged } = parseFrames(bufferSource(buf), header)
  return { ...header, frames, damaged }
}

/**
 * The frame's content with grouping bytes, compression and frame-level unsynchronisation
 * undone, or null if it is encrypted or can't be decoded.
 */
export function frameContent(frame: Id3Frame, major: Id3Major): Buffer | null {
  if (major === 2) return frame.body
  const fmt = frame.flags & 0xff
  let data = frame.body
  try {
    if (major === 3) {
      if (fmt & 0x40) return null // encrypted
      const compressed = (fmt & 0x80) !== 0
      data = data.subarray((compressed ? 4 : 0) + (fmt & 0x20 ? 1 : 0))
      return compressed ? inflateSync(data) : data
    }
    if (fmt & 0x04) return null // encrypted
    data = data.subarray((fmt & 0x40 ? 1 : 0) + (fmt & 0x01 ? 4 : 0))
    if (fmt & 0x02) data = removeUnsync(data)
    return fmt & 0x08 ? inflateSync(data) : data
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

function decodeOne(enc: number, b: Buffer): string {
  let s: string
  if (enc === 0) s = b.toString('latin1')
  else if (enc === 3) s = b.toString('utf8')
  else {
    let bytes = b.subarray(0, b.length - (b.length % 2))
    let bigEndian = enc === 2
    if (bytes[0] === 0xff && bytes[1] === 0xfe) bytes = bytes.subarray(2)
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      bytes = bytes.subarray(2)
      bigEndian = true
    }
    if (bigEndian) bytes = Buffer.from(bytes).swap16()
    s = bytes.toString('utf16le')
  }
  return s.replace(/^﻿/, '')
}

/** Splits at the first string terminator for the encoding: one zero byte, or two for UTF-16. */
function splitTerminated(b: Buffer, enc: number): [Buffer, Buffer] {
  if (enc === 1 || enc === 2) {
    for (let i = 0; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return [b.subarray(0, i), b.subarray(i + 2)]
    return [b, Buffer.alloc(0)]
  }
  const i = b.indexOf(0)
  return i < 0 ? [b, Buffer.alloc(0)] : [b.subarray(0, i), b.subarray(i + 1)]
}

/** Every string in `b`, which may hold several separated by terminators (ID3v2.4). */
function decodeStrings(enc: number, b: Buffer): string[] {
  const out: string[] = []
  let rest = b
  while (rest.length) {
    const [one, next] = splitTerminated(rest, enc)
    out.push(decodeOne(enc, one))
    rest = next
  }
  return out
}

const clean = (list: string[]) => list.map((s) => s.trim()).filter(Boolean)

/** Text of a text frame (encoding byte, then text). Several values come back as several strings. */
export function decodeId3Text(content: Uint8Array): string[] {
  if (content.length < 2) return []
  const b = Buffer.from(content.buffer, content.byteOffset, content.byteLength)
  return clean(decodeStrings(b[0], b.subarray(1)))
}

// ---------------------------------------------------------------------------------------------
// What EnerSync reads from a tag
// ---------------------------------------------------------------------------------------------

export interface Popm {
  user: string
  rating: number
  /** The play counter bytes as stored (often none). */
  counter: Buffer
}

export interface Id3Fields {
  /** Text frames by their ID3v2.3/2.4 ID (TIT1, TIT2, TPE1, TPE2, TPUB, GRP1). */
  text: Record<string, string[]>
  /** TXXX user text frames. */
  user: { description: string; values: string[] }[]
  comments: { description: string; text: string }[]
  popm: Popm[]
}

/** ID3v2.2 frame IDs and the 2.3/2.4 IDs they correspond to. */
const V22_IDS: Record<string, string> = {
  TT1: 'TIT1',
  TT2: 'TIT2',
  TP1: 'TPE1',
  TP2: 'TPE2',
  TPB: 'TPUB',
  GP1: 'GRP1',
  COM: 'COMM',
  TXX: 'TXXX',
  POP: 'POPM'
}

const TEXT_IDS = new Set(['TIT1', 'TIT2', 'TPE1', 'TPE2', 'TPUB', 'GRP1'])
export const WANTED_IDS = new Set([...TEXT_IDS, 'COMM', 'TXXX', 'POPM', ...Object.keys(V22_IDS)])

export const canonicalId = (id: string) => V22_IDS[id] ?? id

export function parsePopm(content: Buffer): Popm | null {
  const zero = content.indexOf(0)
  if (zero < 0 || zero + 1 >= content.length) return null
  return {
    user: content.toString('latin1', 0, zero),
    rating: content[zero + 1],
    counter: Buffer.from(content.subarray(zero + 2))
  }
}

export function readFields(frames: Id3Frame[], major: Id3Major): Id3Fields {
  const out: Id3Fields = { text: {}, user: [], comments: [], popm: [] }
  for (const f of frames) {
    const id = canonicalId(f.id)
    if (!WANTED_IDS.has(id)) continue
    const c = frameContent(f, major)
    if (!c || c.length < 1) continue
    if (TEXT_IDS.has(id)) {
      ;(out.text[id] ??= []).push(...decodeId3Text(c))
    } else if (id === 'TXXX') {
      const [desc, value] = splitTerminated(c.subarray(1), c[0])
      out.user.push({ description: decodeOne(c[0], desc).trim(), values: clean(decodeStrings(c[0], value)) })
    } else if (id === 'COMM') {
      if (c.length < 4) continue
      const [desc, text] = splitTerminated(c.subarray(4), c[0])
      out.comments.push({ description: decodeOne(c[0], desc).trim(), text: clean(decodeStrings(c[0], text)).join(' ') })
    } else if (id === 'POPM') {
      const p = parsePopm(c)
      if (p) out.popm.push(p)
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

export function popmContent(p: Popm): Buffer {
  return Buffer.concat([Buffer.from(p.user, 'latin1'), Buffer.from([0, p.rating & 0xff]), p.counter])
}

/**
 * A POPM frame with plain (uncompressed, unencrypted) content. `like` is a frame it replaces:
 * its status flags (such as "preserve when the tag is altered") are kept.
 */
export function popmFrame(major: Id3Major, p: Popm, like?: Id3Frame): Id3Frame {
  return {
    id: major === 2 ? 'POP' : 'POPM',
    flags: like && major !== 2 ? like.flags & 0xff00 : 0,
    body: popmContent(p)
  }
}

export const isPopm = (f: Id3Frame) => f.id === 'POPM' || f.id === 'POP'

function frameBytes(major: Id3Major, f: Id3Frame): Buffer {
  const size = f.body.length
  let header: Buffer
  if (major === 2) {
    if (size >= 1 << 24) throw new Error('ID3 frame too large')
    header = Buffer.alloc(6)
    header.write(f.id, 0, 3, 'latin1')
    header.writeUIntBE(size, 3, 3)
  } else {
    header = Buffer.alloc(10)
    header.write(f.id, 0, 4, 'latin1')
    if (major === 3) header.writeUInt32BE(size, 4)
    else synchsafe(size).copy(header, 4)
    header.writeUInt16BE(f.flags, 8)
  }
  return Buffer.concat([header, f.body])
}

/**
 * Builds a tag from frames. If it fits in `space` bytes it is padded to exactly that size, so it
 * can be written over the old tag without moving the audio; otherwise it gets fresh padding.
 *
 * Unsynchronisation and the extended header are dropped (frames are stored decoded, and an
 * extended header's CRC would no longer match); a 2.4 footer is replaced by padding.
 */
export function buildTag(header: Pick<Id3Header, 'major' | 'revision' | 'flags'>, frames: Id3Frame[], space = 0): Buffer {
  const { major } = header
  const body = Buffer.concat(frames.map((f) => frameBytes(major, f)))
  const needed = 10 + body.length
  const padding = space >= needed ? space - needed : NEW_TAG_PADDING
  const flags = header.flags & ~(HEADER_FLAG_UNSYNC | HEADER_FLAG_EXTENDED | HEADER_FLAG_FOOTER)
  const head = Buffer.from([0x49, 0x44, 0x33, major, header.revision, flags, 0, 0, 0, 0])
  synchsafe(body.length + padding).copy(head, 6)
  return Buffer.concat([head, body, Buffer.alloc(padding)])
}

// ---------------------------------------------------------------------------------------------
// ID3v1
// ---------------------------------------------------------------------------------------------

export interface Id3v1 {
  title: string
  artist: string
  comment: string
}

/** Parses the 128-byte ID3v1 tag at the end of an MP3, or returns null. */
export function parseId3v1(b: Buffer): Id3v1 | null {
  if (b.length !== 128 || b.toString('latin1', 0, 3) !== 'TAG') return null
  const field = (from: number, to: number) => {
    const raw = b.subarray(from, to)
    const zero = raw.indexOf(0)
    return (zero < 0 ? raw : raw.subarray(0, zero)).toString('latin1').trim()
  }
  // ID3v1.1 keeps the track number in the comment's last byte.
  const commentEnd = b[125] === 0 && b[126] !== 0 ? 125 : 127
  return { title: field(3, 33), artist: field(33, 63), comment: field(97, commentEnd) }
}
