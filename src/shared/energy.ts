import type { EnergyCandidate, EnergySource } from './types'

/**
 * Parsing of Mixed In Key energy levels out of tag text.
 *
 * Mixed In Key's Tag Options decide where the energy level goes and in what shape:
 *   - Comment, "In front of the comment" or "Overwrite the comment", with "Only write the
 *     Energy Level", "Write Key and Energy Level" or "Write Key, Tempo, and Energy Level":
 *       "Energy 7", "7", "7 - 4A", "4A - 7", "7 - 128", "4A - 128 - 7", "7 - www.beatport.com"
 *   - "Write Energy Level in front of grouping": "7 - Deep House"
 *   - "Overwrite Label with Energy": "7"
 *   - In front of the artist or song name, or at the end of the song name:
 *       "4A - 7 - Axwell", "Feel the Vibe - 4A - 7"
 *   - A dedicated tag: ID3 `TXXX:EnergyLevel`, Vorbis `ENERGYLEVEL`
 *
 * So a field is read as:
 *   1. the word "energy" and a level 1–10, anywhere ("Energy 7", "ENERGY: 7", "Energy Level 7")
 *   2. a run of values joined by dashes at the start of the field (or, for titles, the end):
 *      a level 1–10 next to a key (Camelot "4A"/"04A", Open Key "6m", or "F#m") and/or a tempo
 *      ("128", "128.00"): "7 - 4A", "4A - 7", "7 - 128", "4A - 128 - 7"
 *   3. a level on its own, as the whole field ("7", "07", "7/10") or in front of other text
 *      ("7 - Deep House"). Not in titles or artist names, where "7" is too often just a name.
 */

const ENERGY_WORD = /\benergy(?:[\s_-]*level)?\s*[:=#.\-–—]?\s*(10|0?[1-9])(?![0-9.,])/i
const OUT_OF_TEN = /^(10|0?[1-9])\s*\/\s*10$/

const LEVEL = /^(?:e(?:nergy)?\s*)?(10|0?[1-9])$/i
const CAMELOT = /^0?(?:1[0-2]|[1-9])[AB]$/i
const OPEN_KEY = /^(?:1[0-2]|[1-9])[dm]$/i
const MUSICAL_KEY = /^[A-G](?:#|b|♯|♭)?(?:\s?(?:m|min|minor|maj|major))?$/
const TEMPO = /^(\d{2,3})(?:[.,]\d{1,2})?(?:\s?bpm)?$/i

/** Dashes (any kind), bars and slashes between values. */
const SEPARATOR = /(\s*[-–—|/]\s*)/
/** Between the run and other text the separator must be spaced: "7 - Deep House", not "7-Eleven". */
const SPACED = /^\s+[-–—]\s+$|\|/

type Token = { kind: 'level'; level: number } | { kind: 'key' } | { kind: 'tempo' }

function token(text: string): Token | null {
  const s = text.trim()
  const level = LEVEL.exec(s)
  if (level) return { kind: 'level', level: parseInt(level[1], 10) }
  if (CAMELOT.test(s) || OPEN_KEY.test(s) || MUSICAL_KEY.test(s)) return { kind: 'key' }
  const tempo = TEMPO.exec(s)
  if (tempo) {
    const bpm = parseInt(tempo[1], 10)
    if (bpm >= 40 && bpm <= 250) return { kind: 'tempo' }
  }
  return null
}

export interface ParseOptions {
  /** Accept a field that is nothing but a level ("7"). */
  bare: boolean
  /** Accept a level on its own in front of other text ("7 - Deep House"). */
  lone: boolean
  /** Also look for a run at the end of the field ("Feel the Vibe - 4A - 7"). */
  trailing: boolean
}

const OPTIONS: Record<EnergySource, ParseOptions> = {
  tag: { bare: true, lone: true, trailing: false },
  comment: { bare: true, lone: true, trailing: false },
  grouping: { bare: true, lone: true, trailing: false },
  label: { bare: true, lone: true, trailing: false },
  title: { bare: false, lone: false, trailing: true },
  artist: { bare: false, lone: false, trailing: true }
}

/** The level in the run of values at one end of `text`, if the run is a Mixed In Key one. */
function fromRun(text: string, opts: ParseOptions, fromEnd: boolean): number | null {
  const parts = text.split(SEPARATOR)
  const values = parts.filter((_, i) => i % 2 === 0)
  const separators = parts.filter((_, i) => i % 2 === 1)
  const order = values.map((_, i) => (fromEnd ? values.length - 1 - i : i))

  const tokens: Token[] = []
  for (const i of order) {
    const t = token(values[i])
    if (!t) break
    tokens.push(t)
  }
  if (tokens.length === 0) return null

  const whole = tokens.length === values.length
  if (!whole) {
    const boundary = fromEnd ? separators[values.length - tokens.length - 1] : separators[tokens.length - 1]
    if (!SPACED.test(boundary)) return null
  }
  const levels = tokens.filter((t): t is Extract<Token, { kind: 'level' }> => t.kind === 'level')
  if (levels.length !== 1) return null
  if (tokens.length > 1) return levels[0].level // next to a key or tempo
  return (whole ? opts.bare : opts.lone) ? levels[0].level : null
}

/** Returns the energy level 1–10 found in `text`, or null. */
export function parseEnergy(text: string | null | undefined, opts: ParseOptions): number | null {
  if (!text) return null
  const all = String(text)
  const word = ENERGY_WORD.exec(all)
  if (word) return parseInt(word[1], 10)

  // Multi-value fields and multi-line comments: look at each line on its own.
  for (const line of all.split(/[\u0000\r\n]+/)) {
    const t = line.trim()
    if (!t) continue
    const outOfTen = OUT_OF_TEN.exec(t)
    if (outOfTen && opts.bare) return parseInt(outOfTen[1], 10)
    const lead = fromRun(t, opts, false)
    if (lead !== null) return lead
    if (opts.trailing) {
      const trail = fromRun(t, opts, true)
      if (trail !== null) return trail
    }
  }
  return null
}

/** Parse a field's values for one source and return the first hit as a candidate. */
export function candidateFrom(source: EnergySource, values: Array<string | null | undefined>): EnergyCandidate | null {
  for (const v of values) {
    const energy = parseEnergy(v, OPTIONS[source])
    if (energy !== null) {
      const raw = String(v).replace(/\s+/g, ' ').trim()
      return { source, energy, raw: raw.length > 80 ? raw.slice(0, 79) + '…' : raw }
    }
  }
  return null
}

export interface ResolvedEnergy {
  energy: number | null
  source: EnergySource | null
  raw: string | null
  /** Enabled sources disagree. */
  conflict: boolean
}

/**
 * Picks the energy level from the first enabled source, in the order of `priority`.
 * `conflict` is set when another enabled source holds a different level.
 */
export function resolveEnergy(
  candidates: EnergyCandidate[],
  enabled: Record<EnergySource, boolean>,
  priority: readonly EnergySource[]
): ResolvedEnergy {
  const usable = priority
    .filter((s) => enabled[s])
    .map((s) => candidates.find((c) => c.source === s))
    .filter((c): c is EnergyCandidate => !!c)
  if (usable.length === 0) return { energy: null, source: null, raw: null, conflict: false }
  const first = usable[0]
  return {
    energy: first.energy,
    source: first.source,
    raw: first.raw,
    conflict: usable.some((c) => c.energy !== first.energy)
  }
}
