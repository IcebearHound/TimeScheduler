import { create } from 'zustand'
import { AccountProvider } from './accountDialogStore'
import { Snapshot } from '../integrations/contracts'

export type CloudStatus = 'signed-out' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error' | 'conflict'
const useCloudSyncStore = create<{
  status: CloudStatus
  provider?: AccountProvider
  direct?: boolean
  login?: string
  message: string
  lastSynced?: number
  repositoryUrl?: string
  conflict?: { remote: Snapshot; message: string }
}>(() => ({ status: 'signed-out', message: '' }))
export default useCloudSyncStore
