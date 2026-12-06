import { ENERGY_BANDS, PRESETS, presetFor } from '../../../shared/mapping'
import type { StarMap } from '../../../shared/types'
import { energyVars } from '../lib/colors'
import { fmt } from '../lib/model'
import { Segmented, Stars } from './bits'

/**
 * The heart of the app: one row per energy level showing how many tracks have it and how many
 * stars it becomes. Click a star to change the mapping, click a row to filter the list.
 */
export function MappingPanel({
  map,
  onMap,
  histogram,
  activeEnergy,
  onEnergy,
  hasTracks
}: {
  map: StarMap
  onMap: (m: StarMap) => void
  histogram: number[]
  activeEnergy: number | null
  onEnergy: (e: number | null) => void
  hasTracks: boolean
}) {
  const preset = presetFor(map)
  const max = Math.max(1, ...histogram)
  const setStars = (energy: number, stars: number) => {
    const next = [...map]
    next[energy - 1] = stars
    onMap(next)
  }

  // Show bands top-down from peak to chill: hotter is higher, like a meter.
  const bands = [...ENERGY_BANDS].reverse()

  return (
    <aside className="panel mapping">
      <header className="mapping__head">
        <div>
          <h2 className="h-display">
            Energy <span className="arrow-glyph">→</span> Stars
          </h2>
          <p className="muted small">Mixed In Key’s 1–10 energy, as 1–5 stars.</p>
        </div>
      </header>
      <Segmented
        small
        value={preset}
        onChange={(id) => {
          const p = PRESETS.find((x) => x.id === id)
          if (p) onMap([...p.map])
        }}
        options={[
          ...PRESETS.map((p) => ({ value: p.id, label: p.name, title: p.hint })),
          { value: 'custom', label: 'Custom', title: 'Click any star below to make your own' }
        ]}
      />

      <div className="mapping__rows">
        {bands.map((band) => (
          <div className="band" key={band.name}>
            <div className="band__head" title={band.blurb}>
              <span className="band__name">{band.name}</span>
              <span className="band__line" />
              <span className="band__range">{band.from === band.to ? `E${band.from}` : `E${band.from}–${band.to}`}</span>
            </div>
            <div className="band__rows">
              {Array.from({ length: band.to - band.from + 1 }, (_, i) => band.to - i).map((energy) => {
                const count = histogram[energy - 1]
                const active = activeEnergy === energy
                return (
                  <div
                    key={energy}
                    className={`mrow ${active ? 'mrow--active' : ''} ${activeEnergy && !active ? 'mrow--faded' : ''}`}
                    style={energyVars(energy)}
                  >
                    <button
                      type="button"
                      className="mrow__hit"
                      onClick={() => onEnergy(active ? null : energy)}
                      title={hasTracks ? (active ? 'Show all energy levels' : `Show only energy ${energy}`) : band.blurb}
                    >
                      <span className="mrow__chip">{energy}</span>
                      <span className="mrow__bar">
                        <span className="mrow__fill" style={{ width: hasTracks ? `${(count / max) * 100}%` : `${energy * 10}%` }} />
                        {hasTracks && <span className="mrow__count">{fmt(count)}</span>}
                      </span>
                    </button>
                    <Stars value={map[energy - 1]} size={16} onPick={(n) => setStars(energy, n)} />
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <footer className="mapping__legend">
        {[5, 4, 3, 2, 1].map((stars) => {
          const levels = map.map((s, i) => (s === stars ? i + 1 : 0)).filter(Boolean)
          return (
            <div key={stars} className="legend-row">
              <Stars value={stars} size={11} />
              <span className="legend-row__levels">{levels.length ? rangeText(levels) : <em>unused</em>}</span>
            </div>
          )
        })}
      </footer>
    </aside>
  )
}

function rangeText(levels: number[]): string {
  const parts: string[] = []
  let start = levels[0]
  let prev = levels[0]
  for (const l of [...levels.slice(1), Infinity]) {
    if (l === prev + 1) {
      prev = l
      continue
    }
    parts.push(start === prev ? `E${start}` : `E${start}–${prev}`)
    start = prev = l
  }
  return parts.join(', ')
}
