/**
 * Types shared between the main process, the tag worker and the renderer.
 * Keep this file free of Node or DOM imports.
 */

/** Where an energy level was found. */
export type EnergySource = 'tag' | 'comment' | 'grouping' | 'label' | 'title' | 'artist'

export const ENERGY_SOURCES: readonly EnergySource[] = ['tag', 'comment', 'grouping', 'label', 'title', 'artist']

export const SOURCE_LABELS: Record<EnergySource, string> = {
  tag: 'MIK tag',
  comment: 'Comment',
  grouping: 'Grouping',
  label: 'Label',
  title: 'Title',
  artist: 'Artist'
}

/** One place in the file that held something that parsed as an energy level. */
export interface EnergyCandidate {
  source: EnergySource
  /** Raw text of the field, trimmed and shortened for display. */
  raw: string
  energy: number
}

export type AudioFormat = 'mp3' | 'aiff' | 'wav' | 'flac'

export interface TrackInfo {
  path: string
  fileName: string
  format: AudioFormat
  title: string
  artist: string
  /**
   * Every energy level found in the file, from every source, in source priority order.
   * The renderer picks one using the enabled sources (see resolveEnergy), so toggling a
   * source never needs a rescan.
   */
  candidates: EnergyCandidate[]
  /** Stars currently stored in the file: 0 = unrated, 1–5. */
  currentStars: number
  error?: string
}

/** Index 0 is energy 1, index 9 is energy 10. Values are stars 1–5. */
export type StarMap = number[]

export type VorbisScale = '100' | '5'
export type ExistingRatingPolicy = 'overwrite' | 'fill'

export interface Settings {
  map: StarMap
  /** Sources to look at, in priority order. Disabled sources are skipped. */
  sources: Record<EnergySource, boolean>
  existing: ExistingRatingPolicy
  /** ID3v2 (MP3 / AIFF / WAV) Popularimeter frames to write. */
  id3Wmp: boolean
  id3Traktor: boolean
  /** Also update POPM frames written by other apps (MusicBee, MediaMonkey, …). */
  id3UpdateOthers: boolean
  vorbisScale: VorbisScale
  confirmBeforeWrite: boolean
}

export interface WriteOptions {
  id3Wmp: boolean
  id3Traktor: boolean
  id3UpdateOthers: boolean
  vorbisScale: VorbisScale
}

export interface WriteJob {
  path: string
  stars: number
}

export interface WriteResult {
  path: string
  ok: boolean
  stars: number
  error?: string
}

/** Everything needed to put a file's rating back the way it was. */
export type RatingSnapshot =
  | {
      kind: 'id3'
      /** The file had an ID3v2 tag before the write (if not, undo removes the one it added). */
      hadTag: boolean
      /** Every POPM frame before the write: user, rating byte and play counter bytes (hex). */
      popm: { user: string; rating: number; counter: string }[]
    }
  /** FLAC: the RATING values before the write. */
  | { kind: 'vorbis'; values: string[] }

export interface JournalEntry {
  path: string
  snapshot: RatingSnapshot
}

export interface Journal {
  createdAt: string
  entries: JournalEntry[]
}

export interface ScanProgress {
  found: number
  read: number
  done: boolean
  currentDir?: string
}

export interface WriteProgress {
  done: number
  total: number
  failed: number
}

export interface UndoInfo {
  available: boolean
  count: number
  createdAt?: string
}

/** The API the preload script exposes on `window.enersync`. */
export interface EnerSyncApi {
  platform: 'darwin' | 'win32' | 'linux'
  pathForFile(file: File): string
  chooseFolder(): Promise<string[]>
  chooseFiles(): Promise<string[]>
  scan(paths: string[]): Promise<void>
  cancel(): Promise<void>
  write(jobs: WriteJob[], options: WriteOptions): Promise<WriteResult[]>
  undo(): Promise<WriteResult[]>
  undoInfo(): Promise<UndoInfo>
  loadSettings(): Promise<Settings | null>
  saveSettings(settings: Settings): Promise<void>
  reveal(path: string): Promise<void>
  openExternal(url: string): Promise<void>
  /** The license agreement and the open-source notices that ship with the app. */
  legal(): Promise<{ license: string; notices: string }>
  /** Opens the Chromium and Electron notices (an HTML file) in the browser. */
  openChromiumNotices(): Promise<void>
  onScanTracks(cb: (tracks: TrackInfo[]) => void): () => void
  onScanProgress(cb: (p: ScanProgress) => void): () => void
  onWriteProgress(cb: (p: WriteProgress) => void): () => void
}
