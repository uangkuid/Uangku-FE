import { EnvelopeContextInput } from '@uangku/core-crypto'
import { checkOwner, currentOwner, open, seal, type Owner } from '@/core/crypto/ownEnvelopes'
import { parseRupiah } from '@/core/common/rupiah'
import type { CategoryType } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { fetchAllPages } from '@/core/network/pagination'
import type {
  TransactionChanges,
  TransactionDraft,
  UserTransaction,
} from '../domain/model/UserTransaction'
import { TransactionError } from '../domain/TransactionError'
import type { SavedTransaction, TransactionRepository } from '../domain/TransactionRepository'
import type { BalanceBody, TransactionDto } from './remote/dto'
import { toUserTransaction } from './remote/mappers'
import {
  TRANSACTION_PAGE_SIZE,
  transactionApi,
  type TransactionQuery,
} from './remote/transactionApi'

/** The wallets' running balances, which the wallet feature reads and keeps the revisions of. */
export interface Balances {
  read(walletId: string): Promise<{ amount: number; snapshotId: string | null; revision: number }>
  /** A snapshot with this number was stored: an older one no longer opens. */
  stored(walletId: string, revision: number): void
}

/** How often a write is tried while other writes to the wallet get there first. */
const ATTEMPTS = 3

/** Envelope contexts (`docs/api-contract.md` §3.3): a transaction's scope is its wallet. */
const transactionContext = (
  id: string,
  field: 'amount' | 'note',
  walletId: string,
  revision: number,
) => new EnvelopeContextInput('transactions', id, field, walletId, revision)

const signed = (type: CategoryType, amount: number) => (type === 'income' ? amount : -amount)

export class TransactionRepositoryImpl implements TransactionRepository {
  /** The highest revision seen per transaction: a lower one later on is a rollback. */
  private readonly highest = new Map<string, number>()
  private highestOwner: string | null = null

  constructor(private readonly balances: Balances) {}

  async getTransactions(from: string, to: string): Promise<UserTransaction[]> {
    const owner = this.owner()
    for (let attempt = 1; ; attempt++) {
      const dtos = await this.list(owner, { from, to })
      const found = await Promise.all(dtos.map((dto) => this.openTransaction(owner, dto)))
      // A change or another read may have seen a newer revision meanwhile. Reading once more tells
      // that from a server that keeps serving an old one, which stays unopened.
      const current = dtos.map((dto) => this.isCurrent(dto.id, dto.revision))
      if (attempt === 1 && current.includes(false)) continue
      return found.map((item, index) =>
        current[index] ? item : toUserTransaction(dtos[index]!, null, null),
      )
    }
  }

  async record(draft: TransactionDraft): Promise<SavedTransaction> {
    const owner = this.owner()
    const { id, walletId } = draft
    const envelopes = await this.sealFields(owner, id, walletId, 1, draft)
    const delta = signed(draft.type, draft.amount)
    const balance = await this.withBalance(owner, walletId, delta, async (body) => {
      try {
        await transactionApi.create({
          transaction_id: id,
          wallet: walletId,
          category: draft.categoryId,
          transaction_type: draft.typeId,
          transaction_date: draft.date,
          sub_category_id: draft.subCategory?.id ?? null,
          ...envelopes,
          ...body,
        })
      } catch (error) {
        // The id is random: when it is taken, an earlier try of this draft got through.
        if (error instanceof ApiError && fieldOf(error, 'transaction_id')) {
          throw new TransactionError('alreadySaved')
        }
        throw error
      }
    })
    this.raise(id, 1)
    const { categoryId, categoryName, subCategory, amount, notes, date, type } = draft
    return {
      transaction: {
        id,
        walletId,
        type,
        categoryId,
        categoryName,
        subCategory,
        amount,
        notes,
        date,
        revision: 1,
      },
      balance,
    }
  }

