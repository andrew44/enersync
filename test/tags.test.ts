import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { deflateSync } from 'node:zlib'
import { decodeId3Text, readTrack, restoreRating, writeRating } from '../src/engine/tags'
import { frameContent, isPopm, parsePopm, parseTag, type Id3Tag } from '../src/engine/id3'
import { fieldValues, parseVorbisComment } from '../src/engine/flac'
import { walk } from '../src/engine/scan'
import type { WriteOptions } from '../src/shared/types'

const FIXTURES = path.join(__dirname, 'fixtures')
const OPTS: WriteOptions = { id3Wmp: true, id3Traktor: true, id3UpdateOthers: true, vorbisScale: '100' }
const ALL = readdirSync(FIXTURES).sort()
/** Fixtures without room in their tag, so the first write moves the audio. */
const GROWS = ['nopad.mp3', 'nopad.flac']

let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'enersync-'))
  for (const f of ALL) await fs.copyFile(path.join(FIXTURES, f), path.join(dir, f))
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})
const p = (name: string) => path.join(dir, name)

// --- Independent readers for the containers, to check what a write did ----------------------

interface RawChunk {
  id: string
  data: Buffer
}

/** WAV/AIFF chunks; throws unless the declared sizes add up to exactly the file. */
function chunks(file: string): RawChunk[] {
  const b = readFileSync(file)
  const le = b.toString('latin1', 0, 4) === 'RIFF'
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o))
  if (u32(4) !== b.length - 8) throw new Error(`container size ${u32(4)} != ${b.length - 8}`)
  const out: RawChunk[] = []
  let pos = 12
  while (pos < b.length) {
    const size = u32(pos + 4)
    out.push({ id: b.toString('latin1', pos, pos + 4), data: b.subarray(pos + 8, pos + 8 + size) })
    pos += 8 + size + (size % 2)
  }
  if (pos !== b.length) throw new Error('chunks do not end at the end of the file')
  return out
}

function id3Region(file: string): Buffer | null {
  const b = readFileSync(file)
  if (file.endsWith('.mp3')) return b.toString('latin1', 0, 3) === 'ID3' ? b : null
  return chunks(file).find((c) => c.id.toLowerCase() === 'id3 ')?.data ?? null
}

function id3Tag(file: string): Id3Tag | null {
  const region = id3Region(file)
  return region ? parseTag(region) : null
}

function popm(file: string): Record<string, { rating: number; counter: string }> {
  const tag = id3Tag(file)
  const out: Record<string, { rating: number; counter: string }> = {}
  for (const f of tag?.frames ?? []) {
    if (!isPopm(f)) continue
    const p = parsePopm(frameContent(f, tag!.major)!)!
    out[p.user] = { rating: p.rating, counter: p.counter.toString('hex') }
  }
  return out
}

/** Every frame other than POPM, as stored. */
function otherFrames(file: string): string[] {
  return (id3Tag(file)?.frames ?? []).filter((f) => !isPopm(f)).map((f) => `${f.id}:${f.flags}:${f.body.toString('hex')}`)
}

function flacBlocks(file: string): { type: number; body: Buffer }[] {
  const b = readFileSync(file)
  const out: { type: number; body: Buffer }[] = []
  let pos = 4
  for (;;) {
    const len = b.readUIntBE(pos + 1, 3)
    out.push({ type: b[pos] & 0x7f, body: b.subarray(pos + 4, pos + 4 + len) })
    const last = b[pos] & 0x80
    pos += 4 + len
    if (last) return out
  }
}

function vorbis(file: string) {
  return parseVorbisComment(flacBlocks(file).find((x) => x.type === 4)!.body)
}

/** Everything but the rating, as stored. */
function nonRating(file: string): string[] {
  if (file.endsWith('.flac')) {
    const blocks = flacBlocks(file).filter((x) => x.type !== 1 && x.type !== 4)
    const entries = vorbis(file).entries.filter((e) => !/^rating=/i.test(e.toString('latin1')))
    return [...blocks.map((x) => `${x.type}:${x.body.toString('hex')}`), ...entries.map((e) => e.toString('hex'))]
  }
  const out = otherFrames(file)
  if (!file.endsWith('.mp3')) out.push(...chunks(file).filter((c) => c.id.toLowerCase() !== 'id3 ').map((c) => `${c.id}:${c.data.toString('hex')}`))
  return out
}

