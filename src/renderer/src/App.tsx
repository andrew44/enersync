import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Check, Loader2, RotateCcw, Search, X, Zap } from 'lucide-react'
import { DEFAULT_SETTINGS, normalizeSettings } from '../../shared/mapping'
import type { ScanProgress, Settings, TrackInfo, UndoInfo, WriteResult } from '../../shared/types'
import { api } from './lib/api'
import { computeStats, deriveRow, filterRows, fmt, sortRows, type Filter, type Sort } from './lib/model'
import { MappingPanel } from './components/MappingPanel'
import { TrackList } from './components/TrackList'
import { EmptyState, StatCards, TitleBar } from './components/Chrome'
import { ConfirmDialog, DropOverlay, LegalDialog, SettingsDrawer, WriteOverlay, type LegalTab, type RunState } from './components/Dialogs'

// --- Track store: a Map keyed by path, plus a version number to re-render on change ---------

type StoreAction = { type: 'upsert'; tracks: TrackInfo[] } | { type: 'clear' }
interface Store {
  map: Map<string, TrackInfo>
  version: number
}
function storeReducer(s: Store, a: StoreAction): Store {
  if (a.type === 'clear') return { map: new Map(), version: s.version + 1 }
  for (const t of a.tracks) s.map.set(t.path, t)
  return { map: s.map, version: s.version + 1 }
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'write', label: 'To write' },
  { id: 'same', label: 'In sync' },
  { id: 'missing', label: 'No energy' },
  { id: 'conflict', label: 'Conflicts' },
  { id: 'error', label: 'Errors' }
]

/** The last two folders of a path, which is what tells you where a scan is. */
function shortPath(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean)
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : p
}

