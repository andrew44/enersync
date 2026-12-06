import { useEffect, useState } from 'react'
import { AlertTriangle, ExternalLink, Info, X, Zap } from 'lucide-react'
import { SOURCE_LABELS, ENERGY_SOURCES, type Settings, type WriteProgress } from '../../../shared/types'
import { fmt, type Row } from '../lib/model'
import { api } from '../lib/api'
import { Segmented, Stars, Toggle } from './bits'

const SOURCE_HINTS: Record<string, string> = {
  tag: 'The dedicated EnergyLevel tag MIK writes',
  comment: 'e.g. “8A - Energy 6”',
  grouping: 'e.g. “Energy 6” or “6”',
  label: 'Label / Publisher, e.g. “6”',
  title: 'Only “Energy 6” style text. Off by default'
}

function useEscape(onClose: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, enabled])
}

export function SettingsDrawer({ settings, onChange, onClose }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void }) {
  useEscape(onClose)
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v })
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label="Settings">
        <header className="drawer__head">
          <h2 className="h-display">Settings</h2>
          <button type="button" className="btn btn--ghost btn--icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="drawer__body">
          <section className="sset">
            <h3>Where to look for energy</h3>
            <p className="muted small">Checked from top to bottom. The first match wins; tracks where sources disagree are flagged.</p>
            <div className="sset__list">
              {ENERGY_SOURCES.map((src, i) => (
                <label key={src} className="optrow">
                  <span className="optrow__num">{i + 1}</span>
                  <span className="optrow__text">
                    <b>{SOURCE_LABELS[src]}</b>
                    <span>{SOURCE_HINTS[src]}</span>
                  </span>
                  <Toggle
                    label={SOURCE_LABELS[src]}
                    checked={settings.sources[src]}
                    onChange={(v) => set('sources', { ...settings.sources, [src]: v })}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="sset">
            <h3>Tracks that already have a rating</h3>
            <Segmented
              value={settings.existing}
              onChange={(v) => set('existing', v)}
              options={[
                { value: 'overwrite', label: 'Overwrite' },
                { value: 'fill', label: 'Only unrated tracks' }
              ]}
            />
          </section>

          <section className="sset">
            <h3>MP3 · AIFF · WAV</h3>
            <p className="muted small">Ratings go in ID3 “Popularimeter” (POPM) frames.</p>
            <div className="sset__list">
              <label className="optrow">
                <span className="optrow__text">
                  <b>Windows & most apps</b>
                  <span>Explorer, MusicBee, MediaMonkey, Mp3tag and most DJ software</span>
                </span>
                <Toggle label="Windows rating frame" checked={settings.id3Wmp} onChange={(v) => set('id3Wmp', v)} />
              </label>
              <label className="optrow">
                <span className="optrow__text">
                  <b>Traktor</b>
                  <span>Traktor’s own rating frame</span>
                </span>
                <Toggle label="Traktor rating frame" checked={settings.id3Traktor} onChange={(v) => set('id3Traktor', v)} />
              </label>
              <label className="optrow">
                <span className="optrow__text">
                  <b>Update ratings from other apps</b>
                  <span>Keep any rating frames other apps wrote in step</span>
                </span>
                <Toggle label="Update other rating frames" checked={settings.id3UpdateOthers} onChange={(v) => set('id3UpdateOthers', v)} />
              </label>
            </div>
          </section>

          <section className="sset">
            <h3>FLAC · OGG · Opus</h3>
            <p className="muted small">The RATING field. M4A files always use the iTunes-style 0–100 “rate” field.</p>
            <Segmented
              value={settings.vorbisScale}
              onChange={(v) => set('vorbisScale', v)}
              options={[
                { value: '100', label: '0–100 (most apps)' },
                { value: '5', label: '1–5 (foobar2000)' }
              ]}
            />
          </section>

          <section className="sset">
            <label className="optrow">
              <span className="optrow__text">
                <b>Confirm before writing</b>
                <span>Show a summary before any file is changed</span>
              </span>
              <Toggle label="Confirm before writing" checked={settings.confirmBeforeWrite} onChange={(v) => set('confirmBeforeWrite', v)} />
            </label>
          </section>

          <section className="sset sset--about">
            <button
              type="button"
              className="link"
              onClick={() => void api.openExternal('https://mixedinkey.com/harmonic-mixing-guide/sorting-playlists-by-energy-level/')}
            >
              Mixed In Key energy level guide <ExternalLink size={12} />
            </button>
            <span className="muted small">EnerSync {__APP_VERSION__}. Not affiliated with Mixed In Key.</span>
          </section>
        </div>
      </aside>
    </div>
  )
}

export function ConfirmDialog({
  rows,
  settings,
  onCancel,
  onConfirm
}: {
  rows: Row[]
  settings: Settings
  onCancel: () => void
  onConfirm: (dontAsk: boolean) => void
}) {
  useEscape(onCancel)
  const [dontAsk, setDontAsk] = useState(false)
  const byStars = [0, 0, 0, 0, 0]
  const byFamily = { id3: 0, xiph: 0, mp4: 0 }
  for (const r of rows) {
    byStars[r.target - 1]++
    const f = r.t.format
    if (f === 'flac' || f === 'ogg' || f === 'opus') byFamily.xiph++
    else if (f === 'm4a') byFamily.mp4++
    else byFamily.id3++
  }
  const max = Math.max(1, ...byStars)
  const id3Targets = [settings.id3Wmp && 'Windows', settings.id3Traktor && 'Traktor'].filter(Boolean).join(' + ') || 'Windows'
  return (
    <div className="scrim scrim--center" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" role="dialog" aria-label="Confirm writing ratings">
        <div className="modal__icon">
          <Zap size={22} />
        </div>
        <h2 className="h-display">Rate {fmt(rows.length)} tracks?</h2>
        <p className="muted">Only rating fields are changed. Cue points, beatgrids, artwork, other tags and the audio itself are left as they are.</p>
        <div className="dist">
          {[5, 4, 3, 2, 1].map((s) => (
            <div key={s} className="dist__row">
              <Stars value={s} size={12} />
              <span className="dist__bar">
                <span style={{ width: `${(byStars[s - 1] / max) * 100}%` }} />
              </span>
              <span className="dist__n">{fmt(byStars[s - 1])}</span>
            </div>
          ))}
        </div>
        <ul className="fams">
          {byFamily.id3 > 0 && (
            <li>
              <b>{fmt(byFamily.id3)}</b> MP3/AIFF/WAV → POPM ({id3Targets})
            </li>
          )}
          {byFamily.xiph > 0 && (
            <li>
              <b>{fmt(byFamily.xiph)}</b> FLAC/OGG → RATING {settings.vorbisScale === '5' ? '1–5' : '0–100'}
            </li>
          )}
          {byFamily.mp4 > 0 && (
            <li>
              <b>{fmt(byFamily.mp4)}</b> M4A → rate 0–100
            </li>
          )}
        </ul>
        <label className="check">
          <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} /> Don’t ask again
        </label>
        <div className="modal__buttons">
          <button type="button" className="btn btn--glass" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" onClick={() => onConfirm(dontAsk)} autoFocus>
            <Zap size={16} /> Write ratings
          </button>
        </div>
      </div>
    </div>
  )
}

