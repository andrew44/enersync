import * as path from 'node:path'
import {
  AacFileSettings,
  ByteVector,
  File,
  Id3v2CommentsFrame,
  Id3v2FrameClassType,
  Id3v2FrameIdentifiers,
  Id3v2PopularimeterFrame,
  Id3v2Settings,
  Id3v2Tag,
  Id3v2TextInformationFrame,
  Id3v2UnknownFrame,
  Id3v2UserTextInformationFrame,
  Mpeg4AppleTag,
  MpegAudioFileSettings,
  ReadStyle,
  StringType,
  Tag,
  TagTypes,
  WaveFileSettings,
  XiphComment
} from 'node-taglib-sharp'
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
import type {
  AudioFormat,
  EnergyCandidate,
  RatingSnapshot,
  TrackInfo,
  WriteOptions
} from '../shared/types'

// Touch as little as possible: only ID3v2 is created for ID3 formats (no ID3v1, no RIFF INFO;
// AIFF already defaults to ID3v2 only),
// existing ID3v2 versions are kept, and new ID3v2 tags are written as v2.3, which every DJ app
// reads.
MpegAudioFileSettings.defaultTagTypes = TagTypes.Id3v2
WaveFileSettings.defaultTagTypes = TagTypes.Id3v2
AacFileSettings.defaultTagTypes = TagTypes.Id3v2
Id3v2Settings.defaultVersion = 3
Id3v2Settings.forceDefaultVersion = false
Id3v2Settings.forceDefaultEncoding = false

/** Files we open, by extension. */
export const FORMAT_BY_EXT: Record<string, AudioFormat> = {
  '.mp3': 'mp3',
  '.m4a': 'm4a',
  '.mp4': 'm4a',
  '.m4b': 'm4a',
  '.aac': 'aac',
  '.flac': 'flac',
  '.ogg': 'ogg',
  '.oga': 'ogg',
  '.opus': 'opus',
  '.aif': 'aiff',
  '.aiff': 'aiff',
  '.aifc': 'aiff',
  '.wav': 'wav',
  '.wave': 'wav'
}

type Family = 'id3' | 'xiph' | 'mp4'

function familyOf(format: AudioFormat): Family {
  switch (format) {
    case 'flac':
    case 'ogg':
    case 'opus':
      return 'xiph'
    case 'm4a':
      return 'mp4'
    default:
      return 'id3'
  }
}

/** Dedicated energy tag names, compared case-insensitively. */
const ENERGY_TAG_NAMES = new Set(['energylevel', 'energy level', 'energy_level', 'energy'])
const LABEL_FIELDS = ['LABEL', 'PUBLISHER', 'ORGANIZATION']
const RATE_BOX = ByteVector.fromString('rate', StringType.Latin1)

export function formatOf(filePath: string): AudioFormat | null {
  return FORMAT_BY_EXT[path.extname(filePath).toLowerCase()] ?? null
}

function open(filePath: string): { file: File; format: AudioFormat } {
  const format = formatOf(filePath)
  if (!format) throw new Error('Unsupported file type')
  // ReadStyle.None skips decoding audio properties: tags are all we need.
  const file = File.createFromPath(filePath, undefined, ReadStyle.None)
  return { file, format }
}

function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/EACCES|EPERM|read-?only/i.test(msg)) return 'File is read-only or locked'
  if (/ENOENT/.test(msg)) return 'File not found'
  if (/EBUSY/.test(msg)) return 'File is in use by another app'
  return msg.replace(/^Error:\s*/, '').slice(0, 160)
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export function readTrack(filePath: string): TrackInfo {
  const fileName = path.basename(filePath)
  const base: TrackInfo = {
    path: filePath,
    fileName,
    format: formatOf(filePath) ?? 'mp3',
    title: '',
    artist: '',
    candidates: [],
    currentStars: 0
  }
  let file: File | undefined
  try {
    const opened = open(filePath)
    file = opened.file
    base.format = opened.format
    const tag = file.tag
    base.title = (tag.title || '').trim()
    base.artist = (tag.performers?.join(', ') || tag.albumArtists?.join(', ') || '').trim()

    const family = familyOf(opened.format)
    if (family === 'id3') readId3(file, base)
    else if (family === 'xiph') readXiph(file, base)
    else readMp4(file, base)
    return base
  } catch (e) {
    return { ...base, error: errorText(e) }
  } finally {
    file?.dispose()
  }
}

