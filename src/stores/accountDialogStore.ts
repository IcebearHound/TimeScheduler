import { create } from 'zustand'

export type RepositoryProvider = 'github' | 'gitee'
export type LoginProvider = 'cloudflare' | 'chatgpt'
export type AccountProvider = RepositoryProvider | LoginProvider
export interface LinkedIdentity { provider: LoginProvider; label: string }
export const providerNames = { github: 'GitHub', gitee: 'Gitee', cloudflare: 'Cloudflare', chatgpt: 'ChatGPT' }

/** Dialog navigation only; credentials remain in the browser vault. */
const useAccountDialogStore = create<{
  provider: AccountProvider | null
  open: (provider?: AccountProvider) => void
  close: () => void
}>(set => ({
  provider: null,
  open: (provider = 'github') => set({ provider }),
  close: () => set({ provider: null }),
}))

export default useAccountDialogStore
