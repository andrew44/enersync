import { describe, expect, it } from 'vitest'
import { candidateFrom, parseEnergy, resolveEnergy } from '../src/shared/energy'
import type { EnergyCandidate } from '../src/shared/types'

const loose = { bare: true, lone: true, trailing: false }
const strict = { bare: false, lone: false, trailing: true }

describe('parseEnergy', () => {
  it.each([
    // The formats Mixed In Key writes to comments
    ['Energy 7', 7],
    ['7 - 4A', 7],
    ['7 - 128', 7],
    ['4A - 7', 7],
    ['4A - 128 - 7', 7],
    ['7 - 4A - 128', 7],
    ['128 - 7', 7],
    ['04A - 7', 7],
    ['7 – 4A', 7],
    ['7 — 128.00', 7],
    ['7 - F#m', 7],
    ['Am - 7', 7],
    ['Bbm - 128 - 7', 7],
    ['7 - 6m', 7],
    ['7 - 128 BPM', 7],
    ['7 - www.beatport.com', 7],
    ['7 - Bought on Beatport', 7],
    ['8A - Energy 6', 6],
    ['Energy 6 - 8A', 6],
    ['8A - 124 - Energy 7', 7],
    ['1A - 128.00 - Energy 10', 10],
    ['2A - Energy 6 - Zouk', 6],
    ['10A - 10', 10],
    ['10 - 128', 10],
    // Dedicated fields, grouping and label
    ['ENERGY 9', 9],
    ['energy:3', 3],
    ['Energy Level 8', 8],
    ['EnergyLevel=4', 4],
    ['Energy 06', 6],
    ['6', 6],
    ['06', 6],
    ['10', 10],
    [' 7 ', 7],
    ['6/10', 6],
    ['E6', 6],
    ['7 - Deep House', 7],
    ['8A - 6', 6],
    ['12B - 9', 9],
    ['6 - 8A', 6],
    ['3m - 5', 5],
    ['1m/7', 7],
    ['7 - 10d', 7],
    ['Purchased at Beatport\n7 - 4A', 7]
  ])('reads %j as %i', (text, expected) => {
    expect(parseEnergy(text, loose)).toBe(expected)
  })

  it.each([
    [''],
    ['   '],
    ['0'],
    ['11'],
    ['128'],
    ['Energy 11'],
    ['Energy 0'],
    ['Energy 52 - Café del Mar'],
    ['8A'],
    ['4A - 128'],
    ['128 BPM banger'],
    ['Great for closing'],
    ['Track 5 of the album'],
    ['8A - 128'],
    ['Synergy 5'],
    ['6.5'],
    ['Energy 6.5'],
    ['5 - 7'],
    ['7-Eleven'],
    ['12 - 4A']
  ])('ignores %j', (text) => {
    expect(parseEnergy(text, loose)).toBeNull()
  })

  it('needs a key or tempo next to the level in titles and artist names', () => {
    expect(parseEnergy('6', strict)).toBeNull()
    expect(parseEnergy('7 - Feel the Vibe', strict)).toBeNull()
    expect(parseEnergy('Part - 2', strict)).toBeNull()
    expect(parseEnergy('8A - 6 - Feel the Vibe', strict)).toBe(6)
    expect(parseEnergy('Feel the Vibe - 10A - 7', strict)).toBe(7)
    expect(parseEnergy('7 - 10A - Axwell', strict)).toBe(7)
    expect(parseEnergy('8A - Energy 6 - Track Name', strict)).toBe(6)
  })

  it('handles null-separated multi-value text', () => {
    expect(parseEnergy('8A\u0000Energy 5', loose)).toBe(5)
  })
})

describe('candidateFrom', () => {
  it('returns the first value that parses', () => {
    expect(candidateFrom('comment', ['nothing here', '4A - Energy 8'])).toEqual({
      source: 'comment',
      energy: 8,
      raw: '4A - Energy 8'
    })
  })
  it('does not treat a bare number in the title or artist as energy', () => {
    expect(candidateFrom('title', ['7'])).toBeNull()
    expect(candidateFrom('artist', ['7 - Axwell'])).toBeNull()
    expect(candidateFrom('artist', ['10A - 7 - Axwell'])).toMatchObject({ energy: 7 })
  })
  it('reads a level in front of the grouping', () => {
    expect(candidateFrom('grouping', ['7 - Deep House'])).toMatchObject({ source: 'grouping', energy: 7 })
  })
})

describe('resolveEnergy', () => {
  const c = (source: EnergyCandidate['source'], energy: number): EnergyCandidate => ({ source, energy, raw: String(energy) })
  const all = { tag: true, comment: true, grouping: true, label: true, title: true, artist: true }
  const order = ['tag', 'comment', 'grouping', 'label', 'title', 'artist'] as const

  it('uses the highest-priority source', () => {
    const r = resolveEnergy([c('comment', 5), c('tag', 7)], all, order)
    expect(r).toMatchObject({ energy: 7, source: 'tag', conflict: true })
  })
  it('skips disabled sources', () => {
    const r = resolveEnergy([c('tag', 7), c('comment', 5)], { ...all, tag: false }, order)
    expect(r).toMatchObject({ energy: 5, source: 'comment', conflict: false })
  })
  it('reports agreement as no conflict', () => {
    expect(resolveEnergy([c('tag', 8), c('comment', 8)], all, order).conflict).toBe(false)
  })
  it('returns null when nothing is enabled', () => {
    expect(resolveEnergy([c('tag', 8)], { ...all, tag: false }, order).energy).toBeNull()
  })
})
