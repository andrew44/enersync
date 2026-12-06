/// <reference types="vite/client" />
import type { EnerSyncApi } from '../../shared/types'

declare global {
  const __APP_VERSION__: string
  interface Window {
    enersync?: EnerSyncApi
  }
}
