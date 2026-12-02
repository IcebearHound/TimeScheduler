import { create } from 'zustand'

export type AccountProvider = 'github' | 'gitee'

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