/** The audio itself, located per container. */
function audioPayload(file: string): Buffer {
  const b = readFileSync(file)
  if (file.endsWith('.mp3')) {
    let start = 0
    if (b.toString('latin1', 0, 3) === 'ID3') start = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9])
    while (start < b.length && b[start] === 0) start++
    let end = b.length
    if (b.toString('latin1', end - 128, end - 125) === 'TAG') end -= 128
    return b.subarray(start, end)
  }
  if (file.endsWith('.flac')) {
    let pos = 4
    for (;;) {
      const last = b[pos] & 0x80
      pos += 4 + b.readUIntBE(pos + 1, 3)
      if (last) return b.subarray(pos)
    }
  }
  return chunks(file).find((c) => c.id === 'data' || c.id === 'SSND')!.data
}

// --- Reading ---------------------------------------------------------------------------------

describe('readTrack', () => {
  it.each([
    ['comment.mp3', [['comment', 6]], 0],
    ['key.mp3', [['comment', 7]], 0],
    ['nopad.mp3', [['comment', 7]], 0],
    ['tag.mp3', [['tag', 9]], 2],
    ['grouping.mp3', [['grouping', 3]], 0],
    ['grp1.mp3', [['grouping', 7]], 0],
    ['label.mp3', [['label', 5]], 0],
    ['artist.mp3', [['artist', 9]], 0],
    ['none.mp3', [], 0],
    ['conflict.mp3', [['tag', 7], ['comment', 5]], 5],
    ['v1only.mp3', [['comment', 4]], 0],
    ['track.aiff', [['comment', 1]], 0],
    ['plain.aiff', [], 0],
    ['track.wav', [['tag', 3]], 0],
    ['info.wav', [['comment', 7]], 0],
    ['track.flac', [['tag', 8], ['comment', 8]], 2],
    ['comment.flac', [['comment', 2]], 0],
    ['nopad.flac', [['grouping', 5]], 0]
  ] as const)('%s', (name, expected, stars) => {
    const t = readTrack(p(name))
    expect(t.error).toBeUndefined()
    expect(t.candidates.map((c) => [c.source, c.energy])).toEqual(expected)
    expect(t.currentStars).toBe(stars)
  })

  it('covers every fixture', () => {
    expect(ALL).toHaveLength(18)
  })

  it('reads title and artist from every kind of tag', () => {
    expect(readTrack(p('comment.mp3'))).toMatchObject({ title: 'Comment Track', artist: 'Fixture Artist', format: 'mp3', fileName: 'comment.mp3' })
    expect(readTrack(p('v1only.mp3')).title).toBe('V1 Only Track')
    expect(readTrack(p('info.wav')).title).toBe('INFO Track')
    expect(readTrack(p('track.aiff'))).toMatchObject({ title: 'AIFF Track', format: 'aiff' })
    expect(readTrack(p('track.flac'))).toMatchObject({ title: 'FLAC Track', artist: 'Fixture Artist', format: 'flac' })
  })

  it('ignores iTunes bookkeeping comments', () => {
    expect(readTrack(p('comment.mp3')).candidates[0].raw).toBe('8A - Energy 6')
  })

  it('reports unreadable files instead of throwing', async () => {
    await fs.writeFile(p('broken.flac'), 'not a flac file at all')
    await fs.writeFile(p('broken.wav'), 'RIFF')
    expect(readTrack(p('broken.flac')).error).toBeTruthy()
    expect(readTrack(p('broken.wav')).error).toBeTruthy()
    expect(readTrack(p('missing.mp3')).error).toBe('File not found')
  })
})

// --- Writing ---------------------------------------------------------------------------------

