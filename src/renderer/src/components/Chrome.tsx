import { FilePlus2, FolderPlus, Settings2, Sparkles, Star, Trash2, Waves } from 'lucide-react'
import { ENERGY_COLORS, energyVars } from '../lib/colors'
import { isDemo } from '../lib/api'
import { fmt, type Stats } from '../lib/model'
import { CountUp, Logo } from './bits'

export function TitleBar({
  platform,
  onSettings,
  onFolder,
  onFiles,
  onClear,
  canAdd,
  canClear
}: {
  platform: string
  onSettings: () => void
  onFolder: () => void
  onFiles: () => void
  onClear: () => void
  canAdd: boolean
  canClear: boolean
}) {
  return (
    <header className={`titlebar titlebar--${platform}`}>
      <div className="brand">
        <Logo size={28} />
        <span className="brand__word">
          ENER<span className="brand__sync">SYNC</span>
        </span>
        <span className="brand__tag">energy → stars</span>
        {isDemo && <span className="brand__demo">Demo data</span>}
      </div>
      <div className="titlebar__actions">
        {canClear && (
          <>
            <button type="button" className="btn btn--glass btn--sm" onClick={onFolder} disabled={!canAdd}>
              <FolderPlus size={15} /> Add folder
            </button>
            <button type="button" className="btn btn--glass btn--sm btn--icon" onClick={onFiles} disabled={!canAdd} title="Add tracks" aria-label="Add tracks">
              <FilePlus2 size={15} />
            </button>
            <button type="button" className="btn btn--ghost btn--sm btn--icon" onClick={onClear} disabled={!canAdd} title="Clear the list" aria-label="Clear the list">
              <Trash2 size={15} />
            </button>
            <span className="titlebar__sep" />
          </>
        )}
        <button type="button" className="btn btn--ghost btn--icon" onClick={onSettings} title="Settings" aria-label="Settings">
          <Settings2 size={18} />
        </button>
      </div>
    </header>
  )
}

/** Shown before any music is loaded. */
export function EmptyState({ onFolder, onFiles }: { onFolder: () => void; onFiles: () => void }) {
  return (
    <section className="empty panel">
      <div className="empty__eq" aria-hidden>
        {ENERGY_COLORS.map((c, i) => (
          <span key={c} className="eqbar" style={{ ...energyVars(i + 1), animationDelay: `${-i * 0.17}s`, height: `${28 + i * 7}%` }} />
        ))}
      </div>
      <div className="empty__copy">
        <h1 className="empty__title">
          Drop your <span className="grad-text">crates</span>.
        </h1>
        <p className="empty__lead">
          EnerSync reads the energy levels Mixed In Key wrote into your tracks and turns them into star ratings that rekordbox,
          Traktor, Engine DJ, VirtualDJ and your music library can sort by.
        </p>
        <div className="empty__buttons">
          <button type="button" className="btn btn--primary btn--lg" onClick={onFolder}>
            <FolderPlus size={18} /> Choose folder
          </button>
          <button type="button" className="btn btn--glass btn--lg" onClick={onFiles}>
            <FilePlus2 size={18} /> Choose tracks
          </button>
        </div>
        <div className="formats">
          {['MP3', 'AIFF', 'WAV', 'FLAC', 'M4A', 'OGG', 'OPUS'].map((f) => (
            <span key={f}>{f}</span>
          ))}
        </div>
      </div>
      <ol className="steps">
        <li>
          <Waves size={18} />
          <div>
            <b>Read</b>
            <span>Energy 1–10 from the MIK tag, Comment, Grouping or Label</span>
          </div>
        </li>
        <li>
          <Sparkles size={18} />
          <div>
            <b>Map</b>
            <span>Two energy levels per star, or your own scale</span>
          </div>
        </li>
        <li>
          <Star size={18} />
          <div>
            <b>Write</b>
            <span>Only the rating changes. Cues, art and audio stay untouched</span>
          </div>
        </li>
      </ol>
    </section>
  )
}

export function StatCards({ stats }: { stats: Stats }) {
  const pct = stats.total ? Math.round((stats.withEnergy / stats.total) * 100) : 0
  const issues = stats.missing + stats.error
  return (
    <div className="stats">
      <div className="stat panel">
        <span className="stat__label">Tracks</span>
        <CountUp className="stat__value" value={stats.total} />
        <div className="spectrum" aria-label="Energy distribution">
          {stats.histogram.map((n, i) =>
            n > 0 ? <span key={i} style={{ flexGrow: n, background: ENERGY_COLORS[i] }} title={`Energy ${i + 1}: ${fmt(n)}`} /> : null
          )}
        </div>
      </div>
      <div className="stat panel">
        <span className="stat__label">Energy found</span>
        <div className="stat__row">
          <CountUp className="stat__value" value={stats.withEnergy} />
          <Ring pct={pct} />
        </div>
        <span className="stat__sub">{pct}% of your tracks</span>
      </div>
      <div className={`stat panel stat--hot ${stats.write ? '' : 'stat--quiet'}`}>
        <span className="stat__label">Ready to write</span>
        <CountUp className="stat__value" value={stats.write} />
        <span className="stat__sub">{fmt(stats.same)} already in sync{stats.keep ? ` · ${fmt(stats.keep)} kept` : ''}</span>
      </div>
      <div className={`stat panel ${issues || stats.conflict ? 'stat--warn' : ''}`}>
        <span className="stat__label">Need a look</span>
        <CountUp className="stat__value" value={issues} />
        <span className="stat__sub">
          {fmt(stats.missing)} no energy · {fmt(stats.conflict)} conflicts{stats.error ? ` · ${fmt(stats.error)} errors` : ''}
        </span>
      </div>
    </div>
  )
}

function Ring({ pct }: { pct: number }) {
  const r = 15
  const c = 2 * Math.PI * r
  return (
    <svg className="ring" width="40" height="40" viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id="ring-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1fe0a8" />
          <stop offset="1" stopColor="#3d7bff" />
        </linearGradient>
      </defs>
      <circle cx="20" cy="20" r={r} className="ring__track" />
      <circle
        cx="20"
        cy="20"
        r={r}
        className="ring__fill"
        stroke="url(#ring-g)"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - pct / 100)}
        transform="rotate(-90 20 20)"
      />
    </svg>
  )
}
