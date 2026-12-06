import type {
  AudioFormat,
  EnerSyncApi,
  EnergyCandidate,
  ScanProgress,
  Settings,
  TrackInfo,
  WriteProgress,
  WriteResult
} from '../../../shared/types'

/**
 * A stand-in for the Electron bridge, used when the UI is opened in a plain browser
 * (`npm run dev:web`, design previews). It invents a library of fictional tracks.
 */

const WORDS_A = ['Midnight', 'Solar', 'Neon', 'Velvet', 'Hollow', 'Crystal', 'Silent', 'Golden', 'Electric', 'Lunar', 'Paper', 'Static', 'Ocean', 'Glass', 'Cosmic', 'Burning', 'Endless', 'Sunset', 'Deep', 'Hyper']
const WORDS_B = ['Circuit', 'Drift', 'Pulse', 'Garden', 'Signal', 'Motion', 'Horizon', 'Machine', 'Fever', 'Echo', 'Season', 'Bloom', 'Rush', 'Dreams', 'Tide', 'Frequency', 'Ritual', 'Voltage', 'Mirage', 'Heartbeat']
const MIX = ['Original Mix', 'Extended Mix', 'Club Mix', 'Dub', 'Radio Edit', 'VIP']
const ARTISTS = ['Kaia Moreno', 'Odd Atlas', 'Sable & Finch', 'Nuvola', 'Theo Lindqvist', 'Marlow Grey', 'Junebug Collective', 'Aurelio K', 'Lumen Brothers', 'Sora Vale', 'Night Tram', 'Fennick', 'Ines Daro', 'Polyglot', 'Basil Arcade']
const KEYS = ['1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A', '11A', '12A', '1B', '4B', '8B', '11B']
const FORMATS: AudioFormat[] = ['mp3', 'mp3', 'mp3', 'mp3', 'aiff', 'aiff', 'wav', 'flac', 'flac', 'mp3']

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

export function demoTracks(count: number, seed = 7): TrackInfo[] {
  const r = rng(seed)
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]
  const out: TrackInfo[] = []
  for (let i = 0; i < count; i++) {
    // Club libraries cluster around 5–7.
    const energy = Math.max(1, Math.min(10, Math.round(6 + (r() + r() + r() - 1.5) * 3.2)))
    const key = pick(KEYS)
    const title = `${pick(WORDS_A)} ${pick(WORDS_B)} (${pick(MIX)})`
    const artist = pick(ARTISTS)
    const format = pick(FORMATS)
    const roll = r()
    // The comment styles Mixed In Key's Tag Options produce.
    const bpm = 118 + Math.floor(r() * 14)
    const styles = [`${energy} - ${key}`, `${key} - ${energy}`, `${key} - ${bpm} - ${energy}`, `${energy} - ${bpm}`, `Energy ${energy}`, `${key} - Energy ${energy}`]
    let candidates: EnergyCandidate[] = [{ source: 'comment', energy, raw: styles[i % styles.length] }]
    if (roll < 0.06) candidates = []
    else if (roll < 0.2) candidates = [{ source: 'tag', energy, raw: String(energy) }, ...candidates]
    else if (roll < 0.26) candidates = [{ source: 'grouping', energy, raw: `Energy ${energy}` }]
    else if (roll < 0.28) candidates = [{ source: 'tag', energy, raw: String(energy) }, { source: 'comment', energy: Math.max(1, energy - 1), raw: `${Math.max(1, energy - 1)} - ${key}` }]
    const rated = r()
    const currentStars = rated < 0.6 ? 0 : rated < 0.85 ? Math.ceil(energy / 2) : 1 + Math.floor(r() * 5)
    const fileName = `${artist} - ${title}.${format === 'aiff' ? 'aif' : format}`
    const t: TrackInfo = {
      path: `/Users/dj/Music/Crates/${i % 7 === 0 ? 'Peak Time' : i % 5 === 0 ? 'Warm Up' : 'House'}/${fileName}`,
      fileName,
      format,
      title,
      artist,
      candidates,
      currentStars
    }
    if (r() < 0.004) t.error = 'File is read-only or locked'
    out.push(t)
  }
  return out
}

