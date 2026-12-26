import type { Ref } from 'vue'
import type { Wallet } from '@/core/model'
import type { UserWallet } from '../domain/model/UserWallet'

/** A wallet as the screens draw it. */
export interface WalletAccount extends Wallet {
  id: string
  /** Two letters that stand in for a logo. */
  glyph: string
  /** Where the money is held, e.g. "Bank account"; the backend has no such field yet. */
  kind: string
  family: boolean
  sleeping: boolean
  /** The user may rename it, put it to sleep and add people. */
  canManage: boolean
  /** See `UserWallet`. */
  canRequestDelete: boolean
  deleteRequested: boolean
  /** Its name or balance did not open with the user's keys: it shows neither. */
  unreadable?: boolean
  /** Unreadable because whoever wrote it is not verified on this device. */
  unverified?: boolean
  unsynced?: UnsyncedCount
  /** See `UserWallet`. Missing from a copy that an older version of the app saved. */
  startingBalance?: number | null
  createdAt?: string
  /** When the backend gave this balance, in milliseconds. */
  balanceAt?: number
}

/** How a balance stands to the transactions that this device recorded and the backend did not confirm. */
export interface UnsyncedCount {
  /** How many it counts. */
  included: number
  /** How many it may lack: they were sent without an answer, so the backend may have counted them. */
  unsure: number
}

export const WALLET_NAME_LIMIT = 24

/** What stands in for the name of a wallet that does not open. */
export const UNREADABLE_WALLET_NAME = 'Locked wallet'

/** And for one written by a family member whose keys are not verified here. */
export const UNVERIFIED_WALLET_NAME = 'Unverified wallet'

/** The first letters of the first two words, or the first two letters of a single word. */
export function walletGlyph(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const glyph =
    words.length > 1 ? words[0]!.charAt(0) + words[1]!.charAt(0) : name.trim().slice(0, 2)
  return glyph.toUpperCase()
}

/**
 * A wallet that does not fully open shows neither its name nor its balance, even the one that did
 * open: half a wallet would be read as all of it, and its balance would count towards totals.
 */
export function toWalletAccount(wallet: UserWallet): WalletAccount {
  const unreadable = wallet.name === null || wallet.balance === null
  const lockedName = wallet.unverified ? UNVERIFIED_WALLET_NAME : UNREADABLE_WALLET_NAME
  return {
    id: wallet.id,
    name: unreadable ? lockedName : wallet.name!,
    glyph: unreadable ? '··' : walletGlyph(wallet.name!),
    kind: 'Wallet',
    balance: unreadable ? 0 : wallet.balance!,
    family: wallet.family,
    sleeping: wallet.sleeping,
    canManage: wallet.canManage,
    canRequestDelete: wallet.canRequestDelete,
    deleteRequested: wallet.deleteRequested,
    startingBalance: wallet.startingBalance,
    createdAt: wallet.createdAt,
    ...(unreadable && { unreadable }),
    ...(unreadable && wallet.unverified && { unverified: true }),
  }
}

/**
 * The changes the wallet sheets make to a list of wallets. Each one reaches the backend first and
 * fails (rejects) without touching the list when the backend does not accept it.
 */
export interface WalletEditor {
  /** The family's name when the user may make a family wallet now (an admin, with it open). */
  readonly shareWith: string | null
  /** Why a name can't be used; empty when it can. `ownId` is the wallet being renamed. */
  nameError(name: string, ownId?: string, family?: boolean): string
  /** A personal wallet, or with `family` the family's: its id is the backend's. */
  create(name: string, family?: boolean): Promise<WalletAccount>
  rename(id: string, name: string): Promise<void>
  setSleeping(id: string, sleeping: boolean): Promise<void>
  requestDeletion(id: string): Promise<void>
  /** Reads again whether it may be deleted or waits to be; a deleted one leaves the list. */
  refreshDeletion(id: string): Promise<void>
}

/** Looks up wallets in a list. */
export function walletLookup(list: Ref<WalletAccount[]>) {
  function find(id: string) {
    return list.value.find((wallet) => wallet.id === id)
  }

  /** Personal and family wallets name themselves apart: a name is taken only within its kind. */
  function nameError(name: string, ownId?: string, family = false) {
    const clean = name.trim()
    if (!clean) return 'Enter a wallet name.'
    if (clean.length < 2) return 'Use at least 2 characters.'
    const lower = clean.toLowerCase()
    const kind = (ownId ? find(ownId)?.family : undefined) ?? family
    const taken = list.value.some(
      (wallet) =>
        wallet.id !== ownId &&
        wallet.family === kind &&
        !wallet.unreadable &&
        wallet.name.toLowerCase() === lower,
    )
    return taken ? 'You already have a wallet with this name.' : ''
  }

  return { find, nameError }
}