describe('writeRating', () => {
  it.each(ALL)('%s: every star value reads back', (name) => {
    for (const stars of [1, 2, 3, 4, 5, 3]) {
      writeRating(p(name), stars, OPTS)
      const t = readTrack(p(name))
      expect(t.error).toBeUndefined()
      expect(t.currentStars).toBe(stars)
    }
  })

  it.each(ALL)('%s: only the rating changes', (name) => {
    const audio = audioPayload(p(name))
    const rest = nonRating(p(name))
    const track = readTrack(p(name))
    writeRating(p(name), 4, OPTS)
    expect(audioPayload(p(name)).equals(audio)).toBe(true)
    expect(nonRating(p(name))).toEqual(rest)
    expect({ ...readTrack(p(name)), currentStars: 0 }).toEqual({ ...track, currentStars: 0 })
  })

  it.each(ALL.filter((n) => !GROWS.includes(n) && n !== 'v1only.mp3'))('%s: written in place, without moving the audio', async (name) => {
    const size = (await fs.stat(p(name))).size
    writeRating(p(name), 4, OPTS)
    if (name === 'plain.aiff' || name === 'info.wav') {
      // A new ID3 chunk is added after the audio.
      expect(audioPayload(p(name)).equals(audioPayload(path.join(FIXTURES, name)))).toBe(true)
    } else {
      expect((await fs.stat(p(name))).size).toBe(size)
    }
  })

  it.each(GROWS)('%s: grows once, then has room for later writes', async (name) => {
    const before = (await fs.stat(p(name))).size
    writeRating(p(name), 4, OPTS)
    const grown = (await fs.stat(p(name))).size
    expect(grown).toBeGreaterThan(before)
    writeRating(p(name), 1, OPTS)
    expect((await fs.stat(p(name))).size).toBe(grown)
    expect((await fs.readdir(dir)).some((f) => f.includes('enersync-backup'))).toBe(false)
  })

  it('keeps the ID3 version', () => {
    writeRating(p('comment.mp3'), 5, OPTS)
    writeRating(p('tag.mp3'), 5, OPTS)
    writeRating(p('v1only.mp3'), 5, OPTS)
    expect(id3Tag(p('comment.mp3'))!.major).toBe(3)
    expect(id3Tag(p('tag.mp3'))!.major).toBe(4)
    expect(id3Tag(p('v1only.mp3'))!.major).toBe(3) // new tags are ID3v2.3
  })

  it('adds an ID3 chunk to WAV and AIFF files without one', () => {
    writeRating(p('info.wav'), 3, OPTS)
    writeRating(p('plain.aiff'), 3, OPTS)
    expect(chunks(p('info.wav')).map((c) => c.id)).toEqual(['fmt ', 'LIST', 'data', 'id3 '])
    expect(chunks(p('plain.aiff')).map((c) => c.id)).toEqual(['COMM', 'SSND', 'ID3 '])
  })

  it('writes Windows and Traktor POPM frames, and updates other apps’ frames', () => {
    writeRating(p('tag.mp3'), 4, OPTS)
    expect(popm(p('tag.mp3'))).toEqual({
      MusicBee: { rating: 196, counter: '00000005' },
      'Windows Media Player 9 Series': { rating: 196, counter: '' },
      'traktor@native-instruments.de': { rating: 204, counter: '' }
    })
  })

  it('respects the POPM target options', () => {
    writeRating(p('tag.mp3'), 3, { ...OPTS, id3Traktor: false, id3UpdateOthers: false })
    expect(popm(p('tag.mp3'))).toEqual({
      MusicBee: { rating: 64, counter: '00000005' },
      'Windows Media Player 9 Series': { rating: 128, counter: '' }
    })
  })

  it('falls back to a Windows frame when no target is chosen', () => {
    writeRating(p('comment.mp3'), 2, { ...OPTS, id3Wmp: false, id3Traktor: false })
    expect(Object.keys(popm(p('comment.mp3')))).toEqual(['Windows Media Player 9 Series'])
  })

  it('writes Vorbis RATING on the chosen scale and keeps the rest', () => {
    writeRating(p('track.flac'), 4, OPTS)
    expect(fieldValues(vorbis(p('track.flac')), 'RATING')).toEqual(['80'])
    writeRating(p('track.flac'), 4, { ...OPTS, vorbisScale: '5' })
    expect(fieldValues(vorbis(p('track.flac')), 'RATING')).toEqual(['4'])
    expect(fieldValues(vorbis(p('track.flac')), 'SERATO_MARKERS_V2')[0]).toMatch(/^YXBwbGljYXRpb24v/)
  })

  it('rejects invalid ratings and other file types', () => {
    expect(() => writeRating(p('comment.mp3'), 0, OPTS)).toThrow()
    expect(() => writeRating(p('comment.mp3'), 6, OPTS)).toThrow()
    expect(() => writeRating(p('notes.txt'), 3, OPTS)).toThrow('Unsupported file type')
  })

  it('refuses to tag a file that is not an MP3', async () => {
    await fs.writeFile(p('fake.mp3'), Buffer.alloc(4000, 0x41))
    expect(() => writeRating(p('fake.mp3'), 3, OPTS)).toThrow('Not an MP3 file')
    expect((await fs.readFile(p('fake.mp3'))).equals(Buffer.alloc(4000, 0x41))).toBe(true)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('reports read-only files', async () => {
    await fs.chmod(p('comment.mp3'), 0o444)
    expect(() => writeRating(p('comment.mp3'), 3, OPTS)).toThrow('read-only')
  })
})

// --- Undo ------------------------------------------------------------------------------------

describe('restoreRating', () => {
  it.each(ALL)('%s: undo restores the rating', (name) => {
    const before = readTrack(p(name))
    const bytes = readFileSync(p(name))
    const snap = writeRating(p(name), before.currentStars === 1 ? 5 : 1, OPTS)
    expect(readTrack(p(name)).currentStars).not.toBe(before.currentStars)
    // The undo journal is stored as JSON.
    restoreRating(p(name), JSON.parse(JSON.stringify(snap)))
    expect(readTrack(p(name))).toEqual(before)
    // Unless the tag had to grow, the file is back byte for byte.
    if (!GROWS.includes(name)) expect(readFileSync(p(name)).equals(bytes)).toBe(true)
  })

  it('restores POPM play counts and removes frames it added', () => {
    const snap = writeRating(p('tag.mp3'), 5, OPTS)
    restoreRating(p('tag.mp3'), snap)
    expect(popm(p('tag.mp3'))).toEqual({ MusicBee: { rating: 64, counter: '00000005' } })
  })

  it('undoes several writes in reverse order', () => {
    const file = p('comment.mp3')
    const original = readFileSync(file)
    const a = writeRating(file, 4, OPTS)
    const b = writeRating(file, 2, OPTS)
    expect(b.kind === 'id3' && b.popm.every((f) => f.counter === '')).toBe(true)
    restoreRating(file, b)
    expect(readTrack(file).currentStars).toBe(4)
    restoreRating(file, a)
    expect(readFileSync(file).equals(original)).toBe(true)
  })

  it('keeps a tag it created if something else was added to it since', () => {
    const file = p('v1only.mp3')
    const snap = writeRating(file, 3, OPTS)
    // Simulate another app adding a frame to the new tag.
    const b = readFileSync(file)
    const tag = parseTag(b)!
    const extra = Buffer.concat([Buffer.from('TIT2'), Buffer.from([0, 0, 0, 6, 0, 0, 0]), Buffer.from('Added')])
    const frames = Buffer.concat(tag.frames.map((f) => Buffer.concat([Buffer.from(f.id), u32be(f.body.length), Buffer.from([f.flags >> 8, f.flags & 0xff]), f.body])))
    const body = Buffer.concat([frames, extra])
    writeFileSync(file, Buffer.concat([header(3, 0, body.length), body, b.subarray(tag.size)]))
    restoreRating(file, snap)
    expect(readTrack(file).title).toBe('Added')
    expect(popm(file)).toEqual({})
  })
})

// --- Unusual tags, built byte by byte --------------------------------------------------------

function u32be(n: number) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}

function synchsafe(n: number) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])
}