function push(list: EnergyCandidate[], c: EnergyCandidate | null): void {
  if (c && !list.some((x) => x.source === c.source)) list.push(c)
}

function readId3(file: File, info: TrackInfo): void {
  const tag = file.getTag(TagTypes.Id3v2, false) as Id3v2Tag | undefined
  const found: EnergyCandidate[] = []
  if (tag) {
    const txxx = tag.getFramesByClassType<Id3v2UserTextInformationFrame>(Id3v2FrameClassType.UserTextInformationFrame)
    push(found, candidateFrom('tag', txxx.filter((f) => ENERGY_TAG_NAMES.has(f.description.trim().toLowerCase())).flatMap((f) => f.text)))

    // Every comment except iTunes' own bookkeeping comments (iTunNORM, iTunSMPB, …).
    const comments = tag
      .getFramesByClassType<Id3v2CommentsFrame>(Id3v2FrameClassType.CommentsFrame)
      .filter((f) => !/^itun/i.test(f.description))
      .sort((a, b) => (a.description ? 1 : 0) - (b.description ? 1 : 0))
    push(found, candidateFrom('comment', comments.map((f) => f.text)))

    // TIT1 is the classic grouping frame; GRP1 is the one iTunes and Music.app use since 2016.
    const text = tag.getFramesByClassType<Id3v2TextInformationFrame>(Id3v2FrameClassType.TextInformationFrame)
    const byId = (id: string) => text.filter((f) => f.frameId.toString() === id).flatMap((f) => f.text)
    push(found, candidateFrom('grouping', [...byId('TIT1'), ...unknownTextFrames(tag, 'GRP1')]))
    push(found, candidateFrom('label', [...byId('TPUB'), ...txxx.filter((f) => /^(label|publisher)$/i.test(f.description.trim())).flatMap((f) => f.text)]))
    push(found, candidateFrom('title', byId('TIT2')))

    info.currentStars = id3Stars(tag)
  }
  // Files with only an ID3v1 tag (or APE) still have a comment we can read.
  if (!found.some((c) => c.source === 'comment')) push(found, candidateFrom('comment', [file.tag.comment]))
  if (!found.some((c) => c.source === 'grouping')) push(found, candidateFrom('grouping', [file.tag.grouping]))
  if (!found.some((c) => c.source === 'label')) push(found, candidateFrom('label', [file.tag.publisher]))
  if (!found.some((c) => c.source === 'title')) push(found, candidateFrom('title', [file.tag.title]))
  info.candidates = order(found)
}

/**
 * Text of frames node-taglib-sharp does not know, such as GRP1. They come back as raw bytes:
 * one encoding byte, then the text.
 */
function unknownTextFrames(tag: Id3v2Tag, id: string): string[] {
  const out: string[] = []
  for (const f of tag.getFramesByClassType<Id3v2UnknownFrame>(Id3v2FrameClassType.UnknownFrame)) {
    if (f.frameId.toString() !== id || !f.data) continue
    out.push(...decodeId3Text(f.data.toByteArray()))
  }
  return out
}

export function decodeId3Text(bytes: Uint8Array): string[] {
  if (bytes.length < 2) return []
  const enc = bytes[0]
  let body = Buffer.from(bytes.subarray(1))
  let s: string
  if (enc === 0) s = body.toString('latin1')
  else if (enc === 3) s = body.toString('utf8')
  else {
    // 1 = UTF-16 with a byte order mark, 2 = UTF-16 big-endian without one.
    const bigEndian = enc === 2 || (body[0] === 0xfe && body[1] === 0xff)
    if (bigEndian) {
      body = Buffer.from(body.subarray(0, body.length - (body.length % 2)))
      body.swap16()
    }
    s = body.subarray(0, body.length - (body.length % 2)).toString('utf16le')
  }
  return s
    .split('\u0000')
    .map((t) => t.replace(/^\uFEFF/, '').trim())
    .filter(Boolean)
}

