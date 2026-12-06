/**
 * Reading energy levels and reading/writing star ratings in MP3, AIFF, WAV and FLAC files.
 *
 * Written from the format specifications, with no third-party tag library. A write changes the
 * rating fields and nothing else: every other frame or comment keeps its exact bytes, and the
 * audio never moves unless the tag has to grow past its padding.
 */
import * as path from 'node:path'
import { candidateFrom } from '../shared/energy'
import {
  POPM_TRAKTOR_USER,
  POPM_WMP_USER,
  isTraktorUser,
  numericToStars,
  popmToStars,
  starsToPercent,
  starsToPopm
} from '../shared/mapping'
import { ENERGY_SOURCES } from '../shared/types'
import type { AudioFormat, EnergyCandidate, EnergySource, RatingSnapshot, TrackInfo, WriteOptions } from '../shared/types'
import * as flac from './flac'
import * as id3 from './id3'
import { assertWritable, readAt, spliceFile, withFile, type Patch } from './io'
import * as riff from './riff'

export { decodeId3Text } from './id3'

/** Files we open, by extension. */
export const FORMAT_BY_EXT: Record<string, AudioFormat> = {
  '.mp3': 'mp3',
  '.flac': 'flac',
  '.aif': 'aiff',
  '.aiff': 'aiff',
  '.aifc': 'aiff',
  '.wav': 'wav',
  '.wave': 'wav'
}

export function formatOf(filePath: string): AudioFormat | null {
  return FORMAT_BY_EXT[path.extname(filePath).toLowerCase()] ?? null
}

/** Dedicated energy tag names, compared case-insensitively. */
const ENERGY_TAG_NAMES = new Set(['energylevel', 'energy level', 'energy_level', 'energy'])

const DAMAGED_TAG = 'The ID3 tag in this file is damaged. Re-save the tags in another app first.'

function errorText(e: unknown): string {
  const code = (e as NodeJS.ErrnoException)?.code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'File is read-only or locked'
  if (code === 'ENOENT') return 'File not found'
  if (code === 'EBUSY') return 'File is in use by another app'
  if (code === 'ENOSPC') return 'The disk is full'
  if (code === 'EISDIR') return 'Not a file'
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error:\s*/, '').slice(0, 200)
}

// ---------------------------------------------------------------------------------------------
// Where the ID3 tag lives
// ---------------------------------------------------------------------------------------------

interface Id3Place {
  header: id3.Id3Header | null
  /** Position of the tag's first byte (or where a new one goes, for MP3). */
  start: number
  /** Bytes the tag may fill without moving anything: the tag in an MP3, the chunk in WAV/AIFF. */
  space: number
  container?: riff.Container
  chunk?: riff.Chunk
}

interface Fallback {
  title?: string
  artist?: string
  comment?: string
}

function locateId3(fd: number, size: number, format: AudioFormat): Id3Place {
  if (format === 'mp3') {
    const header = id3.parseHeader(readAt(fd, 0, 10))
    return { header, start: 0, space: header ? Math.min(header.size, size) : 0 }
  }
  const container = riff.readContainer(fd, size, format as 'wav' | 'aiff')
  const chunk = container.chunks.find(riff.isId3Chunk)
  if (!chunk) return { header: null, start: 0, space: 0, container }
  const start = chunk.position + 8
  const space = Math.min(chunk.size, size - start)
  return { header: id3.parseHeader(readAt(fd, start, 10)), start, space, container, chunk }
}

/** Text the file holds outside ID3v2: the ID3v1 tag of an MP3, RIFF INFO, AIFF text chunks. */
function readFallback(fd: number, size: number, format: AudioFormat, place: Id3Place): Fallback {
  if (format === 'mp3') {
    const v1 = size >= 128 ? id3.parseId3v1(readAt(fd, size - 128, 128)) : null
    return v1 ?? {}
  }
  const out: Fallback = {}
  for (const c of place.container?.chunks ?? []) {
    if (c.size > 1 << 16) continue
    if (format === 'wav' && c.id === 'LIST') {
      const info = riff.parseInfoList(readAt(fd, c.position + 8, c.size))
      out.comment ??= info.ICMT
      out.title ??= info.INAM
      out.artist ??= info.IART
    } else if (format === 'aiff') {
      const text = () => riff.chunkText(readAt(fd, c.position + 8, c.size))
      if (c.id === 'NAME') out.title ??= text()
      else if (c.id === 'AUTH') out.artist ??= text()
      else if (c.id === 'ANNO') out.comment ??= text()
    }
  }
  return out
}

