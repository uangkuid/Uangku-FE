import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import {
  localWallets,
  toWalletAccount,
  walletGlyph,
  type WalletAccount,
} from '@/features/wallet/presentation/walletAccount'
import { walletUseCases } from '../../di'

export { WALLET_NAME_LIMIT } from '@/features/wallet/presentation/walletAccount'

export type WalletsStatus = 'idle' | 'loading' | 'ready' | 'error'

/**
 * The user's wallets from the backend, opened on this device, for every screen that shows wallets
 * (each calls `load`). They are read once per page load; a new wallet, a rename and sleep reach the
 * backend first and then change this list, so it stays right without a second read. Only invitations
 * stay in memory.
 */
export const useWalletsStore = defineStore('wallets', () => {
  const session = useSessionStore()

  const list = ref<WalletAccount[]>([])
  const status = ref<WalletsStatus>('idle')
  const local = localWallets(list)
  let pending: Promise<void> | null = null
  /** Counts the accounts seen, so that an answer for the previous one is dropped. */
  let generation = 0

  // The wallets were opened with one user's keys: another account, or none, starts empty.
  watch(
    () => session.user?.id,
    () => {
      generation++
      pending = null
      list.value = []
      local.invites.value = {}
      status.value = 'idle'
    },
    { flush: 'sync' },
  )

  /** Reads the wallets unless they are here or on their way. After an error it tries again. */
  function load(): Promise<void> {
    if (pending) return pending
    if (status.value === 'ready') return Promise.resolve()
    status.value = 'loading'
    const asked = generation
    const request: Promise<void> = walletUseCases
      .getWallets()
      .then(
        (wallets) => {
          if (asked !== generation) return
          list.value = wallets.map(toWalletAccount)
          status.value = 'ready'
        },
        () => {
          if (asked === generation) status.value = 'error'
        },
      )
      .finally(() => {
        if (pending === request) pending = null
      })
    pending = request
    return request
  }

  /**
   * Makes a personal wallet on the backend, then adds it to the list (a family wallet needs family
   * keys the crypto library does not have yet). The list is left alone when the backend refuses.
   */
  async function create(name: string): Promise<WalletAccount> {
    const asked = generation
    const wallet = toWalletAccount(await walletUseCases.createWallet(name))
    if (asked === generation) list.value.push(wallet)
    return wallet
  }

  async function rename(id: string, name: string): Promise<void> {
    const asked = generation
    await walletUseCases.renameWallet(id, name)
    const wallet = asked === generation ? local.find(id) : undefined
    if (wallet) {
      wallet.name = name.trim()
      // The initials stand in for a logo and follow the name.
      wallet.glyph = walletGlyph(wallet.name)
    }
  }

  async function setSleeping(id: string, sleeping: boolean): Promise<void> {
    const asked = generation
    await walletUseCases.setWalletSleeping(id, sleeping)
    const wallet = asked === generation ? local.find(id) : undefined
    if (wallet) wallet.sleeping = sleeping
  }

  return { list, status, load, create, rename, setSleeping, ...local }
})