function id3Stars(tag: Id3v2Tag): number {
  const popm = tag.getFramesByClassType<Id3v2PopularimeterFrame>(Id3v2FrameClassType.PopularimeterFrame)
  if (popm.length === 0) return 0
  const preferred =
    popm.find((f) => f.user === POPM_WMP_USER && f.rating > 0) ??
    popm.find((f) => isTraktorUser(f.user) && f.rating > 0) ??
    popm.find((f) => f.rating > 0)
  return preferred ? popmToStars(preferred.rating, preferred.user) : 0
}

function readXiph(file: File, info: TrackInfo): void {
  const x = file.getTag(TagTypes.Xiph, false) as XiphComment | undefined
  const found: EnergyCandidate[] = []
  if (x) {
    const field = (k: string) => x.getField(k) ?? []
    push(found, candidateFrom('tag', [...field('ENERGYLEVEL'), ...field('ENERGY LEVEL'), ...field('ENERGY_LEVEL'), ...field('ENERGY')]))
    push(found, candidateFrom('comment', [...field('COMMENT'), ...field('DESCRIPTION')]))
    push(found, candidateFrom('grouping', [...field('GROUPING'), ...field('CONTENTGROUP')]))
    push(found, candidateFrom('label', LABEL_FIELDS.flatMap(field)))
    push(found, candidateFrom('title', field('TITLE')))
    info.currentStars = numericToStars(x.getFieldFirstValue('RATING'))
  }
  info.candidates = order(found)
}

/** Freeform `----` atoms in the MP4 item list, read straight from the box tree. */
function mp4Freeform(tag: Mpeg4AppleTag): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = []
  try {
    // node-taglib-sharp only looks freeform atoms up by exact MEAN and NAME, and the MEAN
    // Mixed In Key uses is not documented, so walk the item list ourselves.
    const ilst = (tag as unknown as { _ilstBox?: { children?: unknown[] } })._ilstBox
    for (const box of ilst?.children ?? []) {
      const b = box as { boxType?: ByteVector; getChild?: (t: ByteVector) => { text?: string } | undefined }
      if (!b.boxType || b.boxType.toString(StringType.Latin1) !== '----' || !b.getChild) continue
      const name = b.getChild(ByteVector.fromString('name', StringType.Latin1))?.text ?? ''
      const data = b.getChild(ByteVector.fromString('data', StringType.Latin1))?.text ?? ''
      if (name) out.push({ name, text: data })
    }
  } catch {
    // Unknown internals: fall back to the public lookup below.
  }
  if (out.length === 0) {
    for (const mean of ['com.apple.iTunes', 'com.mixedinkey.mixedinkey', 'com.mixedinkey']) {
      for (const name of ['EnergyLevel', 'Energy']) {
        for (const text of tag.getItunesStrings(mean, name)) out.push({ name, text })
      }
    }
  }
  return out
}

function readMp4(file: File, info: TrackInfo): void {
  const tag = file.getTag(TagTypes.Apple, false) as Mpeg4AppleTag | undefined
  const found: EnergyCandidate[] = []
  if (tag) {
    const free = mp4Freeform(tag)
    push(found, candidateFrom('tag', free.filter((f) => ENERGY_TAG_NAMES.has(f.name.trim().toLowerCase())).map((f) => f.text)))
    push(found, candidateFrom('comment', [tag.comment]))
    push(found, candidateFrom('grouping', [tag.grouping]))
    push(found, candidateFrom('label', [tag.publisher, ...free.filter((f) => /^(label|publisher)$/i.test(f.name.trim())).map((f) => f.text)]))
    push(found, candidateFrom('title', [tag.title]))
    info.currentStars = numericToStars(tag.getFirstQuickTimeString(RATE_BOX))
  }
  info.candidates = order(found)
}

const ORDER = ['tag', 'comment', 'grouping', 'label', 'title']
function order(list: EnergyCandidate[]): EnergyCandidate[] {
  return [...list].sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source))
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

/**
 * Writes `stars` (1–5) into the file's rating tag and returns what was there before, so the
 * change can be undone. Only rating fields are changed.
 */
export function writeRating(filePath: string, stars: number, opts: WriteOptions): RatingSnapshot {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error(`Invalid rating ${stars}`)
  const { file, format } = open(filePath)
  try {
    if (!file.isWritable) throw new Error('File is read-only or locked')
    const family = familyOf(format)
    let snapshot: RatingSnapshot
    if (family === 'id3') snapshot = writeId3(file, stars, opts)
    else if (family === 'xiph') snapshot = writeXiph(file, stars, opts)
    else snapshot = writeMp4(file, stars)
    file.save()
    return snapshot
  } catch (e) {
    throw new Error(errorText(e))
  } finally {
    file.dispose()
  }
}

