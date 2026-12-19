import { create } from 'zustand'
import { AccountProvider, LinkedIdentity } from './accountDialogStore'
import { Snapshot } from '../integrations/contracts'

export type CloudStatus = 'signed-out' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error' | 'conflict' | 'review'
const useCloudSyncStore = create<{
  status: CloudStatus
  provider?: AccountProvider
  direct?: boolean
  identities?: LinkedIdentity[]
  loginAt?: number
  loginError?: string
  review?: { label: string; other: string; linking: boolean; localCount: number; remoteCount: number; total?: number; conflict?: string }
  login?: string
  message: string
  lastSynced?: number
  repositoryUrl?: string
  conflict?: { remote: Snapshot; message: string }
}>(() => ({ status: 'signed-out', message: '' }))
export default useCloudSyncStore