export function createMockApi(): EnerSyncApi {
  const listeners = {
    tracks: new Set<(t: TrackInfo[]) => void>(),
    scan: new Set<(p: ScanProgress) => void>(),
    write: new Set<(p: WriteProgress) => void>()
  }
  const sub = <T,>(set: Set<T>, cb: T) => {
    set.add(cb)
    return () => set.delete(cb)
  }
  const library = new Map<string, TrackInfo>()
  let settings: Settings | null = null
  let journal: { path: string; stars: number }[] = []
  let cancelled = false
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  return {
    platform: navigator.platform.toLowerCase().includes('win') ? 'win32' : 'darwin',
    pathForFile: (f) => f.name,
    chooseFolder: async () => ['/Users/dj/Music/Crates'],
    chooseFiles: async () => ['/Users/dj/Music/one.mp3'],
    async scan() {
      cancelled = false
      const all = demoTracks(Number(new URLSearchParams(location.search).get('tracks') ?? 1460))
      for (let i = 0; i < all.length && !cancelled; i += 120) {
        const batch = all.slice(i, i + 120)
        batch.forEach((t) => library.set(t.path, t))
        listeners.tracks.forEach((cb) => cb(batch))
        listeners.scan.forEach((cb) => cb({ found: all.length, read: Math.min(all.length, i + 120), done: false, currentDir: '/Users/dj/Music/Crates' }))
        await wait(40)
      }
      listeners.scan.forEach((cb) => cb({ found: all.length, read: all.length, done: true }))
    },
    async cancel() {
      cancelled = true
    },
    async write(jobs) {
      cancelled = false
      const results: WriteResult[] = []
      journal = []
      for (let i = 0; i < jobs.length && !cancelled; i++) {
        const j = jobs[i]
        const t = library.get(j.path)
        if (t) {
          journal.push({ path: j.path, stars: t.currentStars })
          const updated = { ...t, currentStars: j.stars }
          library.set(j.path, updated)
          listeners.tracks.forEach((cb) => cb([updated]))
        }
        results.push({ path: j.path, ok: true, stars: j.stars })
        if (i % 12 === 0) {
          listeners.write.forEach((cb) => cb({ done: i + 1, total: jobs.length, failed: 0 }))
          await wait(16)
        }
      }
      listeners.write.forEach((cb) => cb({ done: jobs.length, total: jobs.length, failed: 0 }))
      return results
    },
    async undo() {
      const out: WriteResult[] = []
      for (const j of journal) {
        const t = library.get(j.path)
        if (t) {
          const updated = { ...t, currentStars: j.stars }
          library.set(j.path, updated)
          listeners.tracks.forEach((cb) => cb([updated]))
        }
        out.push({ path: j.path, ok: true, stars: j.stars })
      }
      journal = []
      return out
    },
    undoInfo: async () => ({ available: journal.length > 0, count: journal.length, createdAt: new Date().toISOString() }),
    loadSettings: async () => settings,
    saveSettings: async (s) => {
      settings = s
    },
    reveal: async () => {},
    openExternal: async (url) => {
      window.open(url, '_blank')
    },
    legal: async () => ({
      license: 'The license agreement is shown here in the desktop app (LICENSE.txt).',
      notices: 'The open-source notices are shown here in the desktop app (THIRD_PARTY_NOTICES.txt).'
    }),
    openChromiumNotices: async () => {},
    onScanTracks: (cb) => sub(listeners.tracks, cb),
    onScanProgress: (cb) => sub(listeners.scan, cb),
    onWriteProgress: (cb) => sub(listeners.write, cb)
  }
}
