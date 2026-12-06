import type { EnergyCandidate, EnergySource } from './types'

/**
 * Parsing of Mixed In Key energy levels out of tag text.
 *
 * Mixed In Key can put the energy level in several places, depending on its Tag Options:
 *   - a dedicated tag: ID3 `TXXX:EnergyLevel`, Vorbis `ENERGYLEVEL`, MP4 `----:…:EnergyLevel`
 *   - the Comment, e.g. `8A - Energy 6`, `Energy 6 - 8A`, `8A - 124 - Energy 6`
 *   - Grouping or Label/Publisher, e.g. `Energy 6` or just `6`
 *   - (rarely) the Title, when DJs prefix titles with key and energy
 *
 * The rules, from most to least specific:
 *   1. the word "energy" followed by a number 1–10 ("Energy 6", "ENERGY: 7", "Energy Level 8")
 *   2. a Camelot or Open Key next to a number 1–10 ("8A - 6", "6 - 8A", "1m/7")
 *   3. a field that holds nothing but a number 1–10 ("6", "06", "6/10", "E6") — only for
 *      fields that are dedicated to energy (MIK tag, Grouping, Label, Comment)
 */

const N = '(10|0?[1-9])(?![0-9.,])'

const ENERGY_WORD = new RegExp(`\\benergy(?:[\\s_-]*level)?\\s*[:=#.\\-–]?\\s*${N}`, 'i')
// Camelot (1A–12B) or Open Key (1m–12d) notation.
const KEY = '(?:1[0-2]|0?[1-9])\\s?[ABab]|(?:1[0-2]|0?[1-9])\\s?[mdMD]'
const KEY_THEN_ENERGY = new RegExp(`(?:^|[\\s(\\[])(?:${KEY})\\s*[-–|/]\\s*${N}\\s*(?:$|[\\s)\\]\\-–|/])`)
const ENERGY_THEN_KEY = new RegExp(`(?:^|[\\s(\\[])${N}\\s*[-–|/]\\s*(?:${KEY})(?![A-Za-z0-9])`)
const BARE = /^\s*(?:e(?:nergy)?\s*[:#-]?\s*)?(10|0?[1-9])\s*(?:\/\s*10)?\s*$/i

export interface ParseOptions {
  /** Accept a field that is only a number ("6"). */
  allowBare: boolean
  /** Accept "key - number" shapes ("8A - 6"). */
  allowKeyPair: boolean
}

const OPTIONS: Record<EnergySource, ParseOptions> = {
  tag: { allowBare: true, allowKeyPair: true },
  comment: { allowBare: true, allowKeyPair: true },
  grouping: { allowBare: true, allowKeyPair: true },
  label: { allowBare: true, allowKeyPair: true },
  title: { allowBare: false, allowKeyPair: false }
}

function toLevel(s: string | undefined): number | null {
  if (!s) return null
  const n = parseInt(s, 10)
  return n >= 1 && n <= 10 ? n : null
}

/** Returns the energy level 1–10 found in `text`, or null. */
export function parseEnergy(text: string | null | undefined, opts: ParseOptions): number | null {
  if (!text) return null
  const t = String(text).replace(/\u0000/g, ' ').trim()
  if (!t) return null

  const word = ENERGY_WORD.exec(t)
  if (word) return toLevel(word[1])

  if (opts.allowBare) {
    const bare = BARE.exec(t)
    if (bare) return toLevel(bare[1])
  }

  if (opts.allowKeyPair) {
    const a = KEY_THEN_ENERGY.exec(t)
    if (a) return toLevel(a[1])
    const b = ENERGY_THEN_KEY.exec(t)
    if (b) return toLevel(b[1])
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
