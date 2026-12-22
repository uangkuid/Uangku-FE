import { ref, shallowRef, watch } from 'vue'
import type { WalletMember } from '@/features/wallet/domain/model/WalletMember'
import { walletUseCases } from '../../di'

/** Who may use one wallet, read whenever it changes. `walletId` null reads nothing. */
export function useWalletMembers(walletId: () => string | null) {
  const members = shallowRef<WalletMember[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  /** Counts the reads, so that a slow older one never replaces a newer one. */
  let reads = 0

  async function load() {
    const id = walletId()
    const read = ++reads
    if (!id) {
      members.value = []
      status.value = 'idle'
      return
    }
    status.value = 'loading'
    try {
      const list = await walletUseCases.getMembers(id)
      if (read !== reads) return
      members.value = list
      status.value = 'ready'
    } catch {
      if (read === reads) status.value = 'error'
    }
  }

  watch(
    walletId,
    () => {
      members.value = []
      void load()
    },
    { immediate: true },
  )

  /** Adds them one by one, then reads the list again, also after a failure partway. */
  async function add(userIds: string[]) {
    const id = walletId()
    if (!id) return
    try {
      for (const userId of userIds) await walletUseCases.addMember(id, userId)
    } finally {
      await load()
    }
  }

  return { members, status, load, add }
}
