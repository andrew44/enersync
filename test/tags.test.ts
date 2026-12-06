import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, readFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
  ByteVector,
  File,
  Id3v2AttachmentFrame,
  Id3v2FrameClassType,
  Id3v2PopularimeterFrame,
  Id3v2Tag,
  Mpeg4AppleTag,
  ReadStyle,
  StringType,
  TagTypes,
  XiphComment
} from 'node-taglib-sharp'
import { decodeId3Text, readTrack, restoreRating, writeRating } from '../src/engine/tags'
import { walk } from '../src/engine/scan'
import type { WriteOptions } from '../src/shared/types'

const FIXTURES = path.join(__dirname, 'fixtures')
const OPTS: WriteOptions = { id3Wmp: true, id3Traktor: true, id3UpdateOthers: true, vorbisScale: '100' }

let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'enersync-'))
  for (const f of await fs.readdir(FIXTURES)) await fs.copyFile(path.join(FIXTURES, f), path.join(dir, f))
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})
const p = (name: string) => path.join(dir, name)

// --- The audio itself, located per container, to prove a write never touches it ------------

function audioPayload(file: string): Buffer {
  const b = readFileSync(file)
  const ext = path.extname(file)
  if (ext === '.mp3') {
    let start = 0
    if (b.subarray(0, 3).toString('latin1') === 'ID3') {
      const size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]
      start = 10 + size + (b[5] & 0x10 ? 10 : 0)
    }
    // Skip zero padding some writers leave between the tag and the first frame.
    while (start < b.length && b[start] === 0) start++
    let end = b.length
    if (b.subarray(end - 128, end - 125).toString('latin1') === 'TAG') end -= 128
    return b.subarray(start, end)
  }
  if (ext === '.flac') {
    let pos = 4
    for (;;) {
      const last = b[pos] & 0x80
      const len = b.readUIntBE(pos + 1, 3)
      pos += 4 + len
      if (last) break
    }
    return b.subarray(pos)
  }
  if (ext === '.m4a') {
    let pos = 0
    while (pos < b.length) {
      let size = b.readUInt32BE(pos)
      const type = b.subarray(pos + 4, pos + 8).toString('latin1')
      let header = 8
      if (size === 1) {
        size = Number(b.readBigUInt64BE(pos + 8))
        header = 16
      }
      if (type === 'mdat') return b.subarray(pos + header, pos + size)
      pos += size
    }
    throw new Error('no mdat')
  }
  if (ext === '.wav' || ext === '.aiff') {
    const be = ext === '.aiff'
    const want = be ? 'SSND' : 'data'
    let pos = 12
    while (pos < b.length) {
      const id = b.subarray(pos, pos + 4).toString('latin1')
      const len = be ? b.readUInt32BE(pos + 4) : b.readUInt32LE(pos + 4)
      if (id === want) return b.subarray(pos + 8, pos + 8 + len)
      pos += 8 + len + (len % 2)
    }
    throw new Error('no audio chunk')
  }
  throw new Error('no payload reader for ' + ext)
}

function openTags(file: string) {
  return File.createFromPath(file, undefined, ReadStyle.None)
}

function popm(file: string): Record<string, { rating: number; playCount: bigint }> {
  const f = openTags(file)
  try {
    const tag = f.getTag(TagTypes.Id3v2, false) as Id3v2Tag
    const out: Record<string, { rating: number; playCount: bigint }> = {}
    for (const fr of tag.getFramesByClassType<Id3v2PopularimeterFrame>(Id3v2FrameClassType.PopularimeterFrame)) {
      out[fr.user] = { rating: fr.rating, playCount: fr.playCount }
    }
    return out
  } finally {
    f.dispose()
  }
}

describe('readTrack', () => {
  it.each([
    ['comment.mp3', [['comment', 6]], 0],
    ['tag.mp3', [['tag', 9]], 2],
    ['grouping.mp3', [['grouping', 3]], 0],
    ['grp1.mp3', [['grouping', 7]], 0],
    ['label.mp3', [['label', 5]], 0],
    ['none.mp3', [], 0],
    ['conflict.mp3', [['tag', 7], ['comment', 5]], 5],
    ['v1only.mp3', [['comment', 4]], 0],
    ['track.aiff', [['comment', 1]], 0],
    ['track.wav', [['tag', 3]], 0],
    ['track.flac', [['tag', 8], ['comment', 8]], 2],
    ['comment.flac', [['comment', 2]], 0],
    ['track.m4a', [['tag', 10], ['comment', 10]], 0],
    ['grouping.m4a', [['grouping', 5]], 0],
    ['track.ogg', [['comment', 7]], 0],
    ['track.opus', [['tag', 6]], 0]
  ] as const)('%s', (name, expected, stars) => {
    const t = readTrack(p(name))
    expect(t.error).toBeUndefined()
    expect(t.candidates.map((c) => [c.source, c.energy])).toEqual(expected)
    expect(t.currentStars).toBe(stars)
  })

  it('reads title and artist', () => {
    const t = readTrack(p('comment.mp3'))
    expect(t).toMatchObject({ title: 'Comment Track', artist: 'Fixture Artist', format: 'mp3', fileName: 'comment.mp3' })
  })

  it('ignores iTunes bookkeeping comments', () => {
    expect(readTrack(p('comment.mp3')).candidates[0].raw).toBe('8A - Energy 6')
  })

  it('reports unreadable files instead of throwing', async () => {
    await fs.writeFile(p('broken.flac'), 'not a flac file at all')
    expect(readTrack(p('broken.flac')).error).toBeTruthy()
    expect(readTrack(p('missing.mp3')).error).toBeTruthy()
  })
})