function header(major: number, flags: number, size: number) {
  return Buffer.concat([Buffer.from([0x49, 0x44, 0x33, major, 0, flags]), synchsafe(size)])
}

function frame23(id: string, body: Buffer, flags = 0) {
  return Buffer.concat([Buffer.from(id, 'latin1'), u32be(body.length), Buffer.from([flags >> 8, flags & 0xff]), body])
}

const latin1 = (s: string) => Buffer.from(s, 'latin1')
const comm = (text: string) => Buffer.concat([Buffer.from([0]), latin1('eng'), Buffer.from([0]), latin1(text)])
const textFrame = (text: string) => Buffer.concat([Buffer.from([0]), latin1(text)])

/** MPEG audio from a fixture, with no tags. */
function bareAudio() {
  return audioPayload(path.join(FIXTURES, 'v1only.mp3'))
}

describe('unusual ID3 tags', () => {
  it('reads and writes ID3v2.2', () => {
    const f22 = (id: string, body: Buffer) => Buffer.concat([latin1(id), Buffer.from([body.length >> 16, (body.length >> 8) & 0xff, body.length & 0xff]), body])
    const frames = Buffer.concat([
      f22('TT2', textFrame('Old iTunes Track')),
      f22('COM', comm('4A - 8')),
      f22('POP', Buffer.concat([latin1('Windows Media Player 9 Series'), Buffer.from([0, 196])]))
    ])
    const body = Buffer.concat([frames, Buffer.alloc(64)])
    const file = p('v22.mp3')
    writeFileSync(file, Buffer.concat([header(2, 0, body.length), body, bareAudio()]))
    const original = readFileSync(file)

    expect(readTrack(file)).toMatchObject({ title: 'Old iTunes Track', currentStars: 4, candidates: [{ source: 'comment', energy: 8 }] })
    const snap = writeRating(file, 2, OPTS)
    expect(readTrack(file).currentStars).toBe(2)
    expect(id3Tag(file)!.frames.map((f) => f.id)).toEqual(['TT2', 'COM', 'POP', 'POP'])
    restoreRating(file, snap)
    expect(readFileSync(file).equals(original)).toBe(true)
  })

  it('reads unsynchronised ID3v2.3 tags and writes them back plainly', () => {
    const frames = Buffer.concat([frame23('TIT2', textFrame('ÿÿ Track')), frame23('COMM', comm('Energy 9'))])
    // Unsynchronisation: a zero after every FF.
    const unsynced: number[] = []
    for (const byte of frames) {
      unsynced.push(byte)
      if (byte === 0xff) unsynced.push(0)
    }
    const body = Buffer.concat([Buffer.from(unsynced), Buffer.alloc(32)])
    const file = p('unsync.mp3')
    writeFileSync(file, Buffer.concat([header(3, 0x80, body.length), body, bareAudio()]))
    expect(readTrack(file)).toMatchObject({ title: 'ÿÿ Track', candidates: [{ energy: 9 }] })
    writeRating(file, 5, OPTS)
    const tag = id3Tag(file)!
    expect(tag.flags & 0x80).toBe(0)
    expect(readTrack(file)).toMatchObject({ title: 'ÿÿ Track', currentStars: 5, candidates: [{ energy: 9 }] })
    expect(audioPayload(file).equals(bareAudio())).toBe(true)
  })

  it('reads ID3v2.4 tags with the plain frame sizes old iTunes wrote', () => {
    const long = comm('Energy 6 ' + 'x'.repeat(300))
    const plain = (id: string, b: Buffer) => Buffer.concat([latin1(id), u32be(b.length), Buffer.alloc(2), b])
    const body = Buffer.concat([plain('COMM', long), plain('TIT2', textFrame('Plain Sizes')), Buffer.alloc(16)])
    const file = p('itunes24.mp3')
    writeFileSync(file, Buffer.concat([header(4, 0, body.length), body, bareAudio()]))
    expect(readTrack(file)).toMatchObject({ title: 'Plain Sizes', candidates: [{ energy: 6 }] })
  })

  it('reads compressed frames and leaves them as they are', () => {
    const packed = deflateSync(comm('7 - 128'))
    const compressed = frame23('COMM', Buffer.concat([u32be(comm('7 - 128').length), packed]), 0x0080)
    const body = Buffer.concat([compressed, frame23('TIT2', textFrame('Zipped')), Buffer.alloc(100)])
    const file = p('zlib.mp3')
    writeFileSync(file, Buffer.concat([header(3, 0, body.length), body, bareAudio()]))
    expect(readTrack(file)).toMatchObject({ title: 'Zipped', candidates: [{ source: 'comment', energy: 7 }] })
    writeRating(file, 3, OPTS)
    expect(id3Tag(file)!.frames[0].body.equals(compressed.subarray(10))).toBe(true)
    expect(readTrack(file).currentStars).toBe(3)
  })

  it('refuses to rewrite a damaged tag, and still reads what it can', () => {
    const body = Buffer.concat([frame23('COMM', comm('Energy 4')), latin1('TIT2'), u32be(5000), Buffer.alloc(2), textFrame('cut')])
    const file = p('damaged.mp3')
    const bytes = Buffer.concat([header(3, 0, body.length), body, bareAudio()])
    writeFileSync(file, bytes)
    expect(readTrack(file)).toMatchObject({ candidates: [{ energy: 4 }] })
    expect(() => writeRating(file, 3, OPTS)).toThrow('damaged')
    expect(readFileSync(file).equals(bytes)).toBe(true)
  })
})

