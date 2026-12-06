import type { EnerSyncApi } from '../../../shared/types'
import { createMockApi } from './mock'

/** The Electron bridge, or an in-browser demo when the UI runs outside Electron. */
export const api: EnerSyncApi = window.enersync ?? createMockApi()
export const isDemo = !window.enersync