export default function App() {
  const [store, dispatch] = useReducer(storeReducer, { map: new Map(), version: 0 })
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [scan, setScan] = useState<ScanProgress | null>(null)
  const [run, setRun] = useState<RunState | null>(null)
  const [undo, setUndo] = useState<UndoInfo>({ available: false, count: 0 })
  const [written, setWritten] = useState<Set<string>>(new Set())
  const [writtenAt, setWrittenAt] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [energyFilter, setEnergyFilter] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'energy', dir: -1 })
  const [showSettings, setShowSettings] = useState(false)
  const [legal, setLegal] = useState<LegalTab | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const dragDepth = useRef(0)

  const busy = !!run && !run.finished
  const scanning = !!scan && !scan.done

  // --- Startup ----------------------------------------------------------------------------
  useEffect(() => {
    void api.loadSettings().then((s) => {
      if (s) setSettings(normalizeSettings(s))
      setLoaded(true)
    })
    void api.undoInfo().then(setUndo)
    const offs = [
      api.onScanTracks((tracks) => dispatch({ type: 'upsert', tracks })),
      api.onScanProgress(setScan),
      api.onWriteProgress((progress) => setRun((r) => (r && !r.finished ? { ...r, progress } : r)))
    ]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    if (loaded) void api.saveSettings(settings)
  }, [settings, loaded])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3200)
    return () => clearTimeout(t)
  }, [toast])

  // --- Derived data -----------------------------------------------------------------------
  const tracks = useMemo(() => [...store.map.values()], [store])
  const rows = useMemo(() => tracks.map((t) => deriveRow(t, settings)), [tracks, settings])
  const stats = useMemo(() => computeStats(rows), [rows])
  const visible = useMemo(
    () => sortRows(filterRows(rows, filter, energyFilter, query, written), sort),
    [rows, filter, energyFilter, query, written, sort]
  )
  const toWrite = useMemo(() => rows.filter((r) => r.action === 'write'), [rows])
  const counts: Record<Filter, number> = {
    all: stats.total,
    write: stats.write,
    same: stats.same,
    missing: stats.missing,
    conflict: stats.conflict,
    error: stats.error,
    written: written.size
  }

  // --- Actions ----------------------------------------------------------------------------
  const addPaths = useCallback(
    async (paths: string[]) => {
      if (!paths.length || busy) return
      if (scanning) {
        setToast('Already scanning. Drop more when it finishes.')
        return
      }
      setScan({ found: 0, read: 0, done: false })
      try {
        await api.scan(paths)
      } catch (e) {
        setToast(`Scan failed: ${(e as Error).message}`)
      } finally {
        setScan((s) => (s ? { ...s, done: true } : s))
      }
    },
    [busy, scanning]
  )

  const chooseFolder = async () => addPaths(await api.chooseFolder())
  const chooseFiles = async () => addPaths(await api.chooseFiles())

  const clearAll = () => {
    dispatch({ type: 'clear' })
    setWritten(new Set())
    setFilter('all')
    setEnergyFilter(null)
    setQuery('')
    setScan(null)
  }

  const finishRun = (kind: RunState['kind'], results: WriteResult[]) => {
    const failed = results.filter((r) => !r.ok).length
    // Files that read fine but could not be written show up under Errors.
    const failedTracks = results
      .filter((r) => !r.ok)
      .map((r) => {
        const t = store.map.get(r.path)
        return t ? { ...t, error: r.error || 'Could not write this file' } : null
      })
      .filter((t): t is TrackInfo => !!t)
    if (failedTracks.length) dispatch({ type: 'upsert', tracks: failedTracks })
    // Count from the results: the last progress message can arrive after the reply.
    setRun({ kind, progress: { done: results.length, total: results.length, failed }, finished: true, failed })
    if (kind === 'write') {
      setWritten(new Set(results.filter((r) => r.ok).map((r) => r.path)))
      setWrittenAt(Date.now())
    } else setWritten(new Set())
    void api.undoInfo().then(setUndo)
  }

  const startWrite = async () => {
    const jobs = toWrite.map((r) => ({ path: r.t.path, stars: r.target }))
    if (!jobs.length) return
    setConfirming(false)
    setRun({ kind: 'write', progress: { done: 0, total: jobs.length, failed: 0 }, finished: false, failed: 0 })
    try {
      const results = await api.write(jobs, {
        id3Wmp: settings.id3Wmp,
        id3Traktor: settings.id3Traktor,
        id3UpdateOthers: settings.id3UpdateOthers,
        vorbisScale: settings.vorbisScale
      })
      finishRun('write', results)
    } catch (e) {
      setRun((r) => (r ? { ...r, finished: true, error: (e as Error).message } : r))
    }
  }

  const startUndo = async () => {
    if (!undo.available || busy || scanning) return
    setRun({ kind: 'undo', progress: { done: 0, total: undo.count, failed: 0 }, finished: false, failed: 0 })
    try {
      finishRun('undo', await api.undo())
    } catch (e) {
      setRun((r) => (r ? { ...r, finished: true, error: (e as Error).message } : r))
    }
  }

  const onWriteClick = () => {
    if (settings.confirmBeforeWrite) setConfirming(true)
    else void startWrite()
  }

  // --- Drag and drop anywhere in the window ------------------------------------------------
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current++
      setDragging(true)
    }
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      const paths = [...(e.dataTransfer?.files ?? [])].map((f) => api.pathForFile(f)).filter(Boolean)
      void addPaths(paths)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [addPaths])

  // --- Render -----------------------------------------------------------------------------
  const hasTracks = stats.total > 0
  const emptyText =
    query || energyFilter || filter !== 'all' ? 'Nothing matches these filters.' : scanning ? 'Looking for music…' : 'No tracks yet.'

  return (
    <div className={`app app--${api.platform}`}>
      <div className="aurora" aria-hidden />
      <TitleBar
        platform={api.platform}
        onSettings={() => setShowSettings(true)}
        onFolder={chooseFolder}
        onFiles={chooseFiles}
        onClear={clearAll}
        canAdd={!busy && !scanning}
        canClear={stats.total > 0}
      />

      <main className="body">
        <MappingPanel
          map={settings.map}
          onMap={(map) => setSettings((s) => ({ ...s, map }))}
          histogram={stats.histogram}
          activeEnergy={energyFilter}
          onEnergy={setEnergyFilter}
          hasTracks={hasTracks}
        />

        {!hasTracks && !scanning ? (
          <EmptyState onFolder={chooseFolder} onFiles={chooseFiles} />
        ) : (
          <section className="work">
            <StatCards stats={stats} />
            <div className="toolbar">
              <label className="search">
                <Search size={15} />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, artist or tag text" spellCheck={false} />
                {query && (
                  <button type="button" className="search__clear" onClick={() => setQuery('')} aria-label="Clear search">
                    <X size={14} />
                  </button>
                )}
              </label>
              <div className="pills" role="tablist">
                {FILTERS.filter((f) => f.id === 'all' || f.id === 'write' || counts[f.id] > 0).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === f.id}
                    className={`pill pill--${f.id} ${filter === f.id ? 'pill--on' : ''}`}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label}
                    <span className="pill__n">{fmt(counts[f.id])}</span>
                  </button>
                ))}
                {written.size > 0 && (
                  <button
                    type="button"
                    className={`pill pill--written ${filter === 'written' ? 'pill--on' : ''}`}
                    onClick={() => setFilter('written')}
                  >
                    Just written <span className="pill__n">{fmt(written.size)}</span>
                  </button>
                )}
                {energyFilter && (
                  <button type="button" className="pill pill--energy pill--on" onClick={() => setEnergyFilter(null)}>
                    Energy {energyFilter} <X size={12} />
                  </button>
                )}
              </div>
            </div>
            <TrackList rows={visible} sort={sort} onSort={setSort} written={written} writtenAt={writtenAt} emptyText={emptyText} />
          </section>
        )}
      </main>

      <footer className="actionbar">
        <div className="actionbar__status">
          {scanning ? (
            <>
              <Loader2 size={16} className="spin" />
              <span>
                Reading <b>{fmt(scan!.read)}</b> tracks
                {scan!.currentDir && <span className="path">{shortPath(scan!.currentDir)}</span>}
              </span>
              <button type="button" className="link" onClick={() => void api.cancel()}>
                Stop
              </button>
            </>
          ) : hasTracks && stats.write === 0 && stats.withEnergy > 0 ? (
            <span>
              <span className="ok-text">
                <Check size={15} strokeWidth={3} /> Every track with an energy level is rated
              </span>
              <span className="muted"> · {fmt(stats.same)} in sync{stats.keep ? ` · ${fmt(stats.keep)} kept` : ''} · {fmt(stats.missing)} without energy</span>
            </span>
          ) : hasTracks ? (
            <span>
              <b>{fmt(stats.write)}</b> rating{stats.write === 1 ? '' : 's'} to write
              <span className="muted"> · {fmt(stats.same)} in sync · {fmt(stats.missing)} without energy</span>
            </span>
          ) : (
            <span className="muted">Drag folders or tracks anywhere onto this window.</span>
          )}
        </div>
        <div className="actionbar__buttons">
          {undo.available && (
            <button type="button" className="btn btn--glass" onClick={startUndo} disabled={busy || scanning} title={undo.createdAt ? `Written ${new Date(undo.createdAt).toLocaleString()}` : undefined}>
              <RotateCcw size={16} /> Undo last write <span className="btn__n">{fmt(undo.count)}</span>
            </button>
          )}
          <button type="button" className="btn btn--primary btn--xl btn--go" onClick={onWriteClick} disabled={!stats.write || busy || scanning}>
            <Zap size={18} />
            {stats.write ? `Write ${fmt(stats.write)} rating${stats.write === 1 ? '' : 's'}` : 'Write ratings'}
          </button>
        </div>
      </footer>

      {showSettings && (
        <SettingsDrawer
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
          onLegal={(tab) => {
            setShowSettings(false)
            setLegal(tab)
          }}
        />
      )}
      {legal && <LegalDialog initial={legal} onClose={() => setLegal(null)} />}
      {confirming && (
        <ConfirmDialog
          rows={toWrite}
          settings={settings}
          onCancel={() => setConfirming(false)}
          onConfirm={(dontAsk) => {
            if (dontAsk) setSettings((s) => ({ ...s, confirmBeforeWrite: false }))
            void startWrite()
          }}
        />
      )}
      {run && (
        <WriteOverlay
          run={run}
          onCancel={() => void api.cancel()}
          onClose={() => setRun(null)}
          onShowErrors={() => {
            setRun(null)
            setFilter('error')
          }}
        />
      )}
      {dragging && <DropOverlay />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