function writeId3(file: File, stars: number, opts: WriteOptions): RatingSnapshot {
  // Ask the disk, not the in-memory tag list: MPEG files get an empty ID3v2 tag when opened.
  const hadTag = (file.tagTypesOnDisk & TagTypes.Id3v2) !== 0
  const tag = file.getTag(TagTypes.Id3v2, true) as Id3v2Tag
  const frames = tag.getFramesByClassType<Id3v2PopularimeterFrame>(Id3v2FrameClassType.PopularimeterFrame)
  const snapshot: RatingSnapshot = {
    kind: 'id3',
    hadTag,
    // playCount is undefined when the frame has no counter, which is common.
    popm: frames.map((f) => ({ user: f.user, rating: f.rating, playCount: f.playCount === undefined ? null : f.playCount.toString() }))
  }

  const targets: string[] = []
  if (opts.id3Wmp) targets.push(POPM_WMP_USER)
  if (opts.id3Traktor) targets.push(POPM_TRAKTOR_USER)
  // Never leave the user with nothing written.
  if (targets.length === 0 && !(opts.id3UpdateOthers && frames.length > 0)) targets.push(POPM_WMP_USER)

  for (const user of targets) {
    let frame = frames.find((f) => f.user === user)
    if (!frame) {
      frame = Id3v2PopularimeterFrame.fromUser(user)
      tag.addFrame(frame)
    }
    frame.rating = starsToPopm(stars, user)
  }
  if (opts.id3UpdateOthers) {
    for (const f of frames) {
      if (!targets.includes(f.user)) f.rating = starsToPopm(stars, f.user)
    }
  }
  return snapshot
}

function writeXiph(file: File, stars: number, opts: WriteOptions): RatingSnapshot {
  const x = file.getTag(TagTypes.Xiph, true) as XiphComment
  const snapshot: RatingSnapshot = { kind: 'xiph', values: [...(x.getField('RATING') ?? [])] }
  x.setFieldAsStrings('RATING', opts.vorbisScale === '5' ? String(stars) : String(starsToPercent(stars)))
  return snapshot
}

function writeMp4(file: File, stars: number): RatingSnapshot {
  const tag = file.getTag(TagTypes.Apple, true) as Mpeg4AppleTag
  const snapshot: RatingSnapshot = { kind: 'mp4', values: tag.getQuickTimeStrings(RATE_BOX) }
  tag.setQuickTimeString(RATE_BOX, String(starsToPercent(stars)))
  return snapshot
}

/** Puts a file's rating fields back to a snapshot taken by writeRating. */
export function restoreRating(filePath: string, snapshot: RatingSnapshot): void {
  const { file } = open(filePath)
  try {
    if (snapshot.kind === 'id3') {
      const tag = file.getTag(TagTypes.Id3v2, false) as Id3v2Tag | undefined
      if (tag) {
        tag.removeFrames(Id3v2FrameIdentifiers.POPM)
        for (const p of snapshot.popm) {
          const f = Id3v2PopularimeterFrame.fromUser(p.user)
          f.rating = p.rating
          if (p.playCount !== null) f.playCount = BigInt(p.playCount)
          tag.addFrame(f)
        }
        // The tag was created by the write (with the file's ID3v1 fields copied in): drop it.
        if (!snapshot.hadTag) file.removeTags(TagTypes.Id3v2)
      }
    } else if (snapshot.kind === 'xiph') {
      const x = file.getTag(TagTypes.Xiph, true) as XiphComment
      if (snapshot.values.length) x.setFieldAsStrings('RATING', ...snapshot.values)
      else x.removeField('RATING')
    } else {
      const tag = file.getTag(TagTypes.Apple, true) as Mpeg4AppleTag
      if (snapshot.values.length) tag.setQuickTimeStrings(RATE_BOX, snapshot.values)
      else tag.setQuickTimeStrings(RATE_BOX, undefined as unknown as string[])
    }
    file.save()
  } catch (e) {
    throw new Error(errorText(e))
  } finally {
    file.dispose()
  }
}

export type { Tag }
