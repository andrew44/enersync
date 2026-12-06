import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { Worker } from 'node:worker_threads'
import createWorker from './worker?nodeWorker'
import type { WorkerIn, WorkerOut } from './worker'
import { normalizeSettings } from '../shared/mapping'
import type { Journal, JournalEntry, Settings, UndoInfo, WriteJob, WriteOptions, WriteResult } from '../shared/types'

const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'

let win: BrowserWindow | null = null
let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; kind: 'scan' | 'write' | 'restore' }>()

const userFile = (name: string) => path.join(app.getPath('userData'), name)
/** A file installed next to the app (see extraResources), or in the project while developing. */
const resource = (name: string) => path.join(app.isPackaged ? process.resourcesPath : projectRoot, name)
/** The project folder while developing: this file is built to out/main/index.js. */
const projectRoot = path.resolve(__dirname, '..', '..')

// ---------------------------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------------------------

function getWorker(): Worker {
  if (worker) return worker
  const w = createWorker({})
  w.on('message', (msg: WorkerOut) => {
    const send = (channel: string, payload: unknown) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
    }
    switch (msg.type) {
      case 'tracks':
        send('scan:tracks', msg.tracks)
        break
      case 'scanProgress':
        send('scan:progress', msg.progress)
        break
      case 'writeProgress':
        send('write:progress', msg.progress)
        break
      case 'scanDone':
        settle(msg.id, undefined)
        break
      case 'writeDone': {
        const job = pending.get(msg.id)
        if (job?.kind === 'write' && msg.journal.length > 0) {
          void saveJournal({ createdAt: new Date().toISOString(), entries: msg.journal })
        }
        if (job?.kind === 'restore') void clearJournal()
        settle(msg.id, msg.results)
        break
      }
      case 'failed': {
        const job = pending.get(msg.id)
        pending.delete(msg.id)
        job?.reject(new Error(msg.message))
        break
      }
    }
  })
  w.on('error', (err) => {
    for (const [, job] of pending) job.reject(err instanceof Error ? err : new Error(String(err)))
    pending.clear()
    worker = null
  })
  w.on('exit', () => {
    worker = null
  })
  worker = w
  return w
}

function settle(id: number, value: unknown) {
  const job = pending.get(id)
  pending.delete(id)
  job?.resolve(value)
}

type Job = Exclude<WorkerIn, { type: 'cancel' }> extends infer M ? (M extends unknown ? Omit<M, 'id'> : never) : never

function run<T>(job: Job): Promise<T> {
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, kind: job.type })
    getWorker().postMessage({ ...job, id } as WorkerIn)
  })
}

// ---------------------------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------------------------

async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(userFile(name), 'utf8')) as T
  } catch {
    return null
  }
}

async function writeJson(name: string, data: unknown): Promise<void> {
  const file = userFile(name)
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  await fs.writeFile(tmp, JSON.stringify(data))
  await fs.rename(tmp, file)
}

const saveJournal = (j: Journal) => writeJson('undo-journal.json', j)

/** Only entries this version knows how to restore. */
function isRestorable(e: JournalEntry): boolean {
  const s = e?.snapshot
  if (typeof e?.path !== 'string' || !s) return false
  if (s.kind === 'vorbis') return Array.isArray(s.values) && s.values.every((v) => typeof v === 'string')
  return (
    s.kind === 'id3' &&
    typeof s.hadTag === 'boolean' &&
    Array.isArray(s.popm) &&
    s.popm.every((p) => typeof p?.user === 'string' && Number.isInteger(p.rating) && typeof p.counter === 'string')
  )
}

async function loadJournal(): Promise<Journal | null> {
  const j = await readJson<Journal>('undo-journal.json')
  if (!j || !Array.isArray(j.entries)) return null
  return { createdAt: String(j.createdAt ?? ''), entries: j.entries.filter(isRestorable) }
}
const clearJournal = () => fs.rm(userFile('undo-journal.json'), { force: true })

// ---------------------------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Add music folders',
      properties: ['openDirectory', 'multiSelections', 'createDirectory']
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('dialog:files', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Add tracks',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Audio', extensions: ['mp3', 'aif', 'aiff', 'aifc', 'wav', 'wave', 'flac'] }
      ]
    })
    return r.canceled ? [] : r.filePaths
  })

  ipcMain.handle('library:scan', (_e, paths: string[]) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) throw new Error('Bad paths')
    return run<void>({ type: 'scan', paths })
  })

  ipcMain.handle('library:cancel', () => {
    worker?.postMessage({ type: 'cancel' } satisfies WorkerIn)
  })

  ipcMain.handle('library:write', (_e, jobs: WriteJob[], options: WriteOptions) => {
    const clean = (jobs ?? []).filter((j) => typeof j?.path === 'string' && Number.isInteger(j.stars) && j.stars >= 1 && j.stars <= 5)
    return run<WriteResult[]>({ type: 'write', jobs: clean, options })
  })

  ipcMain.handle('library:undo', async () => {
    const journal = await loadJournal()
    if (!journal || journal.entries.length === 0) return []
    return run<WriteResult[]>({ type: 'restore', entries: journal.entries })
  })

  ipcMain.handle('library:undoInfo', async (): Promise<UndoInfo> => {
    const journal = await loadJournal()
    return journal && journal.entries.length > 0
      ? { available: true, count: journal.entries.length, createdAt: journal.createdAt }
      : { available: false, count: 0 }
  })

  ipcMain.handle('settings:load', async () => {
    const raw = await readJson<unknown>('settings.json')
    return raw ? normalizeSettings(raw) : null
  })

  ipcMain.handle('settings:save', (_e, s: Settings) => writeJson('settings.json', normalizeSettings(s)))

  ipcMain.handle('shell:reveal', (_e, p: string) => {
    if (typeof p === 'string') shell.showItemInFolder(p)
  })

  ipcMain.handle('shell:open', (_e, url: string) => {
    if (typeof url === 'string' && /^https:\/\//.test(url)) return shell.openExternal(url)
  })

  ipcMain.handle('app:legal', async () => {
    const read = (name: string) => fs.readFile(resource(name), 'utf8').catch(() => '')
    return { license: await read('LICENSE.txt'), notices: await read('THIRD_PARTY_NOTICES.txt') }
  })

  ipcMain.handle('app:chromiumNotices', async () => {
    // electron-builder keeps Electron's own copy: in Contents/Resources on macOS, next to the
    // executable on Windows and Linux.
    const dir = !app.isPackaged
      ? path.join(projectRoot, 'node_modules', 'electron', 'dist')
      : process.platform === 'darwin'
        ? process.resourcesPath
        : path.dirname(process.execPath)
    const file = path.join(dir, 'LICENSES.chromium.html')
    const error = await shell.openPath(file)
    if (error) throw new Error(error)
  })
}

// ---------------------------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1340,
    height: 880,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: '#07070c',
    title: 'EnerSync',
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: 22 } }
      : { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#07070c', symbolColor: '#c9c9d6', height: 60 } }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))

  // Links open in the browser; the window itself never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) e.preventDefault()
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function buildMenu() {
  if (!isMac) {
    Menu.setApplicationMenu(null)
    return
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }]
      },
      { role: 'windowMenu' },
      {
        role: 'help',
        submenu: [
          {
            label: 'Mixed In Key Energy Level Guide',
            click: () => void shell.openExternal('https://mixedinkey.com/harmonic-mixing-guide/sorting-playlists-by-energy-level/')
          }
        ]
      }
    ])
  )
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(() => {
    if (isWin) app.setAppUserModelId('com.enersync.app')
    buildMenu()
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    void worker?.terminate()
    app.quit()
  })
}
