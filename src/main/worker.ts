/**
 * Worker thread that does all file I/O, so the window never stutters while thousands of
 * files are read or written. Talks to the main process with the messages in WorkerIn/WorkerOut.
 */
import { parentPort } from 'node:worker_threads'
import { walk } from '../engine/scan'
import { readTrack, restoreRating, writeRating } from '../engine/tags'
import type {
  JournalEntry,
  ScanProgress,
  TrackInfo,
  WriteJob,
  WriteOptions,
  WriteProgress,
  WriteResult
} from '../shared/types'

export type WorkerIn =
  | { type: 'scan'; id: number; paths: string[] }
  | { type: 'write'; id: number; jobs: WriteJob[]; options: WriteOptions }
  | { type: 'restore'; id: number; entries: JournalEntry[] }
  | { type: 'cancel' }

export type WorkerOut =
  | { type: 'tracks'; tracks: TrackInfo[] }
  | { type: 'scanProgress'; progress: ScanProgress }
  | { type: 'writeProgress'; progress: WriteProgress }
  | { type: 'scanDone'; id: number }
  | { type: 'writeDone'; id: number; results: WriteResult[]; journal: JournalEntry[] }
  | { type: 'failed'; id: number; message: string }

const port = parentPort!
let cancelled = false

const post = (msg: WorkerOut) => port.postMessage(msg)
const tick = () => new Promise<void>((r) => setImmediate(r))

/** Batches track updates so the renderer gets a few messages a second, not thousands. */
function trackBatcher() {
  let pending: TrackInfo[] = []
  let last = 0
  return {
    add(t: TrackInfo) {
      pending.push(t)
      const now = Date.now()
      if (pending.length >= 250 || now - last > 120) this.flush()
    },
    flush() {
      if (pending.length) post({ type: 'tracks', tracks: pending })
      pending = []
      last = Date.now()
    }
  }
}

async function scan(id: number, paths: string[]) {
  const batch = trackBatcher()
  const progress: ScanProgress = { found: 0, read: 0, done: false }
  let lastProgress = 0
  const report = (force = false) => {
    const now = Date.now()
    if (force || now - lastProgress > 80) {
      post({ type: 'scanProgress', progress: { ...progress } })
      lastProgress = now
    }
  }
  for await (const file of walk(paths, () => cancelled, (dir) => (progress.currentDir = dir))) {
    progress.found++
    batch.add(readTrack(file))
    progress.read++
    report()
    if (progress.read % 25 === 0) await tick()
  }
  batch.flush()
  progress.done = true
  progress.currentDir = undefined
  report(true)
  post({ type: 'scanDone', id })
}

async function write(id: number, jobs: WriteJob[], options: WriteOptions) {
  const batch = trackBatcher()
  const results: WriteResult[] = []
  const journal: JournalEntry[] = []
  const progress: WriteProgress = { done: 0, total: jobs.length, failed: 0 }
  let lastProgress = 0
  for (const job of jobs) {
    if (cancelled) break
    try {
      const snapshot = writeRating(job.path, job.stars, options)
      journal.push({ path: job.path, snapshot })
      results.push({ path: job.path, ok: true, stars: job.stars })
    } catch (e) {
      progress.failed++
      results.push({ path: job.path, ok: false, stars: job.stars, error: (e as Error).message })
    }
    // Read the file back so the window shows what is really on disk.
    batch.add(readTrack(job.path))
    progress.done++
    const now = Date.now()
    if (now - lastProgress > 50) {
      post({ type: 'writeProgress', progress: { ...progress } })
      lastProgress = now
    }
    if (progress.done % 10 === 0) await tick()
  }
  batch.flush()
  post({ type: 'writeProgress', progress: { ...progress } })
  post({ type: 'writeDone', id, results, journal })
}

async function restore(id: number, entries: JournalEntry[]) {
  const batch = trackBatcher()
  const results: WriteResult[] = []
  const progress: WriteProgress = { done: 0, total: entries.length, failed: 0 }
  // Newest first, in case a file was written more than once.
  for (const entry of [...entries].reverse()) {
    try {
      restoreRating(entry.path, entry.snapshot)
      results.push({ path: entry.path, ok: true, stars: 0 })
    } catch (e) {
      progress.failed++
      results.push({ path: entry.path, ok: false, stars: 0, error: (e as Error).message })
    }
    batch.add(readTrack(entry.path))
    progress.done++
    post({ type: 'writeProgress', progress: { ...progress } })
    if (progress.done % 10 === 0) await tick()
  }
  batch.flush()
  post({ type: 'writeDone', id, results, journal: [] })
}

port.on('message', (msg: WorkerIn) => {
  if (msg.type === 'cancel') {
    cancelled = true
    return
  }
  cancelled = false
  const run =
    msg.type === 'scan'
      ? scan(msg.id, msg.paths)
      : msg.type === 'write'
        ? write(msg.id, msg.jobs, msg.options)
        : restore(msg.id, msg.entries)
  run.catch((e) => post({ type: 'failed', id: msg.id, message: (e as Error)?.message ?? String(e) }))
})
