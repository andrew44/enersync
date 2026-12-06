import type { Settings, StarMap } from './types'
import { ENERGY_SOURCES } from './types'

/**
 * The mapping from Mixed In Key's energy guide:
 *   1★ = energy 1–2, 2★ = 3–4, 3★ = 5–6, 4★ = 7–8, 5★ = 9–10
 */
export const GUIDE_MAP: StarMap = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]

/**
 * Most club music sits between energy 5 and 8, so this spreads that range over more stars:
 *   1★ = 1–3, 2★ = 4–5, 3★ = 6, 4★ = 7, 5★ = 8–10
 */
export const CLUB_MAP: StarMap = [1, 1, 1, 2, 2, 3, 4, 5, 5, 5]

export const PRESETS: { id: string; name: string; hint: string; map: StarMap }[] = [
  { id: 'guide', name: 'MIK Guide', hint: 'Two energy levels per star', map: GUIDE_MAP },
  { id: 'club', name: 'Club', hint: 'More detail where dance music lives (5–8)', map: CLUB_MAP }
]

export function presetFor(map: StarMap): string {
  return PRESETS.find((p) => p.map.every((v, i) => v === map[i]))?.id ?? 'custom'
}

export function starsForEnergy(map: StarMap, energy: number): number {
  const s = map[energy - 1]
  return typeof s === 'number' && s >= 1 && s <= 5 ? s : 0
}

/** What each energy band means, from Mixed In Key's guide. */
export const ENERGY_BANDS: { from: number; to: number; name: string; blurb: string }[] = [
  { from: 1, to: 4, name: 'Chill', blurb: 'Ambient, lounge, minimal. Low intensity, sometimes no strong beat.' },
  { from: 5, to: 5, name: 'Warm-up', blurb: 'Smooth grooves, deep and tropical house. Where dancing starts.' },
  { from: 6, to: 7, name: 'Groove', blurb: 'Danceable and upbeat. Tech house, house, EDM, peak-building.' },
  { from: 8, to: 10, name: 'Peak', blurb: 'High-intensity drops, festival anthems, peak-time energy.' }
]

export function bandFor(energy: number): string {
  return ENERGY_BANDS.find((b) => energy >= b.from && energy <= b.to)?.name ?? ''
}

export const DEFAULT_SETTINGS: Settings = {
  map: [...GUIDE_MAP],
  sources: { tag: true, comment: true, grouping: true, label: true, title: false, artist: false },
  existing: 'overwrite',
  id3Wmp: true,
  id3Traktor: true,
  id3UpdateOthers: true,
  vorbisScale: '100',
  confirmBeforeWrite: true
}

/** Merge stored settings over the defaults, dropping anything malformed. */
export function normalizeSettings(raw: unknown): Settings {
  const s: Settings = structuredClone(DEFAULT_SETTINGS)
  if (!raw || typeof raw !== 'object') return s
  const r = raw as Partial<Settings>
  if (Array.isArray(r.map) && r.map.length === 10 && r.map.every((v) => Number.isInteger(v) && v >= 1 && v <= 5)) {
    s.map = [...r.map]
  }
  if (r.sources && typeof r.sources === 'object') {
    for (const k of ENERGY_SOURCES) {
      if (typeof r.sources[k] === 'boolean') s.sources[k] = r.sources[k]
    }
  }
  if (r.existing === 'overwrite' || r.existing === 'fill') s.existing = r.existing
  for (const k of ['id3Wmp', 'id3Traktor', 'id3UpdateOthers', 'confirmBeforeWrite'] as const) {
    if (typeof r[k] === 'boolean') s[k] = r[k]
  }
  if (r.vorbisScale === '100' || r.vorbisScale === '5') s.vorbisScale = r.vorbisScale
  return s
}

// ---------------------------------------------------------------------------------------------
// Rating scales
// ---------------------------------------------------------------------------------------------

export const POPM_WMP_USER = 'Windows Media Player 9 Series'
export const POPM_TRAKTOR_USER = 'traktor@native-instruments.de'

/** Windows / Windows Media Player / MusicBee / MediaMonkey / Mp3tag byte values. */
const WMP_BYTES = [0, 1, 64, 128, 196, 255]
/** Traktor byte values. */
const TRAKTOR_BYTES = [0, 51, 102, 153, 204, 255]

export function starsToPopm(stars: number, user: string): number {
  const table = isTraktorUser(user) ? TRAKTOR_BYTES : WMP_BYTES
  return table[clampStars(stars)]
}

export function popmToStars(value: number, user: string): number {
  if (!value || value <= 0) return 0
  if (isTraktorUser(user)) return clampStars(Math.round(value / 51))
  // The ranges Windows uses when it reads POPM.
  if (value < 32) return 1
  if (value < 96) return 2
  if (value < 160) return 3
  if (value < 224) return 4
  return 5
}

export function isTraktorUser(user: string): boolean {
  return /traktor/i.test(user)
}

/** 0–100 scale used by the Vorbis RATING field (MusicBee, Kodi, Mp3tag). */
export function starsToPercent(stars: number): number {
  return clampStars(stars) * 20
}

/**
 * Reads a numeric rating that may be on a 1–5 or a 0–100 scale. Values of 5 and below are
 * taken as stars: nobody stores 1–5 % ratings, while foobar2000 stores plain star counts.
 */
export function numericToStars(text: string | undefined): number {
  if (!text) return 0
  const v = parseFloat(text)
  if (!Number.isFinite(v) || v <= 0) return 0
  if (v <= 5) return clampStars(Math.round(v))
  if (v <= 100) return clampStars(Math.round(v / 20))
  // Some apps put a POPM-style 0–255 value here.
  return popmToStars(Math.min(255, v), '')
}

function clampStars(n: number): number {
  return Math.max(0, Math.min(5, Math.round(n)))
}
