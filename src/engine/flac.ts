/**
 * FLAC metadata blocks and Vorbis comments.
 *
 * Comments are kept as the raw bytes they were stored as, in their order. Changing the RATING
 * field touches only RATING entries; the change in size is taken from (or given back to) a
 * PADDING block, so the audio does not move.
 */
import { parseHeader } from './id3'
import { readAt } from './io'

export const BLOCK_STREAMINFO = 0
export const BLOCK_PADDING = 1
export const BLOCK_VORBIS_COMMENT = 4

const MAX_BLOCK = (1 << 24) - 1
/** Padding left for later edits when the metadata has to grow. */
export const NEW_PADDING = 4096

export interface FlacBlock {
  type: number
  /** Position of the block's 4-byte header in the file. */
  position: number
  length: number
}

export interface FlacLayout {
  /** Where "fLaC" starts (after an ID3v2 tag some taggers put in front). */
  offset: number
  blocks: FlacBlock[]
  /** First byte after the metadata. */
  audioStart: number
}

/** Walks the metadata blocks of a FLAC file. Throws if it isn't one. */
export function readLayout(fd: number, fileSize: number): FlacLayout {
  let offset = 0
  const id3 = parseHeader(readAt(fd, 0, 10))
  if (id3) offset = id3.size
  if (readAt(fd, offset, 4).toString('latin1') !== 'fLaC') throw new Error('Not a FLAC file')
  const blocks: FlacBlock[] = []
  let pos = offset + 4
  for (;;) {
    const h = readAt(fd, pos, 4)
    if (h.length < 4) throw new Error('FLAC metadata is damaged')
    const block = { type: h[0] & 0x7f, position: pos, length: h.readUIntBE(1, 3) }
    if (block.type === 127 || pos + 4 + block.length > fileSize) throw new Error('FLAC metadata is damaged')
    blocks.push(block)
    pos += 4 + block.length
    if (h[0] & 0x80) break
    if (blocks.length > 10000) throw new Error('FLAC metadata is damaged')
  }
  if (blocks[0]?.type !== BLOCK_STREAMINFO) throw new Error('FLAC metadata is damaged')
  return { offset, blocks, audioStart: pos }
}

export interface VorbisComment {
  vendor: Buffer
  /** Each entry as stored: "FIELD=value" in UTF-8. */
  entries: Buffer[]
}

export function parseVorbisComment(b: Buffer): VorbisComment {
  const fail = () => new Error('FLAC comment block is damaged')
  if (b.length < 8) throw fail()
  const vendorLength = b.readUInt32LE(0)
  let pos = 4 + vendorLength
  if (pos + 4 > b.length) throw fail()
  const vendor = Buffer.from(b.subarray(4, pos))
  const count = b.readUInt32LE(pos)
  pos += 4
  const entries: Buffer[] = []
  for (let i = 0; i < count; i++) {
    if (pos + 4 > b.length) throw fail()
    const len = b.readUInt32LE(pos)
    pos += 4
    if (pos + len > b.length) throw fail()
    entries.push(Buffer.from(b.subarray(pos, pos + len)))
    pos += len
  }
  return { vendor, entries }
}

export function buildVorbisComment(vc: VorbisComment): Buffer {
  const parts: Buffer[] = []
  const u32 = (n: number) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n)
    return b
  }
  parts.push(u32(vc.vendor.length), vc.vendor, u32(vc.entries.length))
  for (const e of vc.entries) parts.push(u32(e.length), e)
  return Buffer.concat(parts)
}

function nameOf(entry: Buffer): string {
  const eq = entry.indexOf(0x3d)
  return (eq < 0 ? entry : entry.subarray(0, eq)).toString('latin1').toUpperCase()
}

/** Values of a field (names are case-insensitive). */
export function fieldValues(vc: VorbisComment, name: string): string[] {
  const want = name.toUpperCase()
  const out: string[] = []
  for (const e of vc.entries) {
    if (nameOf(e) !== want) continue
    const eq = e.indexOf(0x3d)
    out.push(e.subarray(eq + 1).toString('utf8'))
  }
  return out
}

/**
 * Sets a field's values. Existing entries are replaced where they are, extra ones removed and
 * missing ones added at the end, so setting a field back to what it was restores the bytes.
 */
export function setField(vc: VorbisComment, name: string, values: string[]): VorbisComment {
  const want = name.toUpperCase()
  const remaining = values.map((v) => Buffer.from(`${name}=${v}`, 'utf8'))
  const entries: Buffer[] = []
  for (const e of vc.entries) {
    if (nameOf(e) !== want) entries.push(e)
    else if (remaining.length) {
      // Keep the name as it was written (RATING, Rating, rating).
      const eq = e.indexOf(0x3d)
      const value = remaining.shift()!.subarray(name.length + 1)
      entries.push(Buffer.concat([e.subarray(0, eq + 1), value]))
    }
  }
  entries.push(...remaining)
  return { vendor: vc.vendor, entries }
}

export interface MetadataEdit {
  /** Region of the file to replace. */
  start: number
  end: number
  data: Buffer
}

/**
 * Works out how to store a new Vorbis comment block. Blocks other than the comment block and
 * one PADDING block keep their bytes; when the size change fits in the padding, the edit has
 * the same length as the region it replaces and the audio stays where it is.
 */
export function planCommentWrite(fd: number, layout: FlacLayout, comment: Buffer): MetadataEdit {
  if (comment.length > MAX_BLOCK) throw new Error('FLAC comment block too large')
  const blocks = layout.blocks.map((b) => ({ type: b.type, body: readAt(fd, b.position + 4, b.length) }))
  const at = blocks.findIndex((b) => b.type === BLOCK_VORBIS_COMMENT)
  let delta: number
  if (at >= 0) {
    delta = comment.length - blocks[at].body.length
    blocks[at] = { type: BLOCK_VORBIS_COMMENT, body: comment }
  } else {
    delta = 4 + comment.length
    blocks.splice(1, 0, { type: BLOCK_VORBIS_COMMENT, body: comment })
  }

  if (delta !== 0) {
    // Take the space from the padding block after the comment if there is one, else the last.
    const pads = blocks.map((b, i) => (b.type === BLOCK_PADDING ? i : -1)).filter((i) => i >= 0)
    const pad = pads.find((i) => i > (at >= 0 ? at : 1)) ?? pads[pads.length - 1]
    if (pad !== undefined && blocks[pad].body.length - delta >= 0 && blocks[pad].body.length - delta <= MAX_BLOCK) {
      blocks[pad] = { type: BLOCK_PADDING, body: Buffer.alloc(blocks[pad].body.length - delta) }
    } else if (pad !== undefined && delta === 4 + blocks[pad].body.length) {
      blocks.splice(pad, 1)
    } else if (pad !== undefined) {
      blocks[pad] = { type: BLOCK_PADDING, body: Buffer.alloc(NEW_PADDING) }
    } else {
      blocks.push({ type: BLOCK_PADDING, body: Buffer.alloc(NEW_PADDING) })
    }
  }

  const parts: Buffer[] = []
  blocks.forEach((b, i) => {
    const h = Buffer.alloc(4)
    h[0] = (i === blocks.length - 1 ? 0x80 : 0) | b.type
    h.writeUIntBE(b.body.length, 1, 3)
    parts.push(h, b.body)
  })
  return { start: layout.offset + 4, end: layout.audioStart, data: Buffer.concat(parts) }
}
