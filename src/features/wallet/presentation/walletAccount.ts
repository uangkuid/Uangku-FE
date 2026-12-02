import { ref, type Ref } from 'vue'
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
  /** Its name or balance did not open with the user's keys: it shows neither. */
  unreadable?: boolean
}

/** The address of a wallet made in memory, from its name. */
export function walletId(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export const WALLET_NAME_LIMIT = 24

/** What stands in for the name of a wallet that does not open. */
export const UNREADABLE_WALLET_NAME = 'Locked wallet'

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
  return {
    id: wallet.id,
    name: unreadable ? UNREADABLE_WALLET_NAME : wallet.name!,
    glyph: unreadable ? '··' : walletGlyph(wallet.name!),
    kind: 'Wallet',
    balance: unreadable ? 0 : wallet.balance!,
    family: wallet.family,
    sleeping: wallet.sleeping,
    ...(unreadable && { unreadable }),
  }
}

/** The changes the wallet sheets make to a list of wallets. */
export interface WalletEditor {
  /** Why a name can't be used; empty when it can. `ownId` is the wallet being renamed. */
  nameError(name: string, ownId?: string): string
  create(name: string, family: boolean): WalletAccount
  rename(id: string, name: string): void
  setSleeping(id: string, sleeping: boolean): void
}

/**
 * Looks up and changes wallets in memory only: nothing reaches the backend yet, so the changes last
 * until the page reloads.
 */
export function localWallets(list: Ref<WalletAccount[]>) {
  /** Members invited to a wallet in this session, by wallet id. */
  const invites = ref<Record<string, string[]>>({})

  function find(id: string) {
    return list.value.find((wallet) => wallet.id === id)
  }

  function nameError(name: string, ownId?: string) {
    const clean = name.trim()
    if (!clean) return 'Enter a wallet name.'
    if (clean.length < 2) return 'Use at least 2 characters.'
    const lower = clean.toLowerCase()
    const taken = list.value.some(
      (wallet) => wallet.id !== ownId && !wallet.unreadable && wallet.name.toLowerCase() === lower,
    )
    return taken ? 'You already have a wallet with this name.' : ''
  }

  function create(name: string, family: boolean): WalletAccount {
    const clean = name.trim()
    const base = walletId(clean) || 'wallet'
    let id = base
    for (let next = 2; find(id); next++) id = `${base}-${next}`
    const wallet = {
      id,
      name: clean,
      glyph: walletGlyph(clean),
      kind: 'Wallet',
      balance: 0,
      family,
      sleeping: false,
    }
    list.value.push(wallet)
    return wallet
  }

  /** The id stays, so that a renamed wallet keeps its address. */
  function rename(id: string, name: string) {
    const wallet = find(id)
    if (wallet) wallet.name = name.trim()
  }

  function setSleeping(id: string, sleeping: boolean) {
    const wallet = find(id)
    if (wallet) wallet.sleeping = sleeping
  }

  function invite(id: string, emails: string[]) {
    invites.value[id] = [...(invites.value[id] ?? []), ...emails]
  }

  return { invites, find, nameError, create, rename, setSleeping, invite }
}