export interface RunState {
  kind: 'write' | 'undo'
  progress: WriteProgress
  finished: boolean
  failed: number
  error?: string
}

export function WriteOverlay({ run, onCancel, onClose, onShowErrors }: { run: RunState; onCancel: () => void; onClose: () => void; onShowErrors: () => void }) {
  useEscape(onClose, run.finished)
  const { done, total } = run.progress
  const pct = total ? Math.round((done / total) * 100) : 0
  const ok = done - run.failed
  const verb = run.kind === 'write' ? 'Writing ratings' : 'Restoring ratings'
  return (
    <div className="scrim scrim--center">
      <div className={`modal runner ${run.finished ? 'runner--done' : ''}`} role="dialog" aria-label={verb}>
        {!run.finished ? (
          <>
            <div className="runner__eq" aria-hidden>
              {Array.from({ length: 5 }, (_, i) => (
                <span key={i} style={{ animationDelay: `${-i * 0.13}s` }} />
              ))}
            </div>
            <h2 className="h-display">{verb}</h2>
            <div className="runner__count">
              <span className="runner__done">{fmt(done)}</span>
              <span className="runner__total">/ {fmt(total)}</span>
            </div>
            <div className="bar">
              <span style={{ width: `${pct}%` }} />
            </div>
            <button type="button" className="btn btn--glass" onClick={onCancel}>
              Stop
            </button>
          </>
        ) : (
          <>
            <div className={`burst ${run.failed || run.error ? 'burst--warn' : ''}`} aria-hidden>
              {run.failed || run.error ? <AlertTriangle size={30} /> : <Stars value={1} count={1} size={40} />}
            </div>
            <h2 className="h-display">
              {run.error
                ? 'Something went wrong'
                : run.kind === 'write'
                  ? `${fmt(ok)} track${ok === 1 ? '' : 's'} rated`
                  : `${fmt(ok)} rating${ok === 1 ? '' : 's'} restored`}
            </h2>
            {run.error && <p className="muted">{run.error}</p>}
            {run.failed > 0 && (
              <p className="muted">
                {fmt(run.failed)} file{run.failed === 1 ? '' : 's'} could not be changed.{' '}
                <button type="button" className="link" onClick={onShowErrors}>
                  Show them
                </button>
              </p>
            )}
            {run.kind === 'write' && !run.error && (
              <p className="tip">
                <Info size={14} />
                <span>
                  DJ apps keep their own copy of your tags. Ask yours to re-read these tracks to see the new stars (in rekordbox:
                  right-click → Reload Tag).
                </span>
              </p>
            )}
            <button type="button" className="btn btn--primary" onClick={onClose} autoFocus>
              Done
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function DropOverlay() {
  return (
    <div className="dropzone" aria-hidden>
      <div className="dropzone__inner">
        <div className="dropzone__ring" />
        <h2 className="h-display">Drop to scan</h2>
        <p className="muted">Folders are searched recursively</p>
      </div>
    </div>
  )
}
