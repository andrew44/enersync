import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Check, CircleSlash, FolderSearch, Lock } from 'lucide-react'
import { SOURCE_LABELS } from '../../../shared/types'
import { energyVars } from '../lib/colors'
import { displayTitle, type Row, type Sort, type SortKey } from '../lib/model'
import { api } from '../lib/api'
import { EnergyBadge, Stars } from './bits'

const ROW_H = 58
const OVERSCAN = 8

const COLUMNS: { key: SortKey; label: string; className: string }[] = [
  { key: 'energy', label: 'Energy', className: 'c-energy' },
  { key: 'track', label: 'Track', className: 'c-track' },
  { key: 'source', label: 'Found in', className: 'c-source' },
  { key: 'format', label: 'Type', className: 'c-format' },
  { key: 'now', label: 'Now', className: 'c-now' },
  { key: 'new', label: 'New', className: 'c-new' },
  { key: 'status', label: 'Status', className: 'c-status' }
]

export function TrackList({
  rows,
  sort,
  onSort,
  written,
  writtenAt,
  emptyText
}: {
  rows: Row[]
  sort: Sort
  onSort: (s: Sort) => void
  written: Set<string>
  /** When the last write finished: rows glow briefly after it, not every time they scroll in. */
  writtenAt: number
  emptyText: string
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(600)
  const [top, setTop] = useState(0)

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    setHeight(el.clientHeight)
    return () => ro.disconnect()
  }, [])

  // Jump back to the top when the list changes shape (filter, search, sort).
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
    setTop(0)
  }, [sort, rows.length === 0])

  const flash = Date.now() - writtenAt < 1500
  const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((top + height) / ROW_H) + OVERSCAN)

  return (
    <div className="tracks panel">
      <div className="tracks__head" role="row">
        {COLUMNS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="columnheader"
            className={`th ${c.className} ${sort.key === c.key ? 'th--on' : ''}`}
            onClick={() => onSort({ key: c.key, dir: sort.key === c.key ? (sort.dir === 1 ? -1 : 1) : c.key === 'track' || c.key === 'source' || c.key === 'format' ? 1 : -1 })}
          >
            {c.label}
            {sort.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
          </button>
        ))}
      </div>
      <div
        className="tracks__scroll"
        ref={scroller}
        onScroll={(e) => setTop((e.target as HTMLDivElement).scrollTop)}
        role="rowgroup"
      >
        {rows.length === 0 ? (
          <div className="tracks__empty">
            <FolderSearch size={28} />
            <span>{emptyText}</span>
          </div>
        ) : (
          <div style={{ height: rows.length * ROW_H, position: 'relative' }}>
            {rows.slice(first, last).map((r, i) => (
              <TrackRow key={r.t.path} row={r} y={(first + i) * ROW_H} written={written.has(r.t.path)} flash={flash} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function TrackRow({ row, y, written, flash }: { row: Row; y: number; written: boolean; flash: boolean }) {
  const { t, energy, action, target, conflict, source, raw } = row
  const justWritten = written && action === 'same'
  const other = conflict ? t.candidates.find((c) => c.source !== source && c.energy !== energy) : undefined
  return (
    <div
      className={`tr tr--${action} ${justWritten && flash ? 'tr--written' : ''}`}
      style={{ transform: `translateY(${y}px)`, ...energyVars(energy) }}
      role="row"
      onDoubleClick={() => void api.reveal(t.path)}
      title={t.path}
    >
      <div className="td c-energy">
        <EnergyBadge energy={energy} conflict={conflict} />
      </div>
      <div className="td c-track">
        <div className="tr__title">{displayTitle(t)}</div>
        <div className="tr__artist">{t.artist || t.fileName}</div>
      </div>
      <div className="td c-source">
        {source ? (
          <span className="src" title={t.candidates.map((c) => `${SOURCE_LABELS[c.source]}: “${c.raw}”`).join('\n')}>
            <span className="src__name">
              {SOURCE_LABELS[source]}
              {conflict && other && (
                <span className="src__alt">
                  ≠ {SOURCE_LABELS[other.source]} {other.energy}
                </span>
              )}
            </span>
            <span className="src__raw">{raw}</span>
          </span>
        ) : (
          <span className="muted">—</span>
        )}
      </div>
      <div className="td c-format">
        <span className="fmt">{t.format}</span>
      </div>
      <div className="td c-now">
        {t.error ? <span className="muted">—</span> : t.currentStars ? <Stars value={t.currentStars} size={13} dim /> : <span className="unrated">unrated</span>}
      </div>
      <div className="td c-new">{target > 0 ? <Stars value={target} size={15} className={action === 'write' ? 'stars--hot' : ''} /> : <span className="muted">—</span>}</div>
      <div className="td c-status">
        <Status row={row} written={justWritten} />
      </div>
    </div>
  )
}

function Status({ row, written }: { row: Row; written: boolean }) {
  if (written)
    return (
      <span className="status status--written">
        <Check size={13} strokeWidth={3} /> Written
      </span>
    )
  switch (row.action) {
    case 'write':
      return <span className="status status--write">{row.t.currentStars ? 'Update' : 'New rating'}</span>
    case 'same':
      return (
        <span className="status status--same">
          <Check size={13} /> In sync
        </span>
      )
    case 'keep':
      return (
        <span className="status status--keep" title="Already rated. “Only unrated tracks” is on in Settings.">
          <Lock size={12} /> Kept
        </span>
      )
    case 'missing':
      return (
        <span className="status status--missing">
          <CircleSlash size={12} /> No energy
        </span>
      )
    case 'error':
      return (
        <span className="status status--error" title={row.t.error}>
          <AlertTriangle size={12} /> {row.t.error}
        </span>
      )
  }
}
