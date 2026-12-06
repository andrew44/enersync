import { describe, expect, it } from 'vitest'
import {
  CLUB_MAP,
  DEFAULT_SETTINGS,
  GUIDE_MAP,
  POPM_TRAKTOR_USER,
  POPM_WMP_USER,
  normalizeSettings,
  numericToStars,
  popmToStars,
  presetFor,
  starsForEnergy,
  starsToPercent,
  starsToPopm
} from '../src/shared/mapping'

describe('energy → stars', () => {
  it('follows the Mixed In Key guide by default', () => {
    const stars = Array.from({ length: 10 }, (_, i) => starsForEnergy(GUIDE_MAP, i + 1))
    expect(stars).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
    expect(DEFAULT_SETTINGS.map).toEqual(GUIDE_MAP)
  })
  it('recognises presets', () => {
    expect(presetFor(GUIDE_MAP)).toBe('guide')
    expect(presetFor(CLUB_MAP)).toBe('club')
    expect(presetFor([1, 2, 3, 4, 5, 5, 5, 5, 5, 5])).toBe('custom')
  })
})

describe('rating scales', () => {
  it('writes Windows Media Player POPM values', () => {
    expect([1, 2, 3, 4, 5].map((s) => starsToPopm(s, POPM_WMP_USER))).toEqual([1, 64, 128, 196, 255])
  })
  it('writes Traktor POPM values', () => {
    expect([1, 2, 3, 4, 5].map((s) => starsToPopm(s, POPM_TRAKTOR_USER))).toEqual([51, 102, 153, 204, 255])
  })
  it('round-trips every star value on both scales', () => {
    for (const user of [POPM_WMP_USER, POPM_TRAKTOR_USER, 'MusicBee']) {
      for (let s = 1; s <= 5; s++) expect(popmToStars(starsToPopm(s, user), user)).toBe(s)
    }
  })
  it('reads POPM ranges the way Windows does', () => {
    expect(popmToStars(0, '')).toBe(0)
    expect(popmToStars(13, '')).toBe(1)
    expect(popmToStars(54, '')).toBe(2)
    expect(popmToStars(186, '')).toBe(4)
    expect(popmToStars(242, '')).toBe(5)
  })
  it('reads numeric ratings on 1–5 and 0–100 scales', () => {
    expect(numericToStars('3')).toBe(3)
    expect(numericToStars('60')).toBe(3)
    expect(numericToStars('100')).toBe(5)
    expect(numericToStars('0')).toBe(0)
    expect(numericToStars('')).toBe(0)
    expect(numericToStars('junk')).toBe(0)
    expect([1, 2, 3, 4, 5].map(starsToPercent)).toEqual([20, 40, 60, 80, 100])
  })
})

describe('normalizeSettings', () => {
  it('returns defaults for junk', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ map: [9, 9], existing: 'nope', vorbisScale: 7 })).toEqual(DEFAULT_SETTINGS)
  })
  it('keeps valid values', () => {
    const s = normalizeSettings({ map: CLUB_MAP, existing: 'fill', id3Traktor: false, sources: { title: true } })
    expect(s.map).toEqual(CLUB_MAP)
    expect(s.existing).toBe('fill')
    expect(s.id3Traktor).toBe(false)
    expect(s.sources.title).toBe(true)
    expect(s.sources.comment).toBe(true)
  })
})
