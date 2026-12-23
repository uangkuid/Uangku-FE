import { ref, shallowRef, watch } from 'vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { WalletMember } from '@/features/wallet/domain/model/WalletMember'
import { walletUseCases } from '../../di'

/** Who may use one wallet, read whenever it changes. `walletId` null reads nothing. */
export function useWalletMembers(walletId: () => string | null) {
  const session = useSessionStore()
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

  /**
   * Adds them one by one, then reads the list again, also after a failure partway. It stops when
   * the account changes: the rest was picked by someone else.
   */
  async function add(userIds: string[]) {
    const id = walletId()
    if (!id) return
    const account = session.user?.id
    try {
      for (const userId of userIds) {
        if (session.user?.id !== account) throw new Error('The account changed')
        await walletUseCases.addMember(id, userId)
        // Kept even if the list cannot be read again: the backend refuses to add someone twice.
        if (walletId() === id) {
          members.value = [...members.value, { userId, admin: false, avatar: null }]
        }
      }
    } finally {
      await load()
    }
  }

  /** Takes someone off the wallet, then reads the list again. */
  async function remove(userId: string) {
    const id = walletId()
    if (!id) return
    try {
      await walletUseCases.removeMember(id, userId)
    } finally {
      await load()
    }
  }

  return { members, status, load, add, remove }
}
