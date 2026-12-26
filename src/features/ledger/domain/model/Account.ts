import type { CategoryType } from '@/core/model'

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

/** An account of the ledger: a wallet, a category, or one the ledger keeps for itself. */
export interface Account {
  /** Unique among all kinds of accounts, unlike the id of the wallet or category behind it. */
  id: string
  type: AccountType
  /** Null for a wallet that is not known here or does not open. */
  name: string | null
}

/** What the wallets held before their first transaction. */
export const OPENING_BALANCES: Account = {
  id: 'equity:opening',
  type: 'equity',
  name: 'Opening balances',
}

/** Transfers with a wallet of the other book, or one the user has no access to. */
export const OUTSIDE_TRANSFERS: Account = {
  id: 'equity:outside-transfers',
  type: 'equity',
  name: 'Transfers outside this book',
}

/**
 * Transfers within the book whose two sides do not match, or of which only one can be read. Zero in
 * a sound book.
 */
export const UNMATCHED_TRANSFERS: Account = {
  id: 'equity:unmatched-transfers',
  type: 'equity',
  name: 'Unmatched transfers',
}

/** The income less the expenses of the years before. Worked out for a period, never posted to. */
export const RETAINED_EARNINGS: Account = {
  id: 'equity:retained-earnings',
  type: 'equity',
  name: 'Retained earnings',
}

export const walletAccountId = (walletId: string) => `wallet:${walletId}`

export const categoryAccountId = (type: CategoryType, categoryId: string) => `${type}:${categoryId}`

/** Income and expenses start from zero every year; the other accounts carry their balance on. */
export function isTemporary({ type }: Account): boolean {
  return type === 'income' || type === 'expense'
}

/**
 * A balance the way an accountant writes it: positive on the side where the account normally stands,
 * debit for assets and expenses and credit for the others.
 */
export function naturalBalance({ type }: Account, balance: number): number {
  // Not `-balance`, which makes a -0.
  return type === 'asset' || type === 'expense' ? balance : 0 - balance
}