describe('damaged files', () => {
  // A small deterministic random number generator, so failures can be reproduced.
  let seed = 42
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed % n
  }

  it.each(ALL)('%s: cut or corrupted copies never crash the reader', (name) => {
    const original = readFileSync(path.join(FIXTURES, name))
    for (let i = 0; i < 60; i++) {
      const b = Buffer.from(original.subarray(0, i % 3 === 0 ? rand(original.length) : original.length))
      for (let k = 0; k < 4 && b.length; k++) b[rand(Math.min(b.length, 4096))] = rand(256)
      const file = p(`fuzz-${i}-${name}`)
      writeFileSync(file, b)
      const t = readTrack(file)
      expect(typeof t.fileName).toBe('string')
      // A write may refuse, but if it succeeds the file must read back with the new rating.
      let wrote = false
      try {
        writeRating(file, 4, OPTS)
        wrote = true
      } catch (e) {
        expect(e).toBeInstanceOf(Error)
      }
      if (wrote) expect(readTrack(file).currentStars).toBe(4)
    }
  })
})

describe('decodeId3Text', () => {
  it('decodes every ID3 text encoding', () => {
    expect(decodeId3Text(new Uint8Array([0, 0x36]))).toEqual(['6'])
    expect(decodeId3Text(new Uint8Array([3, 0x45, 0x20, 0x37, 0]))).toEqual(['E 7'])
    expect(decodeId3Text(new Uint8Array([1, 0xff, 0xfe, 0x37, 0, 0, 0]))).toEqual(['7'])
    expect(decodeId3Text(new Uint8Array([1, 0xfe, 0xff, 0, 0x38]))).toEqual(['8'])
    expect(decodeId3Text(new Uint8Array([2, 0, 0x39]))).toEqual(['9'])
    expect(decodeId3Text(new Uint8Array([1, 0xff, 0xfe, 0x36, 0, 0, 0, 0xfe, 0xff, 0, 0x37]))).toEqual(['6', '7'])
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
    await fs.writeFile(p('sub/old.m4a'), '')
    const found: string[] = []
    for await (const f of walk([dir, p('comment.mp3')])) found.push(path.relative(dir, f))
    expect(found).toContain(path.join('sub', 'deeper', 'x.MP3'))
    expect(found).toContain('track.flac')
    expect(found.filter((f) => f === 'comment.mp3')).toHaveLength(1)
    expect(found.some((f) => f.includes('._') || f.includes('.hidden') || f.endsWith('.txt') || f.endsWith('.m4a'))).toBe(false)
    expect(found).toHaveLength(ALL.length + 1)
  })

  it('stops when asked', async () => {
    const found: string[] = []
    for await (const f of walk([dir], () => true)) found.push(f)
    expect(found).toHaveLength(0)
  })
})
