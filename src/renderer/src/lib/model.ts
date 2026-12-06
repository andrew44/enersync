import { resolveEnergy } from '../../../shared/energy'
import { starsForEnergy } from '../../../shared/mapping'
import type { EnergySource, Settings, TrackInfo } from '../../../shared/types'
import { ENERGY_SOURCES } from '../../../shared/types'

/**
 * write   – will get a new rating
 * same    – already has the right rating
 * keep    – has a different rating, kept because of "only unrated"
 * missing – no energy level found
 * error   – could not be read
 */
export type Action = 'write' | 'same' | 'keep' | 'missing' | 'error'

export interface Row {
  t: TrackInfo
  energy: number | null
  source: EnergySource | null
  raw: string | null
  conflict: boolean
  /** Stars the energy maps to (0 when there is no energy). */
  target: number
  action: Action
}

export function deriveRow(t: TrackInfo, s: Settings): Row {
  if (t.error) return { t, energy: null, source: null, raw: null, conflict: false, target: 0, action: 'error' }
  const r = resolveEnergy(t.candidates, s.sources, ENERGY_SOURCES)
  if (r.energy === null) return { t, ...r, target: 0, action: 'missing' }
  const target = starsForEnergy(s.map, r.energy)
  let action: Action = 'write'
  if (t.currentStars === target) action = 'same'
  else if (s.existing === 'fill' && t.currentStars > 0) action = 'keep'
  return { t, ...r, target, action }
}

export interface Stats {
  total: number
  withEnergy: number
  write: number
  same: number
  keep: number
  missing: number
  conflict: number
  error: number
  /** Tracks per energy level, index 0 = energy 1. */
  histogram: number[]
  /** Ratings about to be written, index 0 = 1 star. */
  starsToWrite: number[]
}

export function computeStats(rows: Row[]): Stats {
  const s: Stats = {
    total: rows.length,
    withEnergy: 0,
    write: 0,
    same: 0,
    keep: 0,
    missing: 0,
    conflict: 0,
    error: 0,
    histogram: new Array(10).fill(0),
    starsToWrite: new Array(5).fill(0)
  }
  for (const r of rows) {
    s[r.action]++
    if (r.energy) {
      s.withEnergy++
      s.histogram[r.energy - 1]++
    }
    if (r.conflict) s.conflict++
    if (r.action === 'write') s.starsToWrite[r.target - 1]++
  }
  return s
}

export type Filter = 'all' | 'write' | 'same' | 'missing' | 'conflict' | 'error' | 'written'
export type SortKey = 'energy' | 'track' | 'source' | 'format' | 'now' | 'new' | 'status'
export interface Sort {
  key: SortKey
  dir: 1 | -1
}

const ACTION_ORDER: Record<Action, number> = { error: 0, write: 1, keep: 2, missing: 3, same: 4 }

export function filterRows(rows: Row[], filter: Filter, energy: number | null, query: string, written: Set<string>): Row[] {
  const q = query.trim().toLowerCase()
  return rows.filter((r) => {
    if (energy !== null && r.energy !== energy) return false
    switch (filter) {
      case 'write':
        if (r.action !== 'write') return false
        break
      case 'same':
        if (r.action !== 'same') return false
        break
      case 'missing':
        if (r.action !== 'missing') return false
        break
      case 'conflict':
        if (!r.conflict) return false
        break
      case 'error':
        if (r.action !== 'error') return false
        break
      case 'written':
        if (!written.has(r.t.path)) return false
        break
    }
    if (!q) return true
    return (
      r.t.title.toLowerCase().includes(q) ||
      r.t.artist.toLowerCase().includes(q) ||
      r.t.fileName.toLowerCase().includes(q) ||
      (r.raw ?? '').toLowerCase().includes(q)
    )
  })
}

export function displayTitle(t: TrackInfo): string {
  return t.title || t.fileName.replace(/\.[^.]+$/, '')
}

export function sortRows(rows: Row[], sort: Sort): Row[] {
  const { key, dir } = sort
  const name = (r: Row) => displayTitle(r.t).toLowerCase()
  const cmp = (a: Row, b: Row): number => {
    switch (key) {
      case 'energy':
        return (a.energy ?? -1) - (b.energy ?? -1)
      case 'track':
        return name(a).localeCompare(name(b))
      case 'source':
        return (a.source ?? '~').localeCompare(b.source ?? '~')
      case 'format':
        return a.t.format.localeCompare(b.t.format)
      case 'now':
        return a.t.currentStars - b.t.currentStars
      case 'new':
        return a.target - b.target
      case 'status':
        return ACTION_ORDER[a.action] - ACTION_ORDER[b.action]
    }
  }
  return [...rows].sort((a, b) => cmp(a, b) * dir || name(a).localeCompare(name(b)))
}

export const fmt = (n: number) => n.toLocaleString('en-US')