  async update(stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction> {
    const owner = this.owner()
    const { id, walletId } = stored
    const before = openedAmount(stored)
    const revision = stored.revision + 1
    const envelopes = await this.sealFields(owner, id, walletId, revision, changes)
    // `revision` makes the backend refuse this when the stored amount is no longer `before`.
    const delta = signed(stored.type!, changes.amount) - before
    const balance = await this.withBalance(owner, walletId, delta, (body) =>
      asChanged(() =>
        transactionApi.update(id, {
          wallet: walletId,
          category: changes.categoryId,
          revision,
          transaction_date: changes.date,
          sub_category_id: changes.subCategory?.id ?? null,
          ...envelopes,
          ...body,
        }),
      ),
    )
    this.raise(id, revision)
    return { transaction: { ...stored, ...changes, revision }, balance }
  }

  async remove(stored: UserTransaction): Promise<number> {
    const owner = this.owner()
    const { id, walletId, date } = stored
    return this.withBalance(owner, walletId, -openedAmount(stored), async (body) => {
      // A deletion names no revision, so a stale amount would leave a wrong balance. It is checked
      // after the snapshot was read: a change made later adds a snapshot, and the backend refuses.
      const found = await this.list(owner, { from: date, to: date, walletId })
      if (found.find((dto) => dto.id === id)?.revision !== stored.revision) {
        throw new TransactionError('changed')
      }
      await asChanged(() => transactionApi.remove(id, { wallet: walletId, ...body }))
    })
  }

  /**
   * Sends a write with the balance it leaves the wallet with. The snapshot named is a lock: when
   * another write got there first, the balance is read and worked out again. Returns that balance.
   */
  private async withBalance(
    owner: Owner,
    walletId: string,
    delta: number,
    send: (body: BalanceBody) => Promise<unknown>,
  ): Promise<number> {
    for (let attempt = 1; ; attempt++) {
      const current = await this.balances.read(walletId)
      const next = current.amount + delta
      if (!Number.isSafeInteger(next)) throw new TransactionError('tooLarge')
      const revision = current.revision + 1
      const context = new EnvelopeContextInput(
        'wallet_snapshots',
        walletId,
        'balance',
        walletId,
        revision,
      )
      const balance = await seal(owner, String(next), context)
      // Never send what was sealed with one account's keys under another one's token.
      checkOwner(owner)
      try {
        await send({ snapshot_id: current.snapshotId, balance })
        this.balances.stored(walletId, revision)
        return next
      } catch (error) {
        if (!isStaleSnapshot(error)) throw error
        if (attempt === ATTEMPTS) throw new TransactionError('busy')
      }
    }
  }

  private async sealFields(
    owner: Owner,
    id: string,
    walletId: string,
    revision: number,
    { amount, notes }: { amount: number; notes: string },
  ) {
    const [sealedAmount, description] = await Promise.all([
      seal(owner, String(amount), transactionContext(id, 'amount', walletId, revision)),
      notes ? seal(owner, notes, transactionContext(id, 'note', walletId, revision)) : null,
    ])
    return { amount: sealedAmount, description }
  }

  private async openTransaction(owner: Owner, dto: TransactionDto): Promise<UserTransaction> {
    if (!this.raise(dto.id, dto.revision)) return toUserTransaction(dto, null, null)
    const context = (field: 'amount' | 'note') =>
      transactionContext(dto.id, field, dto.wallet.id, dto.revision)
    const [amount, notes] = await Promise.all([
      open(owner, dto.amount, context('amount')),
      dto.note ? open(owner, dto.note, context('note')) : '',
    ])
    return toUserTransaction(dto, parseRupiah(amount), notes)
  }

  private async list(owner: Owner, query: TransactionQuery): Promise<TransactionDto[]> {
    const dtos = await fetchAllPages((page) => {
      checkOwner(owner)
      return transactionApi.list(query, page)
    }, TRANSACTION_PAGE_SIZE)
    checkOwner(owner)
    return dtos
  }

  /** Records `revision` for `id` and tells whether it is at least the highest seen so far. */
  private raise(id: string, revision: number): boolean {
    if (!this.isCurrent(id, revision)) return false
    this.highest.set(id, revision)
    return true
  }

  private isCurrent(id: string, revision: number): boolean {
    return revision >= (this.highest.get(id) ?? 0)
  }

  /** The signed-in user's keys; the revisions start over when the account changes. */
  private owner(): Owner {
    const owner = currentOwner()
    if (this.highestOwner !== owner.userId) {
      this.highest.clear()
      this.highestOwner = owner.userId
    }
    return owner
  }
}

/** What the transaction did to the balance; one that did not open cannot be undone. */
function openedAmount({ type, amount }: UserTransaction): number {
  if (type === null || amount === null) throw new Error('The transaction is not open')
  return signed(type, amount)
}

function fieldOf(error: ApiError, field: string): boolean {
  return (
    error.status === 400 &&
    typeof error.data === 'object' &&
    error.data !== null &&
    field in error.data
  )
}

/** The backend has no code for it: a 400 without field errors whose message names the snapshot. */
function isStaleSnapshot(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 400 &&
    !error.data &&
    /snapshot/i.test(error.message)
  )
}

/** A newer revision (409), or a transaction that is gone (400 without field errors). */
async function asChanged(send: () => Promise<unknown>) {
  try {
    await send()
  } catch (error) {
    if (!(error instanceof ApiError) || isStaleSnapshot(error)) throw error
    if (error.status === 409 || (error.status === 400 && !error.data)) {
      throw new TransactionError('changed')
    }
    throw error
  }
}