describe('writeRating', () => {
  const all = [
    'comment.mp3', 'tag.mp3', 'grouping.mp3', 'grp1.mp3', 'label.mp3', 'none.mp3', 'conflict.mp3', 'v1only.mp3',
    'track.aiff', 'track.wav', 'track.flac', 'comment.flac', 'track.m4a', 'grouping.m4a', 'track.ogg', 'track.opus'
  ]

  it.each(all)('%s: every star value reads back', (name) => {
    for (const stars of [1, 2, 3, 4, 5, 3]) {
      writeRating(p(name), stars, OPTS)
      const t = readTrack(p(name))
      expect(t.error).toBeUndefined()
      expect(t.currentStars).toBe(stars)
    }
  })

  it.each(all.filter((n) => !/\.(ogg|opus)$/.test(n)))('%s: audio data is untouched', (name) => {
    const before = audioPayload(p(name))
    writeRating(p(name), 4, OPTS)
    expect(audioPayload(p(name)).equals(before)).toBe(true)
  })

  it.each(all)('%s: energy and title survive', (name) => {
    const before = readTrack(p(name))
    writeRating(p(name), 5, OPTS)
    const after = readTrack(p(name))
    expect(after.candidates).toEqual(before.candidates)
    expect(after.title).toBe(before.title)
    expect(after.artist).toBe(before.artist)
  })

  it('writes Windows and Traktor POPM frames, and updates other apps’ frames', () => {
    writeRating(p('tag.mp3'), 4, OPTS)
    const frames = popm(p('tag.mp3'))
    expect(frames['Windows Media Player 9 Series'].rating).toBe(196)
    expect(frames['traktor@native-instruments.de'].rating).toBe(204)
    expect(frames['MusicBee']).toEqual({ rating: 196, playCount: 5n })
  })

  it('respects the POPM target options', () => {
    writeRating(p('tag.mp3'), 3, { ...OPTS, id3Traktor: false, id3UpdateOthers: false })
    const frames = popm(p('tag.mp3'))
    expect(Object.keys(frames).sort()).toEqual(['MusicBee', 'Windows Media Player 9 Series'])
    expect(frames['MusicBee'].rating).toBe(64)
    expect(frames['Windows Media Player 9 Series'].rating).toBe(128)
  })

  it('falls back to a Windows frame when no target is chosen', () => {
    writeRating(p('comment.mp3'), 2, { ...OPTS, id3Wmp: false, id3Traktor: false })
    expect(Object.keys(popm(p('comment.mp3')))).toEqual(['Windows Media Player 9 Series'])
  })

  it('keeps Serato GEOB data, artwork and the ID3 version', () => {
    const read = (file: string) => {
      const f = openTags(file)
      try {
        const tag = f.getTag(TagTypes.Id3v2, false) as Id3v2Tag
        const geob = tag
          .getFramesByClassType<Id3v2AttachmentFrame>(Id3v2FrameClassType.AttachmentFrame)
          .map((a) => [a.description, Buffer.from(a.data.toByteArray()).toString('hex')])
        return { version: tag.version, geob, pictures: tag.pictures.length, key: tag.initialKey }
      } finally {
        f.dispose()
      }
    }
    const before = read(p('comment.mp3'))
    expect(before.geob.length).toBe(2)
    writeRating(p('comment.mp3'), 5, OPTS)
    expect(read(p('comment.mp3'))).toEqual(before)
    expect(before.version).toBe(3)

    writeRating(p('tag.mp3'), 5, OPTS)
    expect(read(p('tag.mp3')).version).toBe(4)
  })

  it('writes Vorbis RATING on the chosen scale and keeps Serato fields', () => {
    writeRating(p('track.flac'), 4, OPTS)
    const field = (file: string, key: string) => {
      const f = openTags(file)
      try {
        return (f.getTag(TagTypes.Xiph, false) as XiphComment).getField(key)
      } finally {
        f.dispose()
      }
    }
    expect(field(p('track.flac'), 'RATING')).toEqual(['80'])
    writeRating(p('track.flac'), 4, { ...OPTS, vorbisScale: '5' })
    expect(field(p('track.flac'), 'RATING')).toEqual(['4'])
    expect(field(p('track.flac'), 'SERATO_MARKERS_V2')[0]).toMatch(/^YXBwbGljYXRpb24v/)
  })

  it('writes the MP4 rate atom and keeps Serato atoms', () => {
    writeRating(p('track.m4a'), 3, OPTS)
    const f = openTags(p('track.m4a'))
    try {
      const tag = f.getTag(TagTypes.Apple, false) as Mpeg4AppleTag
      expect(tag.getQuickTimeStrings(ByteVector.fromString('rate', StringType.Latin1))).toEqual(['60'])
      expect(tag.getFirstItunesString('com.serato.dj', 'markersv2')).toMatch(/^YXBwbGljYXRpb24v/)
    } finally {
      f.dispose()
    }
  })

  it('rejects invalid ratings', () => {
    expect(() => writeRating(p('comment.mp3'), 0, OPTS)).toThrow()
    expect(() => writeRating(p('comment.mp3'), 6, OPTS)).toThrow()
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('reports read-only files', async () => {
    await fs.chmod(p('comment.mp3'), 0o444)
    expect(() => writeRating(p('comment.mp3'), 3, OPTS)).toThrow()
  })
})

describe('restoreRating', () => {
  it.each(['comment.mp3', 'tag.mp3', 'conflict.mp3', 'v1only.mp3', 'track.aiff', 'track.wav', 'track.flac', 'comment.flac', 'track.m4a', 'track.ogg', 'track.opus'])(
    '%s: undo restores the previous rating',
    (name) => {
      const before = readTrack(p(name))
      const snap = writeRating(p(name), before.currentStars === 1 ? 5 : 1, OPTS)
      expect(readTrack(p(name)).currentStars).not.toBe(before.currentStars)
      restoreRating(p(name), snap)
      expect(readTrack(p(name))).toEqual(before)
    }
  )

  it('restores POPM play counts and removes frames it added', () => {
    const snap = writeRating(p('tag.mp3'), 5, OPTS)
    restoreRating(p('tag.mp3'), snap)
    expect(popm(p('tag.mp3'))).toEqual({ MusicBee: { rating: 64, playCount: 5n } })
  })

  it('leaves an ID3v1-only file byte-for-byte as it was', async () => {
    const before = await fs.readFile(p('v1only.mp3'))
    restoreRating(p('v1only.mp3'), writeRating(p('v1only.mp3'), 3, OPTS))
    expect((await fs.readFile(p('v1only.mp3'))).equals(before)).toBe(true)
  })
})

describe('decodeId3Text', () => {
  it('decodes every ID3 text encoding', () => {
    expect(decodeId3Text(new Uint8Array([0, 0x36]))).toEqual(['6'])
    expect(decodeId3Text(new Uint8Array([3, 0x45, 0x20, 0x37, 0]))).toEqual(['E 7'])
    expect(decodeId3Text(new Uint8Array([1, 0xff, 0xfe, 0x37, 0, 0, 0]))).toEqual(['7'])
    expect(decodeId3Text(new Uint8Array([1, 0xfe, 0xff, 0, 0x38]))).toEqual(['8'])
    expect(decodeId3Text(new Uint8Array([2, 0, 0x39]))).toEqual(['9'])
    expect(decodeId3Text(new Uint8Array([0]))).toEqual([])
  })
})

describe('walk', () => {
  it('finds audio recursively and skips junk', async () => {
    await fs.mkdir(p('sub/deeper'), { recursive: true })
    await fs.mkdir(p('.hidden'))
    await fs.writeFile(p('sub/deeper/x.MP3'), '')
    await fs.writeFile(p('sub/._x.mp3'), '')
    await fs.writeFile(p('.hidden/y.mp3'), '')
    await fs.writeFile(p('sub/notes.txt'), '')
    const found: string[] = []
    for await (const f of walk([dir, p('comment.mp3')])) found.push(path.relative(dir, f))
    expect(found).toContain(path.join('sub', 'deeper', 'x.MP3'))
    expect(found).toContain('track.flac')
    expect(found.filter((f) => f === 'comment.mp3')).toHaveLength(1)
    expect(found.some((f) => f.includes('._') || f.includes('.hidden') || f.endsWith('.txt'))).toBe(false)
    expect(found).toHaveLength(17)
  })

  it('stops when asked', async () => {
    const found: string[] = []
    for await (const f of walk([dir], () => true)) found.push(f)
    expect(found).toHaveLength(0)
  })
})

describe('POPM frames without a play counter', () => {
  it('can be rewritten and restored without gaining a counter', () => {
    const file = p('comment.mp3')
    // comment.mp3 has no POPM, so the frames written here have no counter.
    writeRating(file, 4, OPTS)
    const first = writeRating(file, 2, OPTS)
    expect(first.kind === 'id3' && first.popm.length === 2 && first.popm.every((f) => f.playCount === null)).toBe(true)
    const second = writeRating(file, 3, OPTS)
    restoreRating(file, second)
    restoreRating(file, first)
    expect(popm(file)).toEqual({
      'Windows Media Player 9 Series': { rating: 196, playCount: undefined },
      'traktor@native-instruments.de': { rating: 204, playCount: undefined }
    })
    expect(audioPayload(file).equals(audioPayload(path.join(FIXTURES, 'comment.mp3')))).toBe(true)
  })
})