function fileSource(fd: number, start: number, length: number): id3.ByteSource {
  return { length, read: (position, len) => readAt(fd, start + position, Math.max(0, Math.min(len, length - position))) }
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export function readTrack(filePath: string): TrackInfo {
  const info: TrackInfo = {
    path: filePath,
    fileName: path.basename(filePath),
    format: formatOf(filePath) ?? 'mp3',
    title: '',
    artist: '',
    candidates: [],
    currentStars: 0
  }
  try {
    if (!formatOf(filePath)) throw new Error('Unsupported file type')
    withFile(filePath, (fd, size) => (info.format === 'flac' ? readFlac(fd, size, info) : readId3File(fd, size, info)))
    return info
  } catch (e) {
    return { ...info, candidates: [], currentStars: 0, error: errorText(e) }
  }
}

class Candidates {
  private list: EnergyCandidate[] = []
  add(source: EnergySource, values: Array<string | undefined>): void {
    if (this.has(source)) return
    const c = candidateFrom(source, values)
    if (c) this.list.push(c)
  }
  has(source: EnergySource) {
    return this.list.some((c) => c.source === source)
  }
  sorted() {
    return [...this.list].sort((a, b) => ENERGY_SOURCES.indexOf(a.source) - ENERGY_SOURCES.indexOf(b.source))
  }
}

function readId3File(fd: number, size: number, info: TrackInfo): void {
  const place = locateId3(fd, size, info.format)
  const found = new Candidates()
  if (place.header) {
    const { frames } = id3.parseFrames(fileSource(fd, place.start, place.space), place.header, (id) => id3.WANTED_IDS.has(id))
    const f = id3.readFields(frames, place.header.major)
    const text = (id: string) => f.text[id] ?? []
    const user = (test: (d: string) => boolean) => f.user.filter((u) => test(u.description.toLowerCase())).flatMap((u) => u.values)

    found.add('tag', user((d) => ENERGY_TAG_NAMES.has(d)))
    // Every comment except iTunes' own bookkeeping (iTunNORM, iTunSMPB, …), plain ones first.
    const comments = f.comments
      .filter((c) => !/^itun/i.test(c.description))
      .sort((a, b) => (a.description ? 1 : 0) - (b.description ? 1 : 0))
    found.add('comment', comments.map((c) => c.text))
    // TIT1 is the classic grouping frame; GRP1 is the one iTunes and Music use since 2016.
    found.add('grouping', [...text('TIT1'), ...text('GRP1')])
    found.add('label', [...text('TPUB'), ...user((d) => d === 'label' || d === 'publisher')])
    found.add('title', text('TIT2'))
    found.add('artist', text('TPE1'))

    info.title = text('TIT2')[0] ?? ''
    info.artist = (text('TPE1').length ? text('TPE1') : text('TPE2')).join(', ')
    info.currentStars = id3Stars(f.popm)
  }

  const fb = readFallback(fd, size, info.format, place)
  found.add('comment', [fb.comment])
  found.add('title', [fb.title])
  found.add('artist', [fb.artist])
  info.title ||= fb.title ?? ''
  info.artist ||= fb.artist ?? ''
  info.candidates = found.sorted()
}

function id3Stars(popm: id3.Popm[]): number {
  const preferred =
    popm.find((f) => f.user === POPM_WMP_USER && f.rating > 0) ??
    popm.find((f) => isTraktorUser(f.user) && f.rating > 0) ??
    popm.find((f) => f.rating > 0)
  return preferred ? popmToStars(preferred.rating, preferred.user) : 0
}

function readFlac(fd: number, size: number, info: TrackInfo): void {
  const layout = flac.readLayout(fd, size)
  const block = layout.blocks.find((b) => b.type === flac.BLOCK_VORBIS_COMMENT)
  const found = new Candidates()
  if (block) {
    const vc = flac.parseVorbisComment(readAt(fd, block.position + 4, block.length))
    const field = (...names: string[]) => names.flatMap((n) => flac.fieldValues(vc, n)).map((v) => v.trim()).filter(Boolean)
    found.add('tag', field('ENERGYLEVEL', 'ENERGY LEVEL', 'ENERGY_LEVEL', 'ENERGY'))
    found.add('comment', field('COMMENT', 'DESCRIPTION'))
    found.add('grouping', field('GROUPING', 'CONTENTGROUP'))
    found.add('label', field('LABEL', 'PUBLISHER', 'ORGANIZATION'))
    found.add('title', field('TITLE'))
    found.add('artist', field('ARTIST'))
    info.title = field('TITLE')[0] ?? ''
    info.artist = (field('ARTIST').length ? field('ARTIST') : field('ALBUMARTIST', 'ALBUM ARTIST')).join(', ')
    info.currentStars = numericToStars(field('RATING')[0])
  }
  info.candidates = found.sorted()
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

/**
 * Writes `stars` (1–5) into the file's rating fields and returns what was there before, so the
 * change can be undone.
 */
export function writeRating(filePath: string, stars: number, opts: WriteOptions): RatingSnapshot {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error(`Invalid rating ${stars}`)
  const format = formatOf(filePath)
  if (!format) throw new Error('Unsupported file type')
  try {
    assertWritable(filePath)
    if (format === 'flac') {
      const value = opts.vorbisScale === '5' ? String(stars) : String(starsToPercent(stars))
      return { kind: 'vorbis', values: setFlacRating(filePath, [value]) }
    }
    return writeId3Rating(filePath, format, stars, opts)
  } catch (e) {
    throw new Error(errorText(e))
  }
}

/** Puts a file's rating fields back to a snapshot taken by writeRating. */
export function restoreRating(filePath: string, snapshot: RatingSnapshot): void {
  const format = formatOf(filePath)
  if (!format) throw new Error('Unsupported file type')
  try {
    assertWritable(filePath)
    if (snapshot.kind === 'vorbis') {
      if (format !== 'flac') throw new Error('The file type has changed since it was written')
      setFlacRating(filePath, snapshot.values)
    } else {
      if (format === 'flac') throw new Error('The file type has changed since it was written')
      restoreId3Rating(filePath, format, snapshot)
    }
  } catch (e) {
    throw new Error(errorText(e))
  }
}

// --- ID3 (MP3, AIFF, WAV) --------------------------------------------------------------------

interface LoadedId3 {
  place: Id3Place
  fileSize: number
  /** The tag's header and frames; a new ID3v2.3 tag when the file has none. */
  header: Pick<id3.Id3Header, 'major' | 'revision' | 'flags'>
  frames: id3.Id3Frame[]
  hadTag: boolean
}

function loadId3(filePath: string, format: AudioFormat): LoadedId3 {
  return withFile(filePath, (fd, fileSize) => {
    const place = locateId3(fd, fileSize, format)
    if (!place.header) {
      if (format === 'mp3') assertMpeg(fd, fileSize)
      return { place, fileSize, header: { major: 3, revision: 0, flags: 0 }, frames: [], hadTag: false }
    }
    const parsed = id3.parseFrames(fileSource(fd, place.start, place.space), place.header)
    if (parsed.damaged) throw new Error(DAMAGED_TAG)
    return { place, fileSize, header: place.header, frames: parsed.frames, hadTag: true }
  })
}

/** Refuses to put a tag on something that isn't an MP3 (MPEG audio frame sync within 64 KB). */
function assertMpeg(fd: number, size: number): void {
  const b = readAt(fd, 0, Math.min(size, 1 << 16))
  for (let i = 0; i + 1 < b.length; i++) if (b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0) return
  throw new Error('Not an MP3 file')
}

function popmOf(frame: id3.Id3Frame, major: id3.Id3Major): id3.Popm | null {
  if (!id3.isPopm(frame)) return null
  const content = id3.frameContent(frame, major)
  return content ? id3.parsePopm(content) : null
}

function writeId3Rating(filePath: string, format: AudioFormat, stars: number, opts: WriteOptions): RatingSnapshot {
  const t = loadId3(filePath, format)
  const { major } = t.header as { major: id3.Id3Major }
  const frames = [...t.frames]
  const existing = frames.map((f, i) => ({ i, p: popmOf(f, major) })).filter((x): x is { i: number; p: id3.Popm } => !!x.p)

  const snapshot: RatingSnapshot = {
    kind: 'id3',
    hadTag: t.hadTag,
    popm: existing.map(({ p }) => ({ user: p.user, rating: p.rating, counter: p.counter.toString('hex') }))
  }

  const targets: string[] = []
  if (opts.id3Wmp) targets.push(POPM_WMP_USER)
  if (opts.id3Traktor) targets.push(POPM_TRAKTOR_USER)
  // Never leave the user with nothing written.
  if (targets.length === 0 && !(opts.id3UpdateOthers && existing.length > 0)) targets.push(POPM_WMP_USER)

  const rate = (i: number, p: id3.Popm) => {
    frames[i] = id3.popmFrame(major, { ...p, rating: starsToPopm(stars, p.user) }, frames[i])
  }
  for (const user of targets) {
    const mine = existing.filter((x) => x.p.user === user)
    if (mine.length) mine.forEach((x) => rate(x.i, x.p))
    else frames.push(id3.popmFrame(major, { user, rating: starsToPopm(stars, user), counter: Buffer.alloc(0) }))
  }
  if (opts.id3UpdateOthers) {
    for (const x of existing) if (!targets.includes(x.p.user)) rate(x.i, x.p)
  }

  saveId3(filePath, format, t, frames)
  return snapshot
}

function restoreId3Rating(filePath: string, format: AudioFormat, snapshot: Extract<RatingSnapshot, { kind: 'id3' }>): void {
  const t = loadId3(filePath, format)
  const { major } = t.header as { major: id3.Id3Major }
  const fromSnapshot = (s: (typeof snapshot.popm)[number]): id3.Popm => ({
    user: s.user,
    rating: s.rating,
    counter: Buffer.from(s.counter, 'hex')
  })
  const used = snapshot.popm.map(() => false)
  const frames: id3.Id3Frame[] = []
  for (const f of t.frames) {
    const p = popmOf(f, major)
    if (!p) {
      frames.push(f)
      continue
    }
    const k = snapshot.popm.findIndex((s, j) => !used[j] && s.user === p.user)
    if (k < 0) continue // a frame the write added
    used[k] = true
    frames.push(id3.popmFrame(major, fromSnapshot(snapshot.popm[k]), f))
  }
  snapshot.popm.forEach((s, j) => !used[j] && frames.push(id3.popmFrame(major, fromSnapshot(s))))

  if (!snapshot.hadTag && frames.length === 0) {
    // The write created the tag and nothing else has been added since: take it out again.
    if (t.hadTag) removeId3(filePath, format, t)
    return
  }
  if (!t.hadTag && frames.length === 0) return
  saveId3(filePath, format, t, frames)
}

/** A new value for the RIFF/FORM size field after the file grows by `delta` bytes. */
function containerSizePatch(c: riff.Container, fileSize: number, delta: number): Patch {
  // Trust the declared size unless it claims more than the file holds.
  const base = 8 + c.declaredSize > fileSize ? fileSize - 8 : c.declaredSize
  return { position: 4, data: riff.u32(base + delta, c.littleEndian) }
}

function saveId3(filePath: string, format: AudioFormat, t: LoadedId3, frames: id3.Id3Frame[]): void {
  const { place } = t
  if (format === 'mp3') {
    spliceFile(filePath, 0, place.space, id3.buildTag(t.header, frames, place.space))
    return
  }
  const c = place.container!
  const le = c.littleEndian
  const pad = (n: number) => (n % 2 ? Buffer.alloc(1) : Buffer.alloc(0))
  if (place.chunk) {
    const chunk = place.chunk
    const tag = id3.buildTag(t.header, frames, place.space)
    if (tag.length === place.space) {
      spliceFile(filePath, place.start, place.start + place.space, tag)
      return
    }
    const bytes = Buffer.concat([riff.chunkHeader(chunk.id, tag.length, le), tag, pad(tag.length)])
    const delta = bytes.length - (chunk.end - chunk.position)
    spliceFile(filePath, chunk.position, chunk.end, bytes, [containerSizePatch(c, t.fileSize, delta)])
    return
  }
  if (c.truncated) throw new Error('This file looks cut off, so EnerSync will not add a tag to it')
  const tag = id3.buildTag(t.header, frames, 0)
  const bytes = Buffer.concat([riff.chunkHeader(format === 'wav' ? 'id3 ' : 'ID3 ', tag.length, le), tag, pad(tag.length)])
  const at = c.chunks.length ? c.chunks[c.chunks.length - 1].end : 12
  spliceFile(filePath, at, at, bytes, [containerSizePatch(c, t.fileSize, bytes.length)])
}

function removeId3(filePath: string, format: AudioFormat, t: LoadedId3): void {
  const { place } = t
  if (format === 'mp3') {
    spliceFile(filePath, 0, place.space, Buffer.alloc(0))
    return
  }
  const chunk = place.chunk!
  const delta = -(chunk.end - chunk.position)
  spliceFile(filePath, chunk.position, chunk.end, Buffer.alloc(0), [containerSizePatch(place.container!, t.fileSize, delta)])
}

// --- FLAC ------------------------------------------------------------------------------------

/** Sets the Vorbis RATING field (no values removes it) and returns the values it had. */
function setFlacRating(filePath: string, values: string[]): string[] {
  const plan = withFile(filePath, (fd, size) => {
    const layout = flac.readLayout(fd, size)
    const block = layout.blocks.find((b) => b.type === flac.BLOCK_VORBIS_COMMENT)
    const vc = block
      ? flac.parseVorbisComment(readAt(fd, block.position + 4, block.length))
      : { vendor: Buffer.from('EnerSync', 'utf8'), entries: [] }
    const before = flac.fieldValues(vc, 'RATING')
    if (!block && values.length === 0) return { before, edit: null }
    const comment = flac.buildVorbisComment(flac.setField(vc, 'RATING', values))
    return { before, edit: flac.planCommentWrite(fd, layout, comment) }
  })
  if (plan.edit) spliceFile(filePath, plan.edit.start, plan.edit.end, plan.edit.data)
  return plan.before
}
