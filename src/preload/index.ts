import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { EnerSyncApi, ScanProgress, TrackInfo, WriteProgress } from '../shared/types'

function listen<T>(channel: string, cb: (v: T) => void): () => void {
  const handler = (_e: Electron.IpcRendererEvent, v: T) => cb(v)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: EnerSyncApi = {
  platform: process.platform as EnerSyncApi['platform'],
  pathForFile: (file) => webUtils.getPathForFile(file),
  chooseFolder: () => ipcRenderer.invoke('dialog:folder'),
  chooseFiles: () => ipcRenderer.invoke('dialog:files'),
  scan: (paths) => ipcRenderer.invoke('library:scan', paths),
  cancel: () => ipcRenderer.invoke('library:cancel'),
  write: (jobs, options) => ipcRenderer.invoke('library:write', jobs, options),
  undo: () => ipcRenderer.invoke('library:undo'),
  undoInfo: () => ipcRenderer.invoke('library:undoInfo'),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  reveal: (p) => ipcRenderer.invoke('shell:reveal', p),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  legal: () => ipcRenderer.invoke('app:legal'),
  openChromiumNotices: () => ipcRenderer.invoke('app:chromiumNotices'),
  onScanTracks: (cb) => listen<TrackInfo[]>('scan:tracks', cb),
  onScanProgress: (cb) => listen<ScanProgress>('scan:progress', cb),
  onWriteProgress: (cb) => listen<WriteProgress>('write:progress', cb)
}

contextBridge.exposeInMainWorld('enersync', api)
